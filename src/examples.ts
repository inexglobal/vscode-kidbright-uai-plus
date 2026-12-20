import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { tr } from './i18n';

/**
 * Example code browser.
 * Sources: the bundled `examples/` folder plus every folder listed in the
 * `kidbright.examplesFolders` setting. In each source, sub-folders are categories
 * and `.py` files are examples. The first `#` comment line is used as the description.
 * To add more examples: drop .py files into a folder and add it to the setting.
 */

type Kind = 'source' | 'category' | 'example' | 'project';

export class ExampleItem extends vscode.TreeItem {
  constructor(
    public readonly kind: Kind,
    public readonly fsPath: string,
    public readonly builtin: boolean,
    label: string,
    collapsible: vscode.TreeItemCollapsibleState,
  ) {
    super(label, collapsible);
  }
}

export function prettyName(file: string): string {
  return path
    .basename(file, '.py')
    .replace(/^\d+[_\-\s]*/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function firstComment(file: string): string {
  try {
    const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.trim().startsWith('#'));
    return line ? line.replace(/^\s*#\s*/, '') : '';
  } catch {
    return '';
  }
}

function listDir(dir: string): fs.Dirent[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => !d.name.startsWith('.') && !d.name.startsWith('__'))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  } catch {
    return [];
  }
}

export class ExamplesProvider implements vscode.TreeDataProvider<ExampleItem> {
  private _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChange.event;

  constructor(private builtinDir: string) {}

  refresh() {
    this._onDidChange.fire();
  }

  userFolders(): string[] {
    return (vscode.workspace.getConfiguration('kidbright').get<string[]>('examplesFolders') ?? [])
      .map((p) => p.replace(/^~(?=[\\/]|$)/, os.homedir()))
      .map((p) => (path.isAbsolute(p) ? p : path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '', p)));
  }

  getTreeItem(e: ExampleItem) {
    return e;
  }

  getChildren(parent?: ExampleItem): ExampleItem[] {
    if (!parent) {
      const items = this.childrenOf(this.builtinDir, true);
      for (const dir of this.userFolders()) {
        const it = new ExampleItem('source', dir, false, path.basename(dir), vscode.TreeItemCollapsibleState.Collapsed);
        it.iconPath = new vscode.ThemeIcon('folder-library');
        it.description = fs.existsSync(dir) ? tr('Mine', 'ของฉัน') : tr('Folder not found', 'ไม่พบโฟลเดอร์');
        it.tooltip = dir;
        it.contextValue = 'exampleSource';
        items.push(it);
      }
      return items;
    }
    return this.childrenOf(parent.fsPath, parent.builtin);
  }

  private childrenOf(dir: string, builtin: boolean): ExampleItem[] {
    const out: ExampleItem[] = [];
    for (const d of listDir(dir)) {
      const p = path.join(dir, d.name);
      if (d.isDirectory() && fs.existsSync(path.join(p, 'main.py'))) {
        // A folder with main.py is a multi-file project example.
        const it = new ExampleItem('project', p, builtin, prettyName(d.name), vscode.TreeItemCollapsibleState.None);
        const desc = firstComment(path.join(p, 'main.py'));
        it.description = desc;
        it.tooltip = tr(`${desc}\n\nMulti-file project (${d.name}/main.py)`, `${desc}\n\nโปรเจกต์หลายไฟล์ (${d.name}/main.py)`);
        it.iconPath = new vscode.ThemeIcon('project');
        it.contextValue = 'example';
        it.command = { command: 'kidbright.openExample', title: 'Open Example', arguments: [it] };
        out.push(it);
      } else if (d.isDirectory()) {
        const it = new ExampleItem('category', p, builtin, prettyName(d.name), vscode.TreeItemCollapsibleState.Collapsed);
        it.iconPath = new vscode.ThemeIcon('folder');
        out.push(it);
      } else if (d.isFile() && d.name.endsWith('.py')) {
        const it = new ExampleItem('example', p, builtin, prettyName(d.name), vscode.TreeItemCollapsibleState.None);
        const desc = firstComment(p);
        it.tooltip = desc ? `${desc}\n\n${d.name}` : d.name;
        it.description = desc;
        it.iconPath = new vscode.ThemeIcon('file-code');
        it.contextValue = 'example';
        it.command = { command: 'kidbright.openExample', title: 'Open Example', arguments: [it] };
        out.push(it);
      }
    }
    return out;
  }

  /** Flat list of every example, for the quick pick. */
  all(): ExampleItem[] {
    const walk = (items: ExampleItem[]): ExampleItem[] =>
      items.flatMap((i) => (i.kind === 'example' || i.kind === 'project' ? [i] : walk(this.getChildren(i))));
    return walk(this.getChildren());
  }
}

/** Open an example. Built-in ones open as an unsaved copy so the installed files stay untouched. */
export async function openExample(item: ExampleItem) {
  if (item.kind === 'project') return copyProject(item);
  if (item.builtin) {
    const content = fs.readFileSync(item.fsPath, 'utf8');
    const doc = await vscode.workspace.openTextDocument({ language: 'python', content });
    await vscode.window.showTextDocument(doc, { preview: false });
  } else {
    await vscode.window.showTextDocument(vscode.Uri.file(item.fsPath), { preview: false });
  }
}

/** Copy an example into the workspace (or a folder the user picks) and open it. */
/** Copy a project example (whole folder) to a place the user picks, then open its main.py. */
export async function copyProject(item: ExampleItem) {
  const name = path.basename(item.fsPath).replace(/^\d+[_\-\s]*/, '');
  const base = vscode.workspace.workspaceFolders?.[0]?.uri;
  const pick = await vscode.window.showOpenDialog({
    canSelectFolders: true, canSelectFiles: false, defaultUri: base,
    openLabel: tr('Copy project here', 'คัดลอกโปรเจกต์มาที่นี่'), title: tr(`Choose a folder to copy the project "${item.label}" into`, `เลือกโฟลเดอร์ที่จะคัดลอกโปรเจกต์ "${item.label}" ไปไว้`),
  });
  if (!pick?.[0]) return;
  let dest = path.join(pick[0].fsPath, name);
  for (let i = 2; fs.existsSync(dest); i++) dest = path.join(pick[0].fsPath, `${name}_${i}`);
  fs.cpSync(item.fsPath, dest, { recursive: true, filter: (src) => !src.includes('__pycache__') });
  await vscode.window.showTextDocument(vscode.Uri.file(path.join(dest, 'main.py')), { preview: false });
  const inWorkspace = (vscode.workspace.workspaceFolders ?? []).some((f) => dest.startsWith(f.uri.fsPath + path.sep));
  if (!inWorkspace) {
    const open = await vscode.window.showInformationMessage(tr(`Project copied to ${dest}`, `คัดลอกโปรเจกต์ไปที่ ${dest} แล้ว`), tr('Open this folder in VS Code', 'เปิดโฟลเดอร์นี้ใน VS Code'));
    if (open) await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dest));
  } else {
    vscode.window.showInformationMessage(tr(`Project copied to ${dest}. Press Run Project to run the whole project`, `คัดลอกโปรเจกต์ไปที่ ${dest} แล้ว กด Run Project เพื่อรันทั้งโปรเจกต์`));
  }
}

export async function copyExample(item: ExampleItem) {
  if (item.kind === 'project') return copyProject(item);
  const base = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
  const uri = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(path.join(base, path.basename(item.fsPath))),
    filters: { Python: ['py'] },
    title: tr('Save example as my file', 'บันทึกตัวอย่างเป็นไฟล์ของฉัน'),
  });
  if (!uri) return;
  fs.copyFileSync(item.fsPath, uri.fsPath);
  await vscode.window.showTextDocument(uri, { preview: false });
}

export async function addExamplesFolder(provider: ExamplesProvider) {
  const pick = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, title: tr('Choose a folder of examples (.py)', 'เลือกโฟลเดอร์ที่เก็บตัวอย่าง (.py)') });
  if (!pick?.[0]) return;
  const cfg = vscode.workspace.getConfiguration('kidbright');
  const list = cfg.get<string[]>('examplesFolders') ?? [];
  if (!list.includes(pick[0].fsPath)) list.push(pick[0].fsPath);
  await cfg.update('examplesFolders', list, vscode.ConfigurationTarget.Global);
  provider.refresh();
}
