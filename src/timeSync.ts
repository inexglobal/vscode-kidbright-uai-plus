import { SshManager } from './ssh';

export interface TimeSyncResult {
  method: 'ntp' | 'pc';
  driftSec: number; // board clock minus PC clock, before syncing
  boardTime: string;
}

export interface RtcResult {
  ok: boolean;
  rtcTime?: string;
  message: string;
}

const py = (code: string) => `python3 -c '${code.replace(/'/g, "'\\''")}' 2>&1`;

/** Write the system time into the BM8563 RTC chip (maix.ext_dev.bm8563), like rtc.systohc(). */
export async function writeRtc(ssh: SshManager, host: string, bus: number): Promise<RtcResult> {
  const out = await ssh.exec(
    host,
    py(`from maix import ext_dev, err
r = ext_dev.bm8563.BM8563(${bus})
e = r.systohc()
t = r.now()
print("RTC_RESULT", e == err.Err.ERR_NONE, "%04d-%02d-%02d %02d:%02d:%02d" % tuple(t[:6]))`),
  );
  const m = /RTC_RESULT (True|False) (.+)/.exec(out);
  if (!m) return { ok: false, message: out.trim().split('\n').slice(-1)[0] || 'no output' };
  return { ok: m[1] === 'True', rtcTime: m[2].trim(), message: m[1] === 'True' ? 'ok' : 'systohc failed' };
}

/** Set the system time from the BM8563 RTC chip, like rtc.hctosys(). */
export async function readRtcToSystem(ssh: SshManager, host: string, bus: number): Promise<RtcResult> {
  const out = await ssh.exec(
    host,
    py(`from maix import ext_dev, err
r = ext_dev.bm8563.BM8563(${bus})
e = r.hctosys()
t = r.now()
print("RTC_RESULT", e == err.Err.ERR_NONE, "%04d-%02d-%02d %02d:%02d:%02d" % tuple(t[:6]))`),
  );
  const m = /RTC_RESULT (True|False) (.+)/.exec(out);
  if (!m) return { ok: false, message: out.trim().split('\n').slice(-1)[0] || 'no output' };
  return { ok: m[1] === 'True', rtcTime: m[2].trim(), message: m[1] === 'True' ? 'ok' : 'hctosys failed' };
}

/**
 * Set the board's clock: first from internet time (NTP on the board), and if that fails,
 * from this PC's clock over SSH.
 */
export async function syncBoardTime(ssh: SshManager, host: string): Promise<TimeSyncResult> {
  const before = parseInt((await ssh.exec(host, 'date -u +%s')).trim(), 10);
  const driftSec = Number.isFinite(before) ? before - Math.round(Date.now() / 1000) : NaN;

  const ntp = await ssh.exec(
    host,
    'for s in pool.ntp.org time.google.com th.pool.ntp.org; do ' +
      '(command -v ntpdate >/dev/null && timeout 8 ntpdate -u $s >/dev/null 2>&1) || ' +
      '(timeout 8 busybox ntpd -n -q -p $s >/dev/null 2>&1) || ' +
      '(command -v ntpd >/dev/null && timeout 8 ntpd -n -q -p $s >/dev/null 2>&1) && { echo NTP_OK; break; }; done',
  );
  let method: 'ntp' | 'pc' = 'ntp';
  if (!ntp.includes('NTP_OK')) {
    method = 'pc';
    await ssh.exec(host, `date -u -s @${Math.round(Date.now() / 1000)} >/dev/null 2>&1 || date -u -s "${new Date().toISOString().slice(0, 19).replace('T', ' ')}"`);
  }
  const boardTime = (await ssh.exec(host, 'date "+%Y-%m-%d %H:%M:%S %Z"')).trim();
  return { method, driftSec, boardTime };
}

/**
 * Boot-time RTC: the board's /etc/init.d/S05rtc copies the RTC time into the system clock early in boot
 * (before Wi-Fi), but only when /boot/board contains "MaixCAM-Pro". Kidbright boards are named
 * "KidBright-uAi-Plus" there, so the script is skipped and the clock stays at 1970 until the board is online.
 */
const RTC_INIT = '/etc/init.d/S05rtc';

export type RtcBootState = 'ok' | 'needsFix' | 'missing';

export async function checkRtcBoot(ssh: SshManager, host: string): Promise<RtcBootState> {
  const out = await ssh.exec(
    host,
    `if [ ! -f ${RTC_INIT} ]; then echo RTCBOOT_MISSING; ` +
      `elif grep -qE 'KidBright-uAi-Plus|maixcam_pro' ${RTC_INIT} || grep -q MaixCAM-Pro /boot/board 2>/dev/null; then echo RTCBOOT_OK; ` +
      `else echo RTCBOOT_FIX; fi`,
  );
  if (out.includes('RTCBOOT_OK')) return 'ok';
  if (out.includes('RTCBOOT_FIX')) return 'needsFix';
  return 'missing';
}

/** Let S05rtc also run on boards named KidBright-uAi-Plus in /boot/board. Keeps a backup as S05rtc.orig. */
export async function enableRtcBoot(ssh: SshManager, host: string): Promise<RtcResult> {
  const out = await ssh.exec(
    host,
    `[ -f ${RTC_INIT}.orig ] || cp ${RTC_INIT} ${RTC_INIT}.orig; ` +
      `sed -i -e 's#grep -qE "MaixCAM-Pro|^id=maixcam_pro" /boot/board#grep -q "MaixCAM-Pro" /boot/board#' ` +
      `-e 's#grep -q "MaixCAM-Pro" /boot/board#grep -qE "MaixCAM-Pro|KidBright-uAi-Plus" /boot/board#' ${RTC_INIT}; ` +
      `sync; grep -q KidBright-uAi-Plus ${RTC_INIT} && echo RTCBOOT_DONE`,
  );
  return out.includes('RTCBOOT_DONE')
    ? { ok: true, message: 'ok' }
    : { ok: false, message: out.trim().split('\n').slice(-1)[0] || 'S05rtc not changed' };
}
