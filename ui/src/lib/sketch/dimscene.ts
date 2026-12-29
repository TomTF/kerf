/**
 * The sizes of a sketch as lines, arrows and numbers for `layout` (dims.ts): where each one's ends
 * lie on the screen, what it says and what a tap on it means.
 */
import type { AngleDim, Dim, LineDim, RoundDim } from './dims';
import type { Rect } from './labels';
import { measured, shown, type Gauge, type SizeCon } from './measure';
import { bounds, endOf, entity, gapEnds, isHelp, legs, point, radius, sweep, type Con, type Ent, type Lay, type Pattern, type PatternSize, type Sketch } from './model';
import { circleAt, loops, middleOf, patternDims, total, whole, type Loop, type XY } from './pattern';
import { slotMore } from './sizes';
import { silent } from './trim';

/** The view: a place of the drawing on the screen. */
export interface Eye {
  x: (v: number) => number;
  y: (v: number) => number;
  k: number;
}

/** `chosen`: the open one; `bad`: stands against a value; `part`: another follows from it; `follows`: in brackets; `ask`: not given yet. */
export type Look = 'chosen' | 'bad' | 'part' | 'follows' | 'ask';

export interface Meta {
  look?: Look;
  /** The condition, also of a size in brackets. */
  con?: Con;
  /** A size of a pattern; a tap opens it. */
  pat?: { id: number; which: PatternSize | 'n' };
}

export interface Asked {
  g: Gauge | SizeCon;
  text: string;
  look: Look;
}

export interface SceneIn {
  /** The sketch, and with the copies of its patterns (`all`). */
  s: Sketch;
  all: Sketch;
  eye: Eye;
  sizes: Con[];
  /** A size as it is typed, in place of the one with its id or as a new one. */
  open?: { asked: Asked; id: number | null } | null;
  look?: (c: Con) => Look | undefined;
  /** Sizes moved right now, by their key. */
  lay?: { key: string; lay: Lay } | null;
  /** Patterns shown with their sizes. */
  pats: Pattern[];
  /** A proposal: the numbers as they were read, a slot from middle to middle. */
  asRead?: boolean;
  /** A narrow picture: grids and upright rows leave out what they add up to. */
  brief?: boolean;
  n: (v: number) => string;
  /** "⌀160 Teilkreis". */
  ring: (v: string) => string;
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

/** The bounds of the drawing on the screen: what the sizes stand outside of. */
export function partBox(all: Sketch, eye: Eye): Rect | null {
  const b = bounds(all);
  return b && { x0: eye.x(b.minX), y0: eye.y(b.maxY), x1: eye.x(b.maxX), y1: eye.y(b.minY) };
}

export function dimsOf(o: SceneIn): { dims: Dim[]; meta: Map<string, Meta> } {
  const { s, eye, n } = o;
  const dims: Dim[] = [];
  const meta = new Map<string, Meta>();
  const part = partBox(o.all, eye);
  if (!part) return { dims, meta };
  const to = (p: XY): XY => ({ x: eye.x(p.x), y: eye.y(p.y) });
  const ls = whole(s);
  const plain = loops(s);
  const area = (l: Loop) => (l.box.maxX - l.box.minX) * (l.box.maxY - l.box.minY);
  const within = (l: Loop) => ls.some((x) => x.closed && area(x) > area(l) * 1.0001 && x.box.minX <= l.box.minX && x.box.maxX >= l.box.maxX && x.box.minY <= l.box.minY && x.box.maxY >= l.box.maxY);
  const loopOf = (id: number) => plain.find((l) => l.ents.some((e) => e.id === id));
  const rect = (b: { minX: number; minY: number; maxX: number; maxY: number }): Rect => ({ x0: eye.x(b.minX), y0: eye.y(b.maxY), x1: eye.x(b.maxX), y1: eye.y(b.minY) });
  /** The shape in the part these elements are sides of: its own sizes stand beside it. */
  const homeOf = (ids: number[]): Rect | undefined => {
    const p = s.pats.find((x) => x.kind !== 'mirror' && ids.every((id) => x.of.includes(id)));
    if (p) return rect(bounds({ ...s, ents: s.ents.filter((e) => p.of.includes(e.id)) })!);
    const l = loopOf(ids[0]!);
    return l?.closed && ids.every((id) => l.ents.some((e) => e.id === id)) && within(l) ? rect(l.box) : undefined;
  };
  const add = (d: Dim, m: Meta) => {
    const lay = o.lay?.key === d.key ? o.lay.lay : d.lay;
    dims.push({ ...d, lay, on: m.look === 'chosen' || m.look === 'ask' });
    meta.set(d.key, m);
  };

  /** Below or above, for ends at these heights: whichever is nearer, below if in doubt. */
  const updown = (ys: number[], box = part): 1 | -1 => (0.4 * ys.reduce((a, y) => a + box.y1 - y, 0) > ys.reduce((a, y) => a + y - box.y0, 0) ? 1 : -1);
  const leftright = (xs: number[], box = part): 1 | -1 => (xs.reduce((a, x) => a + box.x1 - x, 0) < xs.reduce((a, x) => a + x - box.x0, 0) - 1 ? 1 : -1);

  type Spot = { p: XY; centre?: boolean; line?: [XY, XY] };
  /** A level or upright size between two spots; of a line the end on the side it stands on. */
  const across = (key: string, kind: 'h' | 'v', a: Spot, b: Spot, text: string, m: Meta, more: Partial<LineDim> = {}) => {
    const lay = o.lay?.key === key ? o.lay.lay : more.lay;
    const box = more.home ?? part;
    const spots = [a, b].flatMap((q) => (q.line && !(a.line && b.line) ? [] : [q.p]));
    const side = lay?.side ?? more.side ?? (kind === 'h' ? updown(spots.map((q) => eye.y(q.y)), box) : leftright(spots.map((q) => eye.x(q.x)), box));
    const end = (q: Spot): XY => {
      if (!q.line || lay?.mm !== undefined) return to(q.p);
      const [c, d] = q.line.map(to) as [XY, XY];
      if (kind === 'h') return (side > 0) === c.y < d.y ? c : d;
      return (side > 0) === c.x > d.x ? c : d;
    };
    add({ key, kind, a: end(a), b: end(b), text, ca: a.centre, cb: b.centre, ...more, side }, m);
  };

  const size = (key: string, c: Gauge | SizeCon, text: string, m: Meta, lay?: Lay) => {
    const e = entity(s, c.e);
    if (c.kind === 'length') {
      if (e?.kind !== 'line') return;
      let [p, q] = [point(s, e.a), point(s, e.b)] as [XY, XY];
      const r = o.asRead ? 0 : slotMore(s, [c.e]) / 2;
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const u = { x: ((q.x - p.x) / l) * r, y: ((q.y - p.y) / l) * r };
      [p, q] = [{ x: p.x - u.x, y: p.y - u.y }, { x: q.x + u.x, y: q.y + u.y }];
      const home = homeOf([c.e]);
      const box = home ?? part;
      const mid = to({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      const c0 = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
      if (same(p.y, q.y)) return across(key, 'h', { p }, { p: q }, text, m, { lay, home, side: mid.y < c0.y - 1 ? 1 : -1 });
      if (same(p.x, q.x)) return across(key, 'v', { p }, { p: q }, text, m, { lay, home, side: mid.x > c0.x + 1 ? 1 : -1 });
      // Off the line, away from the middle.
      const [a, b] = [to(p), to(q)];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let off = { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
      if (off.x * (mid.x - c0.x) + off.y * (mid.y - c0.y) < 0) off = { x: -off.x, y: -off.y };
      return add({ key, kind: 'd', a, b, text, off, lay }, m);
    }
    if (c.kind === 'radius') {
      if (e?.kind === 'arc') {
        const [o0, a, th] = [point(s, e.c), point(s, e.a), sweep(s, e)];
        const from = -(Math.atan2(a.y - o0.y, a.x - o0.x) + th);
        return add({ key, kind: 'r', c: to(o0), r: radius(s, e) * eye.k, from, sweep: th, text, lay } satisfies RoundDim, m);
      }
      if (e?.kind !== 'circle') return;
      const o0 = point(s, e.c);
      const l = loopOf(e.id);
      // The outline itself, and a large bore in its middle, are measured across like a side.
      const inner = !!l && within(l);
      const pc = { x: (part.x0 + part.x1) / 2, y: (part.y0 + part.y1) / 2 };
      const large = !inner || (e.r * eye.k > 45 && Math.hypot(eye.x(o0.x) - pc.x, eye.y(o0.y) - pc.y) < 2);
      const alone = o.all.ents.filter((x) => !isHelp(x)).length === 1;
      if (large && (inner || alone || e.r * eye.k > 45) && lay?.turn === undefined) return across(key, 'h', { p: { x: o0.x - e.r, y: o0.y } }, { p: { x: o0.x + e.r, y: o0.y } }, text, m, { lay, side: -1 });
      return add({ key, kind: 'r', c: to(o0), r: e.r * eye.k, text, lay: lay?.turn === undefined ? undefined : lay }, m);
    }
    if (c.kind === 'angle') {
      if (e?.kind === 'arc') {
        const [o0, a] = [point(s, e.c), point(s, e.a)];
        const u = Math.atan2(a.y - o0.y, a.x - o0.x);
        // Beyond half a turn the arc is not drawn along: half of it says which one is meant.
        return add({ key, kind: 'a', p: to(o0), u, v: u + Math.min(sweep(s, e), Math.PI * 0.99), r: Math.min(30, radius(s, e) * eye.k * 0.5), text, lay }, m);
      }
      if (e?.kind !== 'line') return;
      let [a, b] = [point(s, e.a), point(s, e.b)];
      if (b.x < a.x) [a, b] = [b, a];
      const l = Math.hypot(b.x - a.x, b.y - a.y) * eye.k;
      return add({ key, kind: 'a', p: to(a), u: 0, v: Math.atan2(b.y - a.y, b.x - a.x), r: Math.max(20, Math.min(34, l * 0.4)), text, lay } satisfies AngleDim, m);
    }
    if (!('f' in c)) return;
    const f = entity(s, c.f);
    if (c.kind === 'between') {
      if (e?.kind !== 'line' || f?.kind !== 'line') return;
      const ids = legs(e, f);
      const [p, q, r0, t] = ids.map((id): XY => point(s, id)) as [XY, XY, XY, XY];
      let u = Math.atan2(q.y - p.y, q.x - p.x);
      const v = Math.atan2(t.y - r0.y, t.x - r0.x);
      // Outside: from one side carried on to the other.
      if (c.outer) u += Math.PI;
      let at = p;
      if (ids[0] !== ids[2]) {
        // Lines apart: where they would meet.
        const x = Math.cos(u) * Math.sin(v) - Math.sin(u) * Math.cos(v);
        const k = Math.abs(x) < 1e-9 ? 0 : ((r0.x - p.x) * Math.sin(v) - (r0.y - p.y) * Math.cos(v)) / x;
        at = { x: p.x + Math.cos(u) * k, y: p.y + Math.sin(u) * k };
      }
      const short = Math.min(Math.hypot(q.x - p.x, q.y - p.y), Math.hypot(t.x - r0.x, t.y - r0.y)) * eye.k;
      return add({ key, kind: 'a', p: to(at), u, v, r: Math.max(20, Math.min(34, short * 0.4)), text, lay } satisfies AngleDim, m);
    }
    if (c.kind === 'distance') {
      if (!e || !f || e.kind === 'path' || f.kind === 'path') return;
      const more = o.asRead ? 0 : slotMore(s, [c.e, c.f]);
      const home = homeOf([c.e, c.f]);
      if (e.kind === 'line' && f.kind === 'line') {
        const [p, q] = [e, f].map((x): [XY, XY] => [point(s, x.a), point(s, x.b)]) as [[XY, XY], [XY, XY]];
        const m0 = (l: [XY, XY]) => ({ x: (l[0].x + l[1].x) / 2, y: (l[0].y + l[1].y) / 2 });
        const spots: [Spot, Spot] = [{ p: m0(p), line: p }, { p: m0(q), line: q }];
        if (same(p[0].x, p[1].x) && same(q[0].x, q[1].x)) return across(key, 'h', ...spots, text, m, { lay, home });
        if (same(p[0].y, p[1].y) && same(q[0].y, q[1].y)) return across(key, 'v', ...spots, text, m, { lay, home });
        const g = gapEnds(s, e, f);
        return add({ key, kind: 'd', a: to(g.from), b: to(g.to), text, lay }, m);
      }
      if (e.kind !== 'line' && f.kind !== 'line') {
        let [p, q] = [point(s, e.c), point(s, f.c)] as [XY, XY];
        if (more) {
          const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
          const u = { x: ((q.x - p.x) / l) * (more / 2), y: ((q.y - p.y) / l) * (more / 2) };
          [p, q] = [{ x: p.x - u.x, y: p.y - u.y }, { x: q.x + u.x, y: q.y + u.y }];
          if (same(p.y, q.y)) return across(key, 'h', { p }, { p: q }, text, m, { lay, home });
          if (same(p.x, q.x)) return across(key, 'v', { p }, { p: q }, text, m, { lay, home });
        }
        return add({ key, kind: 'd', a: to(p), b: to(q), text, lay, ca: !more, cb: !more }, m);
      }
      const [line, round] = e.kind === 'line' ? [e, f] : [f, e];
      return square(key, line as Extract<Ent, { kind: 'line' }>, { at: point(s, (round as Extract<Ent, { kind: 'arc' | 'circle' }>).c), r: 0, centre: true }, text, m, lay);
    }
    if (c.kind !== 'span') return;
    const [a, b] = [endOf(s, c.e), endOf(s, c.f)];
    if (!a || !b) return;
    const round = (id: number) => !!entity(s, id);
    if ('line' in a || 'line' in b) {
      const [l, x, id] = 'line' in a ? [e, b, c.f] : [f, a, c.e];
      if (l?.kind !== 'line' || 'line' in x) return;
      return square(key, l, { at: x.at, r: c.rim ? x.r : 0, centre: round(id) && !c.rim }, text, m, lay);
    }
    const spot = (x: { at: XY; r: number }, id: number, y: { at: XY }): Spot => {
      const r = c.rim ? x.r : 0;
      const [dx, dy] = [y.at.x - x.at.x, y.at.y - x.at.y];
      const l = Math.hypot(dx, dy) || 1;
      const u = c.dir === 'x' ? { x: Math.sign(dx), y: 0 } : c.dir === 'y' ? { x: 0, y: Math.sign(dy) } : { x: dx / l, y: dy / l };
      return { p: { x: x.at.x + u.x * r, y: x.at.y + u.y * r }, centre: round(id) && !c.rim };
    };
    const [p, q] = [spot(a, c.e, b), spot(b, c.f, a)];
    if (c.dir === 'd') return add({ key, kind: 'd', a: to(p.p), b: to(q.p), text, lay, ca: p.centre, cb: q.centre }, m);
    across(key, c.dir === 'x' ? 'h' : 'v', p, q, text, m, { lay });
  };

  /** From a spot square onto a line, to its middle or to the rim towards the line. */
  const square = (key: string, line: Extract<Ent, { kind: 'line' }>, x: { at: XY; r: number; centre: boolean }, text: string, m: Meta, lay?: Lay) => {
    const [a, b] = [point(s, line.a), point(s, line.b)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    const t = (x.at.x - a.x) * u.x + (x.at.y - a.y) * u.y;
    const foot = { x: a.x + u.x * t, y: a.y + u.y * t };
    const d = Math.hypot(foot.x - x.at.x, foot.y - x.at.y) || 1;
    const spot: Spot = { p: { x: x.at.x + ((foot.x - x.at.x) / d) * x.r, y: x.at.y + ((foot.y - x.at.y) / d) * x.r }, centre: x.centre };
    const edge: Spot = { p: foot, line: [a, b] };
    if (same(a.x, b.x)) return across(key, 'h', edge, spot, text, m, { lay });
    if (same(a.y, b.y)) return across(key, 'v', edge, spot, text, m, { lay });
    add({ key, kind: 'd', a: to(foot), b: to(spot.p), text, lay, cb: spot.centre }, m);
  };

  const holed = (id: number) => o.pats.find((p) => p.kind !== 'mirror' && p.of.length === 1 && p.of[0] === id);
  const words = (c: Gauge | SizeCon, from?: unknown): string => {
    const v = shown(s, c);
    const e = entity(s, c.e);
    const text = c.kind === 'radius' ? `${e?.kind === 'circle' ? '⌀' : 'R'}${n(v)}` : c.kind === 'angle' || c.kind === 'between' ? `${n(v)}°` : n(o.asRead ? c.value : v);
    return from ? `≈ ${text}` : text;
  };
  for (const c of o.sizes) {
    if (!('value' in c) || silent(s, c)) continue;
    const open = o.open?.id === c.id ? o.open.asked : null;
    // Half the bolt circle: its diameter stands there already.
    if (!open && c.kind === 'distance' && entity(s, c.e)?.kind !== 'line' && o.pats.some((p) => p.kind === 'circle' && p.of.includes(c.f) && p.about === centreOf(s, c.e))) continue;
    const p = c.kind === 'radius' && !open ? holed(c.e) : undefined;
    const look = open?.look ?? o.look?.(c);
    if (p) size(`s:${c.id}`, c, `${total(p) - p.skip.length} × ${words(c, c.from)}`, { look, con: c, pat: { id: p.id, which: 'n' } }, p.lay?.n ?? c.lay);
    else size(`s:${c.id}`, open?.g ?? c, open?.text ?? words(c, c.from), { look, con: c }, c.lay);
  }
  for (const c of s.follow ?? []) {
    if (!('value' in c) || o.open?.asked.look === 'follows') continue;
    size(`f:${c.id}`, c, `(${words(measured(s, c))})`, { look: o.look?.(c) ?? 'follows', con: c }, c.lay);
  }
  if (o.open && o.open.id === null) size('open', o.open.asked.g, o.open.asked.text, { look: o.open.asked.look });

  for (const p of o.pats) {
    if (p.kind === 'mirror') continue;
    const near = (which: PatternSize, text: string) => (p.from?.includes(which) ? `≈ ${text}` : text);
    if (p.kind === 'circle') {
      const c = circleAt(s, p);
      add({ key: `p:${p.id}:d`, kind: 'r', c: to(c.c), r: c.r * eye.k, text: near('d', o.ring(n(c.r * 2))), lay: p.lay?.d }, { pat: { id: p.id, which: 'd' } });
      continue;
    }
    const t = middleOf(s, p.of);
    patternDims(s, p, 36 / eye.k).lines.forEach((l, i) => {
      const which: PatternSize = p.kind === 'row' ? 'step' : l.n.x ? 'dy' : 'dx';
      // The way to the edge is held by a size of its own already.
      if (l.kind === 'edge' && i === 0 && s.cons.some((c) => c.kind === 'distance' && (p.of.includes(c.f) || p.of.includes(c.e)) && Math.abs(c.value - l.step) < 0.01)) return;
      const text = near(l.kind === 'span' ? which : 'd', l.kind === 'edge' || l.count === 1 ? n(l.step) : `${l.count} × ${n(l.step)}${o.brief && (p.kind === 'grid' || Math.abs(l.n.x) > 0.7) ? '' : ` = ${n(l.count * l.step)}`}`);
      const back = (q: XY): XY => {
        const d = (q.x - t.x) * l.n.x + (q.y - t.y) * l.n.y;
        return { x: q.x - l.n.x * d, y: q.y - l.n.y * d };
      };
      const [a, b] = [back(l.from), back(l.to)];
      const key = `p:${p.id}:${l.kind === 'span' ? which : `e${i}`}`;
      const m: Meta = { pat: { id: p.id, which: l.kind === 'span' ? which : 'step' } };
      const lay = l.kind === 'span' ? p.lay?.[which] : undefined;
      const mid = l.kind === 'span';
      if (same(a.y, b.y)) across(key, 'h', { p: a, centre: mid || i > 0 }, { p: b, centre: mid || i === 0 }, text, m, { lay, side: l.n.y > 0 ? 1 : -1 });
      else if (same(a.x, b.x)) across(key, 'v', { p: a, centre: mid || i > 0 }, { p: b, centre: mid || i === 0 }, text, m, { lay, side: l.n.x > 0 ? 1 : -1 });
      else add({ key, kind: 'd', a: to(l.from), b: to(l.to), text, lay }, m);
    });
  }
  return { dims, meta };
}

const centreOf = (s: Sketch, id: number) => {
  const e = entity(s, id);
  return e?.kind === 'circle' || e?.kind === 'arc' ? e.c : undefined;
};

/** Width under and height left of a box, for a free contour or a drawing whose sizes are not all shown. */
export function overallDims(key: string, box: { minX: number; minY: number; maxX: number; maxY: number }, eye: Eye, text: (v: number) => string, on: boolean): LineDim[] {
  const [x0, x1, y0, y1] = [eye.x(box.minX), eye.x(box.maxX), eye.y(box.maxY), eye.y(box.minY)];
  return [
    { key: `o:w${key}`, kind: 'h', a: { x: x0, y: y1 }, b: { x: x1, y: y1 }, text: text(box.maxX - box.minX), side: -1, on },
    { key: `o:h${key}`, kind: 'v', a: { x: x0, y: y1 }, b: { x: x0, y: y0 }, text: text(box.maxY - box.minY), side: -1, on },
  ];
}
