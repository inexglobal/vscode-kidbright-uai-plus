import * as vscode from 'vscode';
import * as path from 'path';
import { boardUri, BoardFileSystem } from './boardFs';
import { SshManager, sshErrorMessage } from './ssh';
import { openBoardTerminal } from './boardTerminal';
import { tr } from './i18n';

export class BoardFileItem extends vscode.TreeItem {
  constructor(public readonly host: string, public readonly filePath: string, public readonly isDir: boolean) {
    super(path.posix.basename(filePath) || filePath, isDir ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    this.resourceUri = boardUri(host, filePath);
    this.contextValue = isDir ? 'boardDir' : filePath.endsWith('.py') ? 'boardFilePy' : 'boardFile';
    this.tooltip = filePath;
    if (!isDir) this.command = { command: 'vscode.open', title: 'Open', arguments: [this.resourceUri] };
  }
  get uri() {
    return boardUri(this.host, this.filePath);
  }
}

/** "Files" view: browse and manage the board's filesystem over SFTP. */
export class BoardFilesProvider implements vscode.TreeDataProvider<BoardFileItem> {
  private _onDidChange = new vscode.EventEmitter<BoardFileItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChange.event;
  view?: vscode.TreeView<BoardFileItem>;
  host: string | undefined;
  root = '/root';
  error = '';

  constructor(private fs: BoardFileSystem, private ssh: SshManager) {}

  setHost(host: string | undefined) {
    if (host === this.host) return;
    this.host = host;
    this.refresh();
  }

  setRoot(p: string) {
    this.root = path.posix.normalize(p) || '/';
    this.refresh();
  }

  refresh(item?: BoardFileItem) {
    this.updateDescription();
    this._onDidChange.fire(item);
  }

  private updateDescription() {
    if (this.view) this.view.description = this.host ? `${this.host}:${this.root}` : tr('Not connected', 'ยังไม่ได้เชื่อมต่อ');
  }

  getTreeItem(e: BoardFileItem) {
    return e;
  }

  async getChildren(parent?: BoardFileItem): Promise<BoardFileItem[]> {
    if (!this.host) return [];
    const dir = parent ? parent.filePath : this.root;
    const showHidden = vscode.workspace.getConfiguration('kidbright').get<boolean>('showHiddenFiles', false);
    try {
      const entries = await this.fs.readDirectory(boardUri(this.host, dir));
      this.error = '';
      return entries
        .filter(([n]) => showHidden || !n.startsWith('.'))
        .map(([n, t]) => new BoardFileItem(this.host!, path.posix.join(dir, n), t === vscode.FileType.Directory))
        .sort((a, b) => (a.isDir === b.isDir ? String(a.label).localeCompare(String(b.label)) : a.isDir ? -1 : 1));
    } catch (e) {
      if (!parent) {
        this.error = sshErrorMessage(e);
        if (this.view) this.view.message = tr(`Cannot open files on the board: ${this.error}`, `เปิดไฟล์บนบอร์ดไม่ได้: ${this.error}`);
      }
      return [];
    } finally {
      if (!parent && this.view && !this.error) this.view.message = undefined;
    }
  }
}

function targetDir(provider: BoardFilesProvider, item?: BoardFileItem): string | undefined {
  if (!provider.host) {
    vscode.window.showWarningMessage(tr('Connect a board first to manage its files', 'เชื่อมต่อบอร์ดก่อนจึงจะจัดการไฟล์ได้'));
    return;
  }
  if (!item) return provider.root;
  return item.isDir ? item.filePath : path.posix.dirname(item.filePath);
}

export function registerFileManager(
  ctx: vscode.ExtensionContext,
  ssh: SshManager,
  bfs: BoardFileSystem,
  provider: BoardFilesProvider,
  runCode: (code: string, label: string) => Promise<void>,
) {
  const reg = (id: string, fn: (...a: any[]) => unknown) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));
  const guard = (fn: (...a: any[]) => Promise<unknown>) => async (...a: any[]) => {
    try {
      await fn(...a);
    } catch (e) {
      vscode.window.showErrorMessage(`File Manager: ${sshErrorMessage(e)}`);
    }
  };

  reg('kidbright.files.refresh', () => {
    if (provider.host) ssh.close(provider.host); // reconnect fresh (e.g. after password change)
    provider.refresh();
  });

  reg('kidbright.files.goto', guard(async () => {
    if (!provider.host) return;
    const p = await vscode.window.showInputBox({ prompt: tr('Go to folder on board', 'ไปที่โฟลเดอร์บนบอร์ด'), value: provider.root, placeHolder: '/root' });
    if (p) provider.setRoot(p);
  }));

  reg('kidbright.files.up', () => provider.setRoot(path.posix.dirname(provider.root)));

  reg('kidbright.files.newFile', guard(async (item?: BoardFileItem) => {
    const dir = targetDir(provider, item);
    if (!dir) return;
    const name = await vscode.window.showInputBox({ prompt: tr(`New file in ${dir}`, `สร้างไฟล์ใหม่ใน ${dir}`), placeHolder: 'main.py' });
    if (!name) return;
    const uri = boardUri(provider.host!, path.posix.join(dir, name));
    await bfs.writeFile(uri, new Uint8Array(), { create: true, overwrite: false });
    provider.refresh();
    await vscode.window.showTextDocument(uri);
  }));

  reg('kidbright.files.newFolder', guard(async (item?: BoardFileItem) => {
    const dir = targetDir(provider, item);
    if (!dir) return;
    const name = await vscode.window.showInputBox({ prompt: tr(`New folder in ${dir}`, `สร้างโฟลเดอร์ใหม่ใน ${dir}`) });
    if (!name) return;
    await bfs.createDirectory(boardUri(provider.host!, path.posix.join(dir, name)));
    provider.refresh();
  }));

  reg('kidbright.files.upload', guard(async (item?: BoardFileItem) => {
    const dir = targetDir(provider, item);
    if (!dir) return;
    const files = await vscode.window.showOpenDialog({ canSelectMany: true, canSelectFiles: true, canSelectFolders: false, title: tr(`Upload to ${dir}`, `อัปโหลดไปที่ ${dir}`) });
    if (!files?.length) return;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Uploading to board' }, async (pr) => {
      for (const f of files) {
        pr.report({ message: path.basename(f.fsPath) });
        await vscode.workspace.fs.copy(f, boardUri(provider.host!, path.posix.join(dir, path.basename(f.fsPath))), { overwrite: true });
      }
    });
    provider.refresh();
    vscode.window.setStatusBarMessage(tr(`Uploaded ${files.length} file(s) to ${dir}`, `อัปโหลด ${files.length} ไฟล์ไปที่ ${dir} แล้ว`), 5000);
  }));

  reg('kidbright.files.uploadFolder', guard(async (item?: BoardFileItem) => {
    const dir = targetDir(provider, item);
    if (!dir) return;
    const folders = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, title: tr(`Upload folder to ${dir}`, `อัปโหลดโฟลเดอร์ไปที่ ${dir}`) });
    if (!folders?.[0]) return;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Uploading ${path.basename(folders[0].fsPath)}` }, () =>
      Promise.resolve(vscode.workspace.fs.copy(folders[0], boardUri(provider.host!, path.posix.join(dir, path.basename(folders[0].fsPath))), { overwrite: true })),
    );
    provider.refresh();
  }));

  reg('kidbright.files.download', guard(async (item?: BoardFileItem) => {
    if (!item) return;
    const base = vscode.workspace.workspaceFolders?.[0]?.uri;
    const name = path.posix.basename(item.filePath);
    let dest: vscode.Uri | undefined;
    if (item.isDir) {
      const pick = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, defaultUri: base, openLabel: tr('Download here', 'ดาวน์โหลดมาที่นี่') });
      if (!pick?.[0]) return;
      dest = vscode.Uri.joinPath(pick[0], name);
    } else {
      dest = await vscode.window.showSaveDialog({ defaultUri: base ? vscode.Uri.joinPath(base, name) : undefined, title: tr(`Download ${name}`, `ดาวน์โหลด ${name}`) });
      if (!dest) return;
    }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Downloading ${name}` }, () =>
      Promise.resolve(vscode.workspace.fs.copy(item.uri, dest!, { overwrite: true })),
    );
    const open = await vscode.window.showInformationMessage(tr(`Downloaded to ${dest.fsPath}`, `ดาวน์โหลดไปที่ ${dest.fsPath} แล้ว`), item.isDir ? tr('Show in Windows Explorer', 'เปิดใน Explorer ของ Windows') : tr('Open file', 'เปิดไฟล์'));
    if (open) await vscode.commands.executeCommand(item.isDir ? 'revealFileInOS' : 'vscode.open', dest);
  }));

  reg('kidbright.files.rename', guard(async (item?: BoardFileItem) => {
    if (!item) return;
    const name = await vscode.window.showInputBox({ prompt: tr('New name', 'ชื่อใหม่'), value: path.posix.basename(item.filePath) });
    if (!name || name === path.posix.basename(item.filePath)) return;
    await bfs.rename(item.uri, boardUri(item.host, path.posix.join(path.posix.dirname(item.filePath), name)), { overwrite: false });
    provider.refresh();
  }));

  reg('kidbright.files.delete', guard(async (item?: BoardFileItem) => {
    if (!item) return;
    const ok = await vscode.window.showWarningMessage(
      tr(`Delete ${item.filePath} on the board?${item.isDir ? ' (deletes every file in the folder)' : ''} This cannot be undone`, `ลบ ${item.filePath} บนบอร์ด?${item.isDir ? ' (ลบทุกไฟล์ในโฟลเดอร์)' : ''} กู้คืนไม่ได้`),
      { modal: true },
      tr('Delete', 'ลบ'),
    );
    if (ok !== tr('Delete', 'ลบ')) return;
    await bfs.delete(item.uri, { recursive: true });
    provider.refresh();
  }));

  reg('kidbright.files.run', guard(async (item?: BoardFileItem) => {
    if (!item || item.isDir) return;
    const code = Buffer.from(await bfs.readFile(item.uri)).toString('utf8');
    await runCode(code, item.filePath);
  }));

  reg('kidbright.files.copyPath', async (item?: BoardFileItem) => {
    if (!item) return;
    await vscode.env.clipboard.writeText(item.filePath);
    vscode.window.setStatusBarMessage(tr(`Copied ${item.filePath}`, `คัดลอก ${item.filePath} แล้ว`), 3000);
  });

  reg('kidbright.files.terminalHere', (item?: BoardFileItem) => {
    const dir = targetDir(provider, item);
    if (!dir || !provider.host) return;
    openBoardTerminal(ssh, provider.host, provider.host, dir);
  });

  reg('kidbright.files.setRoot', (item?: BoardFileItem) => {
    if (item?.isDir) provider.setRoot(item.filePath);
  });
}
