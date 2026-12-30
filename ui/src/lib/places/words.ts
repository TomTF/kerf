/** How days, sizes and other files are called in the lists. */
import { dayText } from '../i18n/day';
import { num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';

/** `Heute`, `Gestern`, else the date. */
export function day(ms: number, inText = false): string {
  const word = dayText(ms, 'date', Date.now(), inText);
  return /\d/.test(word) ? m().cut.day(new Date(ms)) : word;
}
/** With the time as long as that says something: `heute, 09:12`. */
export function moment(ms: number): string {
  const word = day(ms, true);
  if (/\d/.test(word)) return word;
  const d = new Date(ms);
  return `${word}, ${[d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')}`;
}
export function size(bytes: number): string {
  const kb = bytes / 1024;
  if (kb < 1000) return `${num(Math.max(1, Math.round(kb)))} kB`;
  const mb = kb / 1024;
  return `${num(mb, mb < 10 ? 1 : 0)} MB`;
}

/** Programs that write these also write STEP. */
const MODELS = ['SLDPRT', 'SLDASM', 'F3D', 'F3Z', 'IPT', 'IAM', 'CATPART', 'CATPRODUCT', 'FCSTD', 'PRT', 'ASM', 'X_T', 'X_B', 'SAT', 'IGS', 'IGES'];
const SHOWN = 4;

/** The files Kerf does not open: how many, which kinds, and whether models are among them. */
export function others(of: Record<string, number>): { n: number; kinds: string; models: boolean } {
  const all = Object.entries(of).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const names = all.map(([end]) => end).filter((end) => end && end.length <= 8);
  return { n: all.reduce((n, [, k]) => n + k, 0), kinds: names.slice(0, SHOWN).join(', ') + (names.length > SHOWN ? ' …' : ''), models: names.some((e) => MODELS.includes(e)) };
}
