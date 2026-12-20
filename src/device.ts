import { EventEmitter } from 'events';
import WebSocket from 'ws';
import { AUTH_KEY, Command, ImageFormat, packMessage, unpackMessage } from './protocol';

export type ConnState = 'disconnected' | 'connecting' | 'connected' | 'running';

export interface DeviceEvents {
  state: (s: ConnState) => void;
  log: (text: string) => void;
  /** Messages from the extension itself (not program output). */
  info: (text: string) => void;
  image: (data: Buffer, type: 'jpeg' | 'png') => void;
  deviceInfo: (text: string) => void;
  installProgress: (progress: number, error?: string) => void;
  runtimeProgress: (progress: number, error?: string) => void;
}

const PORT = 7899;
const HEARTBEAT_TIMEOUT_MS = 20000;

export class MaixDevice extends EventEmitter {
  private ws: WebSocket | null = null;
  private timeout: NodeJS.Timeout | null = null;
  private _state: ConnState = 'disconnected';
  ip = '';
  name = '';
  info = '';
  imageFormat: ImageFormat = ImageFormat.Jpeg;
  imageQuality = 80;

  get state(): ConnState {
    return this._state;
  }

  override on<E extends keyof DeviceEvents>(event: E, l: DeviceEvents[E]): this {
    return super.on(event, l);
  }
  override emit<E extends keyof DeviceEvents>(event: E, ...args: Parameters<DeviceEvents[E]>): boolean {
    return super.emit(event, ...args);
  }

  private setState(s: ConnState) {
    if (this._state === s) return;
    this._state = s;
    this.emit('state', s);
  }

  connect(ip: string, name = ip): Promise<void> {
    this.disconnect(true);
    this.ip = ip;
    this.name = name;
    this.info = '';
    this.setState('connecting');
    this.emit('info', `Connecting to ${name} (${ip}:${PORT})...\n`);

    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        err ? reject(err) : resolve();
      };
      let ws: WebSocket;
      try {
        ws = new WebSocket(`ws://${ip}:${PORT}`, { handshakeTimeout: 8000 });
      } catch (e) {
        this.setState('disconnected');
        return done(e as Error);
      }
      this.ws = ws;
      ws.binaryType = 'nodebuffer';

      ws.on('open', () => {
        ws.send(packMessage(Command.Auth, AUTH_KEY));
        this.heartbeat();
      });
      ws.on('message', (data: WebSocket.RawData) => {
        if (this.ws !== ws) return;
        this.heartbeat();
        const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer);
        const frame = unpackMessage(buf);
        if ('error' in frame) {
          this.emit('info', `[protocol] ${frame.error}\n`);
          return;
        }
        this.handle(frame.cmd, frame.content, done);
      });
      ws.on('close', () => {
        if (this.ws !== ws) return;
        this.emit('info', 'Disconnected.\n');
        this.cleanup();
        done(new Error('connection closed'));
      });
      ws.on('error', (err) => {
        if (this.ws !== ws) return;
        this.emit('info', `Connection error: ${err.message}\n`);
        this.cleanup();
        done(err);
      });
    });
  }

  private handle(cmd: Command, c: Buffer, authDone: (err?: Error) => void) {
    switch (cmd) {
      case Command.AuthAck: {
        if (c[0] === 1) {
          this.setState('connected');
          this.emit('info', `Connected to ${this.name}.\n`);
          this.send(Command.DeviceInfo, '');
          this.applyImageSettings();
          authDone();
        } else {
          const msg = c.subarray(1).toString();
          this.emit('info', `Auth failed: ${msg}\n`);
          authDone(new Error(`auth failed: ${msg}`));
          this.disconnect();
        }
        break;
      }
      case Command.RunAck:
        if (c[0] === 1) {
          this.setState('running');
          this.emit('info', 'start running...\n\n');
        } else {
          this.emit('info', `Device execute code failed: ${c.subarray(1).toString()}\n`);
        }
        break;
      case Command.Output:
        this.emit('log', c.toString('utf8'));
        break;
      case Command.Img:
        if (this.imageFormat !== ImageFormat.Off) {
          this.emit('image', Buffer.from(c.subarray(1)), c[0] === 1 ? 'jpeg' : 'png');
        }
        break;
      case Command.StopAck:
        if (c[0] === 1) this.emit('info', 'stop running success\n');
        else this.emit('info', `stop running failed: ${c.subarray(1).toString()}\n`);
        break;
      case Command.Finish: {
        const code = c.length >= 4 ? c.readUInt32LE(0) : 0;
        if (code === 0) this.emit('info', '\nprogram exited\n\n');
        else {
          const err = c.subarray(4).toString();
          this.emit('info', `\nprogram exit failed. exit code: ${code}. ${err ? 'msg: ' + err : ''}\n\n`);
        }
        if (this._state === 'running') this.setState('connected');
        break;
      }
      case Command.Msg:
        this.emit('info', c.toString('utf8'));
        break;
      case Command.Heartbeat:
        this.send(Command.Heartbeat, '');
        break;
      case Command.DeviceInfoAck:
        this.info = c.toString('utf8');
        this.emit('deviceInfo', this.info);
        break;
      case Command.ImgFormatAck:
        if (c[0] !== 1) this.emit('info', `Set image format failed: ${c.subarray(2).toString()}\n`);
        break;
      case Command.ImageQualityAck:
        if (c[0] === 0) this.emit('info', `Set image quality failed: ${c.subarray(1).toString()}\n`);
        break;
      case Command.InstallAppAck:
        if (c[1] === 0) this.emit('installProgress', c[0]);
        else this.emit('installProgress', 0, c.subarray(2).toString());
        break;
      case Command.UpdateRuntimeAck:
        if (c[1] === 0) {
          this.emit('runtimeProgress', c[0]);
          if (c[0] >= 100) this.send(Command.DeviceInfo, '');
        } else this.emit('runtimeProgress', 0, c.subarray(2).toString());
        break;
      default:
        this.emit('info', `[protocol] unknown command ${cmd}\n`);
    }
  }

  private heartbeat() {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = setTimeout(() => {
      this.emit('info', 'Device timeout. Close connection\n');
      this.disconnect();
    }, HEARTBEAT_TIMEOUT_MS);
  }

  private send(cmd: Command, data: Buffer | string | number): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(packMessage(cmd, data));
    return true;
  }

  get isConnected() {
    return this._state === 'connected' || this._state === 'running';
  }

  runCode(code: string): boolean {
    if (!this.isConnected) return false;
    return this.send(Command.Run, code);
  }

  runProjectZip(zip: Buffer): boolean {
    if (!this.isConnected) return false;
    return this.send(Command.RunProject, zip);
  }

  installApp(zip: Buffer): boolean {
    if (!this.isConnected) return false;
    return this.send(Command.InstallApp, zip);
  }

  /** Send a runtime package with the board's own update command (data = version + NUL + package). */
  updateRuntime(version: string, pkg: Buffer): boolean {
    if (!this.isConnected) return false;
    return this.send(Command.UpdateRuntime, Buffer.concat([Buffer.from(`${version}\0`), pkg]));
  }

  stop(): boolean {
    return this.send(Command.Stop, '');
  }

  setImageFormat(fmt: ImageFormat) {
    this.imageFormat = fmt;
    this.send(Command.ImgFormat, fmt);
  }

  setImageQuality(q: number) {
    q = Math.min(100, Math.max(1, Math.round(q)));
    this.imageQuality = q;
    if (this.imageFormat === ImageFormat.Jpeg) this.send(Command.SetImageQuality, q);
  }

  applyImageSettings() {
    this.send(Command.ImgFormat, this.imageFormat);
    if (this.imageFormat === ImageFormat.Jpeg) this.send(Command.SetImageQuality, this.imageQuality);
  }

  private cleanup() {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.removeAllListeners();
      ws.on('error', () => undefined);
      if (ws.readyState === WebSocket.OPEN) ws.close();
      else if (ws.readyState === WebSocket.CONNECTING) ws.terminate();
    }
    this.setState('disconnected');
  }

  disconnect(silent = false) {
    if (!this.ws) return;
    try {
      // Ask device to stop streaming images before closing.
      this.send(Command.ImgFormat, ImageFormat.Off);
    } catch {
      /* ignore */
    }
    if (!silent) this.emit('info', 'Disconnected.\n');
    this.cleanup();
  }
}
