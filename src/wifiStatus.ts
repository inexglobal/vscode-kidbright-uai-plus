import * as vscode from 'vscode';
import { SshManager } from './ssh';

export interface WifiInfo {
  connected: boolean;
  ip?: string;
  ssid?: string;
}

/** Ask the board (over SSH) whether wlan0 has joined a Wi-Fi network. */
export async function readWifi(ssh: SshManager, host: string): Promise<WifiInfo> {
  const out = await ssh.exec(
    host,
    "ip -4 -o addr show wlan0 2>/dev/null; echo '---'; (iw dev wlan0 link 2>/dev/null || wpa_cli -i wlan0 status 2>/dev/null)",
  );
  const [addrPart, linkPart = ''] = out.split('---');
  const ip = /inet\s+(\d+\.\d+\.\d+\.\d+)/.exec(addrPart)?.[1];
  const ssid = (/^\s*SSID:\s*(.+)$/m.exec(linkPart) ?? /^ssid=(.+)$/m.exec(linkPart))?.[1]?.trim();
  const notConnected = /Not connected/i.test(linkPart) || /wpa_state=(?!COMPLETED)/.test(linkPart);
  return { connected: !!ip && !notConnected, ip, ssid };
}

/** Keeps the `kidbright.wifiConnected` context key (green 📡 button) up to date while a board is connected. */
export class WifiMonitor {
  info: WifiInfo = { connected: false };
  private timer: NodeJS.Timeout | undefined;
  private host: string | undefined;
  private _onChange = new vscode.EventEmitter<WifiInfo>();
  readonly onChange = this._onChange.event;

  constructor(private ssh: SshManager) {}

  start(host: string) {
    this.stop();
    this.host = host;
    this.check();
    this.timer = setInterval(() => this.check(), 15000);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.host = undefined;
    this.set({ connected: false });
  }

  async check() {
    const host = this.host;
    if (!host) return;
    try {
      const info = await readWifi(this.ssh, host);
      if (host === this.host) this.set(info);
    } catch {
      /* SSH not reachable: leave as is */
    }
  }

  private set(info: WifiInfo) {
    const changed = info.connected !== this.info.connected || info.ssid !== this.info.ssid || info.ip !== this.info.ip;
    this.info = info;
    vscode.commands.executeCommand('setContext', 'kidbright.wifiConnected', info.connected);
    if (changed) this._onChange.fire(info);
  }
}

/** Make the board join a Wi-Fi network directly (maix network.wifi.Wifi().connect) over SSH. */
export async function connectBoardWifi(ssh: SshManager, host: string, ssid: string, password: string): Promise<{ ok: boolean; ip?: string; message: string }> {
  // Pass SSID/password as base64 so no quoting can break the command.
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
  const code = [
    'import base64',
    'from maix import network, err',
    `s = base64.b64decode("${b64(ssid)}").decode()`,
    `p = base64.b64decode("${b64(password)}").decode()`,
    'w = network.wifi.Wifi()',
    'e = w.connect(s, p, wait=True, timeout=60)',
    'print("WIFI_RESULT", e == err.Err.ERR_NONE, w.get_ip() if e == err.Err.ERR_NONE else e)',
  ].join('\n');
  const out = await ssh.exec(host, `python3 -c '${code}' 2>&1`);
  const m = /WIFI_RESULT (True|False) (.*)/.exec(out);
  if (!m) return { ok: false, message: out.trim().split('\n').slice(-1)[0] || 'no output' };
  return m[1] === 'True' ? { ok: true, ip: m[2].trim(), message: 'ok' } : { ok: false, message: m[2].trim() };
}
