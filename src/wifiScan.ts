import * as cp from 'child_process';
import { SshManager } from './ssh';

export type WifiSecurity = 'WPA' | 'WEP' | 'nopass';

export interface WifiNetwork {
  ssid: string;
  /** Signal 0-100 (percent). */
  signal: number;
  security: WifiSecurity;
  /** MHz when known; -1 = seen on both 2.4 and 5 GHz. */
  freq?: number;
}

export function securityFrom(text: string): WifiSecurity {
  const t = text.toUpperCase();
  if (/WPA|RSN|PSK|SAE|EAP|802\.1X/.test(t)) return 'WPA';
  if (/WEP/.test(t)) return 'WEP';
  return 'nopass';
}

/** dBm -> percent (-100 dBm = 0 %, -50 dBm = 100 %). */
const dbmToPercent = (dbm: number) => Math.max(0, Math.min(100, 2 * (dbm + 100)));

/** Keep the strongest entry for each SSID, drop hidden (empty) names, strongest first. */
export function dedupe(list: WifiNetwork[]): WifiNetwork[] {
  const best = new Map<string, WifiNetwork>();
  for (const n of list) {
    if (!n.ssid) continue;
    const cur = best.get(n.ssid);
    if (!cur || n.signal > cur.signal) best.set(n.ssid, n);
  }
  return [...best.values()].sort((a, b) => b.signal - a.signal);
}

/** Parse `wpa_cli scan_results` (bssid / frequency / signal level / flags / ssid). */
export function parseWpaCli(out: string): WifiNetwork[] {
  const res: WifiNetwork[] = [];
  for (const line of out.split('\n')) {
    const f = line.split('\t');
    if (f.length < 5 || !/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(f[0])) continue;
    res.push({ ssid: f.slice(4).join('\t').trim(), freq: Number(f[1]) || undefined, signal: dbmToPercent(Number(f[2])), security: securityFrom(f[3]) });
  }
  return res;
}

/** Ask the board to scan for Wi-Fi networks (maix Wifi scan, falls back to wpa_cli). */
export async function scanOnBoard(ssh: SshManager, host: string): Promise<WifiNetwork[]> {
  const code = [
    'import json, time',
    'from maix import network',
    'w = network.wifi.Wifi()',
    'w.start_scan()',
    'time.sleep(4)',
    'r = w.get_scan_result()',
    'w.stop_scan()',
    'print("WIFI_SCAN " + json.dumps([[a.ssid_str(), a.rssi, a.security, a.frequency] for a in r]))',
  ].join('\n');
  const out = await ssh.exec(
    host,
    `python3 -c '${code}' 2>&1 || true; echo '---WPA---'; (wpa_cli -i wlan0 scan >/dev/null 2>&1 && sleep 3 && wpa_cli -i wlan0 scan_results) 2>/dev/null || true`,
  );
  const [maixPart, wpaPart = ''] = out.split('---WPA---');
  const m = /WIFI_SCAN (\[.*\])/.exec(maixPart);
  let list: WifiNetwork[] = [];
  if (m) {
    try {
      const arr = JSON.parse(m[1]) as [string, number, string, number][];
      list = arr.map(([ssid, rssi, sec, freq]) => ({
        ssid: (ssid ?? '').trim(),
        signal: rssi <= 0 ? dbmToPercent(rssi) : Math.min(100, rssi),
        security: securityFrom(String(sec ?? '')),
        freq: freq || undefined,
      }));
    } catch {
      /* fall through to wpa_cli */
    }
  }
  if (!list.length) list = parseWpaCli(wpaPart);
  return dedupe(list);
}

/** Parse `netsh wlan show networks mode=bssid` (works with localized labels: matches on values). */
export function parseNetsh(out: string): WifiNetwork[] {
  const res: WifiNetwork[] = [];
  let cur: WifiNetwork | undefined;
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.trim();
    const s = /^SSID\s+\d+\s*:\s*(.*)$/.exec(line);
    if (s) {
      cur = { ssid: s[1].trim(), signal: 0, security: 'nopass' };
      res.push(cur);
      continue;
    }
    if (!cur) continue;
    const val = line.includes(':') ? line.slice(line.indexOf(':') + 1).trim() : '';
    const pct = /^(\d{1,3})\s*%$/.exec(val);
    if (pct) cur.signal = Math.max(cur.signal, Number(pct[1]));
    else if (/WPA|WEP|802\.1X/i.test(val) && cur.security === 'nopass') cur.security = securityFrom(val);
    else if (/^(5|2\.4)(\.\d+)?\s*GHz$/i.test(val)) {
      const f = val.startsWith('5') ? 5000 : 2400;
      cur.freq = cur.freq === undefined || cur.freq === f ? f : -1;
    }
  }
  return dedupe(res);
}

/** Networks the PC can see (Windows only). */
export function scanOnPc(): Promise<WifiNetwork[]> {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) =>
    cp.exec('chcp 65001 >nul & netsh wlan show networks mode=bssid', { timeout: 8000, windowsHide: true, encoding: 'utf8' }, (err, out) =>
      resolve(err ? [] : parseNetsh(out)),
    ),
  );
}
