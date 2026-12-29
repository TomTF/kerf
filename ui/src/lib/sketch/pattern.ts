/**
 * Patterns in the sketch (Design-Konzept 6a): a row, a grid or a bolt circle of copies of a
 * template. The solver only moves the template; the copies are made here from the solved sketch,
 * checked against the outline around them, and handed to the CAM core as plain segments.
 */
import type { SketchSeg } from '../cam/types';
import { contourTrace } from './contour';
import { shaped } from './corners';
import { DEG, addCon, addEnt, addPoint, between, gapValue, isHelp, pointsOf, slope, spanNow, toSegments, type Con, type Ent, type New, type Pattern, type PatternKind, type Sized, type Sketch, total } from './model';
export { total } from './model';
import { closed, inside, solve } from './solve';

/** Least web in the sketch between a copy and the outline or another hole (mm). */
export const WEB = 5;

export type XY = { x: number; y: number };

/** A copy as drawn: its pattern, its number (1 … total − 1) and its entities in the expanded sketch. */
export interface Copy {
  pat: number;
  index: number;
  skipped: boolean;
  ents: number[];
}

export interface Expanded {
  /** The sketch with every copy as plain entities (ids from `s.next` on). */
  s: Sketch;
  copies: Copy[];
  /** The copy an entity of the expanded sketch belongs to. */
  byEnt: Map<number, Copy>;
  /** Arcs and slants made at corners: the corner's point. */
  byCorner: Map<number, number>;
}

/** Chords stand this far inside a curve at most (mm); checks allow for it. */
const SAG = 0.02;

type Points = Map<number, XY>;
const pointMap = (s: Sketch): Points => new Map(s.pts.map((p) => [p.id, p]));
const clone = (s: Sketch): Sketch => JSON.parse(JSON.stringify(s)) as Sketch;

/** The pattern whose template holds this entity (a mirror only when no other does). */
export function patternOf(s: Sketch, ent: number): Pattern | undefined {
  return s.pats.find((p) => p.kind !== 'mirror' && p.of.includes(ent)) ?? mirrorOf(s, ent);
}

export type Mirror = Extract<Pattern, { kind: 'mirror' }>;
export function mirrorOf(s: Sketch, ent: number): Mirror | undefined {
  return s.pats.find((p): p is Mirror => p.kind === 'mirror' && p.of.includes(ent));
}

/** Points along an entity: the ends of a line, an arc or circle in chords at most 0.02 mm off the curve. */
function trace(P: Points, e: Ent): XY[] {
  if (e.kind === 'line') return [P.get(e.a)!, P.get(e.b)!];
  if (e.kind === 'path') return contourTrace((id) => P.get(id)!, e, SAG);
  const c = P.get(e.c)!;
  let r = 0;
  let a0 = 0;
  let sw = 2 * Math.PI;
  if (e.kind === 'circle') r = e.r;
  else {
    const a = P.get(e.a)!;
    const b = P.get(e.b)!;
    r = Math.hypot(a.x - c.x, a.y - c.y);
    a0 = Math.atan2(a.y - c.y, a.x - c.x);
    sw = Math.atan2(b.y - c.y, b.x - c.x) - a0;
    while (sw <= 1e-9) sw += 2 * Math.PI;
  }
  const n = Math.max(2, Math.ceil(sw / (2 * Math.acos(Math.max(0, 1 - SAG / Math.max(r, SAG))))));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: c.x + r * Math.cos(a0 + (sw * k) / n), y: c.y + r * Math.sin(a0 + (sw * k) / n) }));
}

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxOf(traces: XY[][]): Box {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const t of traces) {
    for (const q of t) {
      b.minX = Math.min(b.minX, q.x);
      b.minY = Math.min(b.minY, q.y);
      b.maxX = Math.max(b.maxX, q.x);
      b.maxY = Math.max(b.maxY, q.y);
    }
  }
  return b;
}

const mid = (b: Box): XY => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });

/** Entities joined by shared points: a closed one is a shape (outline, hole, round). */
export interface Loop {
  ents: Ent[];
  closed: boolean;
  traces: XY[][];
  box: Box;
}

export function loops(s: Sketch, P: Points = pointMap(s)): Loop[] {
  // Helper lines are never cut: they close no shape.
  const all = s.ents.filter((e) => !isHelp(e));
  const up = new Map(all.map((e) => [e.id, e.id]));
  const root = (id: number): number => {
    let r = id;
    while (up.get(r) !== r) r = up.get(r)!;
    up.set(id, r);
    return r;
  };
  // Joined at their ends only: arcs around one centre are not one shape.
  const byPoint = new Map<number, number>();
  for (const e of all) {
    if (e.kind === 'circle' || e.kind === 'path') continue;
    for (const p of [e.a, e.b]) {
      const other = byPoint.get(p);
      if (other === undefined) byPoint.set(p, e.id);
      else up.set(root(e.id), root(other));
    }
  }
  const groups = new Map<number, Ent[]>();
  for (const e of all) {
    const r = root(e.id);
    const g = groups.get(r);
    if (g) g.push(e);
    else groups.set(r, [e]);
  }
  return [...groups.values()].map((ents) => {
    const traces = ents.map((e) => trace(P, e));
    return { ents, closed: closed(ents), traces, box: boxOf(traces) };
  });
}

/** Middle of the box around the template: where the pattern is measured from. */
export function middleOf(s: Sketch, of: number[], P: Points = pointMap(s)): XY {
  const es = of.map((id) => s.ents.find((e) => e.id === id)).filter((e): e is Ent => !!e);
  return mid(boxOf(es.map((e) => trace(P, e))));
}

/** Size of the box around the template (mm). */
export function sizeOf(s: Sketch, of: number[]): { w: number; h: number } {
  const P = pointMap(s);
  const b = boxOf(of.flatMap((id) => s.ents.filter((e) => e.id === id).map((e) => trace(P, e))));
  return { w: b.maxX - b.minX, h: b.maxY - b.minY };
}

/**
 * The smallest closed shape around the template (not part of it). With `outer`, a template
 * outside every shape gets the largest closed shape of the sketch: the part it should lie in.
 */
export function outline(s: Sketch, of: number[], P: Points = pointMap(s), ls: Loop[] = whole(s, P), outer = false): Loop | null {
  const m = middleOf(s, of, P);
  const area = (l: Loop) => (l.box.maxX - l.box.minX) * (l.box.maxY - l.box.minY);
  const shapes = ls.filter((l) => l.closed && !l.ents.some((e) => of.includes(e.id)));
  const around = shapes.filter((l) => inside(m, l.traces)).sort((a, b) => area(a) - area(b))[0];
  return around ?? (outer ? (shapes.sort((a, b) => area(b) - area(a))[0] ?? null) : null);
}

/** The shapes of a sketch, those closed by their mirrored half too. */
export function whole(s: Sketch, P: Points = pointMap(s)): Loop[] {
  const halves = s.pats.filter((p) => p.kind === 'mirror');
  return halves.length ? loops(expand({ ...s, pats: halves }).s) : loops(s, P);
}

/** The axis of a mirror: a point on it and its direction. */
export function axisOf(s: Sketch, p: Mirror, P: Points = pointMap(s)): { at: XY; u: XY } {
  const e = typeof p.axis === 'number' ? s.ents.find((x) => x.id === p.axis) : undefined;
  if (e?.kind === 'line') {
    const [a, b] = [P.get(e.a)!, P.get(e.b)!];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l > 1e-9) return { at: { x: a.x, y: a.y }, u: { x: (b.x - a.x) / l, y: (b.y - a.y) / l } };
  }
  const o = outline(s, p.of, P, loops(s, P));
  return { at: o ? mid(o.box) : p.at, u: p.axis === 'h' ? { x: 1, y: 0 } : { x: 0, y: 1 } };
}

/** How far `q` lies from the axis, positive on its left. */
export const offAxis = (x: { at: XY; u: XY }, q: XY) => x.u.x * (q.y - x.at.y) - x.u.y * (q.x - x.at.x);

/** A shape that can be repeated (Design-Konzept 6a): a circle, a four-sided shape or a slot. */
function cutout(l: Loop): boolean {
  if (!l.closed) return false;
  const lines = l.ents.filter((e) => e.kind === 'line').length;
  const arcs = l.ents.filter((e) => e.kind === 'arc').length;
  if (l.ents.length === 1) return l.ents[0]!.kind === 'circle';
  return l.ents.length === 4 && ((lines === 4 && arcs === 0) || (lines === 2 && arcs === 2));
}

/**
 * The template for "Wiederholen" from the selected entities, or null: each must belong to a
 * circle, rectangle or slot with nothing inside it (not an outline with holes), none of them
 * already a template.
 */
export function repeatable(s: Sketch, sel: number[]): number[] | null {
  if (!sel.length) return null;
  const P = pointMap(s);
  const ls = loops(s, P);
  const chosen = ls.filter((l) => l.ents.some((e) => sel.includes(e.id)));
  if (!chosen.length || !chosen.every(cutout)) return null;
  const ids = new Set(chosen.flatMap((l) => l.ents.map((e) => e.id)));
  if (s.pats.some((p) => p.kind !== 'mirror' && p.of.some((id) => ids.has(id)))) return null;
  const others = ls.filter((l) => !chosen.includes(l));
  if (chosen.some((l) => others.some((o) => inside(mid(o.box), l.traces)))) return null;
  return s.ents.filter((e) => ids.has(e.id)).map((e) => e.id);
}

/** What the template is, for its name in the panel ("Loch ⌀ 10", "Quadrat 14 × 14"). */
export type TemplateLook = { kind: 'hole'; d: number } | { kind: 'square' | 'rect' | 'slot' | 'shape'; w: number; h: number } | { kind: 'many'; n: number };

export function look(s: Sketch, of: number[]): TemplateLook {
  const es = of.map((id) => s.ents.find((e) => e.id === id)).filter((e): e is Ent => !!e);
  const ls = loops(s).filter((l) => l.ents.some((e) => of.includes(e.id)));
  if (ls.length > 1) return { kind: 'many', n: ls.length };
  const [one] = es;
  if (es.length === 1 && one?.kind === 'circle') return { kind: 'hole', d: one.r * 2 };
  const { w, h } = sizeOf(s, of);
  const lines = es.filter((e) => e.kind === 'line').length;
  const four = lines === 4 && es.length === 4;
  const kind = four ? (Math.abs(w - h) < 0.05 ? 'square' : 'rect') : lines === 2 && es.length === 4 ? 'slot' : 'shape';
  return { kind, w, h };
}

/** Unit vector a row runs along, its sign included. */
export function rowAxis(s: Sketch, p: Extract<Pattern, { kind: 'row' }>, P: Points = pointMap(s)): XY {
  let u = { x: 1, y: 0 };
  if (p.dir === 'y') u = { x: 0, y: 1 };
  else if (typeof p.dir === 'number') {
    const e = s.ents.find((x) => x.id === p.dir);
    if (e?.kind === 'line') {
      const a = P.get(e.a)!;
      const b = P.get(e.b)!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l > 1e-9) u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    }
  }
  return { x: u.x * p.sign, y: u.y * p.sign };
}

/** Along `u`: where the template's middle lies (`at`) and where the outline starts and ends. */
export interface Reach {
  at: number;
  near: number;
  far: number;
}

export function reach(s: Sketch, of: number[], u: XY, P: Points = pointMap(s), ls?: Loop[], outer = true): Reach | null {
  const o = outline(s, of, P, ls, outer);
  if (!o) return null;
  const proj = (q: XY) => q.x * u.x + q.y * u.y;
  const all = o.traces.flat().map(proj);
  return { at: proj(middleOf(s, of, P)), near: Math.min(...all), far: Math.max(...all) };
}

/** Centre to centre along a row: as set, or spread so the last copy lies `edge` from the outline. */
export function rowStep(s: Sketch, p: Extract<Pattern, { kind: 'row' }>, P: Points = pointMap(s)): number {
  if (p.spread === 'step' || p.n < 2) return p.step;
  const r = reach(s, p.of, rowAxis(s, p, P), P);
  return r ? Math.max(0, (r.far - p.edge - r.at) / (p.n - 1)) : p.step;
}

/** Centre of a bolt circle. */
export function centreOf(s: Sketch, p: Extract<Pattern, { kind: 'circle' }>, P: Points = pointMap(s)): XY {
  return typeof p.about === 'number' ? (P.get(p.about) ?? { x: 0, y: 0 }) : p.about;
}

/** Degrees between neighbours on a bolt circle. */
export function circleStep(p: Extract<Pattern, { kind: 'circle' }>): number {
  if (p.whole) return 360 / p.n;
  return p.n > 1 ? p.span / (p.n - 1) : 0;
}

/** A bolt circle as the panel shows it: radius to the template and its angle, clockwise from the top. */
export function circleAt(s: Sketch, p: Extract<Pattern, { kind: 'circle' }>, P: Points = pointMap(s)): { c: XY; r: number; start: number } {
  const c = centreOf(s, p, P);
  const t = middleOf(s, p.of, P);
  const r = Math.hypot(t.x - c.x, t.y - c.y);
  const start = r < 1e-9 ? 0 : ((Math.atan2(t.x - c.x, t.y - c.y) / DEG) % 360 + 360) % 360;
  return { c, r, start };
}

/** Where each place of the pattern puts a point of the template (index 0: the template itself). */
export function transforms(s: Sketch, p: Pattern, P: Points = pointMap(s)): ((q: XY) => XY)[] {
  const move = (dx: number, dy: number) => (q: XY) => ({ x: q.x + dx, y: q.y + dy });
  if (p.kind === 'row') {
    const u = rowAxis(s, p, P);
    const step = rowStep(s, p, P);
    return Array.from({ length: p.n }, (_, k) => move(u.x * k * step, u.y * k * step));
  }
  if (p.kind === 'grid') {
    const out: ((q: XY) => XY)[] = [];
    for (let j = 0; j < p.ny; j++) {
      for (let i = 0; i < p.nx; i++) out.push(move(p.sx * (i * p.dx + (p.stagger && j % 2 ? p.dx / 2 : 0)), p.sy * j * p.dy));
    }
    return out;
  }
  if (p.kind === 'mirror') {
    const x = axisOf(s, p, P);
    return [(q) => q, (q) => ({ x: q.x + 2 * offAxis(x, q) * x.u.y, y: q.y - 2 * offAxis(x, q) * x.u.x })];
  }
  const c = centreOf(s, p, P);
  const step = circleStep(p);
  return Array.from({ length: p.n }, (_, k) => {
    // Clockwise: a negative turn in the drawing (Y up).
    const t = -k * step * DEG;
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    return (q: XY) => ({ x: c.x + (q.x - c.x) * cos - (q.y - c.y) * sin, y: c.y + (q.x - c.x) * sin + (q.y - c.y) * cos });
  });
}

/**
 * Adds the copies of `es` as `p` places them (measured in `s`) to `to`, as plain entities. A point
 * on the axis of a mirror is the same on both sides: there the halves are joined. `points`: which
 * point became which, one map for each copy.
 */
function addCopies(to: Sketch, s: Sketch, p: Pattern, es: Ent[], P: Points, keepSkipped: boolean, points: Map<number, number>[] = []): Copy[] {
  const out: Copy[] = [];
  const turned = p.kind === 'mirror';
  transforms(s, p).forEach((f, index) => {
    if (index === 0) return;
    const skipped = p.skip.includes(index);
    if (skipped && !keepSkipped) return;
    const ids = new Map<number, number>();
    const pt = (id: number) => {
      let n = ids.get(id);
      if (n === undefined) {
        const was = P.get(id)!;
        const q = f(was);
        n = turned && Math.hypot(q.x - was.x, q.y - was.y) < ON_AXIS ? id : addPoint(to, q.x, q.y);
        ids.set(id, n);
      }
      return n;
    };
    const ents = es.map((e) =>
      addEnt(to, e.kind === 'path' ? { kind: 'path', v: e.v.map(pt), r: [...e.r], b: e.b.map((b) => (turned ? -b : b)) } : e.kind === 'line' ? { kind: 'line', a: pt(e.a), b: pt(e.b) } : e.kind === 'arc' ? { kind: 'arc', c: pt(e.c), a: pt(turned ? e.b : e.a), b: pt(turned ? e.a : e.b) } : { kind: 'circle', c: pt(e.c), r: e.r, ...(e.mark ? { mark: true as const } : {}) }),
    );
    points.push(ids);
    out.push({ pat: p.id, index, skipped, ents });
  });
  return out;
}

/** Points closer to the axis than this lie on it (mm). */
const ON_AXIS = 1e-6;

/** Elements of the shapes whose middle lies on the axis: they are their own counterpart. */
function selfMirrored(ls: Loop[], x: { at: XY; u: XY }): Set<number> {
  return new Set(ls.filter((l) => l.closed && Math.abs(offAxis(x, mid(l.box))) < ON_AXIS).flatMap((l) => l.ents.map((e) => e.id)));
}

/** The sketch with every copy as plain entities; without `keepSkipped` the left-out ones are absent. */
export function expand(s: Sketch, keepSkipped = true): Expanded {
  const { s: base, made: byCorner } = shaped(s);
  const x: Sketch = { pts: [...base.pts], ents: [...base.ents], cons: s.cons, pats: s.pats, next: base.next };
  const ents = new Map(base.ents.map((e) => [e.id, e]));
  const P = pointMap(base);
  /** The template as drawn, with what stands at its corners. */
  const own = (p: Pattern) => {
    const of = new Set(p.of);
    const at = [...byCorner].filter(([, pt]) => s.ents.filter((e) => e.kind === 'line' && !isHelp(e) && (e.a === pt || e.b === pt)).every((e) => of.has(e.id)));
    return [...p.of, ...at.map(([id]) => id)].flatMap((id) => ents.get(id) ?? []);
  };
  const copies = s.pats.flatMap((p) => (p.kind === 'mirror' ? [] : addCopies(x, s, p, own(p), P, keepSkipped)));
  const ls = s.pats.some((p) => p.kind === 'mirror') ? loops(x) : [];
  for (const p of s.pats) {
    if (p.kind !== 'mirror') continue;
    // What a pattern on this side made is on the other side too.
    const inside = new Set(s.pats.filter((q) => q.kind !== 'mirror' && q.of.every((id) => p.of.includes(id))).map((q) => q.id));
    const more = new Set(copies.filter((c) => inside.has(c.pat) && !c.skipped).flatMap((c) => c.ents));
    const self = selfMirrored(ls, axisOf(s, p));
    copies.push(...addCopies(x, s, p, [...own(p), ...x.ents.filter((e) => more.has(e.id))].filter((e) => !self.has(e.id)), pointMap(x), keepSkipped));
  }
  const byEnt = new Map<number, Copy>();
  for (const c of copies) for (const id of c.ents) byEnt.set(id, c);
  return { s: x, copies, byEnt, byCorner };
}

/** Segments for the CAM core: every copy a contour of its own, left-out copies absent. */
export function cutSegments(s: Sketch): SketchSeg[] {
  const x = expand(s, false).s;
  return toSegments({ ...x, ents: x.ents.filter((e) => !isHelp(e) && !(e.kind === 'circle' && e.mark && !s.holes)) });
}

/** Middles of the holes that are only marked, copies too; "Nur Löcher" cuts all of them. */
export function markPoints(s: Sketch): XY[] {
  if (s.holes) return [];
  const x = expand(s, false).s;
  return x.ents.flatMap((e) => (e.kind === 'circle' && e.mark ? [x.pts.find((q) => q.id === e.c)!] : [])).map(({ x, y }) => ({ x, y }));
}

/**
 * "Muster auflösen": the copies become normal elements (the left-out ones go), the pattern goes.
 * Each former copy keeps what held the template, so the part stays as fully sized as it was:
 * the template's own conditions (its sizes as "gleich groß" to it), its distances to the rest
 * measured again from the copy, and on a bolt circle the distance to the place before, which
 * holds the turn.
 */
export function dissolve(s: Sketch, id: number) {
  const p = s.pats.find((x) => x.id === id);
  if (!p) return;
  if (p.kind === 'mirror') {
    // A pattern on this side: its copies become elements first, so the other side gets them.
    for (const q of s.pats.filter((q) => q.kind !== 'mirror' && q.of.every((e) => p.of.includes(e)))) dissolve(s, q.id);
    const self = selfMirrored(loops(s), axisOf(s, p));
    p.of = p.of.filter((e) => !self.has(e));
  }
  const own = new Set(p.of);
  const es = p.of.map((e) => s.ents.find((x) => x.id === e)).filter((e): e is Ent => !!e);
  const corner = new Set(es.flatMap(pointsOf));
  const held = s.cons.filter((c) => own.has(c.e) || ('f' in c && own.has(c.f)) || (c.kind === 'span' && (corner.has(c.e) || corner.has(c.f))));
  const points: Map<number, number>[] = [];
  const level = p.kind !== 'mirror' || Math.min(Math.abs(axisOf(s, p).u.x), Math.abs(axisOf(s, p).u.y)) < 1e-9;
  const copies = addCopies(s, s, p, es, pointMap(s), false, points);
  s.pats = s.pats.filter((x) => x.id !== id);
  for (const q of s.pats) if (q.kind === 'mirror' && p.of.every((e) => q.of.includes(e))) q.of.push(...copies.flatMap((c) => c.ents));
  const corners = (s.corners ?? []).flatMap((c) => points.flatMap((to) => (to.has(c.p) && to.get(c.p) !== c.p ? [{ ...c, p: to.get(c.p)! }] : [])));
  if (corners.length) s.corners = [...s.corners!, ...corners];
  const P = pointMap(s);
  // Only what takes sizes comes here: a free contour is never the template of a pattern with any.
  const ent = (e: number) => s.ents.find((x) => x.id === e) as Sized;
  const measured = (e: number, f: number): New<Con> => {
    const g = gapValue((q) => P.get(q)!, ent(e), ent(f));
    return { kind: 'distance', e, f, value: Math.abs(g.d), side: g.d < 0 ? -1 : 1 };
  };
  /** Directions seen in the mirror, measured again; true when that took care of the condition. */
  const mirrored = (k: Con, map: (e: number) => number): boolean => {
    const e = ent(map(k.e));
    if (e.kind !== 'line') return false;
    if (k.kind === 'between') {
      const f = ent(map(k.f));
      if (f.kind === 'line') addCon(s, { kind: 'between', e: e.id, f: f.id, ...between(s, e, f) });
      return true;
    }
    if (k.kind !== 'angle' && (level || (k.kind !== 'horizontal' && k.kind !== 'vertical'))) return false;
    addCon(s, { kind: 'angle', e: e.id, ...slope(s, e) });
    return true;
  };
  let before = es.map((e) => e.id);
  for (const [n, c] of copies.entries()) {
    const to = new Map([...points[n]!, ...es.map((e, i) => [e.id, c.ents[i]!] as const)]);
    const map = (e: number) => to.get(e) ?? e;
    for (const k of held) {
      if (k.kind === 'span') {
        // A corner on the axis of a mirror is the same on both sides: nothing new to hold.
        const [e, f] = [map(k.e), map(k.f)];
        if (e !== f && (e !== k.e || f !== k.f)) addCon(s, spanNow(s, { ...k, e, f }));
      } else if (k.kind === 'length' || k.kind === 'radius') addCon(s, { kind: 'equal', e: k.e, f: map(k.e) });
      else if (k.kind === 'distance' && (p.kind === 'mirror' || !(own.has(k.e) && own.has(k.f)))) addCon(s, measured(map(k.e), map(k.f)));
      else if (p.kind === 'mirror' && mirrored(k, map)) continue;
      else addCon(s, { ...k, e: map(k.e), ...('f' in k ? { f: map(k.f) } : {}) } as New<Con>);
    }
    const [a, b] = [ent(before[0]!), ent(c.ents[0]!)];
    if (p.kind === 'circle' && es[0]!.kind !== 'path' && a.kind !== 'line' && b.kind !== 'line') addCon(s, measured(a.id, b.id));
    before = c.ents;
  }
}

/** "Nur erstes Loch": the copies go, the template stays. */
export function keepFirst(s: Sketch, id: number) {
  s.pats = s.pats.filter((x) => x.id !== id);
}

/**
 * Moves the template by `d`. Distances from it to the rest of the sketch are measured again, so
 * the solver keeps it where it was put.
 */
export function shiftTemplate(s: Sketch, of: number[], d: XY) {
  const own = new Set(of);
  const moved = new Set(s.ents.filter((e) => own.has(e.id)).flatMap(pointsOf));
  for (const q of s.pts) {
    if (!moved.has(q.id)) continue;
    q.x += d.x;
    q.y += d.y;
  }
  const P = pointMap(s);
  s.cons = s.cons.map((c) => (c.kind === 'span' ? spanNow(s, c) : c));
  for (const c of s.cons) {
    if (c.kind !== 'distance' || own.has(c.e) === own.has(c.f)) continue;
    const e = s.ents.find((x) => x.id === c.e);
    const f = s.ents.find((x) => x.id === c.f);
    if (!e || !f || e.kind === 'path' || f.kind === 'path') continue;
    const g = gapValue((id) => P.get(id)!, e, f);
    c.value = Math.abs(g.d);
    c.side = g.d < 0 ? -1 : 1;
  }
}

/** Puts the template's middle `r` from the bolt circle's centre at `start` degrees (clockwise from the top). */
export function placeOnCircle(s: Sketch, p: Extract<Pattern, { kind: 'circle' }>, r: number, start: number) {
  const P = pointMap(s);
  const c = centreOf(s, p, P);
  const t = middleOf(s, p.of, P);
  shiftTemplate(s, p.of, { x: c.x + r * Math.sin(start * DEG) - t.x, y: c.y + r * Math.cos(start * DEG) - t.y });
}

/** Puts the first copy of a row `edge` from the outline where the row starts. */
export function placeAtEdge(s: Sketch, p: Extract<Pattern, { kind: 'row' }>, edge: number) {
  const u = rowAxis(s, p);
  const r = reach(s, p.of, u);
  if (!r) return;
  const d = r.near + edge - r.at;
  shiftTemplate(s, p.of, { x: u.x * d, y: u.y * d });
}

/** Moves the template so the pattern sits in the middle of the outline (rows and grids). */
export function centre(s: Sketch, p: Pattern) {
  if (p.kind === 'circle' || p.kind === 'mirror') return;
  const P = pointMap(s);
  const ls = whole(s, P);
  const shift = (u: XY, span: number) => {
    const r = reach(s, p.of, u, P, ls);
    return r ? (r.near + r.far) / 2 - (r.at + span / 2) : 0;
  };
  if (p.kind === 'row') {
    const u = rowAxis(s, p, P);
    const d = shift(u, (p.n - 1) * rowStep(s, p, P));
    shiftTemplate(s, p.of, { x: u.x * d, y: u.y * d });
    return;
  }
  const dx = shift({ x: p.sx, y: 0 }, (p.nx - 1) * p.dx + (p.stagger && p.ny > 1 ? p.dx / 2 : 0));
  const dy = shift({ x: 0, y: p.sy }, (p.ny - 1) * p.dy);
  shiftTemplate(s, p.of, { x: p.sx * dx, y: p.sy * dy });
}

/**
 * A new pattern for the template `of`, in a size that fits: the copies go towards the far side of
 * the outline, spread edge to edge (row) or about three template sizes apart.
 */
export function makePattern(s: Sketch, of: number[], kind: Exclude<PatternKind, 'mirror'>, id: number): Pattern {
  const P = pointMap(s);
  const ls = whole(s, P);
  const { w, h } = sizeOf(s, of);
  const size = Math.max(w, h, 1);
  const t = middleOf(s, of, P);
  const o = outline(s, of, P, ls);
  const towards = (u: XY): 1 | -1 => {
    if (!o) return 1;
    const m = mid(o.box);
    return (m.x - t.x) * u.x + (m.y - t.y) * u.y < 0 ? -1 : 1;
  };
  /** How many fit from the template to the far side with its own margin there, about three sizes apart. */
  const fit = (u: XY) => {
    const r = reach(s, of, u, P, ls, false);
    if (!r) return { n: 3, step: Math.round(size * 3), edge: 0 };
    const edge = r.at - r.near;
    const room = r.far - edge - r.at;
    const n = room < size + WEB ? 1 : Math.min(10, Math.floor(room / (size * 3)) + 1);
    return { n, step: n > 1 ? Math.floor(room / (n - 1)) : Math.round(size * 3), edge };
  };
  const base = { id, of, skip: [] };
  if (kind === 'row') {
    // Along the side with more room.
    const sx = towards({ x: 1, y: 0 });
    const sy = towards({ x: 0, y: 1 });
    const fx = fit({ x: sx, y: 0 });
    const fy = fit({ x: 0, y: sy });
    const [dir, sign, f] = fy.n > fx.n ? (['y', sy, fy] as const) : (['x', sx, fx] as const);
    return { ...base, kind, dir, sign, n: Math.max(2, f.n), spread: o ? 'edges' : 'step', step: f.step, edge: Math.round(f.edge * 10) / 10 };
  }
  if (kind === 'grid') {
    const sx = towards({ x: 1, y: 0 });
    const sy = towards({ x: 0, y: 1 });
    const fx = fit({ x: sx, y: 0 });
    const fy = fit({ x: 0, y: sy });
    return { ...base, kind, nx: fx.n, ny: fy.n, dx: fx.step, dy: fy.step, sx, sy, stagger: false };
  }
  // Around the nearest other circle (a bore, the outer circle), else the nearest arc (a rounded
  // corner is a poor centre), else the middle of the outline.
  const rounds = s.ents.filter((e): e is Extract<Ent, { kind: 'circle' | 'arc' }> => (e.kind === 'circle' || e.kind === 'arc') && !of.includes(e.id));
  const byDist = (a: Extract<Ent, { kind: 'circle' | 'arc' }>, b: Extract<Ent, { kind: 'circle' | 'arc' }>) => dist(P.get(a.c)!, t) - dist(P.get(b.c)!, t);
  const closest = rounds.filter((e) => e.kind === 'circle').sort(byDist)[0] ?? rounds.sort(byDist)[0];
  const about = closest ? closest.c : o ? mid(o.box) : { x: t.x, y: t.y - size * 3 };
  return { ...base, kind, about, n: 6, whole: true, span: 180 };
}

const dist = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/** Copies that do not fit, by number (0: the template): over the outline, or closer than the web to it, another copy or a hole. */
export interface Finding {
  pat: number;
  out: number[];
  tight: number[];
}

function segGap(a: XY, b: XY, c: XY, d: XY): number {
  const cross = (p: XY, q: XY, r: XY) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(toSeg(a, c, d), toSeg(b, c, d), toSeg(c, a, b), toSeg(d, a, b));
}

function toSeg(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/**
 * Whether two traced shapes come closer than `limit` (crossing counts as 0). Only the pieces of
 * `b` near the box of `a` are measured: a long outline costs a few of its segments, not all.
 */
function closer(a: XY[][], b: XY[][], limit: number, box: Box = boxOf(a)): boolean {
  const x0 = box.minX - limit;
  const x1 = box.maxX + limit;
  const y0 = box.minY - limit;
  const y1 = box.maxY + limit;
  for (const u of b) {
    for (let j = 1; j < u.length; j++) {
      const c = u[j - 1]!;
      const d = u[j]!;
      if (Math.max(c.x, d.x) < x0 || Math.min(c.x, d.x) > x1 || Math.max(c.y, d.y) < y0 || Math.min(c.y, d.y) > y1) continue;
      for (const t of a) for (let i = 1; i < t.length; i++) if (segGap(t[i - 1]!, t[i]!, c, d) < limit) return true;
    }
  }
  return false;
}

/** A test point a hair off, so it never lies level with a corner of the traced outline. */
const nudge = (q: XY): XY => ({ x: q.x + 1.3e-7, y: q.y + 0.7e-7 });

const near = (a: Box, b: Box, m: number) => a.minX - m < b.maxX && b.minX - m < a.maxX && a.minY - m < b.maxY && b.minY - m < a.maxY;

/** Shapes sorted into square cells, so the ones near a copy are found without looking at all. */
class Cells {
  #cells = new Map<number, Loop[]>();
  /** Shapes spanning many cells (an outline): always looked at. */
  #big: Loop[] = [];
  constructor(private size: number) {}
  #range(b: Box, m: number): [number, number, number, number] {
    const f = (v: number) => Math.floor(v / this.size);
    return [f(b.minX - m), f(b.minY - m), f(b.maxX + m), f(b.maxY + m)];
  }
  /** One number per cell; sketches stay far below a million cells across. */
  #key = (i: number, j: number) => i * 1_048_576 + j;
  add(l: Loop) {
    const [i0, j0, i1, j1] = this.#range(l.box, 0);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 64) {
      this.#big.push(l);
      return;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = this.#key(i, j);
        const c = this.#cells.get(k);
        if (c) c.push(l);
        else this.#cells.set(k, [l]);
      }
    }
  }
  near(b: Box, m: number): Set<Loop> {
    const out = new Set(this.#big);
    const [i0, j0, i1, j1] = this.#range(b, m);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const l of this.#cells.get(this.#key(i, j)) ?? []) out.add(l);
    return out;
  }
}

/**
 * Places of each pattern that do not fit; patterns that fit are not listed. The template counts
 * as place 0: outside the part (or touching its outline) it is a finding too, as soon as the
 * sketch has a closed shape it should lie in. `only` checks one pattern.
 */
export function check(s: Sketch, web = WEB, only?: number): Finding[] {
  const pats = s.pats.filter((p) => only === undefined || p.id === only);
  if (!pats.length) return [];
  const base = pointMap(s);
  const baseLoops = whole(s, base);
  const ex = expand(s, false);
  const P = pointMap(ex.s);
  const ls = loops(ex.s, P);
  const loopOf = new Map<number, Loop>();
  for (const l of ls) for (const e of l.ents) loopOf.set(e.id, l);
  const sizes = ls.map((l) => Math.max(l.box.maxX - l.box.minX, l.box.maxY - l.box.minY)).sort((a, b) => a - b);
  const cells = new Cells(Math.max((sizes[sizes.length >> 1] ?? 1) + web, 1));
  for (const l of ls) cells.add(l);
  const limit = web - 2 * SAG;
  /** What a mirror put beside the axis: over the edge of the part its template lies in, or too close to something. */
  const reflected = (p: Mirror): Finding[] => {
    const src = new Set(p.of);
    const own = new Set(ex.copies.filter((c) => c.pat === p.id).flatMap((c) => c.ents));
    let [out, tight] = [false, false];
    for (const l of ls) {
      // A half that closes the shape is part of it.
      if (!l.closed || !l.ents.every((e) => own.has(e.id))) continue;
      const around = ls.filter((o) => o.closed && o !== l && !o.ents.some((e) => own.has(e.id) || src.has(e.id)) && p.of.some((id) => inside(nudge(mid(loopOf.get(id)?.box ?? l.box)), o.traces)));
      const m = nudge(mid(l.box));
      for (const o of around) if (!inside(m, o.traces) || closer(l.traces, o.traces, limit, l.box)) out = true;
      for (const o of cells.near(l.box, web)) {
        if (o === l || around.includes(o) || !near(o.box, l.box, web)) continue;
        if (closer(l.traces, o.traces, limit, l.box)) tight = true;
      }
    }
    return out || tight ? [{ pat: p.id, out: out ? [1] : [], tight: tight ? [1] : [] }] : [];
  };
  return pats.flatMap((p) => {
    if (p.kind === 'mirror') return reflected(p);
    const o = outline(s, p.of, base, baseLoops, true);
    const around = o ? loopOf.get(o.ents[0]!.id) : undefined;
    const own = new Set(p.of);
    // A template joined to the rest of the drawing at a point (a corner snapped onto the outline).
    // A helper line only carries a size, and rounds around one centre do not touch.
    const ends = (e: Ent) => (e.kind === 'circle' || isHelp(e) ? [] : e.kind === 'path' ? e.v : [e.a, e.b]);
    const others = new Set(s.ents.filter((e) => !own.has(e.id)).flatMap(ends));
    const joined = s.ents.some((e) => own.has(e.id) && ends(e).some((q) => others.has(q)));
    const template = { index: 0, loops: [...new Set(p.of.flatMap((id) => loopOf.get(id) ?? []))] };
    const places = [template, ...ex.copies.filter((c) => c.pat === p.id).map((c) => ({ index: c.index, loops: [...new Set(c.ents.map((id) => loopOf.get(id)!))] }))];
    const out: number[] = [];
    const tight: number[] = [];
    for (const c of places) {
      const traces = c.loops.flatMap((l) => l.traces);
      const box = boxOf(traces);
      // Without crossing the outline, the middle tells inside from outside.
      const over = c.index === 0 && joined;
      if (over || (around && !c.loops.includes(around) && (!inside(nudge(mid(box)), around.traces) || closer(traces, around.traces, limit, box)))) out.push(c.index);
      // The template's room to holes of the drawing is the operator's own; its copies are checked against it.
      if (c.index === 0) continue;
      let clash = false;
      for (const l of cells.near(box, web)) {
        if (l === around || c.loops.includes(l) || !near(l.box, box, web)) continue;
        // Inside another shape, around another shape (a large copy over a hole), or too close to it.
        if ((l.closed && inside(nudge(mid(box)), l.traces)) || inside(nudge(mid(l.box)), traces) || closer(traces, l.traces, limit, box)) {
          clash = true;
          break;
        }
      }
      if (clash) tight.push(c.index);
    }
    return out.length || tight.length ? [{ pat: p.id, out, tight }] : [];
  });
}

/**
 * Whether any two closed shapes cross or touch, copies too, or one crosses itself. The CAM core
 * sorts shapes by what lies in what and would not notice.
 */
export function crossed(s: Sketch): boolean {
  const ex = expand(s, false).s;
  const ls = loops(ex, pointMap(ex));
  const strict = (a: XY, b: XY, c: XY, d: XY) => {
    const side = (p: XY, q: XY, r: XY) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return side(a, b, c) * side(a, b, d) < -1e-9 && side(c, d, a) * side(c, d, b) < -1e-9;
  };
  return ls.some((l, i) => {
    if (ls.some((o, k) => k > i && near(l.box, o.box, SAG) && closer(l.traces, o.traces, 2 * SAG, l.box))) return true;
    const segs = l.traces.flatMap((t) => t.slice(1).map((q, k) => [t[k]!, q] as const));
    return (l.ents.length > 2 || l.ents[0]!.kind === 'path') && segs.some(([a, b], j) => segs.slice(j + 1).some(([c, d]) => strict(a, b, c, d)));
  });
}

/** A ready-made way out of a finding (Z3c); each one also sets the pattern in the middle. */
export type Fix =
  | { kind: 'fewer'; n: number }
  /** Fewer columns and rows; with a spacing too, when the old one is too tight for any count. */
  | { kind: 'fewerGrid'; nx: number; ny: number; dx?: number; dy?: number }
  | { kind: 'step'; step: number }
  | { kind: 'gridStep'; dx: number; dy: number }
  | { kind: 'edge'; edge: number }
  | { kind: 'pcd'; d: number };

/**
 * Left-out places after a pattern changed: a grid keeps them by column and row, a row or circle
 * by number; places that are gone drop out.
 */
export function remapSkip(before: Pattern, after: Pattern): number[] {
  if (before.kind !== after.kind) return [];
  const n = total(after);
  if (before.kind === 'grid' && after.kind === 'grid') {
    return before.skip.flatMap((k) => {
      const i = k % before.nx;
      const j = Math.floor(k / before.nx);
      return i < after.nx && j < after.ny ? [j * after.nx + i] : [];
    }).filter((k) => k > 0);
  }
  return before.skip.filter((k) => k < n);
}

/** Applies a fix to pattern `id` in `s`. */
export function applyFix(s: Sketch, id: number, fix: Fix) {
  const p = s.pats.find((x) => x.id === id);
  if (!p) return;
  const before = { ...p, skip: [...p.skip] } as Pattern;
  if (fix.kind === 'fewer' && p.kind !== 'grid' && p.kind !== 'mirror') p.n = fix.n;
  else if (fix.kind === 'fewerGrid' && p.kind === 'grid') {
    p.nx = fix.nx;
    p.ny = fix.ny;
    p.dx = fix.dx ?? p.dx;
    p.dy = fix.dy ?? p.dy;
  } else if (fix.kind === 'step' && p.kind === 'row') p.step = fix.step;
  else if (fix.kind === 'gridStep' && p.kind === 'grid') {
    p.dx = fix.dx;
    p.dy = fix.dy;
  } else if (fix.kind === 'edge' && p.kind === 'row') p.edge = fix.edge;
  if (p.kind === 'circle' && fix.kind === 'pcd') placeOnCircle(s, p, fix.d / 2, circleAt(s, p).start);
  p.skip = remapSkip(before, p);
  if (p.kind === 'row' && p.spread === 'edges') placeAtEdge(s, p, p.edge);
  else centre(s, p);
}

/** Whole millimetres for a fix, rounded towards fitting; a hair below the next one counts as it. */
const down = (v: number) => Math.floor(v + 0.01);
const up = (v: number) => Math.ceil(v - 0.01);

/** Time the fixes of one finding may take (ms): the panel stays quick even for large patterns. */
export const FIX_BUDGET = 60;

/**
 * Largest whole number in lo…hi for which `good` holds (the smallest with `smallest`), searched
 * by halves, assuming `good` changes only once in between. Null when none holds or time ran out.
 */
function search(lo: number, hi: number, good: (v: number) => boolean | null, smallest: boolean): number | null {
  if (lo > hi) return null;
  let [ok, bad] = smallest ? [hi, lo - 1] : [lo, hi + 1];
  const first = good(ok);
  if (!first) return null;
  while (Math.abs(bad - ok) > 1) {
    const m = Math.floor((ok + bad) / 2);
    const g = good(m);
    if (g === null) return null;
    if (g) ok = m;
    else bad = m;
  }
  return ok;
}

/**
 * Up to two fixes for a finding: fewer copies, and a smaller (for copies too close: larger)
 * spacing, edge or bolt circle, within the room of the outline. Each one is tried on a copy of
 * the sketch, solved, and offered only when everything fits then. Fewer first, as the mockup
 * shows. Stops after `budget` ms with what it has.
 */
export function fixes(s: Sketch, f: Finding, web = WEB, budget = FIX_BUDGET): Fix[] {
  const p = s.pats.find((x) => x.id === f.pat);
  if (!p || p.kind === 'mirror') return [];
  const end = performance.now() + budget;
  const tried = new Map<string, Finding | null | 'bad'>();
  /** The finding after `fix` (null: fits), 'bad' when the sketch cannot be solved then; undefined when time is up. */
  const after = (fix: Fix): Finding | null | 'bad' | undefined => {
    const key = JSON.stringify(fix);
    if (tried.has(key)) return tried.get(key);
    if (performance.now() > end) return undefined;
    const draft = clone(s);
    applyFix(draft, p.id, fix);
    const r = solve(draft, { count: false }).ok ? (check(draft, web, p.id)[0] ?? null) : 'bad';
    tried.set(key, r);
    return r;
  };
  const fits = (fix: Fix) => after(fix) === null;
  const test = (fix: Fix, what: 'out' | 'tight') => {
    const r = after(fix);
    return r === undefined ? null : r !== 'bad' && !(r?.[what].length ?? 0);
  };
  const out: Fix[] = [];
  const wide = f.out.length > 0;
  if (p.kind === 'grid') {
    type FewerGrid = Extract<Fix, { kind: 'fewerGrid' }>;
    const grid = (nx: number, ny: number): FewerGrid => ({ kind: 'fewerGrid', nx, ny });
    const m = Math.min(p.nx, p.ny);
    // Fewer columns, fewer rows, or both by as many.
    const ways: [number, (k: number) => FewerGrid][] = [
      [p.nx - 1, (k) => grid(k, p.ny)],
      [p.ny - 1, (k) => grid(p.nx, k)],
      [m - 1, (k) => grid(p.nx - m + k, p.ny - m + k)],
    ];
    const found = ways.flatMap(([hi, make]) => {
      const k = search(1, hi, (v) => fits(make(v)), false);
      return k === null ? [] : [make(k)];
    });
    const best = found.filter((x) => x.nx * x.ny > 1).sort((a, b) => b.nx * b.ny - a.nx * a.ny)[0];
    if (best) out.push(best);
  } else {
    const n = search(2, p.n - 1, (k) => fits({ kind: 'fewer', n: k }), false);
    if (n !== null) out.push({ kind: 'fewer', n });
  }
  const size = sizeOf(s, p.of);
  const big = Math.max(size.w, size.h);
  /** Whole-mm values from `from` towards fitting, the first one that fits after centring. */
  const firstFit = (from: number, dir: 1 | -1, make: (v: number) => Fix, stop: number): Fix | null => {
    for (let v = from, k = 0; k < 4 && (dir > 0 ? v <= stop : v >= stop); v += dir, k++) if (fits(make(v))) return make(v);
    return null;
  };
  /** Room along `u` for a pattern of `n` places `span` apart and the template's size: the largest spacing that stays inside. */
  const roomFor = (u: XY, n: number) => {
    const r = reach(s, p.of, u);
    if (!r || n < 2) return big * 4;
    return Math.max(0, (r.far - r.near - big - 2 * web) / (n - 1));
  };
  if (p.kind === 'row' && p.spread === 'step' && p.n > 1) {
    const make = (step: number): Fix => ({ kind: 'step', step });
    const v = wide
      ? search(up(big / 2), down(p.step), (x) => test(make(x), 'out'), false)
      : search(up(p.step), down(roomFor(rowAxis(s, p), p.n)), (x) => test(make(x), 'tight'), true);
    // The same step is offered too: then setting it in the middle is what helps.
    const fix = v === null ? null : firstFit(v, wide ? -1 : 1, make, wide ? 1 : down(roomFor(rowAxis(s, p), p.n)));
    if (fix) out.push(fix);
  } else if (p.kind === 'row' && p.spread === 'edges') {
    const make = (edge: number): Fix => ({ kind: 'edge', edge: edge / 2 });
    // Half millimetres: an edge may lie between two whole ones.
    const v = wide ? search(up(p.edge * 2), up((p.edge + big * 4) * 2), (x) => test(make(x), 'out'), true) : search(0, down(p.edge * 2) - 1, (x) => test(make(x), 'tight'), false);
    const fix = v === null ? null : firstFit(v, wide ? 1 : -1, make, wide ? up((p.edge + big * 4) * 2) : 0);
    if (fix) out.push(fix);
  } else if (p.kind === 'grid') {
    const scaled = (t: number, ax: 'x' | 'y' | 'xy'): Fix => ({ kind: 'gridStep', dx: ax === 'y' ? p.dx : t, dy: ax === 'x' ? p.dy : ax === 'xy' ? (t * p.dy) / p.dx : t });
    const max = { x: down(roomFor({ x: p.sx, y: 0 }, p.nx + (p.stagger ? 0.5 : 0))), y: down(roomFor({ x: 0, y: p.sy }, p.ny)) };
    for (const ax of ['x', 'y', 'xy'] as const) {
      const now = ax === 'y' ? p.dy : p.dx;
      const lim = ax === 'y' ? max.y : ax === 'x' ? max.x : Math.min(max.x, (max.y * p.dx) / p.dy);
      const make = (v: number) => {
        const x = scaled(v, ax) as Extract<Fix, { kind: 'gridStep' }>;
        return { ...x, dx: wide ? down(x.dx) : up(x.dx), dy: wide ? down(x.dy) : up(x.dy) } as Fix;
      };
      const v = wide ? search(up(big / 2), down(now), (x) => test(make(x), 'out'), false) : search(up(now), down(lim), (x) => test(make(x), 'tight'), true);
      const fix = v === null ? null : firstFit(v, wide ? -1 : 1, make, wide ? 1 : down(lim));
      if (fix) {
        out.push(fix);
        break;
      }
    }
    if (!wide && !out.some((x) => x.kind === 'gridStep')) {
      // No room to spread them: a spacing that leaves a web, and as many as then fit.
      const span = (u: XY) => {
        const r = reach(s, p.of, u);
        return r ? r.far - r.near - big - 2 * web : Infinity;
      };
      const room = { x: span({ x: p.sx, y: 0 }), y: span({ x: 0, y: p.sy }) };
      const make = (k: number): Fix => {
        const dx = Math.max(p.dx, up(big + web)) + k;
        const dy = Math.max(p.dy, up(big + web)) + k;
        const nx = Math.max(1, Math.min(p.nx, Math.floor(room.x / dx - (p.stagger ? 0.5 : 0)) + 1));
        const ny = Math.max(1, Math.min(p.ny, Math.floor(room.y / dy) + 1));
        return { kind: 'fewerGrid', nx, ny, dx, dy };
      };
      const fix = firstFit(0, 1, make, 3);
      if (fix && fix.kind === 'fewerGrid' && fix.nx * fix.ny > 1) out.unshift(fix);
    }
  } else if (p.kind === 'circle') {
    const make = (d: number): Fix => ({ kind: 'pcd', d });
    const d = circleAt(s, p).r * 2;
    const o = outline(s, p.of, undefined, undefined, true);
    const most = o ? down(Math.max(o.box.maxX - o.box.minX, o.box.maxY - o.box.minY)) : up(d * 2);
    const v = wide ? search(up(big), down(d), (x) => test(make(x), 'out'), false) : search(up(d), most, (x) => test(make(x), 'tight'), true);
    const fix = v === null ? null : firstFit(v, wide ? -1 : 1, make, wide ? 1 : most);
    if (fix) out.push(fix);
  }
  return out.slice(0, 2);
}

/** A size line of a pattern in the drawing: from, to, and what it says (drawn by the canvas). */
export interface PatternDim {
  from: XY;
  to: XY;
  /** Unit normal pointing away from the pattern: the side the line was moved off to. */
  n: XY;
  /** `span`: "6 × 40 = 240"; `edge`: the room to the outline. */
  kind: 'span' | 'edge';
  count: number;
  step: number;
}

/**
 * Where the sizes of a pattern are drawn (model coordinates): lines beside a row or a grid, in a
 * lane `gap` outside the outline (outside the copies when there is none); for a bolt circle its
 * centre and radius.
 */
export function patternDims(
  s: Sketch,
  p: Pattern,
  gap: number,
): { lines: PatternDim[]; circle: { c: XY; r: number; start: number; step: number } | null } {
  const P = pointMap(s);
  const t = middleOf(s, p.of, P);
  const { w, h } = sizeOf(s, p.of);
  if (p.kind === 'circle') {
    const at = circleAt(s, p, P);
    return { lines: [], circle: { c: at.c, r: at.r, start: at.start, step: circleStep(p) } };
  }
  if (p.kind === 'mirror') return { lines: [], circle: null };
  /** How far the lane lies from the template's middle along `n`: past the outline, else past the copies. */
  const lane = (n: XY, half: number) => {
    const r = reach(s, p.of, n, P);
    return (r ? Math.max(r.far - r.at, half) : half) + gap;
  };
  /** A line along `u` from `a`, `len` long, moved off to the side `n`. */
  const along = (a: number, len: number, u: XY, n: XY, off: number, kind: PatternDim['kind'], count: number, step: number): PatternDim => ({
    from: { x: t.x + u.x * a + n.x * off, y: t.y + u.y * a + n.y * off },
    to: { x: t.x + u.x * (a + len) + n.x * off, y: t.y + u.y * (a + len) + n.y * off },
    n,
    kind,
    count,
    step,
  });
  if (p.kind === 'row') {
    const u = rowAxis(s, p, P);
    // Beside the row, below it on the screen (left of an upright one).
    let n = { x: u.y, y: -u.x };
    if (n.y > 1e-9 || (Math.abs(n.y) <= 1e-9 && n.x > 0)) n = { x: -n.x, y: -n.y };
    const off = lane(n, Math.abs(n.x) * w / 2 + Math.abs(n.y) * h / 2);
    const step = rowStep(s, p, P);
    const span = (p.n - 1) * step;
    const lines = [along(0, span, u, n, off, 'span', p.n - 1, step)];
    const r = p.spread === 'edges' ? reach(s, p.of, u, P) : null;
    if (r) lines.unshift(along(r.near - r.at, r.at - r.near, u, n, off, 'edge', 1, r.at - r.near), along(span, r.far - r.at - span, u, n, off, 'edge', 1, r.far - r.at - span));
    return { lines, circle: null };
  }
  // A grid: the columns in a lane below (or above) it, the rows in a lane beside it, away from the grid.
  const ux = { x: p.sx, y: 0 };
  const uy = { x: 0, y: p.sy };
  const spanX = (p.nx - 1) * p.dx;
  const spanY = (p.ny - 1) * p.dy;
  const lines: PatternDim[] = [];
  const nx = { x: 0, y: -p.sy };
  const ny = { x: -p.sx, y: 0 };
  if (p.nx > 1) lines.push(along(0, spanX, ux, nx, lane(nx, h / 2), 'span', p.nx - 1, p.dx));
  if (p.ny > 1) lines.push(along(0, spanY, uy, ny, lane(ny, w / 2), 'span', p.ny - 1, p.dy));
  return { lines, circle: null };
}
