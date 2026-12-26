import type { DocState } from './backend';

export interface Link {
  document: string;
  at: DocState | null;
  tab: string | null;
}

/** The ids in a link copied from the browser; null if it is none, so the text is a name to look for. */
export function parseLink(text: string): Link | null {
  const m = /onshape\.com\/documents\/(?:d\/)?([0-9a-f]{24})(?:\/([wvm])\/([0-9a-f]{24}))?(?:\/e\/([0-9a-f]{24}))?(?![0-9a-z])/i.exec(text);
  if (!m) return null;
  return { document: m[1]!, at: m[2] && m[3] ? { kind: m[2].toLowerCase() as DocState['kind'], id: m[3] } : null, tab: m[4] ?? null };
}

/** A Part Studio, to fetch it again. */
export interface Origin {
  document: string;
  at: DocState;
  tab: string;
  /** The name of the tab. */
  name: string;
  /** The name of the document; empty if it was not asked for. */
  title: string;
}

export const samePlace = (a: Origin, b: Origin): boolean => a.document === b.document && a.tab === b.tab && a.at.id === b.at.id;

/** What the operator calls it: Onshape names every first tab "Part Studio 1", so then the document. */
export const called = (o: Pick<Origin, 'name' | 'title'>): string => (/^Part Studio \d+$/.test(o.name) && o.title ? o.title : o.name);

const str = (x: unknown): x is string => typeof x === 'string';
export const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

export function validOrigin(x: unknown): x is Origin {
  const o = obj(x);
  const at = obj(o.at);
  return str(o.document) && str(o.tab) && str(o.name) && str(o.title) && str(at.id) && ['w', 'v', 'm'].includes(at.kind as string);
}
