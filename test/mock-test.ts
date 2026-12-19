// End-to-end test of MaixDevice against a fake board WebSocket server on port 7899.
import { WebSocketServer } from 'ws';
import { MaixDevice } from '../src/device';
import { Command, packMessage, unpackMessage } from '../src/protocol';

const wss = new WebSocketServer({ port: 7899 });
const seen: number[] = [];
wss.on('connection', (ws) => {
  ws.on('message', (raw: Buffer) => {
    const f = unpackMessage(raw);
    if ('error' in f) throw new Error(f.error);
    seen.push(f.cmd);
    if (f.cmd === Command.Auth) {
      if (f.content.toString() !== 'maixvision') throw new Error('bad auth');
      ws.send(packMessage(Command.AuthAck, Buffer.from([1])));
    } else if (f.cmd === Command.DeviceInfo) {
      ws.send(packMessage(Command.DeviceInfoAck, '{"name":"kidbright-test"}'));
    } else if (f.cmd === Command.ImgFormat) {
      if (f.content.length !== 8) throw new Error('imgformat len');
      ws.send(packMessage(Command.ImgFormatAck, Buffer.from([1, f.content[0]])));
    } else if (f.cmd === Command.SetImageQuality) {
      ws.send(packMessage(Command.ImageQualityAck, Buffer.from([1, f.content[0]])));
    } else if (f.cmd === Command.Run) {
      ws.send(packMessage(Command.RunAck, Buffer.from([1])));
      ws.send(packMessage(Command.Output, 'hello from ' + f.content.toString() + '\n'));
      ws.send(packMessage(Command.Img, Buffer.concat([Buffer.from([1]), Buffer.from([0xff, 0xd8, 0xff])])));
      ws.send(packMessage(Command.Heartbeat, ''));
    } else if (f.cmd === Command.Stop) {
      ws.send(packMessage(Command.StopAck, Buffer.from([1])));
      ws.send(packMessage(Command.Finish, Buffer.from([0, 0, 0, 0])));
    }
  });
});

(async () => {
  const d = new MaixDevice();
  const logs: string[] = [];
  let img = 0;
  d.on('log', (t) => logs.push(t));
  d.on('info', (t) => logs.push(t));
  d.on('image', (b, t) => { img++; if (t !== 'jpeg' || b.length !== 3) throw new Error('img'); });
  const states: string[] = [];
  d.on('state', (s) => states.push(s));
  await d.connect('127.0.0.1', 'test');
  await new Promise((r) => setTimeout(r, 200));
  d.runCode('print(1)');
  await new Promise((r) => setTimeout(r, 200));
  d.stop();
  await new Promise((r) => setTimeout(r, 200));
  d.disconnect();
  await new Promise((r) => setTimeout(r, 100));
  console.log('states', states.join(','));
  console.log('server saw', seen.join(','));
  console.log('device info', d.info);
  console.log('images', img);
  console.log(logs.join('').trim());
  const ok = states.join(',') === 'connecting,connected,running,connected,disconnected' && img === 1 && seen.includes(Command.Heartbeat);
  console.log(ok ? 'PASS' : 'FAIL');
  wss.close();
  process.exit(ok ? 0 : 1);
})();
