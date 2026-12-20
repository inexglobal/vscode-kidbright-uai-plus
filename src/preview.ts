import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { MaixDevice } from './device';
import { ImageFormat } from './protocol';
import { tr } from './i18n';

/** Webview panel that shows the live image stream from the device. */
export class PreviewPanel {
  private static current: PreviewPanel | undefined;
  private panel: vscode.WebviewPanel;
  private disposables: vscode.Disposable[] = [];
  private pending: { data: Buffer; type: string } | null = null;
  private busy = false;
  private frames = 0;
  private lastFrame: { data: Buffer; type: string } | null = null;
  private static lastSaveDir: string | undefined;

  static show(device: MaixDevice, preserveFocus = true) {
    if (PreviewPanel.current) {
      PreviewPanel.current.panel.reveal(vscode.ViewColumn.Beside, preserveFocus);
      return;
    }
    PreviewPanel.current = new PreviewPanel(device, preserveFocus);
  }

  private constructor(private device: MaixDevice, preserveFocus: boolean) {
    this.panel = vscode.window.createWebviewPanel(
      'kidbrightPreview',
      'Kidbright uAI Plus Preview',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus },
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.panel.webview.html = this.html();
    const onImage = (data: Buffer, type: 'jpeg' | 'png') => this.push(data, type);
    const onState = () => this.post({ kind: 'state', state: device.state, name: device.name, ip: device.ip });
    device.on('image', onImage);
    device.on('state', onState);
    this.disposables.push({ dispose: () => { device.off('image', onImage); device.off('state', onState); } });

    this.panel.webview.onDidReceiveMessage(
      (m) => {
        if (m.kind === 'ready') {
          onState();
          this.post({ kind: 'settings', format: ImageFormat[device.imageFormat].toLowerCase(), quality: device.imageQuality });
        } else if (m.kind === 'ack') {
          this.busy = false;
          this.flush();
        } else if (m.kind === 'format') {
          const fmt = m.value === 'png' ? ImageFormat.Png : m.value === 'off' ? ImageFormat.Off : ImageFormat.Jpeg;
          device.setImageFormat(fmt);
          if (fmt === ImageFormat.Jpeg) device.setImageQuality(device.imageQuality);
        } else if (m.kind === 'quality') {
          device.setImageQuality(Number(m.value));
        } else if (m.kind === 'stop') {
          vscode.commands.executeCommand('kidbright.stop');
        } else if (m.kind === 'save') {
          this.saveSnapshot();
        } else if (m.kind === 'runProject') {
          vscode.commands.executeCommand('kidbright.runProject');
        } else if (m.kind === 'run') {
          vscode.commands.executeCommand('kidbright.runFile');
        }
      },
      null,
      this.disposables,
    );
    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  private post(msg: unknown) {
    this.panel.webview.postMessage(msg);
  }

  /** Keep only the latest frame; send next one when the webview has drawn the previous. */
  private push(data: Buffer, type: string) {
    this.pending = { data, type };
    this.lastFrame = this.pending;
    this.flush();
  }

  private flush() {
    if (this.busy || !this.pending) return;
    const f = this.pending;
    this.pending = null;
    this.busy = true;
    this.frames++;
    this.post({ kind: 'frame', type: f.type, b64: f.data.toString('base64') });
    // Safety: never stall if an ack is lost.
    const n = this.frames;
    setTimeout(() => {
      if (this.busy && this.frames === n) {
        this.busy = false;
        this.flush();
      }
    }, 1000);
  }

  /** Save the latest frame exactly as received from the board (JPEG or PNG). */
  private async saveSnapshot() {
    const f = this.lastFrame;
    if (!f) {
      vscode.window.showWarningMessage(tr('No image from the board yet. Run a program that shows images first', 'ยังไม่มีภาพจากบอร์ด รันโปรแกรมที่แสดงภาพก่อน'));
      return;
    }
    const ext = f.type === 'png' ? 'png' : 'jpg';
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const name = `kidbright-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
    const dir = PreviewPanel.lastSaveDir ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
    const uri = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(dir, name)),
      filters: ext === 'png' ? { 'PNG image': ['png'] } : { 'JPEG image': ['jpg', 'jpeg'] },
      title: tr('Save image from board', 'บันทึกภาพจากบอร์ด'),
    });
    if (!uri) return;
    fs.writeFileSync(uri.fsPath, f.data);
    PreviewPanel.lastSaveDir = path.dirname(uri.fsPath);
    const open = await vscode.window.showInformationMessage(tr(`Image saved: ${path.basename(uri.fsPath)}`, `บันทึกภาพแล้ว: ${path.basename(uri.fsPath)}`), tr('Open', 'เปิดดู'));
    if (open) vscode.commands.executeCommand('vscode.open', uri);
  }

  dispose() {
    PreviewPanel.current = undefined;
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
  }

  private html(): string {
    const nonce = Math.random().toString(36).slice(2);
    return /* html */ `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<style>
  body{margin:0;padding:0;font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);display:flex;flex-direction:column;height:100vh}
  header{display:flex;gap:8px;align-items:center;padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border);flex-wrap:wrap;font-size:12px}
  header .grow{flex:1}
  select,input,button{font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,transparent);border-radius:2px;padding:2px 6px}
  button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:none;cursor:pointer}
  button:hover{background:var(--vscode-button-hoverBackground)}
  main{flex:1;display:flex;align-items:center;justify-content:center;overflow:hidden;position:relative}
  canvas{max-width:100%;max-height:100%;image-rendering:auto;object-fit:contain}
  #empty{position:absolute;opacity:.6;text-align:center;padding:16px}
  .dot{width:8px;height:8px;border-radius:50%;background:#888;display:inline-block}
  .dot.connected{background:#3fb950}.dot.running{background:#d29922}
  #res{opacity:.7}
</style></head>
<body>
<header>
  <span class="dot" id="dot"></span><span id="title">Not connected</span>
  <span class="grow"></span>
  <span id="res"></span><span id="fps"></span>
  <label>Format <select id="fmt"><option value="jpeg">JPEG</option><option value="png">PNG</option><option value="off">Off</option></select></label>
  <label>Q <input id="q" type="number" min="1" max="100" style="width:48px"></label>
  <button id="save" title="${tr('Save the current image to a file', 'บันทึกภาพปัจจุบันเป็นไฟล์')}">📷 Save</button>
  <button id="run" title="${tr('Run the open file (F5)', 'รันไฟล์ที่เปิดอยู่ (F5)')}">▶ Run</button><button id="runp" title="${tr('Run the whole project with main.py (F6)', 'รันทั้งโปรเจกต์ที่มี main.py (F6)')}">▶ Project</button><button id="stop">■ Stop</button>
</header>
<main><canvas id="c"></canvas><div id="empty">No image yet.<br>Run a program that uses <code>maix.display</code> to see frames here.</div></main>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const c = document.getElementById('c'), ctx = c.getContext('2d');
  const empty = document.getElementById('empty');
  let count = 0, last = performance.now();
  setInterval(() => { const now = performance.now(); document.getElementById('fps').textContent = count ? (count*1000/(now-last)).toFixed(1)+' fps' : ''; count = 0; last = now; }, 1000);
  function b64ToBytes(b64){ const s = atob(b64); const a = new Uint8Array(s.length); for (let i=0;i<s.length;i++) a[i]=s.charCodeAt(i); return a; }
  window.addEventListener('message', async (ev) => {
    const m = ev.data;
    if (m.kind === 'frame') {
      try {
        const blob = new Blob([b64ToBytes(m.b64)], { type: 'image/' + m.type });
        const bmp = await createImageBitmap(blob);
        if (c.width !== bmp.width || c.height !== bmp.height) { c.width = bmp.width; c.height = bmp.height; document.getElementById('res').textContent = bmp.width + '×' + bmp.height; }
        ctx.drawImage(bmp, 0, 0); bmp.close();
        empty.style.display = 'none'; count++;
      } catch (e) { /* skip bad frame */ }
      vscode.postMessage({ kind: 'ack' });
    } else if (m.kind === 'state') {
      document.getElementById('dot').className = 'dot ' + m.state;
      document.getElementById('title').textContent = m.state === 'disconnected' ? 'Not connected' : (m.name + ' (' + m.ip + ') · ' + m.state);
    } else if (m.kind === 'settings') {
      document.getElementById('fmt').value = m.format; document.getElementById('q').value = m.quality;
    }
  });
  document.getElementById('fmt').onchange = (e) => vscode.postMessage({ kind: 'format', value: e.target.value });
  document.getElementById('q').onchange = (e) => vscode.postMessage({ kind: 'quality', value: e.target.value });
  document.getElementById('save').onclick = () => vscode.postMessage({ kind: 'save' });
  document.getElementById('runp').onclick = () => vscode.postMessage({ kind: 'runProject' });
  document.getElementById('run').onclick = () => vscode.postMessage({ kind: 'run' });
  document.getElementById('stop').onclick = () => vscode.postMessage({ kind: 'stop' });
  vscode.postMessage({ kind: 'ready' });
</script>
</body></html>`;
  }
}
