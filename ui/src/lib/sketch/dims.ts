/**
 * Draws the sizes of a sketch like a workshop drawing (Design-Konzept 22b), in screen pixels:
 * dimension lines outside the part, the shorter one nearer, extension lines leading to them,
 * numbers always level and never on each other. What the operator moved stays where it was put.
 */
import type { Lay } from './model';
import { overlaps, ringHits, segHits, type Obstacle, type Rect } from './labels';
import type { XY } from './pattern';

interface Base {
  key: string;
  text: string;
  /** Moved by hand. */
  lay?: Lay;
  /** Chosen: its number is larger. */
  on?: boolean;
}

/** `h`: level, `v`: upright, `d`: straight from `a` to `b`. */
export interface LineDim extends Base {
  kind: 'h' | 'v' | 'd';
  a: XY;
  b: XY;
  /** This end is a middle: its extension line is dash-dotted. */
  ca?: boolean;
  cb?: boolean;
  /** The side to stand on: 1 above or right, -1 below or left. */
  side?: 1 | -1;
  /** Beside this shape within the part, not outside the part. */
  home?: Rect;
  /** Straight: stands off its two ends towards this unit vector, instead of right between them. */
  off?: XY;
  /** Right here: the height of a level line, the place across of an upright one. */
  at?: number;
}

/** A diameter or radius with an arrow at the rim; `from`, `sweep`: the part of the rim there is (screen angles, clockwise). */
export interface RoundDim extends Base {
  kind: 'r';
  c: XY;
  r: number;
  from?: number;
  sweep?: number;
}

/** An angle at `p` from direction `u` to `v` (radians, counter-clockwise as drawn). */
export interface AngleDim extends Base {
  kind: 'a';
  p: XY;
  u: number;
  v: number;
  r: number;
}

export type Dim = LineDim | RoundDim | AngleDim;

export interface Drawn {
  key: string;
  text: string;
  /** Number: its middle and the plate behind it. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Extension lines; the dash-dotted ones to a middle; the line itself; its arrows. */
  ext: string;
  mid: string;
  line: string;
  heads: string;
  /** The strokes, as other labels have to keep off them. */
  segs: [XY, XY][];
  /** Where the line stands, for lines of the same way to snap to. */
  way: 'h' | 'v' | 'd' | 'r' | 'a';
  at: number;
  on: boolean;
}

export interface Env {
  /** The part on the screen. */
  part: Rect;
  view: Rect;
  /** Pixels per mm. */
  k: number;
  /** A small screen: the lines stand a little closer. */
  small: boolean;
  /** The drawing itself: numbers keep off it. */
  shape: Obstacle[];
}

/** First line from the part, and from one line to the next (px): as far as a fingertip on a number reaches. */
const near = (small: boolean) => (small ? 30 : 36);
const lane = (small: boolean) => (small ? 44 : 48);
/** The same beside a shape within the part. */
const HOME = 24;
const HOME_LANE = 34;
/** Outside arrows of a line too short for its number. */
const TAIL = 20;
/** Further out than this on the left the height of the part looks for room on the right. */
const FAR = 130;
const NUMBER = 30;

/** Width of a number (px). */
export const widthOf = (text: string, on = false) => text.length * (on ? 12 : 10.8) + 12;

const f = (n: number) => Math.round(n * 10) / 10;
const path = (a: XY, b: XY) => `M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}`;
/** An arrow with its tip at `p`, its body towards `u`. */
const head = (p: XY, u: XY) => `M${f(p.x)} ${f(p.y)}l${f(u.x * 9 - u.y * 3)} ${f(u.y * 9 + u.x * 3)}l${f(u.y * 6)} ${f(-u.x * 6)}z`;
const plus = (p: XY, u: XY, l: number): XY => ({ x: p.x + u.x * l, y: p.y + u.y * l });
const unit = (a: XY, b: XY): XY => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};
const boxAt = (p: XY, w: number, h: number): Rect => ({ x0: p.x - w / 2, y0: p.y - h / 2, x1: p.x + w / 2, y1: p.y + h / 2 });

/** The normal a moved straight size counts along. */
export const normal = (a: XY, b: XY): XY => {
  const u = unit(a, b);
  return { x: -u.y, y: u.x };
};

/** An extension line from `a` past the dimension line at `p`. */
function extension(a: XY, p: XY): string {
  const l = Math.hypot(p.x - a.x, p.y - a.y);
  if (l < 3) return '';
  const u = unit(a, p);
  return path(plus(a, u, Math.min(4, l / 2)), plus(p, u, 6));
}

type Placed = LineDim & { p: XY; q: XY; w: number; tight: boolean; at0: number };

/** Lines on one side of the part (or of a shape in it): the shorter one nearer, side by side in one lane where they have room. */
function lanes(list: LineDim[], side: 1 | -1, box: Rect, env: Env, home: boolean): Placed[] {
  const flat = list[0]!.kind === 'h';
  const span = (d: LineDim) => (flat ? [Math.min(d.a.x, d.b.x), Math.max(d.a.x, d.b.x)] : [Math.min(d.a.y, d.b.y), Math.max(d.a.y, d.b.y)]) as [number, number];
  const len = (d: LineDim) => span(d)[1] - span(d)[0];
  /** `at`, `to`: where across the line its number may stand. */
  const out: { d: LineDim; off: number; lo: number; hi: number; half: number; at: number; to: number }[] = [];
  const gap = home ? HOME_LANE : lane(env.small);
  const first = home ? HOME : near(env.small);
  const set = (d: LineDim, off: number) => {
    const [lo, hi] = span(d);
    const w = widthOf(d.text, d.on);
    const need = flat ? w : NUMBER;
    // Its arrows and maybe its number lie outside its ends.
    const more = hi - lo < need ? TAIL + need : hi - lo < need + 26 ? TAIL : 0;
    const mid = (lo + hi) / 2;
    const aside = hi - lo < need;
    out.push({ d, off, lo: lo - more, hi: hi + more, half: flat ? NUMBER / 2 : w / 2, at: aside ? lo - more : mid - 18, to: aside ? hi + more : mid + 18 });
  };
  const moved = list.filter((d) => d.lay?.out !== undefined && d.lay.side !== undefined);
  for (const d of moved) set(d, d.lay!.out!);
  for (const d of list.filter((x) => !moved.includes(x)).sort((a, b) => len(a) - len(b))) {
    const [lo, hi] = span(d);
    const w = widthOf(d.text, d.on);
    const half = flat ? NUMBER / 2 : w / 2;
    const need = flat ? w : NUMBER;
    const more = hi - lo < need ? TAIL + need : hi - lo < need + 26 ? TAIL : 0;
    const cross = out.filter((o) => o.lo < hi + more - 2 && o.hi > lo - more + 2);
    let off = Math.max(first + (flat ? 0 : 6), flat ? 0 : half + 8);
    // Past every shorter one in the way; one moved by hand is only gone round.
    for (const o of [...cross].sort((a, b) => a.off - b.off)) {
      // Upright lines: a wide number only keeps off what lies at its height.
      const [at, to] = more > TAIL ? [lo - more, hi + more] : [(lo + hi) / 2 - 18, (lo + hi) / 2 + 18];
      const [mine, theirs] = [at < o.hi && to > o.lo, o.at < hi + more && o.to > lo - more];
      const room = flat ? gap : Math.max(gap + 2, at < o.to && to > o.at ? half + o.half + 6 : Math.max(mine ? half + 8 : 0, theirs ? o.half + 8 : 0));
      if (moved.includes(o.d) ? Math.abs(off - o.off) < room : off < o.off + room) off = o.off + room;
    }
    set(d, off);
  }
  return out.map(({ d, off }) => {
    const at = flat ? (side > 0 ? box.y0 - off : box.y1 + off) : side > 0 ? box.x1 + off : box.x0 - off;
    return stand(d, at);
  });
}

function stand(d: LineDim, at: number): Placed {
  const p = d.kind === 'h' ? { x: d.a.x, y: at } : d.kind === 'v' ? { x: at, y: d.a.y } : d.a;
  const q = d.kind === 'h' ? { x: d.b.x, y: at } : d.kind === 'v' ? { x: at, y: d.b.y } : d.b;
  return finish(d, p, q, at);
}

function finish(d: LineDim, p: XY, q: XY, at0: number): Placed {
  const w = widthOf(d.text, d.on);
  const u = unit(p, q);
  const need = d.kind === 'v' ? NUMBER : d.kind === 'h' ? w : Math.min(w / Math.max(Math.abs(u.x), 0.01), NUMBER / Math.max(Math.abs(u.y), 0.01));
  return { ...d, p, q, w, tight: Math.hypot(q.x - p.x, q.y - p.y) < need + 26, at0 };
}

/** The side of the part a line stands on by itself. */
function sideFor(d: LineDim, box: Rect): 1 | -1 {
  if (d.lay?.side) return d.lay.side;
  if (d.side) return d.side;
  if (d.kind === 'h') {
    // Below, unless both ends lie clearly at the top.
    const top = box.y0 + (box.y1 - box.y0) * 0.3;
    return d.a.y < top && d.b.y < top ? 1 : -1;
  }
  return (d.a.x + d.b.x) / 2 > (box.x0 + box.x1) / 2 + 1 ? 1 : -1;
}

/** Lays out all sizes; those first in the list get the better places for their numbers. */
export function layout(dims: Dim[], env: Env): Drawn[] {
  const lines = dims.filter((d): d is LineDim => d.kind !== 'r' && d.kind !== 'a');
  const placed: Placed[] = [];
  const groups = new Map<string, { list: LineDim[]; side: 1 | -1; box: Rect; home: boolean }>();
  const join = (d: LineDim, box: Rect, home: boolean) => {
    const side = sideFor(d, box);
    const key = `${d.kind}${side}${home ? Object.values(box).map(f).join() : ''}`;
    const g = groups.get(key);
    if (g) g.list.push(d);
    else groups.set(key, { list: [d], side, box, home });
  };
  for (const d of lines) {
    if (d.kind === 'd') {
      const n = normal(d.a, d.b);
      const off = d.lay?.out !== undefined ? { u: n, l: d.lay.out } : d.off ? { u: d.off, l: near(env.small) } : null;
      placed.push(off ? finish(d, plus(d.a, off.u, off.l), plus(d.b, off.u, off.l), off.l) : finish(d, d.a, d.b, 0));
    } else if (d.lay?.mm !== undefined) placed.push(stand(d, d.kind === 'h' ? d.a.y - d.lay.mm * env.k : d.a.x + d.lay.mm * env.k));
    else if (d.at !== undefined) placed.push(stand(d, d.at));
    else join(d, d.home && !d.lay?.side ? d.home : env.part, !!d.home && !d.lay?.side);
  }
  // Beside a shape in the part only where there is room: a line that runs over a hole goes outside.
  const outer: LineDim[] = [];
  for (const g of groups.values()) {
    if (!g.home) continue;
    for (const p of lanes(g.list, g.side, g.box, env, true)) {
      const m = { x: (p.p.x + p.q.x) / 2, y: (p.p.y + p.q.y) / 2 };
      const r = boxAt(m, p.w, NUMBER);
      if (env.shape.some((o) => hit(r, o))) outer.push(p);
      else placed.push(p);
    }
  }
  for (const { key, kind, a, b, ca, cb, text, lay, on, side } of outer) join({ key, kind, a, b, ca, cb, text, lay, on, side }, env.part, false);
  const outside = [...groups.values()].filter((g) => !g.home).flatMap((g) => lanes(g.list, g.side, g.box, env, false).map((p) => ({ p, side: g.side })));
  // The height of the part goes to the other side when wide numbers push it far out on its own.
  const full = outside.find(({ p, side }) => p.kind === 'v' && side < 0 && !p.lay && env.part.x0 - p.at0 > FAR && Math.abs(Math.abs(p.a.y - p.b.y) - (env.part.y1 - env.part.y0)) < 1);
  const right = outside.filter(({ p, side }) => p.kind === 'v' && side > 0).map(({ p }) => p);
  // An upright side as high as the part, right of its middle.
  const edge = full && !right.length ? Math.max(...env.shape.flatMap((o) => (o.kind === 'seg' && Math.abs(o.a.x - o.b.x) < 1 && Math.abs(Math.abs(o.a.y - o.b.y) - (env.part.y1 - env.part.y0)) < 1 ? [o.a.x] : []))) : 0;
  if (full && edge > (env.part.x0 + env.part.x1) / 2) {
    const { p } = full;
    full.p = lanes([{ ...p, a: { x: edge, y: p.a.y }, b: { x: edge, y: p.b.y }, side: 1 }], 1, env.part, env, false)[0]!;
  }
  placed.push(...outside.map((o) => o.p));

  const segs = new Map<string, [XY, XY][]>();
  for (const d of placed) {
    const u = unit(d.p, d.q);
    const t = d.tight ? TAIL : 0;
    segs.set(d.key, [[plus(d.p, u, -t), plus(d.q, u, t)], [d.a, d.p], [d.b, d.q]]);
  }
  const taken: Rect[] = [];
  /** How bad a number would lie there: on another one, on the drawing, on another line, out of the picture. */
  const cost = (p: XY, w: number, key: string, most: number): number => {
    const r = boxAt(p, w, NUMBER);
    let n = 0;
    if (r.x0 < env.view.x0 || r.y0 < env.view.y0 || r.x1 > env.view.x1 || r.y1 > env.view.y1) n += 60;
    for (const t of taken) if (overlaps(r, t)) n += 100;
    for (const o of env.shape) {
      // As bad as the best one so far: it does not matter how much worse.
      if (n >= most) return n;
      if (hit(r, o)) n += 8;
    }
    for (const [k, list] of segs) if (k !== key) for (const [a, b] of list) if (segHits(r, a, b)) n += 3;
    return n;
  };
  const best: Best = (spots, w, key, lines) => {
    let [at, least] = [spots[0]!, Infinity];
    for (const [i, p] of spots.entries()) {
      if (least <= i * 0.01) break;
      // The line that leads to it stays clear of the other numbers as well.
      const c = cost(p, w, key, least) + i * 0.01 + 30 * (lines?.[i] ?? []).reduce((n, [a, b]) => n + taken.filter((r) => segHits(r, a, b)).length, 0);
      if (c < least) [at, least] = [p, c];
    }
    taken.push(boxAt(at, w, NUMBER));
    return at;
  };
  const drawn = new Map<string, Drawn>();
  const order = (d: Placed) => Math.hypot(d.q.x - d.p.x, d.q.y - d.p.y);
  for (const d of [...placed].sort((a, b) => order(a) - order(b))) {
    const u = unit(d.p, d.q);
    const l = order(d);
    const half = (Math.abs(u.x) * d.w + Math.abs(u.y) * NUMBER) / 2;
    const on = (t: number) => plus(d.p, u, l * t);
    const spots: XY[] = [];
    if (d.lay?.t !== undefined && !d.tight) spots.push(on(d.lay.t));
    else if (l < 2 * half + 4) {
      // Beside its arrows, on the side with more room.
      const [before, after] = [plus(d.p, u, -(TAIL + half + 2)), plus(d.q, u, TAIL + half + 2)];
      spots.push(...(d.lay?.t !== undefined && d.lay.t < 0.5 ? [before] : [after, before]));
      for (const k of [1, 2]) spots.push(plus(after, u, 16 * k), plus(before, u, -16 * k));
    } else {
      const free = l / 2 - half - (d.tight ? 0 : 12);
      spots.push(on(0.5));
      for (let k = 12; k <= free; k += 12) spots.push(on(0.5 + k / l), on(0.5 - k / l));
    }
    if (d.kind === 'd' && d.lay?.t === undefined) {
      // Between two holes close together: beside the line rather than on their rims.
      const v = { x: -u.y, y: u.x };
      const off = (Math.abs(v.x) * d.w + Math.abs(v.y) * NUMBER) / 2 + 6;
      for (const k of [off, off + 14, off + 28]) spots.push(plus(on(0.5), v, -k), plus(on(0.5), v, k));
    }
    const m = best(spots, d.w, d.key);
    const tail = d.tight ? TAIL : 0;
    // The line runs on to a number beside it.
    const reach = Math.abs((m.x - d.p.x) * u.x + (m.y - d.p.y) * u.y - l / 2) - l / 2;
    const beyond = (m.x - d.p.x) * u.x + (m.y - d.p.y) * u.y > l / 2;
    const more = Math.max(tail, reach);
    const back = d.tight ? -1 : 1;
    drawn.set(d.key, {
      key: d.key,
      text: d.text,
      x: m.x,
      y: m.y,
      w: d.w,
      h: NUMBER,
      ext: [d.ca ? '' : extension(d.a, d.p), d.cb ? '' : extension(d.b, d.q)].join(''),
      mid: [d.ca ? extension(d.a, d.p) : '', d.cb ? extension(d.b, d.q) : ''].join(''),
      line: path(plus(d.p, u, beyond ? -tail : -more), plus(d.q, u, beyond ? more : tail)),
      heads: head(d.p, { x: u.x * back, y: u.y * back }) + head(d.q, { x: -u.x * back, y: -u.y * back }),
      segs: segs.get(d.key)!,
      way: d.kind,
      at: d.at0,
      on: !!d.on,
    });
  }
  for (const d of dims) {
    if (d.kind === 'r') drawn.set(d.key, leader(d, best));
    if (d.kind === 'a') drawn.set(d.key, corner(d, best));
    const x = drawn.get(d.key);
    if (x && (d.kind === 'r' || d.kind === 'a')) segs.set(d.key, x.segs);
  }
  return dims.flatMap((d) => drawn.get(d.key) ?? []);
}

const hit = (r: Rect, o: Obstacle): boolean => (o.kind === 'seg' ? segHits(r, o.a, o.b) : o.kind === 'ring' ? ringHits(r, o.c, o.r) || (r.x0 > o.c.x - o.r && r.x1 < o.c.x + o.r && r.y0 > o.c.y - o.r && r.y1 < o.c.y + o.r) : overlaps(r, o.box));

type Best = (spots: XY[], w: number, key: string, lines?: [XY, XY][][]) => XY;
const RAD = Math.PI / 180;

/** Ways an arrow may point (degrees, up is positive), the usual ones first. */
const TURNS = [45, 30, 60, 135, 150, 120, -45, -30, -60, -135, -150, -120, 15, 75, 105, 165, -15, -75, -105, -165];

function leader(d: RoundDim, best: Best): Drawn {
  const w = widthOf(d.text, d.on);
  const within = (t: number) => {
    if (d.from === undefined || d.sweep === undefined) return true;
    // Screen angles run clockwise.
    const a = ((-t * RAD - d.from) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    return a <= d.sweep;
  };
  const mid = d.from !== undefined && d.sweep !== undefined ? -(d.from + d.sweep / 2) / RAD : 45;
  const turns = d.lay?.turn !== undefined ? [d.lay.turn] : d.from === undefined ? TURNS : [mid, ...TURNS.filter(within)];
  const lens = d.lay?.turn !== undefined ? [d.lay.out ?? 30] : [30, 46, 66, 90];
  const at = (t: number, l: number) => {
    const u = { x: Math.cos(t * RAD), y: -Math.sin(t * RAD) };
    const p = plus(d.c, u, d.r);
    const q = plus(p, u, l);
    const s = u.x < -1e-9 ? -1 : 1;
    return { u, p, q, s, m: { x: q.x + s * (6 + w / 2), y: q.y } };
  };
  const all = lens.flatMap((l) => turns.map((t) => at(t, l)));
  const m = best(all.map((x) => x.m), w, d.key, all.map((x) => [[x.p, x.q]]));
  const x = all.find((o) => o.m === m)!;
  const end = { x: x.q.x + x.s * 6, y: x.q.y };
  return { key: d.key, text: d.text, x: m.x, y: m.y, w, h: NUMBER, ext: '', mid: '', line: `${path(x.p, x.q)}h${x.s * 6}`, heads: head(x.p, x.u), segs: [[x.p, x.q], [x.q, end]], way: 'r', at: 0, on: !!d.on };
}

function corner(d: AngleDim, best: Best): Drawn {
  const w = widthOf(d.text, d.on);
  const th = Math.atan2(Math.sin(d.v - d.u), Math.cos(d.v - d.u));
  const on = (t: number, r: number): XY => ({ x: d.p.x + r * Math.cos(t), y: d.p.y - r * Math.sin(t) });
  const half = d.u + th / 2;
  const rs = d.lay?.out !== undefined ? [d.lay.out] : [d.r, d.r * 1.5, d.r * 2.1, d.r * 2.8];
  // Between the legs, else nearer to one of them or just beyond it.
  const ways = [half, d.u + th * 0.15, d.u + th * 0.85, d.u - Math.sign(th) * 0.3, d.v + Math.sign(th) * 0.3];
  const spots = ways.flatMap((t) => rs.map((r) => ({ r, m: on(t, r + (Math.abs(Math.cos(t)) * w + Math.abs(Math.sin(t)) * NUMBER) / 2 + 6) })));
  const m = best(spots.map((x) => x.m), w, d.key);
  const r = spots.find((x) => x.m === m)!.r;
  const [a, b] = [on(d.u, r), on(d.v, r)];
  // Arrows along the arc, unless it is too short for them.
  const s = Math.sign(th) || 1;
  const along = (t: number, k: number): XY => ({ x: -Math.sin(t) * k, y: -Math.cos(t) * k });
  const heads = Math.abs(th) * r > 26 ? head(a, along(d.u + (s * 4.5) / r, s)) + head(b, along(d.v - (s * 4.5) / r, -s)) : '';
  // The legs run on where they are shorter than the arc is far out.
  const ext = [d.u, d.v].map((t) => path(on(t, Math.max(4, r - 14)), on(t, r + 6))).join('');
  return { key: d.key, text: d.text, x: m.x, y: m.y, w, h: NUMBER, ext, mid: '', line: `M${f(a.x)} ${f(a.y)}A${f(r)} ${f(r)} 0 0 ${th > 0 ? 0 : 1} ${f(b.x)} ${f(b.y)}`, heads, segs: [[a, on(half, r)], [on(half, r), b]], way: 'a', at: r, on: !!d.on };
}

/** Lines of the same way snap to one height within this (px). */
const SNAP = 10;

/** Where a size goes when its number is dragged to `to`; `others`: the lines it may snap to. */
export function dragged(d: Dim, to: XY, env: Env, others: Drawn[]): Lay {
  if (d.kind === 'r') {
    const u = unit(d.c, to);
    return { turn: Math.round(-Math.atan2(u.y, u.x) / RAD), out: Math.max(14, Math.round(Math.hypot(to.x - d.c.x, to.y - d.c.y) - d.r - widthOf(d.text, true) / 2 * Math.abs(u.x))) };
  }
  if (d.kind === 'a') return { out: Math.max(18, Math.round(Math.hypot(to.x - d.p.x, to.y - d.p.y) - 24)) };
  const [a, b] = [d.a, d.b];
  if (d.kind === 'd') {
    const [u, n] = [unit(a, b), normal(a, b)];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const t = ((to.x - a.x) * u.x + (to.y - a.y) * u.y) / (l || 1);
    const out = Math.round((to.x - a.x) * n.x + (to.y - a.y) * n.y);
    return { out: Math.abs(out) < SNAP ? 0 : out, ...shifted(t, l) };
  }
  const flat = d.kind === 'h';
  const near = others.filter((o) => o.key !== d.key && o.way === d.kind).map((o) => o.at).sort((x, y) => Math.abs(x - (flat ? to.y : to.x)) - Math.abs(y - (flat ? to.y : to.x)))[0];
  const want = flat ? to.y : to.x;
  const at = near !== undefined && Math.abs(near - want) < SNAP ? near : want;
  const [from, till] = flat ? [a.x, b.x] : [a.y, b.y];
  const t = ((flat ? to.x : to.y) - from) / (till - from || 1);
  const { part: p } = env;
  const [lo, hi] = flat ? [p.y0, p.y1] : [p.x0, p.x1];
  const along = shifted(t, Math.abs(till - from));
  // Above is the smaller y, right the larger x.
  if (at < lo) return { side: flat ? 1 : -1, out: Math.max(14, Math.round(lo - at)), ...along };
  if (at > hi) return { side: flat ? -1 : 1, out: Math.max(14, Math.round(at - hi)), ...along };
  return { mm: Math.round(((flat ? a.y - at : at - a.x) / env.k) * 10) / 10, ...along };
}

/** The number leaves the middle of its line only when it was really moved along it. */
function shifted(t: number, l: number): Lay {
  return Math.abs(t - 0.5) * l < 20 ? {} : { t: Math.round(Math.max(0.05, Math.min(0.95, t)) * 100) / 100 };
}

/** What all sizes take up on the screen. */
export function extent(list: Drawn[]): Rect | null {
  if (!list.length) return null;
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number) => {
    r.x0 = Math.min(r.x0, x);
    r.x1 = Math.max(r.x1, x);
    r.y0 = Math.min(r.y0, y);
    r.y1 = Math.max(r.y1, y);
  };
  for (const d of list) {
    add(d.x - d.w / 2, d.y - d.h / 2);
    add(d.x + d.w / 2, d.y + d.h / 2);
    for (const s of d.segs) for (const p of s) add(p.x, p.y);
  }
  return r;
}
