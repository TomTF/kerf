/**
 * What is in a backup file, as src-tauri/src/backup.rs writes it: packed, the first line says when,
 * where and how much, the rest is the content. The app core makes the files of the folder; here
 * they are read, and made for the web demo, which keeps everything in the browser.
 */
import { readItems } from '../cam/library.svelte';
import { readJob } from '../history/entry';

/** What goes in, with a `.` or `@` after it what is kept for each machine. As in backup.rs. */
export const KEYS = [
  'kerf.library',
  'kerf.gone',
  'kerf.plate',
  'kerf.plate-sources',
  'kerf.sketch',
  'kerf.profile',
  'kerf.cuts',
  'kerf.bending',
  'kerf.photosheet',
  'kerf.form',
  'kerf.laser',
  'kerf.drill',
  'kerf.lang',
  'kerf.theme',
  'kerf.controllerUrl',
  'kerf.thcUrl',
];
export const wanted = (key: string) => KEYS.some((k) => key === k || key.startsWith(`${k}.`) || key.startsWith(`${k}@`));

export interface Head {
  kerf: number;
  /** ms */
  at: number;
  pc: string;
  parts: number;
  jobs: number;
}
export interface Body {
  data: Record<string, string>;
  history: Record<string, string>;
  programs: Record<string, string>;
}

/** `newer`: made by a Kerf that knows more than this one. */
export class BackupError extends Error {
  constructor(readonly kind: 'broken' | 'newer') {
    super(kind);
  }
}

function texts(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object') return {};
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'));
}

export function readBody(text: string): Body {
  try {
    const b = JSON.parse(text) as Partial<Body>;
    if (!b || typeof b.data !== 'object') throw new Error();
    // Whoever made the file: nothing but what belongs into one gets in here.
    return { data: Object.fromEntries(Object.entries(texts(b.data)).filter(([k]) => wanted(k))), history: texts(b.history), programs: texts(b.programs) };
  } catch {
    throw new BackupError('broken');
  }
}

export function headOf(at: number, pc: string, b: Body): Head {
  return { kerf: 1, at, pc, parts: readItems(b.data['kerf.library']).length, jobs: Object.values(b.history).filter((t) => readJob(t)?.sim === false).length };
}

export function packed(h: Head, b: Body): Promise<Blob> {
  const all = new Blob([`${JSON.stringify(h)}\n${JSON.stringify(b)}`]);
  return new Response(all.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

export async function unpacked(file: Blob): Promise<{ head: Head; body: Body }> {
  let text: string;
  try {
    text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } catch {
    throw new BackupError('broken');
  }
  const cut = text.indexOf('\n');
  let head: Head;
  try {
    head = JSON.parse(text.slice(0, cut)) as Head;
    if (typeof head.kerf !== 'number' || typeof head.at !== 'number') throw new Error();
  } catch {
    throw new BackupError('broken');
  }
  if (head.kerf > 1) throw new BackupError('newer');
  return { head: { ...head, pc: String(head.pc ?? '') }, body: readBody(text.slice(cut + 1)) };
}
