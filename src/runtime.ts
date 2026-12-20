import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { SshManager } from './ssh';

/** Board runtime = the `maix` Python library installed on the board. */

export async function boardRuntimeVersion(ssh: SshManager, host: string): Promise<string | undefined> {
  const out = await ssh.exec(host, `python3 -c 'from maix import sys; print("RTV", sys.maixpy_version())' 2>/dev/null`);
  return /RTV\s+(\S+)/.exec(out)?.[1];
}

export interface ReleaseWheel {
  version: string;
  name: string;
  url: string;
  size: number;
}

/** Wheel files built for the board (riscv64 / pure python), not for PCs or other board families. */
export function pickBoardWheels(assets: { name: string; browser_download_url: string; size: number }[]) {
  return assets.filter(
    (a) =>
      a.name.endsWith('.whl') &&
      !/x86_64|aarch64|arm64|win|macos|maixcam2/i.test(a.name) &&
      (/riscv64/i.test(a.name) || /py3-none-any|none-any/i.test(a.name)),
  );
}

export async function latestRelease(repo: string): Promise<ReleaseWheel[]> {
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'kidbright-uai-plus-vscode' } });
  if (!r.ok) throw new Error(`GitHub ${r.status}`);
  const j = (await r.json()) as { tag_name: string; assets: { name: string; browser_download_url: string; size: number }[] };
  const version = j.tag_name.replace(/^v/, '');
  return pickBoardWheels(j.assets ?? []).map((a) => ({ version, name: a.name, url: a.browser_download_url, size: a.size }));
}

export async function download(url: string, dest: string, progress?: (pct: number) => void) {
  const r = await fetch(url, { headers: { 'User-Agent': 'kidbright-uai-plus-vscode' } });
  if (!r.ok || !r.body) throw new Error(`download ${r.status}`);
  const total = Number(r.headers.get('content-length')) || 0;
  const chunks: Buffer[] = [];
  let got = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
    got += value.length;
    if (total) progress?.(Math.round((got / total) * 100));
  }
  fs.writeFileSync(dest, Buffer.concat(chunks));
}

/** Upload a .whl to the board and pip-install it. Returns the tail of pip's output. */
export async function installWheel(ssh: SshManager, host: string, file: string): Promise<{ ok: boolean; log: string }> {
  const remote = `/tmp/${path.basename(file)}`;
  const sftp = await ssh.sftp(host);
  await new Promise<void>((resolve, reject) => sftp.fastPut(file, remote, (e) => (e ? reject(e) : resolve())));
  const out = await ssh.exec(host, `python3 -m pip install --no-deps --force-reinstall --no-index "${remote}" 2>&1; echo "PIP_EXIT $?"; rm -f "${remote}"`);
  const ok = /PIP_EXIT 0/.test(out);
  return { ok, log: out.replace(/PIP_EXIT \d+\s*$/, '').trim() };
}
