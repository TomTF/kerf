/**
 * Parts of one kind on the sheet, for the list in Schneiden: one row per name and geometry,
 * "Knotenblech 150 × 150 · ×3", instead of one row per piece.
 */
import { hashText, stableText } from './fingerprint';
import type { Template } from './types';

export interface PartGroup {
  /** Name and template; the same for every piece of the kind. */
  key: string;
  name: string;
  template: Template;
  /** The pieces, in the order they were put on the sheet (ids only grow). */
  ids: number[];
  /**
   * 1, 2 … when other kinds have the same name but another geometry (two DXF parts both called
   * "Halter"), so their rows can be told apart; undefined when the name is unique.
   */
  variant?: number;
}

/**
 * Name and a hash of the geometry (template numbers, or every vertex of a drawn shape). Turning a
 * piece on the sheet does not make it another kind, so `rot` is not part of the key.
 */
export function groupKey(p: { name: string; template: Template }): string {
  return `${p.name}\u0000${hashText(stableText(p.template))}`;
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
  const list = [...groups.values()];
  const byName = new Map<string, PartGroup[]>();
  for (const g of list) {
    g.ids.sort((a, b) => a - b);
    byName.set(g.name, [...(byName.get(g.name) ?? []), g]);
  }
  for (const same of byName.values()) if (same.length > 1) same.forEach((g, i) => (g.variant = i + 1));
  return list;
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
