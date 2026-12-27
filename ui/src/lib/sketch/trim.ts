/**
 * "Kürzen" (Design-Konzept 20b): the piece of a line, arc or circle between its two next crossings
 * goes. What stays keeps its direction and its radius; ends that come to lie on the same spot are
 * joined, so an outline trimmed all round closes.
 */
import { tidyCorners } from './corners';
import { addCon, addEnt, addPoint, between, dropUnused, entity, isHelp, pathSegs, point, radius, removeEnt, sweep, type Con, type Ent, type New, type Sized, type Sketch } from './model';
import type { SketchSeg } from '../cam/types';

type XY = { x: number; y: number };
/** A line from `a` to `z`, or an arc: centre, radius, start and counter-clockwise sweep. */
type Curve = { a: XY; z: XY } | { c: XY; r: number; from: number; sw: number };

const FULL = 2 * Math.PI;
/** Closer than this to an end counts as the end (mm). */
const NEAR = 1e-4;
const turn = (t: number) => ((t % FULL) + FULL) % FULL;

function curveOf(s: Sketch, e: Sized): Curve {
  if (e.kind === 'line') return { a: point(s, e.a), z: point(s, e.b) };
  const c = point(s, e.c);
  if (e.kind === 'circle') return { c, r: e.r, from: 0, sw: FULL };
  const a = point(s, e.a);
  return { c, r: radius(s, e), from: Math.atan2(a.y - c.y, a.x - c.x), sw: sweep(s, e) };
}

/** A side of a free contour as a curve. */
function segCurve(g: SketchSeg): Curve {
  const [a, z] = [{ x: g.a[0], y: g.a[1] }, { x: g.z[0], y: g.z[1] }];
  if (!g.b) return { a, z };
  const k = (1 - g.b * g.b) / (4 * g.b);
  const c = { x: (a.x + z.x) / 2 - (z.y - a.y) * k, y: (a.y + z.y) / 2 + (z.x - a.x) * k };
  const start = g.b > 0 ? a : z;
  return { c, r: Math.hypot(a.x - c.x, a.y - c.y), from: Math.atan2(start.y - c.y, start.x - c.x), sw: 4 * Math.atan(Math.abs(g.b)) };
}

const lengthOf = (k: Curve) => ('a' in k ? Math.hypot(k.z.x - k.a.x, k.z.y - k.a.y) : k.r * k.sw);

/** Where along the curve a point on it lies (mm from its start), or null when it is beyond the ends. */
function along(k: Curve, q: XY): number | null {
  const l = lengthOf(k);
  let t: number;
  if ('a' in k) t = ((q.x - k.a.x) * (k.z.x - k.a.x) + (q.y - k.a.y) * (k.z.y - k.a.y)) / (l || 1);
  else {
    t = turn(Math.atan2(q.y - k.c.y, q.x - k.c.x) - k.from) * k.r;
    if (t > l + NEAR && FULL * k.r - t < NEAR) t = 0;
  }
  return t < -NEAR || t > l + NEAR ? null : Math.max(0, Math.min(l, t));
}

export function at(k: Curve, t: number): XY {
  if ('a' in k) {
    const l = lengthOf(k) || 1;
    return { x: k.a.x + ((k.z.x - k.a.x) * t) / l, y: k.a.y + ((k.z.y - k.a.y) * t) / l };
  }
  const w = k.from + t / k.r;
  return { x: k.c.x + k.r * Math.cos(w), y: k.c.y + k.r * Math.sin(w) };
}

/** Where two curves meet or touch. */
function meet(k: Curve, o: Curve): XY[] {
  let out: XY[] = [];
  if ('a' in k && 'a' in o) {
    const [ux, uy, vx, vy] = [k.z.x - k.a.x, k.z.y - k.a.y, o.z.x - o.a.x, o.z.y - o.a.y];
    const d = ux * vy - uy * vx;
    // Side by side: an end of one that lies on the other.
    if (Math.abs(d) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) out = [o.a, o.z].filter((q) => Math.abs(ux * (q.y - k.a.y) - uy * (q.x - k.a.x)) < NEAR * Math.hypot(ux, uy));
    else {
      const t = ((o.a.x - k.a.x) * vy - (o.a.y - k.a.y) * vx) / d;
      out = [{ x: k.a.x + ux * t, y: k.a.y + uy * t }];
    }
  } else if ('a' in k || 'a' in o) {
    const [l, c] = ('a' in k ? [k, o] : [o, k]) as [Extract<Curve, { a: XY }>, Extract<Curve, { c: XY }>];
    const n = Math.hypot(l.z.x - l.a.x, l.z.y - l.a.y) || 1;
    const [ux, uy] = [(l.z.x - l.a.x) / n, (l.z.y - l.a.y) / n];
    const f = (c.c.x - l.a.x) * ux + (c.c.y - l.a.y) * uy;
    const foot = { x: l.a.x + ux * f, y: l.a.y + uy * f };
    const h = c.r * c.r - (foot.x - c.c.x) ** 2 - (foot.y - c.c.y) ** 2;
    if (h < -2 * c.r * NEAR) return [];
    const w = h < 2 * c.r * NEAR * NEAR ? 0 : Math.sqrt(h);
    out = (w ? [-w, w] : [0]).map((q) => ({ x: foot.x + ux * q, y: foot.y + uy * q }));
  } else {
    const d = Math.hypot(o.c.x - k.c.x, o.c.y - k.c.y);
    // Round one centre with one radius: only the ends of an arc can cut.
    if (d < NEAR) out = Math.abs(k.r - o.r) < NEAR && o.sw < FULL ? [at(o, 0), at(o, lengthOf(o))] : [];
    else {
      if (d > k.r + o.r + NEAR || d < Math.abs(k.r - o.r) - NEAR) return [];
      const m = (d * d + k.r * k.r - o.r * o.r) / (2 * d);
      const w = Math.sqrt(Math.max(0, k.r * k.r - m * m));
      const [ux, uy] = [(o.c.x - k.c.x) / d, (o.c.y - k.c.y) / d];
      out = (w < NEAR ? [0] : [-w, w]).map((q) => ({ x: k.c.x + ux * m - uy * q, y: k.c.y + uy * m + ux * q }));
    }
  }
  return out.filter((q) => along(k, q) !== null && along(o, q) !== null);
}

/** The piece of an element between its next crossings, in mm along it; `whole`: nothing crosses, it goes altogether. */
export interface Piece {
  ent: number;
  from: number;
  to: number;
  whole: boolean;
}

/** The piece of element `id` nearest to `p`; null for what cannot be trimmed (a free contour). */
export function pieceAt(s: Sketch, id: number, p: XY): Piece | null {
  const e = entity(s, id);
  if (!e || e.kind === 'path') return null;
  const k = curveOf(s, e);
  const l = lengthOf(k);
  const cuts: number[] = [];
  for (const o of s.ents) {
    if (o.id === id || isHelp(o)) continue;
    for (const c of o.kind === 'path' ? pathSegs(s, o).map(segCurve) : [curveOf(s, o)]) for (const q of meet(k, c)) cuts.push(along(k, q)!);
  }
  cuts.sort((a, b) => a - b);
  const own = cuts.filter((t, i) => i === 0 || t - cuts[i - 1]! > NEAR);
  // The finger's place on the element: beside a line square onto it, on a round by its direction.
  let t: number;
  if ('a' in k) t = Math.max(0, Math.min(l, ((p.x - k.a.x) * (k.z.x - k.a.x) + (p.y - k.a.y) * (k.z.y - k.a.y)) / (l || 1)));
  else {
    t = turn(Math.atan2(p.y - k.c.y, p.x - k.c.x) - k.from) * k.r;
    // Beyond an arc's ends: the nearer one.
    if (t > l) t = t - l < FULL * k.r - t ? l : 0;
  }
  if (e.kind === 'circle') {
    if (own.length > 1 && l - own[own.length - 1]! + own[0]! < NEAR) own.pop();
    if (own.length < 2) return { ent: id, from: 0, to: l, whole: true };
    const i = own.findIndex((x) => x > t);
    const to = i < 0 ? own[0]! + l : own[i]!;
    const from = i < 0 ? own[own.length - 1]! : i === 0 ? own[own.length - 1]! - l : own[i - 1]!;
    return { ent: id, from, to, whole: false };
  }
  const marks = [0, ...own.filter((x) => x > NEAR && x < l - NEAR), l];
  const i = Math.max(1, marks.findIndex((x) => x >= t));
  const [from, to] = [marks[i - 1]!, marks[i]!];
  return { ent: id, from, to, whole: from === 0 && to === l };
}

/** Points along the piece, for the drawing. */
export function pieceTrace(s: Sketch, p: Piece): XY[] {
  const k = curveOf(s, entity(s, p.ent) as Sized);
  const n = 'a' in k ? 1 : Math.max(2, Math.ceil(((p.to - p.from) / k.r) * 18));
  return Array.from({ length: n + 1 }, (_, i) => at(k, p.from + ((p.to - p.from) * i) / n));
}

/** Takes the piece away. Sizes that belonged to it go with it. */
export function trim(s: Sketch, p: Piece) {
  const e = entity(s, p.ent);
  if (!e || e.kind === 'path') return;
  if (p.whole) {
    removeEnt(s, e.id);
    tidyCorners(s);
    return;
  }
  const k = curveOf(s, e);
  const l = lengthOf(k);
  /** The end of another element there, or a new point. */
  const end = (t: number): number => {
    const q = at(k, t);
    const used = new Set(s.ents.flatMap((x) => (x.kind === 'line' || x.kind === 'arc' ? [x.a, x.b] : [])));
    return s.pts.find((o) => used.has(o.id) && Math.hypot(o.x - q.x, o.y - q.y) < NEAR)?.id ?? addPoint(s, q.x, q.y);
  };
  const cons = s.cons;
  // Its copies would be open shapes; a mirrored half may well be one.
  s.pats = s.pats.filter((x) => x.kind === 'mirror' || !x.of.includes(e.id));
  if (e.kind === 'circle') {
    const arc: Ent = { id: e.id, kind: 'arc', c: e.c, a: end(p.to % l), b: end(((p.from % l) + l) % l) };
    s.ents = s.ents.map((x) => (x.id === e.id ? arc : x));
    return;
  }
  const [first, last] = [e.a, e.b];
  const left = p.from > NEAR ? end(p.from) : null;
  const right = p.to < l - NEAR ? end(p.to) : null;
  if (left !== null) e.b = left;
  else e.a = right!;
  let more: number | null = null;
  if (left !== null && right !== null) {
    more = addEnt(s, e.kind === 'line' ? { kind: 'line', a: right, b: last } : { kind: 'arc', c: e.c, a: right, b: last });
    for (const m of s.pats) if (m.kind === 'mirror' && m.of.includes(e.id)) m.of.push(more);
  }
  const line = e.kind === 'line';
  /** Whether the condition holds two elements together at their shared end that is no longer there. */
  const parted = (c: Con) => {
    if (!('f' in c)) return false;
    const o = entity(s, c.e === e.id ? c.f : c.e);
    if (!o || o.kind === 'circle' || o.kind === 'path') return false;
    return [first, last].some((q) => (o.a === q || o.b === q) && e.a !== q && e.b !== q);
  };
  const out: Con[] = [];
  const extra: New<Con>[] = [];
  for (const c of cons) {
    const mine = c.e === e.id || ('f' in c && c.f === e.id);
    if (!mine) {
      out.push(c);
      continue;
    }
    // The length of the line, the opening of the arc: they were the whole one's.
    if (c.kind === 'length' || (line && c.kind === 'equal') || (!line && c.kind === 'angle')) continue;
    if (c.kind === 'tangent' && parted(c)) {
      // The other half has that end now.
      if (more !== null) extra.push({ kind: 'tangent', e: c.e === e.id ? more : c.e, f: c.f === e.id ? more : c.f });
      continue;
    }
    if (c.kind === 'between') {
      const [x, y] = [entity(s, c.e), entity(s, c.f)];
      if (x?.kind === 'line' && y?.kind === 'line') out.push({ ...c, ...between(s, x, y) });
      continue;
    }
    if (c.kind === 'distance' && line) {
      // Measured from the middle of `f`: on a line square to the other this moved.
      const other = entity(s, c.e === e.id ? c.f : c.e);
      if (other?.kind === 'line' && !level(s, e, other)) continue;
    }
    out.push(c);
  }
  s.cons = out;
  for (const c of extra) addCon(s, c);
  if (more !== null) {
    if (line) {
      const held = s.cons.find((c) => c.e === e.id && (c.kind === 'horizontal' || c.kind === 'vertical'));
      addCon(s, held ? ({ kind: held.kind, e: more } as New<Con>) : { kind: 'parallel', e: e.id, f: more });
      // Still one straight line.
      addCon(s, { kind: 'distance', e: e.id, f: more, value: 0, side: 1 });
    } else addCon(s, { kind: 'equal', e: e.id, f: more });
  }
  dropUnused(s);
  tidyCorners(s);
}

/** Two lines side by side. */
function level(s: Sketch, e: Extract<Ent, { kind: 'line' }>, f: Extract<Ent, { kind: 'line' }>): boolean {
  const [a, b, c, d] = [point(s, e.a), point(s, e.b), point(s, f.a), point(s, f.b)];
  const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  return Math.abs(ux * vy - uy * vx) < 1e-6 * Math.hypot(ux, uy) * Math.hypot(vx, vy);
}

/** A distance of 0 that only keeps two pieces of one line in line: nothing to read or to type. */
export const silent = (s: Sketch, c: Con): boolean => c.kind === 'distance' && c.value === 0 && entity(s, c.e)?.kind === 'line' && entity(s, c.f)?.kind === 'line';
