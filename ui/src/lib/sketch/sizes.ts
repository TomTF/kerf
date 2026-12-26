/**
 * The sizes of a sketch one by one: which came from a photo and were not checked yet, what each
 * is called and where it lies, so they can be gone through in turn.
 */
import { boxAround } from './free';
import { distanceSide, elementKind } from './hints';
import { alike, bounds, entity, isHelp, total, type Con, type Pattern, type PatternSize, type Sketch } from './model';
import { circleAt } from './pattern';
import type { SizeField } from './sketch.svelte';

/** What a size is called in a sentence of its own ("Breite", "Abstand von links"). */
export type SizeName = 'width' | 'height' | 'length' | 'diameter' | 'radius' | 'angle' | 'centres' | 'apart' | 'left' | 'right' | 'bottom' | 'top' | PatternSize;

export interface Size {
  /** Stays the same while the size is there: `c4` a condition, `p7:dx` a pattern, `e3` a free contour. */
  key: string;
  /** The elements it belongs to, lit while it is asked for. */
  ids: number[];
  pat?: number;
  field: SizeField | PatternSize;
  name: SizeName;
  value: number;
}

/** How many places a size of this element holds for: those held equal, with the copies of their patterns. */
export function places(s: Sketch, e: number): number {
  return alike(s, e).reduce((n, id) => {
    const p = s.pats.find((x) => x.of.includes(id));
    return n + (p ? total(p) - p.skip.length : 1);
  }, 0);
}

/** A condition with a value as a size of the sketch. */
export function sizeOf(s: Sketch, c: Con): Size | null {
  const e = entity(s, c.e);
  if (!e || !('value' in c)) return null;
  const own = { key: `c${c.id}`, ids: [c.e], value: c.value };
  const kind = elementKind(s, e);
  if (c.kind === 'length') return { ...own, field: 'length', name: kind === 'horizontal' || kind === 'vertical' ? overall(s, kind === 'horizontal', c.value) ?? 'length' : 'length' };
  if (c.kind === 'radius') return e.kind === 'circle' ? { ...own, field: 'diameter', name: 'diameter', value: c.value * 2 } : { ...own, field: 'radius', name: 'radius' };
  if (c.kind === 'angle') return { ...own, field: e.kind === 'arc' ? 'sweep' : 'slope', name: 'angle' };
  if (c.kind !== 'between' && c.kind !== 'distance') return null;
  const two = { ...own, ids: [c.e, c.f] };
  if (c.kind === 'between') return { ...two, field: 'between', name: 'angle' };
  return { ...two, field: 'distance', name: across(s, c) ?? distanceSide(s, c) ?? (e.kind !== 'line' && entity(s, c.f)?.kind !== 'line' ? 'centres' : 'apart') };
}

/** A distance from one side of the drawing to the other is its width or height. */
function across(s: Sketch, c: Extract<Con, { kind: 'distance' }>): 'width' | 'height' | null {
  if (entity(s, c.e)?.kind !== 'line' || entity(s, c.f)?.kind !== 'line') return null;
  const side = distanceSide(s, c);
  return side && overall(s, side === 'left' || side === 'right', c.value);
}

/** Whether `v` is all the drawing measures that way. */
function overall(s: Sketch, flat: boolean, v: number): 'width' | 'height' | null {
  const b = bounds({ ...s, ents: s.ents.filter((e) => !isHelp(e)) });
  return !b || Math.abs((flat ? b.maxX - b.minX : b.maxY - b.minY) - v) > 1e-3 ? null : flat ? 'width' : 'height';
}

/** The size `which` of a pattern (mm). */
export function patternSize(s: Sketch, p: Pattern, which: PatternSize): number | null {
  if (which === 'd') return p.kind === 'circle' ? circleAt(s, p).r * 2 : null;
  if (p.kind === 'row') return which === 'step' && p.spread === 'step' ? p.step : null;
  return p.kind === 'grid' && which !== 'step' ? p[which] : null;
}

/** The sizes that came from a photo and were neither typed nor confirmed since: overall sizes first, the rest as drawn. */
export function unchecked(s: Sketch): Size[] {
  const free = s.ents.flatMap((e): Size[] => {
    if (e.kind !== 'path' || !e.from) return [];
    const b = boxAround(s, e);
    return [{ key: `e${e.id}`, ids: [e.id], field: 'width', name: 'width', value: b.maxX - b.minX }];
  });
  const set = s.cons.flatMap((c) => (c.from ? (sizeOf(s, c) ?? []) : []));
  const pats = s.pats.flatMap((p) =>
    (p.from ?? []).flatMap((which): Size[] => {
      const value = patternSize(s, p, which);
      return value === null ? [] : [{ key: `p${p.id}:${which}`, ids: [...p.of], pat: p.id, field: which, name: which, value }];
    }),
  );
  const rank = (z: Size) => (z.name === 'width' || z.name === 'height' ? 0 : 1);
  return [...free, ...set, ...pats].sort((a, b) => rank(a) - rank(b));
}

/** "14 stimmt": the size stays as it is and no longer counts as unchecked. */
export function settle(s: Sketch, key: string) {
  const id = Number.parseInt(key.slice(1));
  const c = key.startsWith('c') ? s.cons.find((x) => x.id === id) : undefined;
  if (c) delete c.from;
  const e = key.startsWith('e') ? entity(s, id) : undefined;
  if (e?.kind === 'path') delete e.from;
  const p = key.startsWith('p') ? s.pats.find((x) => x.id === id) : undefined;
  if (p) typed(p, [key.split(':')[1] as PatternSize]);
}

/** These sizes of a pattern are the operator's own now. */
export function typed(p: Pattern, which: PatternSize[]) {
  const left = (p.from ?? []).filter((k) => !which.includes(k));
  if (left.length) p.from = left;
  else delete p.from;
}
