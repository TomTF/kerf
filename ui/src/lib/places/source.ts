/** The file something was opened from, as it is kept with it: enough to fetch it again. */
import type { At } from './backend';

export interface Source extends At {
  /** The id of the place, and what it was called. */
  place: string;
  label: string;
  /** Of the file when it was fetched (ms), null if its place does not say. */
  modified: number | null;
  size: number;
}

const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);

export function validFile(x: unknown): x is Source {
  if (!x || typeof x !== 'object') return false;
  const s = x as Record<string, unknown>;
  return typeof s.place === 'string' && typeof s.label === 'string' && typeof s.path === 'string' && (s.ftp === null || typeof s.ftp === 'string') && (s.modified === null || num(s.modified)) && num(s.size);
}

export const sameFile = (a: At, b: At): boolean => a.ftp === b.ftp && a.path === b.path;
/** Nothing was written there since. */
export const sameState = (a: Source, b: Source): boolean => sameFile(a, b) && a.modified !== null && a.modified === b.modified && a.size === b.size;
