/**
 * The tool "Bemaßen": one element tapped is chosen; tapped again, its own size opens (length,
 * diameter, radius); a second element tapped opens the size between the two (distance, or the
 * angle of two lines that meet). Works without "Mehrere wählen".
 */
import { gap, type Ent, type Sketch } from './model';
import type { SizeField, SizeTap } from './sketch.svelte';

/** The size an element has of its own; a free contour has none. */
export function ownField(e: Ent): SizeField | null {
  if (e.kind === 'path') return null;
  return e.kind === 'line' ? 'length' : e.kind === 'circle' ? 'diameter' : 'radius';
}

/** The size between two elements, or null when there is none to give. */
export function pairField(s: Sketch, e: Ent, f: Ent): SizeField | null {
  if (gap(s, e, f)) return 'distance';
  if (e.kind === 'line' && f.kind === 'line') return 'between';
  return null;
}

export interface DimStep {
  /** The element waiting for its partner (or a second tap on itself). */
  first: number | null;
  /** What is chosen now. */
  select: number[];
  /** The size field to open, if any. */
  open: SizeTap | null;
  /** The two tapped elements have no size between them. */
  none: boolean;
}

/** One tap of the tool: `id` the element under the finger, or null for empty space. */
export function dimTap(s: Sketch, first: number | null, id: number | null): DimStep {
  const ent = (x: number | null) => (x === null ? undefined : s.ents.find((e) => e.id === x));
  const e = ent(id);
  if (!e) return { first: null, select: [], open: null, none: false };
  const a = ent(first);
  if (!a) return { first: e.id, select: [e.id], open: null, none: false };
  if (a.id === e.id) {
    const own = ownField(e);
    return { first: null, select: [e.id], open: own && { ids: [e.id], field: own }, none: false };
  }
  const field = pairField(s, a, e);
  if (!field) return { first: e.id, select: [e.id], open: null, none: true };
  return { first: null, select: [a.id, e.id], open: { ids: [a.id, e.id], field }, none: false };
}
