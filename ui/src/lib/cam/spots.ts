/** How the spots of a drawing are listed and marked (Design-Konzept 15). */
import type { Spot } from './types';

/** From more spots than this on, they are listed by kind and marked by a dot, without a number. */
export const FEW = 6;

export interface SpotSections {
  /** What one button repairs. */
  auto: Spot[];
  /** What may be meant: only one by one. */
  single: Spot[];
  done: Spot[];
  /** Not cut: lines of no shape, and what was left on purpose. */
  out: Spot[];
  /** Too many to list one by one. */
  many: boolean;
}

export function sections(spots: Spot[]): SpotSections {
  const open = (fix: Spot['fix']) => spots.filter((s) => s.state === 'open' && s.fix === fix);
  const [auto, single] = [open('auto'), open('single')];
  const done = spots.filter((s) => s.state === 'done');
  const out = spots.filter((s) => s.fix === 'none' || s.state === 'left');
  return { auto, single, done, out, many: auto.length + single.length + out.length > FEW };
}

/** Spots of one kind together, in the order they come. */
export function byKind(spots: Spot[]): Spot[][] {
  const groups = new Map<string, Spot[]>();
  for (const s of spots) {
    const key = `${s.kind} ${s.state}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  return [...groups.values()];
}

/** A mark in the picture (px): the spot, and where its number stands. */
export interface Mark {
  ids: number[];
  x: number;
  y: number;
  /** Middle of the number; null: it has none. */
  tag: { x: number; y: number } | null;
}

/** From the middle of the ring to the middle of the number (px). */
const REACH = 41;
/** Numbers closer than this cover each other (px). */
const APART = 44;

/** Few spots: each with its number beside it, where it covers no other and stays in the picture. */
export function numbered(at: { id: number; x: number; y: number }[], w: number, h: number): Mark[] {
  const tags: { x: number; y: number }[] = [];
  return at.map((p) => {
    const places = [-45, 45, -135, 135, 0, 180].map((deg) => {
      const a = (deg * Math.PI) / 180;
      return { x: p.x + REACH * Math.cos(a), y: p.y + REACH * Math.sin(a) };
    });
    const inside = (t: { x: number; y: number }) => t.x > 20 && t.y > 20 && t.x < w - 20 && t.y < h - 20;
    const clear = (t: { x: number; y: number }) =>
      tags.every((o) => Math.hypot(o.x - t.x, o.y - t.y) >= APART) && at.every((o) => o.id === p.id || Math.hypot(o.x - t.x, o.y - t.y) >= 32);
    const tag = places.find((t) => inside(t) && clear(t)) ?? places.find(inside) ?? places[0]!;
    tags.push(tag);
    return { ids: [p.id], x: p.x, y: p.y, tag };
  });
}

/** Many spots: a dot each, those close together as one place to tap. */
export function clustered(at: { id: number; x: number; y: number }[]): Mark[] {
  const marks: Mark[] = [];
  for (const p of at) {
    const near = marks.find((m) => Math.hypot(m.x - p.x, m.y - p.y) < APART + 4);
    if (near) near.ids.push(p.id);
    else marks.push({ ids: [p.id], x: p.x, y: p.y, tag: null });
  }
  return marks;
}
