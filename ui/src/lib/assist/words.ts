/** Texts that depend on whom Kerf asks: the names on the screen, and why something did not work. */
import { m } from '../i18n/i18n.svelte';
import type { FailureKind } from './backend';
import { assist, hostName, reachOf } from './settings.svelte';

/** Who gets the words: the provider, or an own server by its name. */
export function whoText(): string {
  const p = assist.provider;
  if (!p) return '';
  const name = m().assist.names[p];
  return p === 'other' || p === 'local' ? hostName(assist.address(p)) || name : name;
}

/** How far the words go. */
export function reach(): 'here' | 'network' | 'internet' {
  const p = assist.provider;
  return p === 'other' || p === 'local' ? reachOf(assist.address(p)) : 'internet';
}

export function failureText(kind: Exclude<FailureKind, 'cancelled'>): string {
  const t = m().assist;
  const p = assist.provider;
  if (kind === 'offline' && p === 'local') return t.offlineLocal(whoText());
  if (kind === 'offline' && p === 'other') return t.offlineOther(whoText());
  return t.failure[kind](whoText());
}
