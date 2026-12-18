// MaixVision control protocol (WebSocket ws://<ip>:7899), reimplemented from MaixVision 1.2.3.
//
// Frame layout:
//   HEADER(4) = AC BE CB CA
//   LEN(4)    = uint32 LE, number of bytes after LEN (VERSION + CMD + DATA + CHECKSUM)
//   VERSION(1)= 0
//   CMD(1)
//   DATA(n)
//   CHECKSUM(1) = sum of all previous bytes % 256

export const HEADER = Buffer.from([0xac, 0xbe, 0xcb, 0xca]);
export const VERSION = 0;

export enum Command {
  Auth = 1,
  AuthAck = 2,
  Run = 3,
  RunAck = 4,
  Output = 5,
  Img = 6,
  Stop = 7,
  StopAck = 8,
  Finish = 9,
  Msg = 10,
  Heartbeat = 11,
  DeviceInfo = 12,
  DeviceInfoAck = 13,
  ImgFormat = 14,
  ImgFormatAck = 15,
  InstallApp = 16,
  InstallAppAck = 17,
  RunProject = 18,
  UpdateRuntime = 19,
  UpdateRuntimeAck = 20,
  SetImageQuality = 21,
  ImageQualityAck = 22,
}

export const AUTH_KEY = 'maixvision';

/** Numbers are sent as 8-byte little-endian unsigned integers (as MaixVision does). */
function numToBytes(num: number): Buffer {
  const out = Buffer.alloc(8);
  for (let i = 0; i < 8; i++) {
    out[i] = num % 256;
    num = Math.floor(num / 256);
  }
  return out;
}

export function packMessage(cmd: Command, data: Buffer | string | number = ''): Buffer {
  let payload: Buffer;
  if (typeof data === 'number') payload = numToBytes(data);
  else if (typeof data === 'string') payload = Buffer.from(data, 'utf8');
  else payload = data;

  const total = 4 + 4 + 2 + payload.length + 1;
  const msg = Buffer.alloc(total);
  HEADER.copy(msg, 0);
  msg.writeUInt32LE(2 + payload.length + 1, 4);
  msg[8] = VERSION;
  msg[9] = cmd;
  payload.copy(msg, 10);
  let sum = 0;
  for (let i = 0; i < total - 1; i++) sum = (sum + msg[i]) & 0xff;
  msg[total - 1] = sum;
  return msg;
}

export interface Frame {
  cmd: Command;
  content: Buffer;
}

export function unpackMessage(raw: Buffer): Frame | { error: string } {
  if (raw.length < 11) return { error: 'frame too short' };
  if (!raw.subarray(0, 4).equals(HEADER)) return { error: 'bad header' };
  const len = raw.readUInt32LE(4);
  if (raw.length - 8 < len) return { error: 'incomplete frame' };
  let sum = 0;
  for (let i = 0; i < len + 7; i++) sum = (sum + raw[i]) & 0xff;
  if (sum !== raw[len + 7]) return { error: 'checksum mismatch' };
  return { cmd: raw[9] as Command, content: raw.subarray(10, 10 + len - 3) };
}

export enum ImageFormat {
  Off = 0,
  Jpeg = 1,
  Png = 2,
}
