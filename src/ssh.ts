import * as vscode from 'vscode';
import { Client, SFTPWrapper, ClientChannel } from 'ssh2';
import { tr } from './i18n';

/** One shared SSH connection per board (host) used by the file manager and the terminal. */
export class SshManager {
  private conns = new Map<string, Promise<{ client: Client; sftp: SFTPWrapper }>>();

  private creds() {
    const cfg = vscode.workspace.getConfiguration('kidbright');
    return { username: cfg.get<string>('sshUser', 'root'), password: cfg.get<string>('sshPassword', 'root') };
  }

  private open(host: string): Promise<{ client: Client; sftp: SFTPWrapper }> {
    const { username, password } = this.creds();
    return new Promise((resolve, reject) => {
      const client = new Client();
      const fail = (err: Error) => {
        this.conns.delete(host);
        client.end();
        reject(err);
      };
      client
        .on('ready', () => {
          client.sftp((err, sftp) => (err ? fail(err) : resolve({ client, sftp })));
        })
        .on('error', fail)
        .on('close', () => this.conns.delete(host))
        .connect({ host, port: 22, username, password, readyTimeout: 8000, keepaliveInterval: 10000 });
    });
  }

  get(host: string) {
    let c = this.conns.get(host);
    if (!c) {
      c = this.open(host);
      this.conns.set(host, c);
    }
    return c;
  }

  async sftp(host: string): Promise<SFTPWrapper> {
    return (await this.get(host)).sftp;
  }

  async shell(host: string, cols: number, rows: number): Promise<ClientChannel> {
    const { client } = await this.get(host);
    return new Promise((resolve, reject) =>
      client.shell({ term: 'xterm-256color', cols, rows }, (err, ch) => (err ? reject(err) : resolve(ch))),
    );
  }

  async exec(host: string, command: string, onData?: (text: string) => void): Promise<string> {
    const { client } = await this.get(host);
    return new Promise((resolve, reject) =>
      client.exec(command, (err, ch) => {
        if (err) return reject(err);
        let out = '';
        const add = (d: Buffer) => {
          const t = d.toString();
          out += t;
          onData?.(t);
        };
        ch.on('data', add);
        ch.stderr.on('data', add);
        ch.on('close', () => resolve(out));
      }),
    );
  }

  close(host?: string) {
    for (const [h, c] of this.conns) {
      if (host && h !== host) continue;
      c.then((x) => x.client.end()).catch(() => undefined);
      this.conns.delete(h);
    }
  }
}

export function sshErrorMessage(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/authentication/i.test(m)) return tr(`${m} (check the password in kidbright.sshPassword, default is root)`, `${m} (ตรวจรหัสผ่านที่ kidbright.sshPassword ค่าเริ่มต้นคือ root)`);
  return m;
}
