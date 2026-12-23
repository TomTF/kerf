/**
 * Geometry of a free contour ("Freie Kontur"): a closed outline given by its corners, for shapes
 * nobody would describe by lengths and angles (animals, letters, traced drawings). A corner can
 * be rounded, a side can be an arc. Nothing holds the corners but themselves: moving one changes
 * its two sides and nothing else.
 */
import type { SketchSeg } from '../cam/types';

type XY = { x: number; y: number };
/** Looks up a point by its id. */
type At = (id: number) => XY;

/** How a corner is rounded: a radius (mm), 0 for a sharp one; `soft`: as round as its sides leave room for. */
export type Round = number | 'soft';

export interface Contour {
  /** Its corners in order, ids of points. */
  v: number[];
  /** What rounds each corner. */
  r: Round[];
  /** Bulge of the side after each corner, tan(sweep / 4) and positive counter-clockwise; 0: straight. */
  b: number[];
}

export interface Rounding {
  /** From the corner to where the arc starts and ends (mm). */
  t: number;
  /** The radius there is room for: at most the one set. */
  r: number;
  /** How far the outline turns there (radians, positive to the left). */
  turn: number;
}

/** A soft corner that would come off the corner by less than this stays one: nobody sees it (mm). */
const UNSEEN = 0.01;

/**
 * How each corner is rounded. Only between straight sides; where two corners share a side that is
 * too short for both, both give way, so the outline stays closed while a corner is dragged. Set
 * radii come first, soft corners share what is left: the one that turns further gets more of the
 * side, so one that hardly turns takes no curve from its neighbour. Half of it next to a sharp one.
 */
export function roundings(at: At, e: Contour): Rounding[] {
  const n = e.v.length;
  const q = e.v.map(at);
  const side = q.map((p, i) => Math.hypot(q[(i + 1) % n]!.x - p.x, q[(i + 1) % n]!.y - p.y));
  const bends = (i: number, turn: number) => !e.b[(i + n - 1) % n] && !e.b[i] && Math.abs(turn) > 1e-6 && Math.abs(turn) < Math.PI - 1e-6;
  const want = q.map((p, i): Rounding => {
    const o = (i + n - 1) % n;
    const a = q[o]!;
    const z = q[(i + 1) % n]!;
    const turn = Math.atan2((p.x - a.x) * (z.y - p.y) - (p.y - a.y) * (z.x - p.x), (p.x - a.x) * (z.x - p.x) + (p.y - a.y) * (z.y - p.y));
    const r = e.r[i]!;
    if (r === 'soft' || !(r > 0) || !bends(i, turn)) return { t: 0, r: 0, turn };
    return { t: r * Math.tan(Math.abs(turn) / 2), r, turn };
  });
  const room = side.map((l, i) => {
    const both = want[i]!.t + want[(i + 1) % n]!.t;
    return both > l ? l / both : 1;
  });
  const set = want.map((w, i) => {
    const k = Math.min(room[(i + n - 1) % n]!, room[i]!);
    return { t: w.t * k, r: w.r * k, turn: w.turn };
  });
  if (!e.r.includes('soft')) return set;
  const pull = (i: number) => Math.sqrt(Math.abs(set[i]!.turn));
  /** What soft corner `i` may take of a side of length `l` it shares with corner `j`. */
  const share = (i: number, j: number, l: number) => Math.max(0, Math.min(l * (e.r[j] ? pull(i) / (pull(i) + pull(j)) : 0.5), l - set[j]!.t));
  return set.map((w, i) => {
    if (e.r[i] !== 'soft' || !bends(i, w.turn)) return w;
    const o = (i + n - 1) % n;
    const t = Math.min(share(i, o, side[o]!), share(i, (i + 1) % n, side[i]!));
    if ((t * Math.abs(w.turn)) / 4 < UNSEEN) return w;
    return { t, r: t / Math.tan(Math.abs(w.turn) / 2), turn: w.turn };
  });
}

/** Where the rounding of corner `i` starts and ends on its two sides. */
export function legsOf(at: At, e: Contour, i: number, w: Rounding): [XY, XY] {
  const n = e.v.length;
  const p = at(e.v[i]!);
  const to = (o: XY): XY => {
    const l = Math.hypot(o.x - p.x, o.y - p.y) || 1;
    return { x: p.x + ((o.x - p.x) / l) * w.t, y: p.y + ((o.y - p.y) / l) * w.t };
  };
  return [to(at(e.v[(i + n - 1) % n]!)), to(at(e.v[(i + 1) % n]!))];
}

/** The outline as lines and arcs, in order and closed. */
export function contourSegs(at: At, e: Contour): SketchSeg[] {
  const n = e.v.length;
  const ws = roundings(at, e);
  const legs = ws.map((w, i) => legsOf(at, e, i, w));
  const out: SketchSeg[] = [];
  const add = (a: XY, z: XY, b: number) => {
    if (Math.hypot(z.x - a.x, z.y - a.y) > 1e-9) out.push({ a: [a.x, a.y], z: [z.x, z.y], b });
  };
  for (let i = 0; i < n; i++) {
    if (ws[i]!.t > 0) add(legs[i]![0], legs[i]![1], Math.tan(ws[i]!.turn / 4));
    add(legs[i]![1], legs[(i + 1) % n]![0], e.b[i]!);
  }
  return out;
}

/** Centre, radius, start and signed sweep of a segment that is an arc. */
function arcOf(s: SketchSeg): { x: number; y: number; r: number; from: number; sweep: number } {
  const [ax, ay] = s.a;
  const [zx, zy] = s.z;
  const k = (1 - s.b * s.b) / (4 * s.b);
  const x = (ax + zx) / 2 - (zy - ay) * k;
  const y = (ay + zy) / 2 + (zx - ax) * k;
  return { x, y, r: Math.hypot(ax - x, ay - y), from: Math.atan2(ay - y, ax - x), sweep: 4 * Math.atan(s.b) };
}

/** Points along a segment, chords at most `sag` off an arc. */
export function segPoints(s: SketchSeg, sag: number): XY[] {
  const ends = [{ x: s.a[0], y: s.a[1] }, { x: s.z[0], y: s.z[1] }];
  if (!s.b) return ends;
  const c = arcOf(s);
  const n = Math.max(2, Math.ceil(Math.abs(c.sweep) / (2 * Math.acos(Math.max(0, 1 - sag / Math.max(c.r, sag))))));
  return Array.from({ length: n + 1 }, (_, k) => (k === 0 ? ends[0]! : k === n ? ends[1]! : { x: c.x + c.r * Math.cos(c.from + (c.sweep * k) / n), y: c.y + c.r * Math.sin(c.from + (c.sweep * k) / n) }));
}

/** Points along the whole outline, the last one the first again. */
export function contourTrace(at: At, e: Contour, sag: number): XY[] {
  const segs = contourSegs(at, e);
  const out = segs.flatMap((s) => segPoints(s, sag).slice(0, -1));
  return out.length ? [...out, out[0]!] : out;
}

/** The turn from the start of an arc to `t`, in its direction, 0 … 2π. */
const along = (from: number, sweep: number, t: number) => {
  const d = (sweep < 0 ? from - t : t - from) % (2 * Math.PI);
  return d < 0 ? d + 2 * Math.PI : d;
};

/** Distance of (x, y) from a segment (mm). */
export function segDistance(s: SketchSeg, x: number, y: number): number {
  const [ax, ay] = s.a;
  const [zx, zy] = s.z;
  if (s.b) {
    const c = arcOf(s);
    if (along(c.from, c.sweep, Math.atan2(y - c.y, x - c.x)) <= Math.abs(c.sweep)) return Math.abs(Math.hypot(x - c.x, y - c.y) - c.r);
    return Math.min(Math.hypot(x - ax, y - ay), Math.hypot(x - zx, y - zy));
  }
  const l2 = (zx - ax) ** 2 + (zy - ay) ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * (zx - ax) + (y - ay) * (zy - ay)) / l2)) : 0;
  return Math.hypot(x - ax - (zx - ax) * t, y - ay - (zy - ay) * t);
}

/** Points that span the box of a segment: its ends, and where an arc is furthest out. */
export function segReach(s: SketchSeg): XY[] {
  const out = [{ x: s.a[0], y: s.a[1] }, { x: s.z[0], y: s.z[1] }];
  if (!s.b) return out;
  const c = arcOf(s);
  for (let k = 0; k < 4; k++) {
    const t = (k * Math.PI) / 2;
    if (along(c.from, c.sweep, t) < Math.abs(c.sweep)) out.push({ x: c.x + c.r * Math.round(Math.cos(t)), y: c.y + c.r * Math.round(Math.sin(t)) });
  }
  return out;
}

/** Length along a segment (mm). */
export function segLength(s: SketchSeg): number {
  if (!s.b) return Math.hypot(s.z[0] - s.a[0], s.z[1] - s.a[1]);
  const c = arcOf(s);
  return c.r * Math.abs(c.sweep);
}

/** A side of the outline taken apart or put together: what comes out has the same course. */
export interface Piece {
  from: XY;
  to: XY;
  /** Point ids of its ends. */
  a: number;
  z: number;
  /** An arc: its bulge from `from` to `to`. */
  b: number;
}

/** A corner of a contour being made: an old point (`id`) or a new place. */
export interface Corner {
  at: XY;
  id?: number;
  r: number;
  b: number;
}

/** An arc that turns further than this has no corner of its own near it (radians). */
const WIDE = (170 * Math.PI) / 180;

/**
 * The corners of a closed chain of lines and arcs. An arc that runs smoothly into both neighbours
 * rounds a corner (a half circle: two); any other arc stays an arc between two corners.
 */
export function cornersOf(ps: Piece[]): Corner[] {
  const n = ps.length;
  const dir = (p: Piece, end: boolean) => Math.atan2(p.to.y - p.from.y, p.to.x - p.from.x) + (end ? 2 : -2) * Math.atan(p.b);
  const smooth = (p: Piece, q: Piece) => Math.abs(Math.atan2(Math.sin(dir(q, false) - dir(p, true)), Math.cos(dir(q, false) - dir(p, true)))) < 1e-3;
  const rounds = ps.map((p, i) => {
    const sweep = 4 * Math.atan(Math.abs(p.b));
    return p.b !== 0 && sweep < 2 * WIDE && smooth(ps[(i + n - 1) % n]!, p) && smooth(p, ps[(i + 1) % n]!);
  });
  const out: Corner[] = [];
  ps.forEach((p, i) => {
    const o = (i + n - 1) % n;
    // Where a rounding starts or ends on a line, or on the next rounding, there is no corner.
    if (!((rounds[i] || rounds[o]) && (rounds[i] || !p.b) && (rounds[o] || !ps[o]!.b))) out.push({ at: p.from, id: p.a, r: 0, b: rounds[i] ? 0 : p.b });
    if (!rounds[i]) return;
    const c = arcOf({ a: [p.from.x, p.from.y], z: [p.to.x, p.to.y], b: p.b });
    const parts = Math.abs(c.sweep) < WIDE ? 1 : 2;
    const half = c.sweep / parts / 2;
    for (let k = 0; k < parts; k++) {
      const t = c.from + half * (2 * k + 1);
      const far = c.r / Math.cos(half);
      out.push({ at: { x: c.x + far * Math.cos(t), y: c.y + far * Math.sin(t) }, r: c.r, b: 0 });
    }
  });
  return out;
}

/**
 * The spot on a side next to (x, y), for a new corner there; `split`: the bulges of its two halves.
 * Roundings are no sides; of a side they use up, the point where they meet is left.
 */
export function sideAt(at: At, e: Contour, x: number, y: number): (XY & { i: number; split: [number, number] }) | null {
  const n = e.v.length;
  const ws = roundings(at, e);
  const legs = ws.map((w, i) => legsOf(at, e, i, w));
  let best: (XY & { i: number; split: [number, number] }) | null = null;
  let d = Infinity;
  for (let i = 0; i < n; i++) {
    const [a, z] = [legs[i]![1], legs[(i + 1) % n]![0]];
    if (Math.hypot(z.x - a.x, z.y - a.y) < 1e-6) {
      const there = Math.hypot(x - a.x, y - a.y);
      if (there < d && ws[i]!.t > 0 && ws[(i + 1) % n]!.t > 0) [d, best] = [there, { ...a, i, split: [0, 0] }];
      continue;
    }
    const s: SketchSeg = { a: [a.x, a.y], z: [z.x, z.y], b: e.b[i]! };
    const ds = segDistance(s, x, y);
    if (ds >= d) continue;
    let k: number;
    let q: XY;
    if (s.b) {
      const c = arcOf(s);
      const full = Math.abs(c.sweep);
      const on = along(c.from, c.sweep, Math.atan2(y - c.y, x - c.x));
      k = inner(on <= full ? on / full : 0);
      const t = c.from + c.sweep * k;
      q = { x: c.x + c.r * Math.cos(t), y: c.y + c.r * Math.sin(t) };
    } else {
      k = inner(((x - a.x) * (z.x - a.x) + (y - a.y) * (z.y - a.y)) / ((z.x - a.x) ** 2 + (z.y - a.y) ** 2));
      q = { x: a.x + (z.x - a.x) * k, y: a.y + (z.y - a.y) * k };
    }
    d = ds;
    const turn = Math.atan(s.b);
    best = { ...q, i, split: [Math.tan(turn * k), Math.tan(turn * (1 - k))] };
  }
  return best;
}

/** Not right on an end: a new corner keeps some way to its neighbours. */
const inner = (k: number) => Math.max(0.05, Math.min(0.95, k));
