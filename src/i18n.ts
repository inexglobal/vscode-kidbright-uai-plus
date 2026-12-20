import * as vscode from 'vscode';

export type Lang = 'en' | 'th';

/** UI language: setting `kidbright.language` (auto = follow VS Code's display language). Read on every call, so a change applies at once. */
export function lang(): Lang {
  const s = vscode.workspace.getConfiguration('kidbright').get<string>('language', 'auto');
  if (s === 'en' || s === 'th') return s;
  return (vscode.env?.language || 'en').toLowerCase().startsWith('th') ? 'th' : 'en';
}

/** Pick the English or Thai text. */
export function tr(en: string, th: string): string {
  return lang() === 'th' ? th : en;
}
