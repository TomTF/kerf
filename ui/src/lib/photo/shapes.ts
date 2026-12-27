/**
 * "Teil abfotografieren": from the edges found in the photo (crates/kerf-trace) to a plan, as
 * "Teil beschreiben" makes one, so the sketch gets full sizes. What is nearly level becomes level,
 * nearly equal holes become equal, and sizes are rounded to what a part is made to.
 */
import { build } from '../assist/build';
import { shape, type Plan, type Shape } from '../assist/plan';
import { contourSegs, segPoints } from '../sketch/contour';
import { entity, type Con, type Ent, type Pattern, type Sketch } from '../sketch/model';

export type Pair = [number, number];
export type Seg = { kind: 'line'; a: Pair; b: Pair } | { kind: 'arc'; a: Pair; b: Pair; c: Pair; r: number; ccw: boolean };
export type Edge = { kind: 'circle'; c: Pair; r: number } | { kind: 'path'; segs: Seg[] };
/** As `Part` in crates/kerf-trace/src/photo.rs: mm, the lower left of the largest outline at 0, 0. */
export interface Part {
  shapes: { hole: boolean; edge: Edge; /** Of a line drawn by hand: its points, and its edge without the shake. */ drawn?: { points: Pair[]; calm: Edge } }[];
  spots: { shape: number; at: Pair; len: number }[];
  guessed: number;
  /** Lines drawn by hand that go round nothing, and are left out. */
  open?: Pair[][];
  lo: Pair;
  hi: Pair;
}

/** Steps sizes are rounded to (mm): "Auf halbe mm runden", or as fine as the photo tells. */
export const HALF = 0.5;
export const FINE = 0.1;
const EXACT = 0.01;

/** A side this close to level or upright is meant so (radians); a short one shows it less well. */
const LEVEL = (1.5 * Math.PI) / 180;
const SHORT = 12;
/** An arc that meets both sides at no more than this rounds the corner between them (radians). */
const SMOOTH = (12 * Math.PI) / 180;
/** Two sides turning further than this have no corner of their own: the end of a slot. */
const BACK = (165 * Math.PI) / 180;
/** Diameters, radii and places that differ by less than this are meant to be the same (mm). */
const SAME = 0.4;
const SAME_ROUND = 0.8;

type XY = { x: number; y: number };
export interface Corner extends XY {
  r: number;
  /** The side after it is an arc: tan(sweep / 4), positive counter-clockwise. */
  b: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const round = (v: number, step: number) => Math.round(Math.round(v / step) * step * 1000) / 1000;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

type Line = { kind: 'line'; a: XY; b: XY; /** Its direction (radians). */ d: number };
type Arc = { kind: 'arc'; a: XY; b: XY; c: XY; r: number; /** Radians, signed. */ sweep: number };

function read(segs: Seg[], k: number): (Line | Arc)[] {
  const p = ([x, y]: Pair): XY => ({ x: x * k, y: y * k });
  const out = segs.map((s): Line | Arc => {
    const [a, b] = [p(s.a), p(s.b)];
    if (s.kind === 'line') return { kind: 'line', a, b, d: Math.atan2(b.y - a.y, b.x - a.x) };
    const c = p(s.c);
    const turn = Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
    const full = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    return { kind: 'arc', a, b, c, r: s.r * k, sweep: s.ccw ? full : full - 2 * Math.PI };
  });
  // Counter-clockwise, whichever way round it came.
  const area = out.reduce((n, s) => n + (s.a.x * s.b.y - s.b.x * s.a.y) / 2 + (s.kind === 'arc' ? (s.r * s.r * (s.sweep - Math.sin(s.sweep))) / 2 : 0), 0);
  if (area >= 0) return out;
  return out.reverse().map((s) => (s.kind === 'line' ? { ...s, a: s.b, b: s.a, d: wrap(s.d + Math.PI) } : { ...s, a: s.b, b: s.a, sweep: -s.sweep }));
}

/** Lays a side that is nearly level or upright so, on a multiple of `step`. */
function straighten(l: Line, step: number): Line {
  const quarter = (Math.round(l.d / (Math.PI / 2)) * Math.PI) / 2;
  const long = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y);
  if (Math.abs(wrap(l.d - quarter)) > LEVEL * Math.max(1, Math.min(3, SHORT / Math.max(long, 0.1)))) return l;
  if (Math.abs(Math.cos(quarter)) > 0.5) {
    const y = round((l.a.y + l.b.y) / 2, step);
    return { ...l, a: { x: l.a.x, y }, b: { x: l.b.x, y }, d: Math.cos(quarter) > 0 ? 0 : Math.PI };
  }
  const x = round((l.a.x + l.b.x) / 2, step);
  return { ...l, a: { x, y: l.a.y }, b: { x, y: l.b.y }, d: Math.sin(quarter) > 0 ? Math.PI / 2 : -Math.PI / 2 };
}

const dir = (l: Line): XY => ({ x: Math.cos(l.d), y: Math.sin(l.d) });
/** The foot of `p` on the line. */
function onto(l: Line, p: XY): XY {
  const u = dir(l);
  const t = (p.x - l.a.x) * u.x + (p.y - l.a.y) * u.y;
  return { x: l.a.x + u.x * t, y: l.a.y + u.y * t };
}
function meet(l: Line, k: Line): XY {
  const [u, w] = [dir(l), dir(k)];
  const det = u.x * w.y - u.y * w.x;
  const t = ((k.a.x - l.a.x) * w.y - (k.a.y - l.a.y) * w.x) / det;
  return { x: l.a.x + u.x * t, y: l.a.y + u.y * t };
}

/** The corners of an edge, counter-clockwise; an arc that rounds a corner is the corner's radius. */
export function cornersOf(segs: Seg[], k = 1, step = HALF): Corner[] {
  const raw = read(segs, k);
  const n = raw.length;
  const at = (i: number) => raw[(i + n) % n]!;
  // How far an arc bends off its two neighbours.
  const smooth = raw.map((s, i) => {
    const [p, q] = [at(i - 1), at(i + 1)];
    if (s.kind !== 'arc' || p.kind !== 'line' || q.kind !== 'line' || n < 3) return false;
    const start = Math.atan2(s.a.y - s.c.y, s.a.x - s.c.x) + (Math.sign(s.sweep) * Math.PI) / 2;
    return Math.abs(wrap(start - p.d)) < SMOOTH && Math.abs(wrap(start + s.sweep - q.d)) < SMOOTH;
  });
  const free = raw.some((s, i) => s.kind === 'arc' && !smooth[i]);
  // Beside an arc nothing is rounded coarsely: it would no longer meet its neighbours. Nor where all lies askew.
  const askew = raw.every((s) => s.kind !== 'line' || straighten(s, step) === s);
  // All bows: its sizes are those across, and stay as exact as they came.
  const fine = free && askew ? EXACT : free || askew ? FINE : step;
  const ss = raw.map((s) => (s.kind === 'line' ? straighten(s, fine) : s));
  const out: Corner[] = [];
  const bulge = (s: Line | Arc) => (s.kind === 'arc' ? Math.tan(s.sweep / 4) : 0);
  for (let i = 0; i < n; i++) {
    if (smooth[i]) continue;
    const s = ss[i]!;
    const over = smooth[(i + 1) % n];
    const q = ss[(i + (over ? 2 : 1)) % n]!;
    const arc = over ? (ss[(i + 1) % n] as Arc) : null;
    const b = bulge(q);
    if (s.kind === 'line' && q.kind === 'line') {
      const turn = wrap(q.d - s.d);
      if (arc && Math.abs(arc.sweep) > BACK && Math.abs(Math.abs(turn) - Math.PI) < Math.PI - BACK) {
        // The end of a slot: two corners, each rounded by half its width.
        const u = dir(s);
        const far = { x: arc.c.x + u.x * arc.r, y: arc.c.y + u.y * arc.r };
        const p = onto(s, far);
        const o = onto(q, far);
        const r = Math.hypot(p.x - o.x, p.y - o.y) / 2;
        out.push({ ...p, r, b: 0 }, { ...o, r, b });
        continue;
      }
      // Two sides nearly in line have no corner to look for: where they touch.
      const p = Math.abs(Math.sin(turn)) < 0.05 ? (arc ? { x: (arc.a.x + arc.b.x) / 2, y: (arc.a.y + arc.b.y) / 2 } : s.b) : meet(s, q);
      out.push({ ...p, r: arc ? arc.r : 0, b });
    } else {
      const p = s.kind === 'line' ? onto(s, s.b) : q.kind === 'line' ? onto(q, q.a) : s.b;
      out.push({ ...p, r: 0, b });
    }
  }
  const placed = out.map((c) => ({ x: round(c.x, fine), y: round(c.y, fine), r: c.r, b: c.b }));
  const kept = placed.filter((c, i) => {
    const d = placed[(i + 1) % placed.length]!;
    return Math.hypot(c.x - d.x, c.y - d.y) > 1e-6;
  });
  return fitRounds(kept, step);
}

/** Radii: those close together are the same, rounded, and no larger than their sides allow. */
function fitRounds(v: Corner[], step: number): Corner[] {
  const n = v.length;
  const side = v.map((c, i) => Math.hypot(v[(i + 1) % n]!.x - c.x, v[(i + 1) % n]!.y - c.y));
  const tan = v.map((c, i) => {
    const [a, z] = [v[(i + n - 1) % n]!, v[(i + 1) % n]!];
    return Math.tan(Math.abs(wrap(Math.atan2(z.y - c.y, z.x - c.x) - Math.atan2(c.y - a.y, c.x - a.x))) / 2);
  });
  // A half circle takes its whole side: it is exact already.
  const whole = v.map((c, i) => c.r > 0 && [side[i]!, side[(i + n - 1) % n]!].some((l) => Math.abs(l - 2 * c.r) < 1e-6));
  const groups = cluster(v.map((c) => c.r), SAME_ROUND);
  const out = v.map((c, i) => ({ ...c, r: c.r === 0 || whole[i] ? c.r : Math.max(step, round(groups[i]!, step)) }));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const need = out[i]!.r * tan[i]! + out[j]!.r * tan[j]!;
    if (need <= side[i]! + 1e-9 || need === 0) continue;
    const less = side[i]! / need;
    for (const c of new Set([out[i]!, out[j]!])) c.r = Math.floor(c.r * less * 10 + 1e-6) / 10;
  }
  return out;
}

/** Each value replaced by the mean of those that belong to it. */
export function cluster(values: number[], near: number): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out = [...values];
  let group: typeof order = [];
  const close = () => {
    const m = group.length ? mean(group.map((g) => g.v)) : 0;
    for (const g of group) out[g.i] = m;
  };
  for (const o of order) {
    if (group.length && (o.v - group[0]!.v > near || (group[0]!.v === 0) !== (o.v === 0))) {
      close();
      group = [];
    }
    group.push(o);
  }
  close();
  return out;
}

export type Look = 'circle' | 'slot' | 'rect' | 'free';
/** One edge as it goes into the sketch. */
export interface Found {
  /** Its place in `Part.shapes`. */
  of: number;
  shape: Shape;
  look: Look;
  /** Width and height, along its own sides if it is a slot or a rectangle; a circle has one diameter. */
  w: number;
  h: number;
}

/** The box of an edge, arcs included (mm, unrounded). */
export function boxOf(e: Edge): { minX: number; minY: number; maxX: number; maxY: number } {
  if (e.kind === 'circle') return { minX: e.c[0] - e.r, minY: e.c[1] - e.r, maxX: e.c[0] + e.r, maxY: e.c[1] + e.r };
  const pts = e.segs.flatMap((s): Pair[] => {
    if (s.kind === 'line') return [s.a, s.b];
    const at = (p: Pair) => Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
    const [from, to] = s.ccw ? [at(s.a), at(s.b)] : [at(s.b), at(s.a)];
    const full = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const quarters = [0, 1, 2, 3].map((q) => (q * Math.PI) / 2).filter((t) => full(t - from) < full(to - from));
    return [s.a, s.b, ...quarters.map((t): Pair => [s.c[0] + s.r * Math.cos(t), s.c[1] + s.r * Math.sin(t)])];
  });
  const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** The area within an edge, and the way round it (mm², mm). */
export function extent(e: Edge): { area: number; round: number } {
  if (e.kind === 'circle') return { area: Math.PI * e.r * e.r, round: 2 * Math.PI * e.r };
  const own = read(e.segs, 1);
  return {
    area: Math.abs(own.reduce((n, s) => n + (s.a.x * s.b.y - s.b.x * s.a.y) / 2 + (s.kind === 'arc' ? (s.r * s.r * (s.sweep - Math.sin(s.sweep))) / 2 : 0), 0)),
    round: own.reduce((n, s) => n + (s.kind === 'arc' ? s.r * Math.abs(s.sweep) : Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y)), 0),
  };
}

function cornered(v: Corner[], step: number): Pick<Found, 'shape' | 'look' | 'w' | 'h'> {
  const points = v.map(({ x, y, r, b }) => (b ? { x, y, r, b } : { x, y, r }));
  const [xs, ys] = [v.map((c) => c.x), v.map((c) => c.y)];
  const all = { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  // The sides may bow out past the corners: a free shape is as large as its line, not its corners.
  const line = contourSegs((i) => v[i]!, { v: v.map((_, i) => i), r: v.map((c) => c.r), b: v.map((c) => c.b) }).flatMap((s) => segPoints(s, 0.01));
  const span = (of: (p: XY) => number) => round(Math.max(...line.map(of)) - Math.min(...line.map(of)), step);
  const free = { shape: shape({ kind: 'polygon', points }), look: 'free' as const, w: span((p) => p.x), h: span((p) => p.y) };
  if (v.length !== 4 || v.some((c) => c.b)) return free;
  const len = (i: number) => Math.hypot(v[(i + 1) % 4]!.x - v[i]!.x, v[(i + 1) % 4]!.y - v[i]!.y);
  const [a, b, c, d] = [v[0]!, v[1]!, v[2]!, v[3]!];
  // Diagonals of the same length and middle: a rectangle, however it is turned.
  const off = Math.hypot(a.x + c.x - b.x - d.x, a.y + c.y - b.y - d.y) + Math.abs(Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - d.x, b.y - d.y));
  if (off > 1) return free;
  const [w, h] = [Math.max(len(0), len(1)), Math.min(len(0), len(1))];
  const level = Math.abs(a.y - b.y) < 1e-6 || Math.abs(a.x - b.x) < 1e-6;
  const slot = v.every((q) => Math.abs(2 * q.r - h) < 0.6);
  const mid = { x: round((a.x + c.x) / 2, step / 2), y: round((a.y + c.y) / 2, step / 2) };
  if (!level) {
    const [p, q] = len(0) >= len(1) ? [a, b] : [b, c];
    const own = { width: round(w, step), height: round(h, step), angle: round((Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI, 0.5) };
    const r = slot ? own.height / 2 : Math.min(round(mean(v.map((k) => k.r)), step), own.height / 2);
    return { shape: shape({ kind: slot ? 'slot' : 'rect', ...mid, ...own, corner: r }), look: slot ? 'slot' : 'rect', w: own.width, h: own.height };
  }
  const size = all;
  if (slot) return { shape: shape({ kind: 'slot', ...mid, width: all.w, height: all.h }), look: 'slot', ...size };
  if (v.some((q) => q.r !== a.r)) return { shape: free.shape, look: 'rect', ...size };
  return { shape: shape({ kind: 'rect', ...mid, width: all.w, height: all.h, corner: a.r }), look: 'rect', ...size };
}

export interface Reading {
  /** The outline first, then what is cut out of it. */
  found: Found[];
  /** From the photo's places to the sketch's: × `k`, then moved by this. */
  shift: XY;
  /** Outlines beside the part: only the largest is taken. */
  beside: number;
}

/** What the photo shows, in sizes: `k` corrects all of them, `step` is what they are rounded to. */
export function reading(part: Part, k: number, step: number): Reading {
  const outer = part.shapes[0]!;
  const box = boxOf(outer.edge);
  // Sizes of a round part start at its middle, all others at its lower left.
  const shift = outer.edge.kind === 'circle' ? { x: -outer.edge.c[0] * k, y: -outer.edge.c[1] * k } : { x: 0, y: 0 };
  const inside = (e: Edge) => {
    const b = boxOf(e);
    const [x, y] = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
    return x > box.minX && x < box.maxX && y > box.minY && y < box.maxY;
  };
  const list = part.shapes.flatMap((s, i) => (i === 0 || (s.hole && inside(s.edge)) ? [{ edge: s.edge, of: i }] : []));
  const rounds = list.flatMap((l, i) => (l.edge.kind === 'circle' ? [{ i, d: 2 * l.edge.r * k }] : []));
  const same = cluster(rounds.map((r) => r.d), SAME);
  const diameter = new Map(rounds.map((r, j) => [r.i, Math.max(step, round(same[j]!, step))]));
  const found = list.flatMap((l, i): Found[] => {
    if (l.edge.kind === 'circle') {
      const d = diameter.get(i)!;
      const at = i === 0 ? { x: 0, y: 0 } : { x: round(l.edge.c[0] * k + shift.x, step), y: round(l.edge.c[1] * k + shift.y, step) };
      return [{ of: l.of, shape: shape({ kind: 'circle', ...at, diameter: d }), look: 'circle', w: d, h: d }];
    }
    const moved: Seg[] = !shift.x && !shift.y ? l.edge.segs : l.edge.segs.map((s) => {
      const p = ([x, y]: Pair): Pair => [x + shift.x / k, y + shift.y / k];
      return s.kind === 'line' ? { ...s, a: p(s.a), b: p(s.b) } : { ...s, a: p(s.a), b: p(s.b), c: p(s.c) };
    });
    const v = cornersOf(moved, k, step);
    return v.length < 3 && !v.some((c) => c.b) ? [] : [{ of: l.of, ...cornered(v, step) }];
  });
  return { found, shift, beside: part.shapes.filter((s, i) => i > 0 && !s.hole && !inside(s.edge)).length };
}

/** Rows of the list "Gefunden": the outline, then equal cutouts together. */
export function groups(found: Found[]): { look: Look; w: number; h: number; of: number[] }[] {
  const out: { look: Look; w: number; h: number; of: number[] }[] = [];
  for (const f of found.slice(1)) {
    const g = out.find((o) => o.look === f.look && Math.abs(o.w - f.w) < 1e-6 && Math.abs(o.h - f.h) < 1e-6);
    if (g) g.of.push(f.of);
    else out.push({ look: f.look, w: f.w, h: f.h, of: [f.of] });
  }
  // Holes first, then slots; the rest as found.
  const rank = (l: Look) => (l === 'circle' ? 0 : l === 'slot' ? 1 : 2);
  return out.sort((a, b) => rank(a.look) - rank(b.look));
}

/** Equal holes in a row, a grid or on a bolt circle: one hole and how it repeats. */
function repeated(holes: Shape[], centre: XY | null, step: number): Shape | null {
  const n = holes.length;
  if (n < 3) return null;
  if (centre) {
    const polar = holes.map((h) => ({ r: Math.hypot(h.x - centre.x, h.y - centre.y), t: (Math.atan2(h.x - centre.x, h.y - centre.y) * 180) / Math.PI }));
    const r = mean(polar.map((p) => p.r));
    if (r > 1 && polar.every((p) => Math.abs(p.r - r) < 2 * SAME)) {
      const turns = polar.map((p) => (p.t + 360) % 360).sort((a, b) => a - b);
      const start = mean(turns.map((t, i) => t - (i * 360) / n));
      const tol = Math.max(0.4, ((2 * SAME) / r) * (180 / Math.PI));
      if (turns.every((t, i) => Math.abs(t - (i * 360) / n - start) < tol)) {
        return shape({ ...holes[0]!, ...centre, repeat: { kind: 'circle', count: n, diameter: round(2 * r, step), start: round(start, 0.5) } });
      }
    }
  }
  const lanes = (v: number[]) => [...new Set(cluster(v, 2 * SAME).map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  const [xs, ys] = [lanes(holes.map((h) => h.x)), lanes(holes.map((h) => h.y))];
  if (xs.length * ys.length !== n) return null;
  const every = (v: number[]) => (v.length < 2 ? 0 : (v[v.length - 1]! - v[0]!) / (v.length - 1));
  const [dx, dy] = [every(xs), every(ys)];
  const even = (v: number[], d: number) => v.every((x, i) => Math.abs(x - v[0]! - i * d) < 2 * SAME);
  if (!even(xs, dx) || !even(ys, dy)) return null;
  // Each place is taken once.
  if (new Set(holes.map((h) => `${xs.findIndex((x) => Math.abs(x - h.x) < 2 * SAME)} ${ys.findIndex((y) => Math.abs(y - h.y) < 2 * SAME)}`)).size !== n) return null;
  const at = { x: round(xs[0]!, step), y: round(ys[0]!, step) };
  if (xs.length === 1 || ys.length === 1) return shape({ ...holes[0]!, ...at, repeat: { kind: 'row', count: n, dx: round(dx, step), dy: round(dy, step) } });
  return shape({ ...holes[0]!, ...at, repeat: { kind: 'grid', columns: xs.length, rows: ys.length, dx: round(dx, step), dy: round(dy, step) } });
}

/** The plan, without the cutouts in `off`; equal round holes as patterns where they lie in one. */
export function planOf(found: Found[], off: ReadonlySet<number>, step: number): Plan {
  const outline = found[0]!.shape;
  const cutouts = found.slice(1).filter((f) => !off.has(f.of));
  const rounds = cutouts.filter((f) => f.look === 'circle');
  const taken = new Set<Found>();
  const patterns: Shape[] = [];
  for (const g of groups([found[0]!, ...rounds])) {
    const members = rounds.filter((f) => g.of.includes(f.of));
    // Around the middle of a round part, or around a larger hole in the middle of them.
    const mid = { x: mean(members.map((f) => f.shape.x)), y: mean(members.map((f) => f.shape.y)) };
    const hub = outline.kind === 'circle' ? { x: 0, y: 0 } : rounds.find((f) => !members.includes(f) && Math.hypot(f.shape.x - mid.x, f.shape.y - mid.y) < 2 * SAME)?.shape;
    const p = repeated(members.map((f) => f.shape), hub ? { x: hub.x, y: hub.y } : null, step);
    if (!p) continue;
    patterns.push(p);
    members.forEach((f) => taken.add(f));
  }
  return { name: '', outline, cutouts: [...cutouts.filter((f) => !taken.has(f)).map((f) => f.shape), ...patterns], assumptions: [], missing: [], read: [] };
}

/** The sizes of a pattern that come from the photo. */
const patternKeys = (p: Pattern): NonNullable<Pattern['from']> => (p.kind === 'circle' ? ['d'] : p.kind === 'row' ? ['step'] : p.kind === 'mirror' ? [] : [...(p.nx > 1 ? (['dx'] as const) : []), ...(p.ny > 1 ? (['dy'] as const) : [])]);

/**
 * The sketch: every size set and marked as coming from the photo, equal rounds held equal by one
 * size. `firm`: the overall width or height measured on the part itself; all of them, when it is a
 * drawing: no part has other ones.
 */
export function sketchOf(plan: Plan, firm: 'w' | 'h' | 'all' | null = null): Sketch {
  const { sketch: s, ents } = build(plan);
  const radius = (e: Ent) => s.cons.find((c): c is Con & { kind: 'radius'; value: number } => c.kind === 'radius' && c.e === e.id);
  const hold = (es: Ent[]) => {
    const first = new Map<number, number>();
    for (const e of es) {
      const c = radius(e);
      if (!c) continue;
      const f = first.get(c.value);
      if (f === undefined) first.set(c.value, e.id);
      else s.cons = s.cons.map((x) => (x === c ? { id: c.id, kind: 'equal', e: f, f: e.id } : x));
    }
  };
  const of = (list: number[]) => list.map((id) => entity(s, id)!);
  hold(of(ents[0]!));
  hold(ents.slice(1).flatMap((l) => (l.length === 1 ? of(l) : [])));
  if (firm === 'all') return s;
  for (const c of s.cons) if ('value' in c) c.from = 'photo';
  for (const e of s.ents) if (e.kind === 'path') e.from = 'photo';
  for (const p of s.pats) p.from = patternKeys(p);
  if (firm) {
    const e = entity(s, ents[0]![0]!);
    const c = e?.kind === 'path' ? e : overall(s, ents[0]!, firm);
    if (c) delete c.from;
  }
  return s;
}

/** The condition that holds the overall width or height of the outline. */
function overall(s: Sketch, outline: number[], which: 'w' | 'h'): Con | undefined {
  const own = outline.map((id) => entity(s, id)!);
  if (own.length === 1 && own[0]!.kind === 'circle') return s.cons.find((c) => c.kind === 'radius' && c.e === own[0]!.id);
  const at = (id: number) => s.pts.find((p) => p.id === id)!;
  const coord = (e: Ent) => (e.kind === 'line' ? (which === 'w' ? [at(e.a).x, at(e.b).x] : [at(e.a).y, at(e.b).y]) : []);
  const all = own.flatMap(coord);
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  return s.cons.find((c) => {
    if ((c.kind !== 'length' && c.kind !== 'distance') || Math.abs(c.value - (hi - lo)) > 1e-3) return false;
    const es = [entity(s, c.e), 'f' in c ? entity(s, c.f) : undefined].filter((e): e is Ent => !!e);
    if (!es.every((e) => outline.includes(e.id))) return false;
    const v = es.flatMap(coord);
    return v.length > 0 && Math.abs(Math.min(...v) - lo) < 1e-3 && Math.abs(Math.max(...v) - hi) < 1e-3;
  });
}
