import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import AdmZip from 'adm-zip';
import { MaixDevice } from './device';
import { Discovery } from './discovery';
import { DeviceItem, DeviceTreeProvider, setBoardIcon } from './deviceTree';
import { PreviewPanel } from './preview';
import { buildAppPackage } from './appPackage';
import { SshManager, sshErrorMessage } from './ssh';
import { BoardFileSystem, SCHEME, boardUri } from './boardFs';
import { BoardFilesProvider, registerFileManager } from './fileExplorer';
import { openBoardTerminal } from './boardTerminal';
import { showWifiQr, askWifi, WifiScanner } from './wifiQr';
import { scanOnBoard, scanOnPc } from './wifiScan';
import { boardRuntimeVersion, latestRelease, download, installWheel, ReleaseWheel } from './runtime';
import { WifiMonitor, connectBoardWifi, readWifi } from './wifiStatus';
import { syncBoardTime, writeRtc, readRtcToSystem } from './timeSync';
import { ExampleItem, ExamplesProvider, addExamplesFolder, copyExample, firstComment, openExample } from './examples';
import { ImageFormat } from './protocol';

const MAX_PROJECT_MB = 30;

let device: MaixDevice;
let discovery: Discovery;
let output: vscode.OutputChannel;
let status: vscode.StatusBarItem;
let projectStatus: vscode.StatusBarItem;
let lastPythonDoc: vscode.TextDocument | undefined;
const ssh = new SshManager();

function cfg() {
  return vscode.workspace.getConfiguration('kidbright');
}

function imageFormatFromConfig(): ImageFormat {
  const v = cfg().get<string>('imageFormat', 'jpeg');
  return v === 'png' ? ImageFormat.Png : v === 'off' ? ImageFormat.Off : ImageFormat.Jpeg;
}

function updateStatus() {
  const s = device.state;
  vscode.commands.executeCommand('setContext', 'kidbright.connected', device.isConnected);
  vscode.commands.executeCommand('setContext', 'kidbright.running', s === 'running');
  if (device.isConnected && s !== 'running') projectStatus.show();
  else projectStatus.hide();
  if (s === 'disconnected') {
    status.text = '$(vm) uAI Plus: not connected';
    status.tooltip = 'Click to connect to a Kidbright uAI Plus';
    status.command = 'kidbright.connectByIp';
  } else if (s === 'connecting') {
    status.text = `$(sync~spin) uAI Plus: ${device.name}`;
    status.command = undefined;
  } else if (s === 'running') {
    status.text = `$(debug-stop) uAI Plus: ${device.name} (running)`;
    status.tooltip = 'Click to stop the program';
    status.command = 'kidbright.stop';
  } else {
    status.text = `$(vm-running) uAI Plus: ${device.name}`;
    status.tooltip = `${device.ip}\nClick to run the current file`;
    status.command = 'kidbright.runFile';
  }
}

async function connectTo(ip: string, name?: string) {
  output.show(true);
  device.imageFormat = imageFormatFromConfig();
  device.imageQuality = cfg().get<number>('imageQuality', 80);
  try {
    await device.connect(ip, name ?? ip);
    await context?.globalState.update('kidbright.lastIp', ip);
  } catch (e) {
    vscode.window.showErrorMessage(`Kidbright uAI Plus: เชื่อมต่อ ${ip} ไม่สำเร็จ (${(e as Error).message})`);
  }
}

async function pickDevice(): Promise<{ ip: string; name: string } | undefined> {
  const found = discovery.list();
  const items: (vscode.QuickPickItem & { ip?: string })[] = found.map((d) => ({ label: d.name, description: d.ip, ip: d.ip }));
  items.push({ label: '$(edit) ใส่ IP เอง...', alwaysShow: true });
  const pick = await vscode.window.showQuickPick(items, { placeHolder: found.length ? 'เลือกอุปกรณ์' : 'ยังไม่พบอุปกรณ์ในวงแลน ใส่ IP เองได้' });
  if (!pick) return;
  if (pick.ip) return { ip: pick.ip, name: pick.label };
  const ip = await askIp();
  return ip ? { ip, name: ip } : undefined;
}

async function askIp(): Promise<string | undefined> {
  const last = context?.globalState.get<string>('kidbright.lastIp') ?? '';
  const ip = await vscode.window.showInputBox({
    prompt: 'IP ของ Kidbright uAI Plus (ดูได้ที่ Settings > Device Info บนตัวกล้อง)',
    value: last,
    placeHolder: '192.168.x.x',
    validateInput: (v) => (/^[\w.-]+$/.test(v.trim()) ? undefined : 'IP ไม่ถูกต้อง'),
  });
  if (ip) await context?.globalState.update('kidbright.lastIp', ip.trim());
  return ip?.trim();
}

async function ensureConnected(): Promise<boolean> {
  if (device.isConnected) return true;
  const d = await pickDevice();
  if (!d) return false;
  await connectTo(d.ip, d.name);
  return device.isConnected;
}

function currentPythonDoc(uri?: vscode.Uri): vscode.TextDocument | undefined {
  if (uri) return vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  const ed = vscode.window.activeTextEditor;
  if (ed && ed.document.languageId === 'python') return ed.document;
  return lastPythonDoc && !lastPythonDoc.isClosed ? lastPythonDoc : undefined;
}

function beforeRun() {
  output.show(true);
  if (cfg().get<boolean>('autoShowPreview', true) && device.imageFormat !== ImageFormat.Off) {
    PreviewPanel.show(device, true);
  }
}

async function runFile(uri?: vscode.Uri) {
  let doc = currentPythonDoc(uri);
  if (!doc && uri) doc = await vscode.workspace.openTextDocument(uri);
  if (!doc) {
    vscode.window.showWarningMessage('Kidbright uAI Plus: เปิดไฟล์ Python ก่อนแล้วค่อยกด Run');
    return;
  }
  if (!(await ensureConnected())) return;
  if (device.state === 'running') {
    device.stop();
    await new Promise((r) => setTimeout(r, 500));
  }
  if (cfg().get<boolean>('saveBeforeRun', true) && doc.isDirty && !doc.isUntitled) await doc.save();
  beforeRun();
  output.append(`\n> Run ${path.basename(doc.fileName)}\n`);
  device.runCode(doc.getText());
}

async function runText(code: string, label: string) {
  if (!(await ensureConnected())) return;
  if (device.state === 'running') {
    device.stop();
    await new Promise((r) => setTimeout(r, 500));
  }
  beforeRun();
  output.append(`\n> Run ${label}\n`);
  device.runCode(code);
}

async function runExample(item: ExampleItem) {
  if (item.kind === 'project') return runProject(vscode.Uri.file(item.fsPath));
  await runText(fs.readFileSync(item.fsPath, 'utf8'), `example ${path.basename(item.fsPath)}`);
}

function zipFolder(dir: string, excludes: string[]): Buffer {
  const zip = new AdmZip();
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (!excludes.includes(ent.name)) zip.addLocalFolder(abs, ent.name, (p) => !p.split(/[\\/]/).some((seg) => excludes.includes(seg)));
    } else if (ent.isFile()) {
      zip.addLocalFile(abs, '', ent.name);
    }
  }
  return zip.toBuffer();
}

/** Nearest folder containing main.py, walking up from `start` (stops at a workspace root). */
function findProjectRoot(start: string): string | undefined {
  const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const roots = (vscode.workspace.workspaceFolders ?? []).map((f) => norm(f.uri.fsPath));
  let dir = start;
  while (true) {
    if (fs.existsSync(path.join(dir, 'main.py'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir || roots.includes(norm(dir))) return undefined;
    dir = parent;
  }
}

async function pickProjectFolder(uri?: vscode.Uri): Promise<string | undefined> {
  if (uri) {
    // From the explorer a folder is passed; from the editor title bar the open file is passed.
    const isDir = fs.existsSync(uri.fsPath) && fs.statSync(uri.fsPath).isDirectory();
    if (isDir) return uri.fsPath;
    return findProjectRoot(path.dirname(uri.fsPath)) ?? path.dirname(uri.fsPath);
  }
  // Prefer the nearest main.py above the active Python file, else a workspace folder.
  const active = currentPythonDoc();
  if (active && !active.isUntitled) {
    const found = findProjectRoot(path.dirname(active.fileName));
    if (found) return found;
  }
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 1) return folders[0].uri.fsPath;
  if (folders.length > 1) {
    const f = await vscode.window.showWorkspaceFolderPick({ placeHolder: 'เลือกโปรเจกต์ที่จะรัน' });
    return f?.uri.fsPath;
  }
  return undefined;
}

async function runProject(uri?: vscode.Uri) {
  const dir = await pickProjectFolder(uri);
  if (!dir) {
    vscode.window.showWarningMessage('Kidbright uAI Plus: เปิดโฟลเดอร์โปรเจกต์ก่อน');
    return;
  }
  if (!fs.existsSync(path.join(dir, 'main.py'))) {
    vscode.window.showErrorMessage(`Kidbright uAI Plus: ไม่พบ main.py ใน ${dir} (ต้องมี main.py ที่ root ของโปรเจกต์)`);
    return;
  }
  if (!(await ensureConnected())) return;
  await vscode.workspace.saveAll(false);
  const zip = zipFolder(dir, cfg().get<string[]>('projectExcludes', []));
  const mb = zip.length / 1024 / 1024;
  if (mb > MAX_PROJECT_MB) {
    vscode.window.showErrorMessage(`Kidbright uAI Plus: โปรเจกต์ใหญ่เกินไป (${mb.toFixed(1)} MB > ${MAX_PROJECT_MB} MB) ลบไฟล์ที่ไม่เกี่ยวข้องก่อน`);
    return;
  }
  if (mb > 5) {
    const ok = await vscode.window.showWarningMessage(`โปรเจกต์มีขนาด ${mb.toFixed(1)} MB อาจส่งช้า รันต่อไหม?`, 'Run', 'Cancel');
    if (ok !== 'Run') return;
  }
  if (device.state === 'running') {
    device.stop();
    await new Promise((r) => setTimeout(r, 500));
  }
  beforeRun();
  output.append(`\n> Run project ${dir} (${(zip.length / 1024).toFixed(0)} KB)\n`);
  device.runProjectZip(zip);
}

async function installApp() {
  if (!(await ensureConnected())) return;
  const pick = await vscode.window.showOpenDialog({ filters: { 'Kidbright uAI Plus app': ['zip'] }, canSelectMany: false, title: 'เลือกไฟล์แอป (.zip)' });
  if (!pick?.[0]) return;
  await installZip(fs.readFileSync(pick[0].fsPath), path.basename(pick[0].fsPath));
}

async function installAsApp(uri?: vscode.Uri) {
  const dir = await pickProjectFolder(uri);
  if (!dir) {
    vscode.window.showWarningMessage('Kidbright uAI Plus: เปิดโฟลเดอร์โปรเจกต์ก่อน');
    return;
  }
  const pkg = await buildAppPackage(dir, cfg().get<string[]>('projectExcludes', []));
  if (!pkg) return;
  output.append(`\n> Packaged ${path.relative(dir, pkg.zipPath)} (${(pkg.zip.length / 1024).toFixed(0)} KB, ${pkg.config.files.length} files)\n`);
  if (!(await ensureConnected())) {
    vscode.window.showInformationMessage(`แพ็กแอปไว้ที่ ${pkg.zipPath} แล้ว เชื่อมต่อบอร์ดแล้วสั่ง Install as App อีกครั้งเพื่อติดตั้ง`);
    return;
  }
  await installZip(pkg.zip, `${pkg.config.name} v${pkg.config.version}`);
}

function installZip(data: Buffer, label: string): Thenable<void> {
  output.append(`> Installing ${label}...\n`);
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Installing ${label}`, cancellable: false }, (progress) =>
    new Promise<void>((resolve) => {
      let last = 0;
      const onP = (p: number, err?: string) => {
        if (err) {
          output.append(`Install failed: ${err}\n`);
          vscode.window.showErrorMessage(`ติดตั้งไม่สำเร็จ: ${err}`);
          finish();
          return;
        }
        progress.report({ increment: p - last, message: `${p}%` });
        last = p;
        if (p >= 100) {
          output.append('Install finished.\n');
          vscode.window.showInformationMessage(`ติดตั้ง ${label} เสร็จแล้ว เปิดได้จากเมนูแอปบนจอบอร์ด`);
          finish();
        }
      };
      const timer = setTimeout(() => {
        vscode.window.showWarningMessage('ไม่ได้รับสถานะการติดตั้งจากบอร์ดภายใน 2 นาที ลองดูที่เมนูแอปบนบอร์ด');
        finish();
      }, 120000);
      function finish() {
        clearTimeout(timer);
        device.off('installProgress', onP);
        resolve();
      }
      device.on('installProgress', onP);
      device.installApp(data);
    }),
  );
}

// ---- Files and folders outside the workspace ----
const RECENT_KEY = 'kidbright.recentExternal';

function recentExternal(): { path: string; folder: boolean }[] {
  return (context?.globalState.get<{ path: string; folder: boolean }[]>(RECENT_KEY) ?? []).filter((r) => fs.existsSync(r.path));
}

async function rememberExternal(p: string, folder: boolean) {
  const list = recentExternal().filter((r) => r.path !== p);
  list.unshift({ path: p, folder });
  await context?.globalState.update(RECENT_KEY, list.slice(0, 10));
}

async function pickPyFile(title: string): Promise<vscode.Uri | undefined> {
  const r = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, filters: { Python: ['py'], 'All files': ['*'] }, title });
  return r?.[0];
}

async function pickFolder(title: string): Promise<vscode.Uri | undefined> {
  const r = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, title });
  return r?.[0];
}

async function openExternalFile(uri?: vscode.Uri) {
  uri ??= await pickPyFile('เปิดไฟล์ Python จากเครื่อง');
  if (!uri) return;
  await rememberExternal(uri.fsPath, false);
  await vscode.window.showTextDocument(uri, { preview: false });
}

async function runExternalFile(uri?: vscode.Uri) {
  uri ??= await pickPyFile('เลือกไฟล์ Python ที่จะรันบนบอร์ด');
  if (!uri) return;
  await rememberExternal(uri.fsPath, false);
  await runFile(uri);
}

async function runExternalFolder(uri?: vscode.Uri) {
  uri ??= await pickFolder('เลือกโฟลเดอร์โปรเจกต์ (ต้องมี main.py) ที่จะรันบนบอร์ด');
  if (!uri) return;
  await rememberExternal(uri.fsPath, true);
  await runProject(uri);
}

async function openExternalFolder(uri?: vscode.Uri) {
  uri ??= await pickFolder('เปิดโฟลเดอร์ใน VS Code');
  if (!uri) return;
  await rememberExternal(uri.fsPath, true);
  await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: false });
}

async function fromPC() {
  type Item = vscode.QuickPickItem & { run?: () => unknown };
  const items: Item[] = [
    { label: '$(go-to-file) เปิดไฟล์ .py...', description: 'เปิดในตัวแก้ไข แล้วกด F5 เพื่อรัน', run: () => openExternalFile() },
    { label: '$(play) รันไฟล์ .py บนบอร์ด...', description: 'รันทันทีโดยไม่ต้องเปิด', run: () => runExternalFile() },
    { label: '$(run-all) รันโฟลเดอร์โปรเจกต์บนบอร์ด...', description: 'ต้องมี main.py', run: () => runExternalFolder() },
    { label: '$(folder-opened) เปิดโฟลเดอร์ใน VS Code...', run: () => openExternalFolder() },
    { label: '$(package) ติดตั้งโฟลเดอร์เป็นแอปบนบอร์ด...', run: async () => { const u = await pickFolder('เลือกโฟลเดอร์โปรเจกต์ที่จะติดตั้งเป็นแอป'); if (u) await installAsApp(u); } },
  ];
  const recent = recentExternal();
  if (recent.length) {
    items.push({ label: 'ล่าสุด', kind: vscode.QuickPickItemKind.Separator });
    for (const r of recent) {
      const uri = vscode.Uri.file(r.path);
      items.push(
        r.folder
          ? { label: `$(folder) ${path.basename(r.path)}`, description: 'รันโฟลเดอร์', detail: r.path, run: () => runExternalFolder(uri) }
          : { label: `$(file-code) ${path.basename(r.path)}`, description: 'เปิดไฟล์', detail: r.path, run: () => openExternalFile(uri) },
      );
    }
  }
  const pick = await vscode.window.showQuickPick(items, { placeHolder: 'เปิดหรือรันไฟล์/โฟลเดอร์จากเครื่อง', matchOnDetail: true });
  await pick?.run?.();
}


async function boardHost(ip?: string): Promise<string | undefined> {
  if (ip) return ip;
  if (device.state !== 'disconnected') return device.ip;
  const d = await pickDevice();
  return d?.ip;
}

async function openTerminal(item?: DeviceItem) {
  const host = await boardHost(item?.ip);
  if (host) openBoardTerminal(ssh, host, item?.deviceName ?? (device.ip === host ? device.name : host));
}

/** Upload the current (or given) local file to kidbright.uploadDir on the board over SFTP. */
async function uploadFile(uri?: vscode.Uri) {
  const file = uri?.fsPath ?? vscode.window.activeTextEditor?.document.fileName;
  if (!file || !fs.existsSync(file)) {
    vscode.window.showWarningMessage('Kidbright uAI Plus: เลือกไฟล์ที่จะอัปโหลดก่อน');
    return;
  }
  const host = await boardHost();
  if (!host) return;
  const dir = cfg().get<string>('uploadDir', '/root/');
  const dest = boardUri(host, path.posix.join(dir, path.basename(file)));
  try {
    await vscode.workspace.fs.copy(vscode.Uri.file(file), dest, { overwrite: true });
    vscode.window.showInformationMessage(`อัปโหลด ${path.basename(file)} ไปที่ ${dest.path} แล้ว`);
    vscode.commands.executeCommand('kidbright.files.refresh');
  } catch (e) {
    vscode.window.showErrorMessage(`อัปโหลดไม่สำเร็จ: ${sshErrorMessage(e)}`);
  }
}

// ---- Board runtime (maix library) ----
const cmpVer = (a: string, b: string) => {
  const pa = a.split(/[.-]/).map((x) => parseInt(x) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
};

const RUNTIME_VERSION_FILE = '/maixapp/maixcam_lib.version';

async function installRuntime() {
  const host = await boardHost();
  if (!host) return;
  const info = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'กำลังอ่านเวอร์ชัน runtime...' }, async () => {
    const [rt, lib] = await Promise.all([
      ssh.exec(host, `cat ${RUNTIME_VERSION_FILE} 2>/dev/null`).then((t) => t.trim().split('\n')[0] || undefined).catch(() => undefined),
      boardRuntimeVersion(ssh, host).catch(() => undefined),
    ]);
    return { rt, lib };
  });
  type Item = vscode.QuickPickItem & { v?: 'board' | 'force' | 'latest' | 'whl' | 'pkg' };
  const items: Item[] = [
    { label: '$(cloud-download) ติดตั้ง/อัปเดต runtime', description: 'แนะนำ · บอร์ดต้องต่ออินเทอร์เน็ต', detail: 'สั่งแอป Settings บนบอร์ดให้ติดตั้ง runtime เวอร์ชันล่าสุด (ถ้าเป็นเวอร์ชันล่าสุดอยู่แล้วจะข้ามไป)', v: 'board' },
    { label: '$(sync) ติดตั้ง runtime ใหม่ (บังคับ)', description: 'บอร์ดต้องต่ออินเทอร์เน็ต', detail: 'ลบไฟล์เวอร์ชันเดิมก่อน แล้วติดตั้งใหม่ทั้งหมด ใช้เมื่อโปรแกรมรันไม่ได้หรือปิดเอง', v: 'force' },
    { label: 'ขั้นสูง: ไลบรารี maix', kind: vscode.QuickPickItemKind.Separator },
    { label: '$(package) อัปเดตไลบรารี maix เวอร์ชันล่าสุดจาก GitHub', description: 'คอมดาวน์โหลดแล้วส่งเข้าบอร์ด', v: 'latest' },
    { label: '$(file-zip) ติดตั้งไลบรารี maix จากไฟล์ .whl', v: 'whl' },
    { label: '$(file-binary) ส่งไฟล์ runtime package ผ่านคำสั่งอัปเดตของบอร์ด', v: 'pkg' },
  ];
  const pick = await vscode.window.showQuickPick(items, {
    title: 'Install Runtime',
    placeHolder: `runtime บนบอร์ด: ${info.rt ?? 'ยังไม่ได้ติดตั้ง'} · ไลบรารี maix: ${info.lib ? 'v' + info.lib : 'ไม่ทราบ'}`,
    matchOnDetail: true,
  });
  if (!pick?.v) return;
  if (pick.v === 'board' || pick.v === 'force') return installRuntimeOnBoard(host, pick.v === 'force');
  if (pick.v === 'pkg') return installRuntimePackage();
  return installMaixWheel(host, pick.v);
}

/** Same as the board's install_runtime tool: run the Settings app with `install_runtime` (downloads on the board). */
async function installRuntimeOnBoard(host: string, force: boolean) {
  const net = await readWifi(ssh, host).catch(() => undefined);
  if (!net?.connected) {
    const a = await vscode.window.showWarningMessage(
      'บอร์ดยังไม่ได้ต่อ Wi-Fi การติดตั้ง runtime ต้องใช้อินเทอร์เน็ตบนบอร์ด',
      { modal: true },
      'เชื่อมต่อ Wi-Fi ก่อน',
      'ลองติดตั้งเลย',
    );
    if (a === 'เชื่อมต่อ Wi-Fi ก่อน') return vscode.commands.executeCommand('kidbright.wifiConnectDirect');
    if (a !== 'ลองติดตั้งเลย') return;
  }
  if (device.state === 'running') device.stop();
  output.show(true);
  output.append(`\n> Installing runtime on ${host}${force ? ' (force reinstall)' : ''}...\n`);
  const cmd = [
    force ? `rm -f ${RUNTIME_VERSION_FILE}` : 'true',
    'chmod +x /maixapp/apps/settings/settings',
    '/maixapp/apps/settings/settings install_runtime',
  ].join(' && ') + '; echo "RT_EXIT $?"';
  try {
    const out = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'บอร์ดกำลังติดตั้ง runtime (ห้ามปิดบอร์ด)...' },
      () => ssh.exec(host, cmd, (t) => output.append(t.replace(/RT_EXIT \d+\s*$/, ''))),
    );
    const code = Number(/RT_EXIT (\d+)/.exec(out)?.[1] ?? -1);
    if (code !== 0) {
      vscode.window.showErrorMessage(`ติดตั้ง runtime ไม่สำเร็จ (error ${code}) ตรวจว่าบอร์ดต่ออินเทอร์เน็ตได้ แล้วดูรายละเอียดในแท็บ Output`);
      return;
    }
    const v = (await ssh.exec(host, `cat ${RUNTIME_VERSION_FILE} 2>/dev/null`).catch(() => '')).trim().split('\n')[0];
    output.append(`Install runtime success${v ? ` (${v})` : ''}\n`);
    vscode.window.showInformationMessage(`ติดตั้ง runtime สำเร็จ${v ? ` (${v})` : ''}`);
  } catch (e) {
    vscode.window.showErrorMessage(`ติดตั้ง runtime ไม่สำเร็จ: ${sshErrorMessage(e)}`);
  }
}

/** Advanced: install the maix Python library from a GitHub release or a local .whl. */
async function installMaixWheel(host: string, mode: 'latest' | 'whl') {
  let latest: ReleaseWheel[] = [];
  if (mode === 'latest') {
    const repo = cfg().get<string>('runtimeRepo', 'sipeed/MaixPy');
    try {
      latest = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'กำลังหาเวอร์ชันล่าสุด...' }, () => latestRelease(repo));
    } catch (e) {
      vscode.window.showErrorMessage(`หาเวอร์ชันล่าสุดไม่สำเร็จ: ${e instanceof Error ? e.message : e}`);
      return;
    }
    if (!latest.length) {
      vscode.window.showWarningMessage('release ล่าสุดไม่มีไฟล์ .whl สำหรับบอร์ด');
      return;
    }
  }
  const newest = latest[0];
  const pick = { v: mode };
  let file: string | undefined;
  if (pick.v === 'whl') {
    const f = await vscode.window.showOpenDialog({ filters: { 'Python wheel': ['whl'] }, canSelectMany: false, title: 'เลือกไฟล์ไลบรารี maix (.whl)' });
    file = f?.[0]?.fsPath;
    if (!file) return;
  } else {
    let w = newest!;
    if (latest.length > 1) {
      const p = await vscode.window.showQuickPick(
        latest.map((x) => ({ label: x.name, description: `${(x.size / 1048576).toFixed(1)} MB`, x })),
        { placeHolder: 'เลือกไฟล์ที่ตรงกับบอร์ด' },
      );
      if (!p) return;
      w = p.x;
    }
    const dir = path.join(context!.globalStorageUri.fsPath, 'runtime');
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, w.name);
    if (!fs.existsSync(file) || fs.statSync(file).size !== w.size) {
      try {
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `ดาวน์โหลดไลบรารี maix v${w.version}` }, async (pr) => {
          let last = 0;
          await download(w.url, file!, (pct) => {
            pr.report({ increment: pct - last, message: `${pct}%` });
            last = pct;
          });
        });
      } catch (e) {
        vscode.window.showErrorMessage(`ดาวน์โหลดไม่สำเร็จ: ${e instanceof Error ? e.message : e}`);
        return;
      }
    }
  }

  const go = await vscode.window.showWarningMessage(
    `ติดตั้งไลบรารี ${path.basename(file)} ลงบอร์ด?`,
    { modal: true, detail: 'ระหว่างติดตั้ง (ประมาณ 1-3 นาที) ห้ามถอดสายหรือปิดบอร์ด โปรแกรมที่รันอยู่จะถูกหยุด' },
    'ติดตั้ง',
  );
  if (go !== 'ติดตั้ง') return;
  if (device.state === 'running') device.stop();
  output.show(true);
  output.append(`\n> Installing runtime ${path.basename(file)} on ${host}...\n`);
  try {
    const r = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'กำลังติดตั้งไลบรารี maix ลงบอร์ด...' },
      () => installWheel(ssh, host, file!),
    );
    output.append(r.log.split('\n').slice(-15).join('\n') + '\n');
    if (!r.ok) {
      vscode.window.showErrorMessage('ติดตั้งไลบรารีไม่สำเร็จ ดูรายละเอียดในแท็บ Output');
      return;
    }
    const now = await boardRuntimeVersion(ssh, host).catch(() => undefined);
    output.append(`[runtime] board runtime now ${now ?? '?'}\n`);
    const btn = await vscode.window.showInformationMessage(`ติดตั้งไลบรารี maix เสร็จแล้ว${now ? ` (v${now})` : ''} แนะนำให้รีบูตบอร์ดหนึ่งครั้ง`, 'รีบูตบอร์ด');
    if (btn === 'รีบูตบอร์ด') {
      ssh.exec(host, 'sync; (sleep 1; reboot) >/dev/null 2>&1 &').catch(() => undefined);
      ssh.close(host);
      device.disconnect();
      vscode.window.showInformationMessage('กำลังรีบูตบอร์ด รอประมาณ 30 วินาทีแล้วเชื่อมต่อใหม่');
    }
  } catch (e) {
    vscode.window.showErrorMessage(`ติดตั้งไลบรารีไม่สำเร็จ: ${sshErrorMessage(e)}`);
  }
}

/** Send a runtime package file with the board's own update command (progress comes back from the board). */
async function installRuntimePackage() {
  if (!(await ensureConnected())) return;
  const f = await vscode.window.showOpenDialog({ canSelectMany: false, title: 'เลือกไฟล์ runtime package' });
  if (!f?.[0]) return;
  const guess = /(\d+\.\d+\.\d+)/.exec(path.basename(f[0].fsPath))?.[1] ?? '';
  const version = await vscode.window.showInputBox({ prompt: 'เวอร์ชันของ runtime package นี้', value: guess, validateInput: (v) => (/^\d+\.\d+\.\d+/.test(v) ? undefined : 'รูปแบบ x.y.z') });
  if (!version) return;
  const data = fs.readFileSync(f[0].fsPath);
  output.append(`> Sending runtime package v${version} (${(data.length / 1024).toFixed(0)} KB)...\n`);
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `ติดตั้ง runtime v${version}` }, (progress) =>
    new Promise<void>((resolve) => {
      let last = 0;
      const timer = setTimeout(() => {
        vscode.window.showWarningMessage('ไม่ได้รับสถานะจากบอร์ดภายใน 3 นาที');
        finish();
      }, 180000);
      const onP = (p: number, err?: string) => {
        if (err) {
          output.append(`Runtime install failed: ${err}\n`);
          vscode.window.showErrorMessage(`ติดตั้ง runtime ไม่สำเร็จ: ${err}`);
          return finish();
        }
        progress.report({ increment: p - last, message: `${p}%` });
        last = p;
        if (p >= 100) {
          output.append('Runtime install finished.\n');
          vscode.window.showInformationMessage(`ติดตั้ง runtime v${version} เสร็จแล้ว`);
          finish();
        }
      };
      function finish() {
        clearTimeout(timer);
        device.off('runtimeProgress', onP);
        resolve();
      }
      device.on('runtimeProgress', onP);
      if (!device.updateRuntime(version, data)) {
        vscode.window.showErrorMessage('ส่งไม่สำเร็จ: ยังไม่ได้เชื่อมต่อบอร์ด');
        finish();
      }
    }),
  );
}

let context: vscode.ExtensionContext | undefined;

/** Point Pylance/Pyright at the bundled maix type stubs (workspace setting). */
async function enableIntelliSense(silent = false) {
  if (!context) return;
  const stubs = vscode.Uri.joinPath(context.extensionUri, 'stubs').fsPath;
  const target = vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  const py = vscode.workspace.getConfiguration('python.analysis');
  const extra = (py.get<string[]>('extraPaths') ?? []).filter((p) => !/kidbright-uai-plus[^\\/]*[\\/]stubs$/.test(p));
  extra.push(stubs);
  await py.update('extraPaths', extra, target);
  if (!silent) vscode.window.showInformationMessage('เปิด IntelliSense ของโมดูล maix แล้ว (ต้องมี Python extension ของ Microsoft)');
}

async function maybePromptIntelliSense(doc: vscode.TextDocument) {
  if (!context || doc.languageId !== 'python' || !cfg().get<boolean>('promptIntelliSense', true)) return;
  if (context.workspaceState.get('kidbright.intellisenseAsked')) return;
  if (!/^\s*(from|import)\s+maix\b/m.test(doc.getText())) return;
  const stubs = vscode.Uri.joinPath(context.extensionUri, 'stubs').fsPath;
  if ((vscode.workspace.getConfiguration('python.analysis').get<string[]>('extraPaths') ?? []).includes(stubs)) return;
  await context.workspaceState.update('kidbright.intellisenseAsked', true);
  const pick = await vscode.window.showInformationMessage('เปิดระบบเติมโค้ด (IntelliSense) ของโมดูล maix ไหม?', 'เปิด', 'ไม่ต้อง');
  if (pick === 'เปิด') await enableIntelliSense();
}

export function activate(ctx: vscode.ExtensionContext) {
  context = ctx;
  output = vscode.window.createOutputChannel('Kidbright uAI Plus');
  device = new MaixDevice();
  discovery = new Discovery(cfg().get<string>('mdnsPrefix', 'kidbright').toLowerCase());
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.show();
  projectStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
  projectStatus.text = '$(run-all) Run Project';
  projectStatus.tooltip = 'รันทั้งโปรเจกต์ (โฟลเดอร์ที่มี main.py) บนบอร์ด (F6)';
  projectStatus.command = 'kidbright.runProject';
  ctx.subscriptions.push(projectStatus);

  device.on('log', (t) => output.append(t));
  device.on('info', (t) => output.append(t));
  device.on('deviceInfo', (t) => output.append(`[device] ${t.trim()}\n`));
  device.on('state', updateStatus);
  updateStatus();

  setBoardIcon(vscode.Uri.joinPath(ctx.extensionUri, 'media', 'board.png'));
  const examples = new ExamplesProvider(vscode.Uri.joinPath(ctx.extensionUri, 'examples').fsPath);
  ctx.subscriptions.push(vscode.window.registerTreeDataProvider('kidbright.examples', examples));
  const tree = new DeviceTreeProvider(discovery, device);
  ctx.subscriptions.push(vscode.window.registerTreeDataProvider('kidbright.devices', tree));
  const bfs = new BoardFileSystem(ssh);
  ctx.subscriptions.push(vscode.workspace.registerFileSystemProvider(SCHEME, bfs, { isCaseSensitive: true }));
  const files = new BoardFilesProvider(bfs, ssh);
  files.view = vscode.window.createTreeView('kidbright.files', { treeDataProvider: files, showCollapseAll: true });
  ctx.subscriptions.push(files.view);
  files.refresh();
  registerFileManager(ctx, ssh, bfs, files, runText);
  const wifi = new WifiMonitor(ssh);
  let timeSyncedFor = '';
  let rtcPendingHost = '';
  const rtcBus = () => cfg().get<number>('rtcI2cBus', 4);
  /** Save system time to the BM8563 RTC. Waits until no user program is running (I2C bus may be in use). */
  const doRtcWrite = async (host: string, manual = false) => {
    if (!cfg().get<boolean>('rtcEnabled', true) && !manual) return;
    if (device.state === 'running' && device.ip === host) {
      rtcPendingHost = host;
      output.append('[rtc] program is running, will save time to RTC after it stops\n');
      return;
    }
    rtcPendingHost = '';
    try {
      const r = await writeRtc(ssh, host, rtcBus());
      output.append(r.ok ? `[rtc] saved to BM8563 (I2C bus ${rtcBus()}): ${r.rtcTime} UTC\n` : `[rtc] save failed: ${r.message}\n`);
      if (manual) (r.ok ? vscode.window.showInformationMessage : vscode.window.showErrorMessage)(r.ok ? `บันทึกเวลาลง RTC แล้ว ${r.rtcTime} UTC` : `บันทึกลง RTC ไม่สำเร็จ: ${r.message}`);
    } catch (e) {
      output.append(`[rtc] save failed: ${sshErrorMessage(e)}\n`);
    }
  };
  device.on('state', (st) => {
    if (st === 'connected' && rtcPendingHost && rtcPendingHost === device.ip) doRtcWrite(rtcPendingHost);
  });
  const doTimeSync = async (host: string, manual = false) => {
    try {
      const r = await syncBoardTime(ssh, host);
      const drift = Number.isFinite(r.driftSec) ? ` (เดิมคลาดเคลื่อน ${r.driftSec} วินาที)` : '';
      output.append(`[time] board clock set ${r.method === 'ntp' ? 'from internet (NTP)' : 'from this PC'}: ${r.boardTime}${drift}\n`);
      if (manual) vscode.window.showInformationMessage(`ตั้งเวลาบอร์ดแล้ว ${r.boardTime} (${r.method === 'ntp' ? 'จากอินเทอร์เน็ต' : 'จากเวลาคอมพิวเตอร์'})`);
      await doRtcWrite(host);
    } catch (e) {
      output.append(`[time] sync failed: ${sshErrorMessage(e)}\n`);
      if (manual) vscode.window.showErrorMessage(`ตั้งเวลาไม่สำเร็จ: ${sshErrorMessage(e)}`);
    }
  };
  wifi.onChange((w) => {
    tree.wifi = w;
    tree.refresh();
    if (w.connected) {
      output.append(`[wifi] board connected to ${w.ssid ?? 'Wi-Fi'} (${w.ip})\n`);
      // Once per connection: set the clock as soon as the board is online.
      const key = `${device.ip}|${w.ip}`;
      if (cfg().get<boolean>('autoSyncTime', true) && device.isConnected && timeSyncedFor !== key) {
        timeSyncedFor = key;
        doTimeSync(device.ip);
      }
    }
  });
  device.on('state', (st) => {
    if (st === 'disconnected') timeSyncedFor = '';
  });

  /** Wi-Fi list: scanned by the connected board, or by the PC (Windows) when no board is connected. */
  const wifiScanner: WifiScanner = async () => {
    if (device.isConnected) {
      try {
        const list = await scanOnBoard(ssh, device.ip);
        if (list.length) return { list, source: 'บอร์ด' };
      } catch {
        /* fall back to the PC */
      }
    }
    return { list: await scanOnPc(), source: 'คอมพิวเตอร์' };
  };

  /** Send SSID/password to the connected board and join directly (no QR scan). */
  const wifiConnectDirect = async (creds?: Awaited<ReturnType<typeof askWifi>>) => {
    if (!(await ensureConnected())) return;
    creds ??= await askWifi(wifiScanner);
    if (!creds) return;
    const host = device.ip;
    if (wifi.info.connected && wifi.info.ip === host) {
      const go = await vscode.window.showWarningMessage(
        'ตอนนี้ VS Code ต่อกับบอร์ดผ่าน Wi-Fi อยู่ ถ้าเปลี่ยน Wi-Fi การเชื่อมต่อจะหลุดและต้องเชื่อมต่อใหม่ด้วย IP ใหม่ ทำต่อไหม?',
        { modal: true },
        'เปลี่ยน Wi-Fi',
      );
      if (go !== 'เปลี่ยน Wi-Fi') return;
    }
    output.show(true);
    output.append(`[wifi] asking board to join "${creds.ssid}"...\n`);
    try {
      const r = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `บอร์ดกำลังเชื่อมต่อ Wi-Fi "${creds.ssid}" (สูงสุด 60 วินาที)` },
        () => connectBoardWifi(ssh, host, creds!.ssid, creds!.password),
      );
      if (r.ok) {
        output.append(`[wifi] board joined "${creds.ssid}", IP ${r.ip}\n`);
        vscode.window.showInformationMessage(`บอร์ดเชื่อมต่อ Wi-Fi "${creds.ssid}" แล้ว IP ${r.ip}`);
        await wifi.check(); // green 📡 + automatic time sync
      } else {
        output.append(`[wifi] connect failed: ${r.message}\n`);
        vscode.window.showErrorMessage(`บอร์ดเชื่อมต่อ Wi-Fi ไม่สำเร็จ: ${r.message} (ตรวจชื่อ/รหัสผ่าน และบอร์ดรองรับเฉพาะ 2.4 GHz หรือไม่)`);
      }
    } catch (e) {
      vscode.window.showErrorMessage(`บอร์ดเชื่อมต่อ Wi-Fi ไม่สำเร็จ: ${sshErrorMessage(e)}`);
    }
  };

  const wifiMenu = async () => {
    const pick = await vscode.window.showQuickPick(
      [
        { label: '$(plug) ส่งให้บอร์ดเชื่อมต่อเลย', description: device.isConnected ? `ผ่าน ${device.name}` : 'ต้องเชื่อมต่อบอร์ดก่อน (เช่นผ่านสาย USB)', v: 'direct' },
        { label: '$(device-camera) แสดง QR Code ให้บอร์ดสแกน', description: 'Settings > WiFi หรือตัวอย่าง WiFi QR Connect', v: 'qr' },
      ],
      { placeHolder: 'ตั้งค่า Wi-Fi ของบอร์ด' },
    );
    if (!pick) return;
    if (pick.v === 'direct') await wifiConnectDirect();
    else await showWifiQr(undefined, wifiScanner);
  };
  ctx.subscriptions.push(
    vscode.commands.registerCommand('kidbright.syncTime', async () => {
      const host = await boardHost();
      if (host) await doTimeSync(host, true);
    }),
    vscode.commands.registerCommand('kidbright.rtcSave', async () => {
      const host = await boardHost();
      if (host) await doRtcWrite(host, true);
    }),
    vscode.commands.registerCommand('kidbright.rtcRestore', async () => {
      const host = await boardHost();
      if (!host) return;
      try {
        const r = await readRtcToSystem(ssh, host, rtcBus());
        output.append(r.ok ? `[rtc] system time set from BM8563: ${r.rtcTime} UTC\n` : `[rtc] restore failed: ${r.message}\n`);
        (r.ok ? vscode.window.showInformationMessage : vscode.window.showErrorMessage)(r.ok ? `ตั้งเวลาระบบจาก RTC แล้ว ${r.rtcTime} UTC` : `อ่านเวลาจาก RTC ไม่สำเร็จ: ${r.message}`);
      } catch (e) {
        vscode.window.showErrorMessage(`อ่านเวลาจาก RTC ไม่สำเร็จ: ${sshErrorMessage(e)}`);
      }
    }),
  );
  device.on('state', (st) => {
    if (st === 'connected' || st === 'running') {
      files.setHost(device.ip);
      if (st === 'connected') wifi.start(device.ip);
    } else if (st === 'disconnected') {
      files.setHost(undefined);
      wifi.stop();
    }
  });

  discovery.start();

  if (vscode.window.activeTextEditor?.document.languageId === 'python') {
    lastPythonDoc = vscode.window.activeTextEditor.document;
    maybePromptIntelliSense(lastPythonDoc);
  }

  ctx.subscriptions.push(
    output,
    status,
    vscode.window.onDidChangeActiveTextEditor((ed) => {
      if (ed?.document.languageId === 'python') {
        lastPythonDoc = ed.document;
        maybePromptIntelliSense(ed.document);
      }
    }),
    vscode.commands.registerCommand('kidbright.openExample', async (item?: ExampleItem) => {
      if (item instanceof ExampleItem) return openExample(item);
      const all = examples.all();
      const pick = await vscode.window.showQuickPick(
        all.map((e) => ({ label: String(e.label), description: firstComment(e.fsPath), detail: path.relative(path.dirname(path.dirname(e.fsPath)), e.fsPath), item: e })),
        { placeHolder: 'เลือกตัวอย่างโค้ด', matchOnDescription: true },
      );
      if (pick) await openExample(pick.item);
    }),
    vscode.commands.registerCommand('kidbright.runExample', (item: ExampleItem) => runExample(item)),
    vscode.commands.registerCommand('kidbright.copyExample', (item: ExampleItem) => copyExample(item)),
    vscode.commands.registerCommand('kidbright.addExamplesFolder', () => addExamplesFolder(examples)),
    vscode.commands.registerCommand('kidbright.refreshExamples', () => examples.refresh()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('kidbright.examplesFolders')) examples.refresh();
    }),
    vscode.commands.registerCommand('kidbright.enableIntelliSense', () => enableIntelliSense()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('kidbright.mdnsPrefix')) discovery.setPrefix(cfg().get<string>('mdnsPrefix', 'kidbright'));
      if (e.affectsConfiguration('kidbright.imageFormat') && device.isConnected) device.setImageFormat(imageFormatFromConfig());
      if (e.affectsConfiguration('kidbright.imageQuality') && device.isConnected) device.setImageQuality(cfg().get<number>('imageQuality', 80));
    }),
    vscode.commands.registerCommand('kidbright.scan', () => {
      discovery.query();
      tree.refresh();
    }),
    vscode.commands.registerCommand('kidbright.connect', async (item?: DeviceItem) => {
      if (item?.ip) return connectTo(item.ip, item.deviceName);
      const d = await pickDevice();
      if (d) await connectTo(d.ip, d.name);
    }),
    vscode.commands.registerCommand('kidbright.connectByIp', async () => {
      const ip = await askIp();
      if (ip) await connectTo(ip);
    }),
    vscode.commands.registerCommand('kidbright.disconnect', () => device.disconnect()),
    vscode.commands.registerCommand('kidbright.runFile', (uri?: vscode.Uri) => runFile(uri instanceof vscode.Uri ? uri : undefined)),
    vscode.commands.registerCommand('kidbright.runProject', (uri?: vscode.Uri) => runProject(uri instanceof vscode.Uri ? uri : undefined)),
    vscode.commands.registerCommand('kidbright.stop', () => {
      if (!device.stop()) vscode.window.showWarningMessage('Kidbright uAI Plus: ยังไม่ได้เชื่อมต่ออุปกรณ์');
    }),
    vscode.commands.registerCommand('kidbright.showPreview', () => PreviewPanel.show(device, false)),
    vscode.commands.registerCommand('kidbright.openTerminal', (item?: DeviceItem) => openTerminal(item instanceof DeviceItem ? item : undefined)),
    vscode.commands.registerCommand('kidbright.uploadFile', (uri?: vscode.Uri) => uploadFile(uri instanceof vscode.Uri ? uri : undefined)),
    vscode.commands.registerCommand('kidbright.installApp', installApp),
    vscode.commands.registerCommand('kidbright.installRuntime', installRuntime),
    vscode.commands.registerCommand('kidbright.fromPC', fromPC),
    vscode.commands.registerCommand('kidbright.wifiQr', () => wifiMenu()),
    vscode.commands.registerCommand('kidbright.wifiQrConnected', async () => {
      const w = wifi.info;
      const pick = await vscode.window.showInformationMessage(
        `บอร์ดเชื่อมต่อ Wi-Fi แล้ว${w.ssid ? ` "${w.ssid}"` : ''}${w.ip ? ` (IP ${w.ip})` : ''}`,
        'สร้าง QR สำหรับ Wi-Fi อื่น',
      );
      if (pick) await wifiMenu();
    }),
    vscode.commands.registerCommand('kidbright.wifiConnectDirect', () => wifiConnectDirect()),
    vscode.commands.registerCommand('kidbright.openExternalFile', () => openExternalFile()),
    vscode.commands.registerCommand('kidbright.runExternalFile', () => runExternalFile()),
    vscode.commands.registerCommand('kidbright.runExternalFolder', () => runExternalFolder()),
    vscode.commands.registerCommand('kidbright.installAsApp', (uri?: vscode.Uri) => installAsApp(uri instanceof vscode.Uri ? uri : undefined)),
    { dispose: () => { device.disconnect(true); discovery.dispose(); ssh.close(); } },
  );
}

export function deactivate() {
  device?.disconnect(true);
  discovery?.dispose();
}
