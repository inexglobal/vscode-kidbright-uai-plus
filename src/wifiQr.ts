import * as vscode from 'vscode';
import * as cp from 'child_process';
import QRCode from 'qrcode';
import { WifiNetwork, WifiSecurity } from './wifiScan';
import { tr } from './i18n';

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
const secLabel = (s: WifiSecurity) => ({ WPA: 'WPA/WPA2', WEP: 'WEP', nopass: tr('No password', 'ไม่มีรหัสผ่าน') })[s];

interface NetItem extends vscode.QuickPickItem {
  net?: WifiNetwork;
  manual?: boolean;
}

/** Show the Wi-Fi networks found by the scanner and let the user pick one (or type a name). */
async function pickNetwork(scan: WifiScanner, pcSsid?: string): Promise<{ ssid: string; security?: WifiSecurity } | undefined> {
  const qp = vscode.window.createQuickPick<NetItem>();
  qp.title = tr('Choose Wi-Fi for the board', 'เลือก Wi-Fi ให้บอร์ด');
  qp.placeholder = tr('Searching for Wi-Fi...', 'กำลังค้นหา Wi-Fi...');
  qp.ignoreFocusOut = true;
  qp.matchOnDescription = true;
  const refresh: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('refresh'), tooltip: tr('Search again', 'ค้นหาใหม่') };
  qp.buttons = [refresh];
  const manual: NetItem = { label: tr('$(edit) Type the Wi-Fi name', '$(edit) พิมพ์ชื่อ Wi-Fi เอง'), description: tr('For hidden Wi-Fi, or one not in the list', 'สำหรับ Wi-Fi ที่ซ่อนชื่อ หรือไม่อยู่ในรายการ'), manual: true, alwaysShow: true };

  const load = async () => {
    qp.busy = true;
    qp.items = [manual];
    try {
      const { list, source } = await scan();
      const items: NetItem[] = list.map((n) => ({
        label: `${n.security === 'nopass' ? '$(unlock)' : '$(lock)'} ${n.ssid}`,
        description: [
          `${bars(n.signal)} ${n.signal}%`,
          secLabel(n.security),
          n.freq === -1 ? '2.4/5 GHz' : n.freq ? (n.freq >= 4900 ? '5 GHz' : '2.4 GHz') : '',
          n.ssid === pcSsid ? tr('used by PC', 'PC ใช้อยู่') : '',
        ].filter(Boolean).join(' · '),
        net: n,
      }));
      qp.items = [...items, manual];
      const cur = items.find((i) => i.net?.ssid === pcSsid);
      if (cur) qp.activeItems = [cur];
      qp.placeholder = list.length ? tr(`Found ${list.length} networks (scanned by ${source}). Choose the Wi-Fi for the board`, `พบ ${list.length} เครือข่าย (ค้นหาจาก${source}) เลือก Wi-Fi ที่จะให้บอร์ดเชื่อมต่อ`) : tr(`No Wi-Fi found by ${source}. Press ⟳ to search again, or type the name`, `ไม่พบ Wi-Fi จาก${source} กด ⟳ เพื่อค้นหาใหม่ หรือพิมพ์ชื่อเอง`);
    } catch (e) {
      qp.placeholder = tr(`Wi-Fi search failed (${e instanceof Error ? e.message : e}). You can type the name`, `ค้นหา Wi-Fi ไม่สำเร็จ (${e instanceof Error ? e.message : e}) พิมพ์ชื่อเองได้`);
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
    prompt: tr('Wi-Fi name (SSID) for the board', 'ชื่อ Wi-Fi (SSID) ที่จะให้บอร์ดเชื่อมต่อ'),
    value: pcSsid ?? '',
    ignoreFocusOut: true,
    validateInput: (v) => (v ? undefined : tr('Enter the Wi-Fi name', 'ใส่ชื่อ Wi-Fi')),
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
      prompt: tr('Wi-Fi name (SSID) for the board', 'ชื่อ Wi-Fi (SSID) ที่จะให้บอร์ดเชื่อมต่อ'),
      value: pcSsid ?? '',
      ignoreFocusOut: true,
      validateInput: (v) => (v ? undefined : tr('Enter the Wi-Fi name', 'ใส่ชื่อ Wi-Fi')),
    });
    if (!ssid) return;
  }
  if (!security) {
    const sec = await vscode.window.showQuickPick(
      [
        { label: 'WPA/WPA2/WPA3', v: 'WPA' as const, description: tr('common (recommended)', 'ทั่วไป (แนะนำ)') },
        { label: tr('No password', 'ไม่มีรหัสผ่าน'), v: 'nopass' as const },
        { label: 'WEP', v: 'WEP' as const, description: tr('old', 'รุ่นเก่า') },
      ],
      { placeHolder: tr('Wi-Fi security type', 'ชนิดความปลอดภัยของ Wi-Fi'), ignoreFocusOut: true },
    );
    if (!sec) return;
    security = sec.v;
  }
  let password = '';
  if (security !== 'nopass') {
    const p = await vscode.window.showInputBox({ prompt: tr(`Wi-Fi password for "${ssid}"`, `รหัสผ่าน Wi-Fi "${ssid}"`), password: true, ignoreFocusOut: true });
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
 <li>${tr('On the board, open the <b>Settings</b> app and choose <b>WiFi</b>', 'บนบอร์ดเปิดแอป <b>Settings</b> แล้วเลือก <b>WiFi</b>')}</li>
 <li>${tr('Choose scan QR code and point the board camera at this screen', 'เลือกสแกน QR Code แล้วหันกล้องของบอร์ดมาที่จอนี้')}</li>
 <li>${tr('Once connected, the board shows up in the VS Code Devices bar within a few seconds', 'เมื่อเชื่อมต่อแล้ว บอร์ดจะขึ้นในแถบ Devices ของ VS Code ภายในไม่กี่วินาที')}</li>
</ol>
<div class="muted">${tr('This QR contains the Wi-Fi password. Close this page when done', 'QR นี้มีรหัสผ่าน Wi-Fi อยู่ข้างใน ปิดหน้านี้เมื่อใช้เสร็จ')}</div>
</body></html>`;
  panel.reveal(vscode.ViewColumn.Active);
}
