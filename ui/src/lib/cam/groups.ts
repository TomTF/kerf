/**
 * Parts of one kind on the sheet, for the list in Schneiden: one row per name and template,
 * "Knotenblech 150 × 150 · ×3", instead of one row per piece.
 */
import { stableText } from './fingerprint';
import type { Template } from './types';

export interface PartGroup {
  /** Name and template; the same for every piece of the kind. */
  key: string;
  name: string;
  template: Template;
  /** The pieces, in the order they were put on the sheet (ids only grow). */
  ids: number[];
}

/** Turning a piece on the sheet does not make it another kind, so `rot` is not part of the key. */
export function groupKey(p: { name: string; template: Template }): string {
  return `${p.name}\u0000${stableText(p.template)}`;
}

/** The kinds in the order their first piece appears in `parts`. */
export function groupParts(parts: readonly { id: number; name: string; template: Template }[]): PartGroup[] {
  const groups = new Map<string, PartGroup>();
  for (const p of parts) {
    const key = groupKey(p);
    const g = groups.get(key);
    if (g) g.ids.push(p.id);
    else groups.set(key, { key, name: p.name, template: p.template, ids: [p.id] });
  }
  for (const g of groups.values()) g.ids.sort((a, b) => a - b);
  return [...groups.values()];
}

/** The piece put on the sheet last: what [−] takes away. */
export function lastPlaced(g: PartGroup): number | undefined {
  return g.ids.at(-1);
}

/**
 * The piece a tap on the row selects: the first one, and on the next tap the one after the
 * selected piece, so repeated taps walk through the pieces on the sheet.
 */
export function nextInGroup(g: PartGroup, selected: number | null): number | undefined {
  const at = selected === null ? -1 : g.ids.indexOf(selected);
  return g.ids[(at + 1) % g.ids.length];
}
