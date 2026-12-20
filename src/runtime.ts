import { SshManager } from './ssh';

/** Version of the `maix` Python library on the board. */
export async function boardRuntimeVersion(ssh: SshManager, host: string): Promise<string | undefined> {
  const out = await ssh.exec(host, `python3 -c 'from maix import sys; print("RTV", sys.maixpy_version())' 2>/dev/null`);
  return /RTV\s+(\S+)/.exec(out)?.[1];
}
