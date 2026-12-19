import * as vscode from 'vscode';
import * as path from 'path';
import { SFTPWrapper, Stats } from 'ssh2';
import { SshManager } from './ssh';

/** URIs look like kidbright://<board-ip>/root/main.py */
export const SCHEME = 'kidbright';
export const boardUri = (host: string, p: string) => vscode.Uri.from({ scheme: SCHEME, authority: host, path: p });

function toFsError(e: any, uri: vscode.Uri): Error {
  const code = e?.code;
  if (code === 2) return vscode.FileSystemError.FileNotFound(uri);
  if (code === 3) return vscode.FileSystemError.NoPermissions(uri);
  if (code === 4 && /exist/i.test(e?.message ?? '')) return vscode.FileSystemError.FileExists(uri);
  return e instanceof Error ? e : new Error(String(e));
}

const call = <T>(fn: (cb: (err: any, r?: T) => void) => void) =>
  new Promise<T>((resolve, reject) => fn((err, r) => (err ? reject(err) : resolve(r as T))));

/** FileSystemProvider so board files can be opened, edited and saved like local ones. */
export class BoardFileSystem implements vscode.FileSystemProvider {
  private _emitter = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this._emitter.event;

  constructor(private ssh: SshManager) {}

  private sftp(uri: vscode.Uri): Promise<SFTPWrapper> {
    return this.ssh.sftp(uri.authority);
  }

  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  }

  static toStat(s: Stats): vscode.FileStat {
    return {
      type: s.isDirectory() ? vscode.FileType.Directory : s.isSymbolicLink() ? vscode.FileType.SymbolicLink : vscode.FileType.File,
      ctime: s.mtime * 1000,
      mtime: s.mtime * 1000,
      size: s.size,
    };
  }

  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    const sftp = await this.sftp(uri);
    try {
      return BoardFileSystem.toStat(await call<Stats>((cb) => sftp.stat(uri.path, cb)));
    } catch (e) {
      throw toFsError(e, uri);
    }
  }

  async readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
    const sftp = await this.sftp(uri);
    try {
      const list = await call<any[]>((cb) => sftp.readdir(uri.path, cb));
      return list.map((e) => {
        const isDir = (e.attrs.mode & 0o170000) === 0o040000;
        const isLink = (e.attrs.mode & 0o170000) === 0o120000;
        return [e.filename, isDir ? vscode.FileType.Directory : isLink ? vscode.FileType.SymbolicLink : vscode.FileType.File];
      });
    } catch (e) {
      throw toFsError(e, uri);
    }
  }

  async readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const sftp = await this.sftp(uri);
    try {
      return await call<Buffer>((cb) => sftp.readFile(uri.path, cb));
    } catch (e) {
      throw toFsError(e, uri);
    }
  }

  async writeFile(uri: vscode.Uri, content: Uint8Array, opts: { create: boolean; overwrite: boolean }): Promise<void> {
    const sftp = await this.sftp(uri);
    let exists = true;
    try {
      await call((cb) => sftp.stat(uri.path, cb));
    } catch {
      exists = false;
    }
    if (!exists && !opts.create) throw vscode.FileSystemError.FileNotFound(uri);
    if (exists && !opts.overwrite) throw vscode.FileSystemError.FileExists(uri);
    try {
      await call((cb) => sftp.writeFile(uri.path, Buffer.from(content), cb));
    } catch (e) {
      throw toFsError(e, uri);
    }
    this._emitter.fire([{ type: exists ? vscode.FileChangeType.Changed : vscode.FileChangeType.Created, uri }]);
  }

  async createDirectory(uri: vscode.Uri): Promise<void> {
    const sftp = await this.sftp(uri);
    try {
      await call((cb) => sftp.mkdir(uri.path, cb));
    } catch (e) {
      throw toFsError(e, uri);
    }
    this._emitter.fire([{ type: vscode.FileChangeType.Created, uri }]);
  }

  async delete(uri: vscode.Uri, opts: { recursive: boolean }): Promise<void> {
    const sftp = await this.sftp(uri);
    const rm = async (p: string) => {
      const st = await call<Stats>((cb) => sftp.lstat(p, cb));
      if (st.isDirectory()) {
        if (!opts.recursive) throw vscode.FileSystemError.NoPermissions('folder is not empty');
        const list = await call<any[]>((cb) => sftp.readdir(p, cb));
        for (const e of list) await rm(path.posix.join(p, e.filename));
        await call((cb) => sftp.rmdir(p, cb));
      } else {
        await call((cb) => sftp.unlink(p, cb));
      }
    };
    try {
      await rm(uri.path);
    } catch (e) {
      throw toFsError(e, uri);
    }
    this._emitter.fire([{ type: vscode.FileChangeType.Deleted, uri }]);
  }

  async rename(oldUri: vscode.Uri, newUri: vscode.Uri, opts: { overwrite: boolean }): Promise<void> {
    const sftp = await this.sftp(oldUri);
    if (!opts.overwrite) {
      const exists = await call((cb) => sftp.stat(newUri.path, cb)).then(() => true, () => false);
      if (exists) throw vscode.FileSystemError.FileExists(newUri);
    }
    try {
      await call((cb) => sftp.rename(oldUri.path, newUri.path, cb));
    } catch (e) {
      throw toFsError(e, oldUri);
    }
    this._emitter.fire([{ type: vscode.FileChangeType.Deleted, uri: oldUri }, { type: vscode.FileChangeType.Created, uri: newUri }]);
  }
}
