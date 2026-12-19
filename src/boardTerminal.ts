import * as vscode from 'vscode';
import { ClientChannel } from 'ssh2';
import { SshManager, sshErrorMessage } from './ssh';

/** Integrated terminal running a shell on the board over SSH (no external ssh.exe, no password prompt). */
export function openBoardTerminal(ssh: SshManager, host: string, name: string, cwd?: string) {
  const write = new vscode.EventEmitter<string>();
  const close = new vscode.EventEmitter<number | void>();
  let ch: ClientChannel | undefined;
  let size = { cols: 80, rows: 24 };

  const pty: vscode.Pseudoterminal = {
    onDidWrite: write.event,
    onDidClose: close.event,
    open: async (dims) => {
      if (dims) size = { cols: dims.columns, rows: dims.rows };
      write.fire(`\x1b[90mConnecting to ${host}...\x1b[0m\r\n`);
      try {
        ch = await ssh.shell(host, size.cols, size.rows);
      } catch (e) {
        write.fire(`\x1b[31m${sshErrorMessage(e)}\x1b[0m\r\n`);
        close.fire(1);
        return;
      }
      ch.on('data', (d: Buffer) => write.fire(d.toString('utf8')));
      ch.stderr.on('data', (d: Buffer) => write.fire(d.toString('utf8')));
      ch.on('close', () => close.fire(0));
      if (cwd) ch.write(`cd '${cwd.replace(/'/g, "'\\''")}'\n`);
    },
    close: () => ch?.end(),
    handleInput: (data) => ch?.write(data),
    setDimensions: (d) => {
      size = { cols: d.columns, rows: d.rows };
      ch?.setWindow(d.rows, d.columns, 0, 0);
    },
  };
  const term = vscode.window.createTerminal({ name: `${name} (board)`, pty, iconPath: new vscode.ThemeIcon('terminal-linux') });
  term.show();
  return term;
}
