/**
 * The free sketch: points, lines, arcs and circles, and the conditions between them
 * (horizontal, length, equal, tangent …). Lines and arcs that meet share their point, so a
 * corner stays closed when the solver moves things.
 */
import type { SketchSeg } from '../cam/types';

export interface Pt {
  id: number;
  x: number;
  y: number;
}

export type Ent =
  | { id: number; kind: 'line'; a: number; b: number }
  /** Counter-clockwise from `a` to `b` around the centre `c`. */
  | { id: number; kind: 'arc'; c: number; a: number; b: number }
  | { id: number; kind: 'circle'; c: number; r: number };

export type Con =
  | { id: number; kind: 'horizontal' | 'vertical'; e: number }
  /** Line length, or radius of an arc or circle (mm). */
  | { id: number; kind: 'length' | 'radius'; e: number; value: number }
  | { id: number; kind: 'equal' | 'parallel' | 'perpendicular'; e: number; f: number }
  /** Line touching a circle, or two circles touching (from inside when `inside`). */
  | { id: number; kind: 'tangent'; e: number; f: number; inside?: boolean }
  /**
   * Degrees. A line against the horizontal (0 … 90, `side` -1 when it rises to the left),
   * or the opening of an arc (0 … 360).
   */
  | { id: number; kind: 'angle'; e: number; value: number; side: 1 | -1 }
  /** Degrees between two lines (0 … 180), at their corner when they meet; `side`: which way round. */
  | { id: number; kind: 'between'; e: number; f: number; value: number; side: 1 | -1 }
  /** mm, as `gap` measures it; `side`: which side of the line the other element stays on. */
  | { id: number; kind: 'distance'; e: number; f: number; value: number; side: 1 | -1 };

export type ConKind = Con['kind'];

/** Omit that keeps the variants of a union apart. */
export type New<T> = T extends unknown ? Omit<T, 'id'> : never;

export interface Sketch {
  pts: Pt[];
  ents: Ent[];
  cons: Con[];
  /** Next free id (points, entities and conditions share it). */
  next: number;
}

export const emptySketch = (): Sketch => ({ pts: [], ents: [], cons: [], next: 1 });

export function point(s: Sketch, id: number): Pt {
  const p = s.pts.find((q) => q.id === id);
  if (!p) throw new Error(`Punkt ${id} fehlt`);
  return p;
}

export function entity(s: Sketch, id: number): Ent | undefined {
  return s.ents.find((e) => e.id === id);
}

export function addPoint(s: Sketch, x: number, y: number): number {
  const id = s.next++;
  s.pts.push({ id, x, y });
  return id;
}

export function addEnt(s: Sketch, e: New<Ent>): number {
  const id = s.next++;
  s.ents.push({ ...e, id } as Ent);
  return id;
}

export function addCon(s: Sketch, c: New<Con>): number {
  const id = s.next++;
  s.cons.push({ ...c, id } as Con);
  return id;
}

/** Drops what refers to missing points or entities (a sketch read from storage). */
export function repair(s: Sketch): Sketch {
  const pts = new Set(s.pts.map((p) => p.id));
  s.ents = s.ents.filter((e) => pointsOf(e).every((id) => pts.has(id)) && (e.kind !== 'circle' || (Number.isFinite(e.r) && e.r > 0)));
  const ents = new Set(s.ents.map((e) => e.id));
  s.cons = s.cons.filter((c) => ents.has(c.e) && (!('f' in c) || ents.has(c.f)));
  return s;
}

/** Replaces point `from` by `to` everywhere and drops lines that shrink to nothing. */
export function mergePoints(s: Sketch, from: number, to: number) {
  const swap = (id: number) => (id === from ? to : id);
  for (const e of s.ents) {
    if (e.kind === 'line') {
      e.a = swap(e.a);
      e.b = swap(e.b);
    } else if (e.kind === 'arc') {
      e.c = swap(e.c);
      e.a = swap(e.a);
      e.b = swap(e.b);
    } else e.c = swap(e.c);
  }
  for (const e of s.ents.filter((x) => x.kind !== 'circle' && x.a === x.b)) removeEnt(s, e.id);
  s.pts = s.pts.filter((p) => p.id !== from);
}

/** Removes an entity, the conditions on it and the points nothing else uses. */
export function removeEnt(s: Sketch, id: number) {
  s.ents = s.ents.filter((e) => e.id !== id);
  s.cons = s.cons.filter((c) => c.e !== id && !('f' in c && c.f === id));
  const used = new Set(s.ents.flatMap(pointsOf));
  s.pts = s.pts.filter((p) => used.has(p.id));
}

export function pointsOf(e: Ent): number[] {
  return e.kind === 'line' ? [e.a, e.b] : e.kind === 'arc' ? [e.c, e.a, e.b] : [e.c];
}

export function radius(s: Sketch, e: Ent): number {
  if (e.kind === 'circle') return e.r;
  if (e.kind === 'arc') {
    const c = point(s, e.c);
    const a = point(s, e.a);
    return Math.hypot(a.x - c.x, a.y - c.y);
  }
  return 0;
}

/** Sweep of an arc, counter-clockwise, 0 … 2π. */
export function sweep(s: Sketch, e: Extract<Ent, { kind: 'arc' }>): number {
  const c = point(s, e.c);
  const a = point(s, e.a);
  const b = point(s, e.b);
  let d = Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
  while (d <= 1e-9) d += 2 * Math.PI;
  while (d > 2 * Math.PI) d -= 2 * Math.PI;
  return d;
}

type Line = Extract<Ent, { kind: 'line' }>;
export const DEG = Math.PI / 180;

/** Signed angle turning from (ux, uy) to (vx, vy), −π … π. */
export function turn(ux: number, uy: number, vx: number, vy: number): number {
  return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
}

/** Point ids of two lines' legs (from, to, from, to): out of the shared point when they meet, else as drawn. */
export function legs(e: Line, f: Line): [number, number, number, number] {
  const shared = [e.a, e.b].find((p) => p === f.a || p === f.b);
  if (shared === undefined) return [e.a, e.b, f.a, f.b];
  return [shared, shared === e.a ? e.b : e.a, shared, shared === f.a ? f.b : f.a];
}

export type GapKind = 'centres' | 'centre-line' | 'lines';

/**
 * Signed distance between two elements: between the centres of two rounds, from a round's
 * centre to a line, or from the middle of line `f` to line `e` (for parallel lines, the distance
 * between them). For a line it is positive on the left of its direction. Shared by the solver
 * and the panel, so both measure the same.
 */
export function gapValue(P: (id: number) => { x: number; y: number }, e: Ent, f: Ent): { kind: GapKind; d: number } {
  if (e.kind !== 'line' && f.kind !== 'line') {
    const m = P(e.c);
    const q = P(f.c);
    return { kind: 'centres', d: Math.hypot(m.x - q.x, m.y - q.y) };
  }
  const line = e.kind === 'line' ? e : (f as Line);
  const other = line === e ? f : e;
  const a = P(line.a);
  const b = P(line.b);
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let q: { x: number; y: number };
  if (other.kind === 'line') {
    const p = P(other.a);
    const r = P(other.b);
    q = { x: (p.x + r.x) / 2, y: (p.y + r.y) / 2 };
  } else q = P(other.c);
  return { kind: other.kind === 'line' ? 'lines' : 'centre-line', d: ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) / l };
}

/**
 * The distance the panel offers between two elements, or null: two lines only when they are
 * parallel and do not meet.
 */
export function gap(s: Sketch, e: Ent, f: Ent): { kind: GapKind; value: number; side: 1 | -1 } | null {
  if (e.id === f.id) return null;
  if (e.kind === 'line' && f.kind === 'line') {
    if ([e.a, e.b].some((p) => p === f.a || p === f.b)) return null;
    const [p, q, r, t] = [e.a, e.b, f.a, f.b].map((id) => point(s, id)) as [Pt, Pt, Pt, Pt];
    const cross = (q.x - p.x) * (t.y - r.y) - (q.y - p.y) * (t.x - r.x);
    if (Math.abs(cross) > 1e-6 * Math.hypot(q.x - p.x, q.y - p.y) * Math.hypot(t.x - r.x, t.y - r.y)) return null;
  }
  const g = gapValue((id) => point(s, id), e, f);
  return { kind: g.kind, value: Math.abs(g.d), side: g.d < 0 ? -1 : 1 };
}

/** Where a distance is drawn: from the middle of `f` (or a centre) square onto the line, or centre to centre. */
export function gapEnds(s: Sketch, e: Ent, f: Ent): { from: { x: number; y: number }; to: { x: number; y: number }; foot?: { a: Pt; b: Pt } } {
  if (e.kind !== 'line' && f.kind !== 'line') return { from: point(s, e.c), to: point(s, f.c) };
  const line = e.kind === 'line' ? e : (f as Line);
  const other = line === e ? f : e;
  const from = other.kind === 'line' ? middle(s, other) : point(s, other.c);
  const a = point(s, line.a);
  const b = point(s, line.b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = ((from.x - a.x) * dx + (from.y - a.y) * dy) / (dx * dx + dy * dy || 1);
  return { from, to: { x: a.x + dx * t, y: a.y + dy * t }, foot: { a, b } };
}

/** A line's angle against the horizontal, 0 … 90°, and which way it rises (1: to the right). */
export function slope(s: Sketch, e: Line): { value: number; side: 1 | -1 } {
  const a = point(s, e.a);
  const b = point(s, e.b);
  const l = (((Math.atan2(b.y - a.y, b.x - a.x) % Math.PI) + Math.PI) % Math.PI) / DEG;
  return l <= 90 + 1e-9 ? { value: l, side: 1 } : { value: 180 - l, side: -1 };
}

/** Angle between two lines, 0 … 180°, at their corner when they meet. */
export function between(s: Sketch, e: Line, f: Line): { value: number; side: 1 | -1 } {
  const [p, q, r, t] = legs(e, f).map((id) => point(s, id)) as [Pt, Pt, Pt, Pt];
  const th = turn(q.x - p.x, q.y - p.y, t.x - r.x, t.y - r.y);
  return { value: Math.abs(th) / DEG, side: th < 0 ? -1 : 1 };
}

export function length(s: Sketch, e: Ent): number {
  if (e.kind === 'line') {
    const a = point(s, e.a);
    const b = point(s, e.b);
    return Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (e.kind === 'arc') return radius(s, e) * sweep(s, e);
  return 2 * Math.PI * e.r;
}

/** Point in the middle of the entity (for labels). */
export function middle(s: Sketch, e: Ent): { x: number; y: number } {
  if (e.kind === 'line') {
    const a = point(s, e.a);
    const b = point(s, e.b);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  const c = point(s, e.c);
  if (e.kind === 'circle') return { x: c.x + e.r * Math.SQRT1_2, y: c.y + e.r * Math.SQRT1_2 };
  const a = point(s, e.a);
  const t = Math.atan2(a.y - c.y, a.x - c.x) + sweep(s, e) / 2;
  const r = radius(s, e);
  return { x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) };
}

/** Distance from (x, y) to the entity's line (mm). */
export function distance(s: Sketch, e: Ent, x: number, y: number): number {
  if (e.kind === 'line') {
    const a = point(s, e.a);
    const b = point(s, e.b);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
    return Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
  }
  const c = point(s, e.c);
  const r = radius(s, e);
  const d = Math.abs(Math.hypot(x - c.x, y - c.y) - r);
  if (e.kind === 'circle') return d;
  const a = point(s, e.a);
  let t = Math.atan2(y - c.y, x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
  while (t < 0) t += 2 * Math.PI;
  if (t <= sweep(s, e)) return d;
  const b = point(s, e.b);
  return Math.min(Math.hypot(x - a.x, y - a.y), Math.hypot(x - b.x, y - b.y));
}

/** Segments for the CAM core: lines, arcs as bulges, circles as two half arcs. */
export function toSegments(s: Sketch): SketchSeg[] {
  const out: SketchSeg[] = [];
  for (const e of s.ents) {
    if (e.kind === 'line') {
      const a = point(s, e.a);
      const b = point(s, e.b);
      out.push({ a: [a.x, a.y], z: [b.x, b.y], b: 0 });
    } else if (e.kind === 'arc') {
      const a = point(s, e.a);
      const b = point(s, e.b);
      out.push({ a: [a.x, a.y], z: [b.x, b.y], b: Math.tan(sweep(s, e) / 4) });
    } else {
      const c = point(s, e.c);
      out.push({ a: [c.x - e.r, c.y], z: [c.x + e.r, c.y], b: 1 });
      out.push({ a: [c.x + e.r, c.y], z: [c.x - e.r, c.y], b: 1 });
    }
  }
  return out;
}

/** Box around everything drawn, or null for an empty sketch. */
export function bounds(s: Sketch): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (s.ents.length === 0) return null;
  let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const add = (x: number, y: number) => {
    b = { minX: Math.min(b.minX, x), minY: Math.min(b.minY, y), maxX: Math.max(b.maxX, x), maxY: Math.max(b.maxY, y) };
  };
  for (const e of s.ents) {
    if (e.kind === 'line') {
      for (const id of [e.a, e.b]) add(point(s, id).x, point(s, id).y);
    } else {
      const c = point(s, e.c);
      const r = radius(s, e);
      add(c.x - r, c.y - r);
      add(c.x + r, c.y + r);
    }
  }
  return b;
}

/** Which conditions fit the selected entities. */
export function possible(s: Sketch, sel: number[]): ConKind[] {
  const es = sel.map((id) => entity(s, id)).filter((e): e is Ent => !!e);
  const [e, f] = es;
  if (es.length === 1 && e?.kind === 'line') return ['horizontal', 'vertical'];
  if (es.length !== 2 || !e || !f) return [];
  const lines = (e.kind === 'line' ? 1 : 0) + (f.kind === 'line' ? 1 : 0);
  if (lines === 2) return ['equal', 'parallel', 'perpendicular'];
  if (lines === 1) return ['tangent'];
  return ['equal', 'tangent'];
}

/** A sample for screenshots: a plate 160 × 90 with a hole and a rounded corner. */
export function sampleSketch(s: Sketch) {
  const p = [addPoint(s, 0, 0), addPoint(s, 160, 0), addPoint(s, 160, 70), addPoint(s, 140, 90), addPoint(s, 0, 90)];
  const l = p.slice(0, 3).map((a, i) => addEnt(s, { kind: 'line', a, b: p[i + 1]! }));
  const top = addEnt(s, { kind: 'line', a: p[3]!, b: p[4]! });
  const left = addEnt(s, { kind: 'line', a: p[4]!, b: p[0]! });
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'vertical', e: l[1]! });
  addCon(s, { kind: 'horizontal', e: top });
  addCon(s, { kind: 'vertical', e: left });
  addCon(s, { kind: 'length', e: l[0]!, value: 160 });
  addCon(s, { kind: 'length', e: left, value: 90 });
  addCon(s, { kind: 'angle', e: l[2]!, value: 45, side: -1 });
  const hole = addEnt(s, { kind: 'circle', c: addPoint(s, 45, 45), r: 15 });
  addCon(s, { kind: 'radius', e: hole, value: 15 });
}
