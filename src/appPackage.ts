import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import AdmZip from 'adm-zip';
import * as yaml from 'js-yaml';
import { tr } from './i18n';

/**
 * Builds an installable app package for the board:
 * - app.yaml at the project root: id, name, version, author, icon ("app.png" or ""), desc, files[]
 * - zip contains every file in `files` (paths kept), plus app.yaml and the icon, at the root
 * - zip saved to <project>/dist/maix-<id>-v<version>.zip
 */
export interface AppConfig {
  id: string;
  name: string;
  version: string;
  author: string;
  icon: string;
  desc: string;
  files: string[];
  [k: string]: unknown;
}

const ID_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

function readConfig(dir: string): Partial<AppConfig> | undefined {
  const p = path.join(dir, 'app.yaml');
  if (!fs.existsSync(p)) return undefined;
  try {
    return (yaml.load(fs.readFileSync(p, 'utf8')) as Partial<AppConfig>) ?? {};
  } catch (e) {
    vscode.window.showWarningMessage(tr(`Cannot read app.yaml (${(e as Error).message}), a new one will be created`, `อ่าน app.yaml ไม่ได้ (${(e as Error).message}) จะสร้างใหม่`));
    return {};
  }
}

function isComplete(c?: Partial<AppConfig>): c is AppConfig {
  return !!c && ID_RE.test(String(c.id ?? '')) && VERSION_RE.test(String(c.version ?? '')) && !!c.name;
}

/** All files in the project (relative, forward slashes), skipping excluded folders and build output. */
export function listProjectFiles(dir: string, excludes: string[]): string[] {
  const skip = new Set([...excludes, 'dist']);
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const ent of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (!skip.has(ent.name)) walk(r);
      } else if (ent.isFile() && r !== 'app.yaml' && !ent.name.endsWith('.vsix')) {
        out.push(r);
      }
    }
  };
  walk('');
  return out.sort();
}

function sanitizeId(name: string) {
  let id = name.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!/^[a-zA-Z]/.test(id)) id = 'app_' + id;
  return id.toLowerCase() || 'my_app';
}

async function ask(prompt: string, value: string, validate?: (v: string) => string | undefined): Promise<string | undefined> {
  return vscode.window.showInputBox({ prompt, value, ignoreFocusOut: true, validateInput: validate });
}

/** Walk the user through the app information. Returns undefined if cancelled. */
async function editConfig(dir: string, old: Partial<AppConfig>): Promise<AppConfig | undefined> {
  const folder = path.basename(dir);
  const id = await ask(tr('App ID (English letters, digits and _, starting with a letter)', 'App ID (ภาษาอังกฤษ ตัวเลข และ _ ขึ้นต้นด้วยตัวอักษร)'), String(old.id ?? sanitizeId(folder)), (v) =>
    ID_RE.test(v) ? undefined : tr('Only a-z A-Z 0-9 _ allowed, and it must start with a letter', 'ใช้ได้แค่ a-z A-Z 0-9 _ และต้องขึ้นต้นด้วยตัวอักษร'),
  );
  if (id === undefined) return;
  const name = await ask(tr('App name shown on the board screen', 'ชื่อแอปที่แสดงบนจอบอร์ด'), String(old.name ?? folder), (v) => (v.trim() ? undefined : tr('Enter an app name', 'ใส่ชื่อแอป')));
  if (name === undefined) return;
  const version = await ask(tr('Version (e.g. 1.0.0)', 'เวอร์ชัน (เช่น 1.0.0)'), String(old.version ?? '1.0.0'), (v) => (VERSION_RE.test(v) ? undefined : tr('Format must be x.y.z', 'รูปแบบต้องเป็น x.y.z')));
  if (version === undefined) return;
  const author = await ask(tr('Author', 'ผู้สร้าง'), String(old.author ?? os.userInfo().username));
  if (author === undefined) return;
  const desc = await ask(tr('Short description (one line)', 'คำอธิบายสั้นๆ (บรรทัดเดียว)'), String(old.desc ?? ''));
  if (desc === undefined) return;

  let icon = '';
  const hasIcon = fs.existsSync(path.join(dir, 'app.png'));
  const iconPick = await vscode.window.showQuickPick(
    [
      ...(hasIcon ? [{ label: tr('$(check) Keep the current app.png', '$(check) ใช้ app.png เดิม'), v: 'keep' }] : []),
      { label: tr('$(file-media) Choose an icon image (.png, 128×128 recommended)', '$(file-media) เลือกรูปไอคอน (.png แนะนำ 128×128)'), v: 'pick' },
      { label: tr('$(circle-slash) No icon', '$(circle-slash) ไม่ใส่ไอคอน'), v: 'none' },
    ],
    { placeHolder: tr('App icon', 'ไอคอนแอป'), ignoreFocusOut: true },
  );
  if (!iconPick) return;
  if (iconPick.v === 'keep') icon = 'app.png';
  else if (iconPick.v === 'pick') {
    const f = await vscode.window.showOpenDialog({ filters: { PNG: ['png'] }, canSelectMany: false, title: tr('Choose app icon', 'เลือกไอคอนแอป') });
    if (f?.[0]) {
      const target = path.join(dir, 'app.png');
      if (path.resolve(f[0].fsPath) !== path.resolve(target)) fs.copyFileSync(f[0].fsPath, target);
      icon = 'app.png';
    }
  }
  return { ...old, id, name: name.trim(), version, author, icon, desc: desc.replace(/\r?\n/g, ' '), files: [] } as AppConfig;
}

export async function buildAppPackage(dir: string, excludes: string[]): Promise<{ zip: Buffer; zipPath: string; config: AppConfig } | undefined> {
  if (!fs.existsSync(path.join(dir, 'main.py'))) {
    vscode.window.showErrorMessage(tr(`main.py not found in ${dir} (an app needs main.py at the project root)`, `ไม่พบ main.py ใน ${dir} (แอปต้องมี main.py ที่ root ของโปรเจกต์)`));
    return;
  }
  const old = readConfig(dir);
  let config: AppConfig | undefined;
  if (isComplete(old)) {
    const pick = await vscode.window.showQuickPick(
      [
        { label: tr(`$(package) Install "${old.name}" v${old.version}`, `$(package) ติดตั้ง "${old.name}" v${old.version}`), description: `id: ${old.id}`, v: 'use' },
        { label: tr('$(edit) Edit app info first (name, version, icon...)', '$(edit) แก้ข้อมูลแอปก่อน (ชื่อ, เวอร์ชัน, ไอคอน...)'), v: 'edit' },
      ],
      { placeHolder: tr('app.yaml found', 'พบ app.yaml แล้ว'), ignoreFocusOut: true },
    );
    if (!pick) return;
    config = pick.v === 'use' ? old : await editConfig(dir, old);
  } else {
    config = await editConfig(dir, old ?? {});
  }
  if (!config) return;

  // Package every project file (refreshed each time so new files are included).
  config.files = listProjectFiles(dir, excludes).filter((f) => f !== config!.icon);
  if (!config.files.includes('main.py')) config.files.unshift('main.py');
  fs.writeFileSync(path.join(dir, 'app.yaml'), yaml.dump(config), 'utf8');

  const zip = new AdmZip();
  for (const f of config.files) {
    const d = path.posix.dirname(f);
    zip.addLocalFile(path.join(dir, f), d === '.' ? '' : d, path.posix.basename(f));
  }
  zip.addLocalFile(path.join(dir, 'app.yaml'), '', 'app.yaml');
  if (config.icon && fs.existsSync(path.join(dir, config.icon))) zip.addLocalFile(path.join(dir, config.icon), '', config.icon);
  const buf = zip.toBuffer();

  const dist = path.join(dir, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const zipPath = path.join(dist, `maix-${config.id}-v${config.version}.zip`);
  fs.writeFileSync(zipPath, buf);
  return { zip: buf, zipPath, config };
}
