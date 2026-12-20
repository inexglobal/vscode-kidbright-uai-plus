import * as vscode from 'vscode';
import * as cp from 'child_process';
import QRCode from 'qrcode';
import { WifiNetwork, WifiSecurity } from './wifiScan';

/** Escape per the WIFI: QR convention (same format phones use to share Wi-Fi). */
const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

export function wifiPayload(ssid: string, password: string, security: 'WPA' | 'WEP' | 'nopass', hidden = false) {
  let p = `WIFI:T:${security};S:${esc(ssid)};`;
  if (security !== 'nopass') p += `P:${esc(password)};`;
  if (hidden) p += 'H:true;';
  return p + ';';
}

/** Current Wi-Fi name on Windows (netsh), so the user doesn't have to type it. */
function currentSsid(): Promise<string | undefined> {
  if (process.platform !== 'win32') return Promise.resolve(undefined);
  return new Promise((resolve) =>
    cp.exec('netsh wlan show interfaces', { timeout: 3000, windowsHide: true }, (err, out) => {
      if (err) return resolve(undefined);
      const m = /^\s*SSID\s*:\s*(.+)$/m.exec(out);
      resolve(m?.[1]?.trim());
    }),
  );
}

let panel: vscode.WebviewPanel | undefined;

export interface WifiCreds {
  ssid: string;
  password: string;
  security: WifiSecurity;
}

export type WifiScanner = () => Promise<{ list: WifiNetwork[]; source: string }>;

const bars = (p: number) => (p >= 75 ? '▂▄▆█' : p >= 50 ? '▂▄▆_' : p >= 25 ? '▂▄__' : '▂___');
const secLabel: Record<WifiSecurity, string> = { WPA: 'WPA/WPA2', WEP: 'WEP', nopass: 'ไม่มีรหัสผ่าน' };

interface NetItem extends vscode.QuickPickItem {
  net?: WifiNetwork;
  manual?: boolean;
}

/** Show the Wi-Fi networks found by the scanner and let the user pick one (or type a name). */
async function pickNetwork(scan: WifiScanner, pcSsid?: string): Promise<{ ssid: string; security?: WifiSecurity } | undefined> {
  const qp = vscode.window.createQuickPick<NetItem>();
  qp.title = 'เลือก Wi-Fi ให้บอร์ด';
  qp.placeholder = 'กำลังค้นหา Wi-Fi...';
  qp.ignoreFocusOut = true;
  qp.matchOnDescription = true;
  const refresh: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('refresh'), tooltip: 'ค้นหาใหม่' };
  qp.buttons = [refresh];
  const manual: NetItem = { label: '$(edit) พิมพ์ชื่อ Wi-Fi เอง', description: 'สำหรับ Wi-Fi ที่ซ่อนชื่อ หรือไม่อยู่ในรายการ', manual: true, alwaysShow: true };

  const load = async () => {
    qp.busy = true;
    qp.items = [manual];
    try {
      const { list, source } = await scan();
      const items: NetItem[] = list.map((n) => ({
        label: `${n.security === 'nopass' ? '$(unlock)' : '$(lock)'} ${n.ssid}`,
        description: [
          `${bars(n.signal)} ${n.signal}%`,
          secLabel[n.security],
          n.freq === -1 ? '2.4/5 GHz' : n.freq ? (n.freq >= 4900 ? '5 GHz' : '2.4 GHz') : '',
          n.ssid === pcSsid ? 'PC ใช้อยู่' : '',
        ].filter(Boolean).join(' · '),
        net: n,
      }));
      qp.items = [...items, manual];
      const cur = items.find((i) => i.net?.ssid === pcSsid);
      if (cur) qp.activeItems = [cur];
      qp.placeholder = list.length ? `พบ ${list.length} เครือข่าย (ค้นหาจาก${source}) เลือก Wi-Fi ที่จะให้บอร์ดเชื่อมต่อ` : `ไม่พบ Wi-Fi จาก${source} กด ⟳ เพื่อค้นหาใหม่ หรือพิมพ์ชื่อเอง`;
    } catch (e) {
      qp.placeholder = `ค้นหา Wi-Fi ไม่สำเร็จ (${e instanceof Error ? e.message : e}) พิมพ์ชื่อเองได้`;
    } finally {
      qp.busy = false;
    }
  };

  const picked = await new Promise<NetItem | undefined>((resolve) => {
    qp.onDidTriggerButton((b) => b === refresh && load());
    qp.onDidAccept(() => {
      resolve(qp.selectedItems[0]);
      qp.hide();
    });
    qp.onDidHide(() => {
      resolve(undefined);
      qp.dispose();
    });
    qp.show();
    load();
  });
  if (!picked) return;
  if (picked.net) return { ssid: picked.net.ssid, security: picked.net.security };
  const typed = await vscode.window.showInputBox({
    prompt: 'ชื่อ Wi-Fi (SSID) ที่จะให้บอร์ดเชื่อมต่อ',
    value: pcSsid ?? '',
    ignoreFocusOut: true,
    validateInput: (v) => (v ? undefined : 'ใส่ชื่อ Wi-Fi'),
  });
  return typed ? { ssid: typed } : undefined;
}

export async function askWifi(scan?: WifiScanner): Promise<WifiCreds | undefined> {
  const pcSsid = await currentSsid();
  let ssid: string | undefined;
  let security: WifiSecurity | undefined;
  if (scan) {
    const r = await pickNetwork(scan, pcSsid);
    if (!r) return;
    ({ ssid, security } = r);
  } else {
    ssid = await vscode.window.showInputBox({
      prompt: 'ชื่อ Wi-Fi (SSID) ที่จะให้บอร์ดเชื่อมต่อ',
      value: pcSsid ?? '',
      ignoreFocusOut: true,
      validateInput: (v) => (v ? undefined : 'ใส่ชื่อ Wi-Fi'),
    });
    if (!ssid) return;
  }
  if (!security) {
    const sec = await vscode.window.showQuickPick(
      [
        { label: 'WPA/WPA2/WPA3', v: 'WPA' as const, description: 'ทั่วไป (แนะนำ)' },
        { label: 'ไม่มีรหัสผ่าน', v: 'nopass' as const },
        { label: 'WEP', v: 'WEP' as const, description: 'รุ่นเก่า' },
      ],
      { placeHolder: 'ชนิดความปลอดภัยของ Wi-Fi', ignoreFocusOut: true },
    );
    if (!sec) return;
    security = sec.v;
  }
  let password = '';
  if (security !== 'nopass') {
    const p = await vscode.window.showInputBox({ prompt: `รหัสผ่าน Wi-Fi "${ssid}"`, password: true, ignoreFocusOut: true });
    if (p === undefined) return;
    password = p;
  }
  return { ssid, password, security };
}

export async function showWifiQr(creds?: WifiCreds, scan?: WifiScanner) {
  creds ??= await askWifi(scan);
  if (!creds) return;
  const { ssid, password, security } = creds;
  const payload = wifiPayload(ssid, password, security);
  const svg = await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, width: 360, color: { dark: '#000000', light: '#ffffff' } });

  if (!panel) {
    panel = vscode.window.createWebviewPanel('kidbrightWifiQr', 'Wi-Fi QR Code', vscode.ViewColumn.Active, { enableScripts: false });
    panel.onDidDispose(() => (panel = undefined));
  }
  const html = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  panel.webview.html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">
<style>
 body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);display:flex;flex-direction:column;align-items:center;padding:24px;gap:12px}
 .qr{background:#fff;padding:12px;border-radius:8px;width:min(70vh,80vw);max-width:420px}
 .qr svg{width:100%;height:auto;display:block}
 h2{margin:0} ol{max-width:460px;line-height:1.6} .muted{opacity:.7;font-size:12px}
</style></head><body>
<h2>Wi-Fi: ${html(ssid)}</h2>
<div class="qr">${svg}</div>
<ol>
 <li>บนบอร์ดเปิดแอป <b>Settings</b> แล้วเลือก <b>WiFi</b></li>
 <li>เลือกสแกน QR Code แล้วหันกล้องของบอร์ดมาที่จอนี้</li>
 <li>เมื่อเชื่อมต่อแล้ว บอร์ดจะขึ้นในแถบ Devices ของ VS Code ภายในไม่กี่วินาที</li>
</ol>
<div class="muted">QR นี้มีรหัสผ่าน Wi-Fi อยู่ข้างใน ปิดหน้านี้เมื่อใช้เสร็จ</div>
</body></html>`;
  panel.reveal(vscode.ViewColumn.Active);
}
