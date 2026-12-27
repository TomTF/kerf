/**
 * Draws a plan (plan.ts) as a sketch like one drawn by hand: every size set, repeats as
 * patterns, holes held by their distances. So the proposal goes on through the sketch's own
 * checks and can be changed there afterwards.
 */
import { addCon, addEnt, addPoint, emptySketch, entity, gap, length, mergePoints, point, slope, type Ent, type New, type Con, type Pattern, type Sketch } from '../sketch/model';
import { freedom, solve } from '../sketch/solve';
import { fill } from '../sketch/free';
import { isFree, shape, SOFT, type Plan, type Shape } from './plan';

/** A plan that cannot be drawn; the text goes back to the model (English, never shown). */
export class BuildError extends Error {}

const EPS = 1e-6;
const DEG = Math.PI / 180;
type XY = { x: number; y: number };
type Path = Extract<Ent, { kind: 'path' }>;
type LineEnt = Extract<Ent, { kind: 'line' }>;
type ArcEnt = Extract<Ent, { kind: 'arc' }>;

/** The corners of a shape that is not a circle, turned and in place, counter-clockwise. */
function corners(s: Shape, name: string): (XY & { r: number; b?: number })[] {
  const r = s.kind === 'slot' ? Math.min(s.width, s.height) / 2 : s.corner;
  const [w, h] = [s.width / 2, s.height / 2];
  const own: (XY & { r: number; b?: number })[] = s.kind === 'polygon' ? s.points : [{ x: -w, y: -h, r }, { x: w, y: -h, r }, { x: w, y: h, r }, { x: -w, y: h, r }];
  const t = s.angle * DEG;
  // Exact for quarter turns, so sides stay level and upright.
  const quarter = Number.isInteger(s.angle / 90);
  const c = quarter ? Math.round(Math.cos(t)) : Math.cos(t);
  const d = quarter ? Math.round(Math.sin(t)) : Math.sin(t);
  const all = own.map((p) => ({ x: s.x + p.x * c - p.y * d, y: s.y + p.x * d + p.y * c, r: p.r, b: p.b }));
  const out = all.filter((p, i) => Math.hypot(p.x - all[(i + 1) % all.length]!.x, p.y - all[(i + 1) % all.length]!.y) > EPS);
  let area = 0;
  out.forEach((p, i) => {
    const q = out[(i + 1) % out.length]!;
    area += p.x * q.y - q.x * p.y;
    if (p.b) area += bowed(p, q, p.b);
  });
  if (out.length < (out.some((p) => p.b) ? 2 : 3) || Math.abs(area) < EPS) throw new BuildError(`${name} encloses no area.`);
  if (area > 0) return out;
  // The other way round an arc belongs to the corner at its other end.
  return out.map((p, i) => ({ ...p, b: out[(i + out.length - 1) % out.length]!.b })).reverse().map((p) => ({ ...p, b: p.b && -p.b }));
}

/** Twice the area between an arc of bulge `b` and its chord. */
function bowed(p: XY, q: XY, b: number): number {
  const sweep = 4 * Math.atan(b);
  const r = (Math.hypot(q.x - p.x, q.y - p.y) * (1 + b * b)) / (4 * Math.abs(b));
  return r * r * (sweep - Math.sin(sweep));
}

type Piece = { from: XY; to: XY; c?: XY; ccw?: boolean };

/** Lines and corner arcs around a shape. Two arcs around one centre with no line between are one. */
function pieces(s: Shape, name: string): Piece[] {
  const v = corners(s, name);
  const n = v.length;
  const fillets = v.map((p, i) => {
    const a = v[(i + n - 1) % n]!;
    const b = v[(i + 1) % n]!;
    const la = Math.hypot(p.x - a.x, p.y - a.y);
    const lb = Math.hypot(b.x - p.x, b.y - p.y);
    const u = { x: (p.x - a.x) / la, y: (p.y - a.y) / la };
    const w = { x: (b.x - p.x) / lb, y: (b.y - p.y) / lb };
    const turn = Math.atan2(u.x * w.y - u.y * w.x, u.x * w.x + u.y * w.y);
    if (p.r < EPS || Math.abs(turn) < 1e-6 || p.b || a.b) return { in: p, out: p, t: 0 };
    const t = p.r * Math.tan(Math.abs(turn) / 2);
    const side = Math.sign(turn);
    const from = { x: p.x - u.x * t, y: p.y - u.y * t };
    return { in: from, out: { x: p.x + w.x * t, y: p.y + w.y * t }, t, c: { x: from.x - u.y * p.r * side, y: from.y + u.x * p.r * side }, ccw: side > 0 };
  });
  const out: Piece[] = [];
  fillets.forEach((f, i) => {
    if (f.c) {
      const last = out[out.length - 1];
      const joins = last?.c && Math.hypot(last.to.x - f.in.x, last.to.y - f.in.y) < EPS && Math.hypot(last.c.x - f.c.x, last.c.y - f.c.y) < EPS;
      if (joins) last.to = f.out;
      else out.push({ from: f.in, to: f.out, c: f.c, ccw: f.ccw });
    }
    const next = fillets[(i + 1) % n]!;
    const a = v[i]!;
    const b = v[(i + 1) % n]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (f.t + next.t > l + EPS) throw new BuildError(`${name}: a corner radius is too large for its sides.`);
    if (a.b) {
      const k = (1 - a.b * a.b) / (4 * a.b);
      out.push({ from: a, to: b, c: { x: (a.x + b.x) / 2 - (b.y - a.y) * k, y: (a.y + b.y) / 2 + (b.x - a.x) * k }, ccw: a.b > 0 });
    } else if (l - f.t - next.t > EPS) out.push({ from: f.out, to: next.in });
  });
  // The last arc may run on into the first one.
  const first = out[0]!;
  const last = out[out.length - 1]!;
  if (out.length > 1 && first.c && last.c && Math.hypot(last.c.x - first.c.x, last.c.y - first.c.y) < EPS) {
    first.from = last.from;
    out.pop();
  }
  return out;
}

/** A free contour, its finished width and height as planned. */
function freeContour(k: Sketch, seen: (XY & { r: number; b?: number })[]) {
  // A contour has three corners or more: of two arcs each gets one in its middle.
  const v = seen.length > 2 ? seen : seen.flatMap((p, i) => {
    const q = seen[(i + 1) % seen.length]!;
    if (!p.b) return [p];
    const b = Math.tan(Math.atan(p.b) / 2);
    return [{ ...p, b }, { x: (p.x + q.x + p.b * (q.y - p.y)) / 2, y: (p.y + q.y - p.b * (q.x - p.x)) / 2, r: 0, b }];
  });
  const pts = v.map((p) => addPoint(k, p.x, p.y));
  const e = entity(k, addEnt(k, { kind: 'path', v: pts, r: v.map((p) => (p.r === SOFT ? 'soft' : p.r)), b: v.map((p) => p.b ?? 0) })) as Path;
  // Traced from a photo: its corners lie where they were seen.
  if (v.some((p) => p.b)) return;
  const [xs, ys] = [v.map((p) => p.x), v.map((p) => p.y)];
  fill(k, e, { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) });
}

/** A shape in a sketch of its own, every size set and none twice. */
function drawn(s: Shape, name: string): Sketch {
  const k = emptySketch();
  if (s.kind === 'circle') {
    const c = addEnt(k, { kind: 'circle', c: addPoint(k, s.x, s.y), r: s.diameter / 2 });
    addCon(k, { kind: 'radius', e: c, value: s.diameter / 2 });
    return k;
  }
  const ps = pieces(s, name);
  if (ps.every((p) => p.c) && ps.length === 1) return drawn({ ...s, kind: 'circle', diameter: Math.min(s.width, s.height) }, name);
  // Its radii fit: `pieces` has checked them against the sides.
  const free = () => {
    const f = emptySketch();
    freeContour(f, corners(s, name));
    return f;
  };
  if (isFree(s) || isBowed(s)) return free();
  const at = ps.map((p) => addPoint(k, p.from.x, p.from.y));
  const lines: LineEnt[] = [];
  const arcs: ArcEnt[] = [];
  const touch: [LineEnt | ArcEnt, LineEnt | ArcEnt][] = [];
  const ents = ps.map((p, i) => {
    const [a, b] = [at[i]!, at[(i + 1) % at.length]!];
    const id = p.c ? addEnt(k, { kind: 'arc', c: addPoint(k, p.c.x, p.c.y), a: p.ccw ? a : b, b: p.ccw ? b : a }) : addEnt(k, { kind: 'line', a, b });
    const e = entity(k, id) as LineEnt | ArcEnt;
    if (e.kind === 'arc') arcs.push(e);
    else lines.push(e);
    return e;
  });
  ents.forEach((e, i) => {
    const f = ents[(i + 1) % ents.length]!;
    if (e.kind !== f.kind || e.kind === 'arc') touch.push(e.kind === 'line' ? [e, f] : [f, e]);
  });

  const P = (id: number) => point(k, id);
  const level = (e: LineEnt) => Math.abs(P(e.a).y - P(e.b).y) < EPS;
  const upright = (e: LineEnt) => Math.abs(P(e.a).x - P(e.b).x) < EPS;
  const wish: New<Con>[] = [];
  const lean = lines.filter((e) => !level(e) && !upright(e));
  const straight = lines.filter((e) => !lean.includes(e));
  const angle = (e: LineEnt): New<Con> => ({ kind: 'angle', e: e.id, ...slope(k, e) });
  for (const e of straight) wish.push({ kind: level(e) ? 'horizontal' : 'vertical', e: e.id });
  // Without a level or upright side the first one gives the turn; it would not count as open.
  if (!straight.length && lean.length) wish.push(angle(lean.shift()!));
  const turns = wish.length ? 1 : 0;
  const size = (e: LineEnt): New<Con> => ({ kind: 'length', e: e.id, value: length(k, e) });
  // A side may also meet an arc at a corner: held smooth there, all of the shape would be bent.
  const smooth = (e: LineEnt, f: ArcEnt) => {
    const [a, b, c] = [P(e.a), P(e.b), P(f.c)];
    const off = ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / length(k, e);
    return Math.abs(Math.abs(off) - Math.hypot(P(f.a).x - c.x, P(f.a).y - c.y)) < 1e-4;
  };
  for (const [e, f] of touch) if (e.kind === 'line' && f.kind === 'arc' && smooth(e, f)) wish.push({ kind: 'tangent', e: e.id, f: f.id });
  for (const e of arcs) wish.push({ kind: 'radius', e: e.id, value: Math.hypot(P(e.a).x - P(e.c).x, P(e.a).y - P(e.c).y) });
  if (arcs.length) {
    // Rounded corners shorten the sides: the size meant is the one across. First all across, then
    // sides between sharp corners by their own length (a notch), those alike held equal, then the rest.
    const across = [straight.filter(upright), straight.filter(level)].map((list) => {
      const by = [...list].sort((e, f) => P(e.a).x + P(e.a).y - P(f.a).x - P(f.a).y);
      return by.slice(1).flatMap((f): { c: New<Con>; value: number }[] => {
        const g = gap(k, by[0]!, f);
        return g && g.value > EPS ? [{ c: { kind: 'distance', e: by[0]!.id, f: f.id, value: g.value, side: g.side }, value: g.value }] : [];
      });
    });
    for (const list of across) {
      const far = list.reduce<(typeof list)[0] | null>((a, b) => (a && a.value >= b.value ? a : b), null);
      if (far) wish.push(far.c);
    }
    const sharp = straight.filter((e) => !touch.some(([a, b]) => a === e || b === e));
    sharp.forEach((e, i) => {
      const f = sharp.slice(0, i).find((x) => upright(x) === upright(e) && Math.abs(length(k, x) - length(k, e)) < EPS);
      wish.push(f ? { kind: 'equal', e: f.id, f: e.id } : size(e));
    });
    wish.push(...across.flat().map((x) => x.c));
    for (const f of arcs.slice(1)) {
      const g = gap(k, arcs[0]!, f)!;
      if (g.value > EPS) wish.push({ kind: 'distance', e: arcs[0]!.id, f: f.id, value: g.value, side: 1 });
    }
  }
  wish.push(...straight.map(size), ...lean.map(size), ...lean.map(angle), ...arcs.map((e): New<Con> => ({ kind: 'angle', e: e.id, value: sweepOf(k, e), side: 1 })));

  // Each condition stays only if it settles something: one too many would refuse a later change.
  wish.slice(0, turns).forEach((c) => addCon(k, c));
  let open = freedom(k).open;
  for (const c of wish.slice(turns)) {
    if (open === 0) break;
    const id = addCon(k, c);
    const now = freedom(k).open;
    if (now < open) open = now;
    else k.cons = k.cons.filter((x) => x.id !== id);
  }
  // Whatever its conditions: a shape goes into the sketch as it was planned.
  const held = JSON.parse(JSON.stringify(k)) as Sketch;
  const stays = solve(held, { count: false }).ok && held.pts.every((p, i) => Math.hypot(p.x - k.pts[i]!.x, p.y - k.pts[i]!.y) < 0.01);
  return stays || s.kind !== 'polygon' ? k : free();
}

/** Mostly arcs, traced from a photo: sizes of arcs and between their centres would tell nothing, its corners do. */
function isBowed(s: Shape): boolean {
  if (s.kind !== 'polygon') return false;
  const bows = s.points.filter((p) => p.b).length;
  const straight = s.points.filter((p, i) => {
    const q = s.points[(i + 1) % s.points.length]!;
    return !p.b && (Math.abs(p.x - q.x) < EPS || Math.abs(p.y - q.y) < EPS);
  }).length;
  return bows > 0 && (s.points.length > 12 || bows > straight);
}

function sweepOf(k: Sketch, e: ArcEnt): number {
  const [c, a, b] = [point(k, e.c), point(k, e.a), point(k, e.b)];
  const d = (Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x)) / DEG;
  return ((d % 360) + 360) % 360 || 360;
}

/** Takes the shape `k` over into `s`; the entities it became. */
function take(s: Sketch, k: Sketch): Ent[] {
  const by = s.next;
  s.pts.push(...k.pts.map((p) => ({ ...p, id: p.id + by })));
  const ents = k.ents.map((e): Ent => {
    if (e.kind === 'line') return { ...e, id: e.id + by, a: e.a + by, b: e.b + by };
    if (e.kind === 'arc') return { ...e, id: e.id + by, c: e.c + by, a: e.a + by, b: e.b + by };
    if (e.kind === 'path') return { ...e, id: e.id + by, v: e.v.map((p) => p + by) };
    return { ...e, id: e.id + by, c: e.c + by };
  });
  s.ents.push(...ents);
  s.cons.push(...k.cons.map((c) => ('f' in c ? { ...c, id: c.id + by, e: c.e + by, f: c.f + by } : { ...c, id: c.id + by, e: c.e + by })));
  s.next = by + k.next;
  return ents;
}

/** One shape for each place, for repeats the sketch has no pattern for. */
function singles(c: Shape): Shape[] {
  const r = c.repeat;
  const at: XY[] = [];
  if (r.kind === 'row') for (let i = 0; i < r.count; i++) at.push({ x: c.x + i * r.dx, y: c.y + i * r.dy });
  else for (let j = 0; j < r.rows; j++) for (let i = 0; i < r.columns; i++) at.push({ x: c.x + i * r.dx, y: c.y + j * r.dy });
  return at.filter((_, i) => !r.skip.includes(i)).map((p) => shape({ ...c, ...p, repeat: { kind: 'none' } }));
}

/** The template of a cutout where its first place is, and the pattern that makes the others. */
type Item = { s: Shape; name: string; of: number; pattern: ((of: number[], about: number | XY, id: number) => Pattern) | null; about: XY | null };

function items(c: Shape, name: string, of: number): Item[] {
  const r = c.repeat;
  const lone = (s: Shape): Item => ({ s, name, of, pattern: null, about: null });
  if (r.kind === 'none') return [lone(c)];
  if (r.kind === 'circle') {
    // The template cannot be left out: the first place that is there takes its part.
    const first = Array.from({ length: r.count }, (_, i) => i).find((i) => !r.skip.includes(i))!;
    const start = (r.start + (first * 360) / r.count) * DEG;
    const at = { x: c.x + (r.diameter / 2) * Math.sin(start), y: c.y + (r.diameter / 2) * Math.cos(start) };
    const s = shape({ ...c, ...at, repeat: { kind: 'none' } });
    // A shape that is not round looks the way it does at the top and turns with its place.
    if (c.kind !== 'circle') s.angle = c.angle - (r.start + (first * 360) / r.count);
    if (r.count === 1) return [lone(s)];
    const skip = r.skip.map((i) => (i - first + r.count) % r.count).sort((a, b) => a - b);
    return [{ s, name, of, about: { x: c.x, y: c.y }, pattern: (ents, about, id) => ({ id, of: ents, skip, kind: 'circle', about, n: r.count, whole: true, span: 360 }) }];
  }
  if (r.kind === 'row') {
    if (r.dx && r.dy) return singles(c).map(lone);
    const first = Array.from({ length: r.count }, (_, i) => i).find((i) => !r.skip.includes(i))!;
    const s = shape({ ...c, x: c.x + first * r.dx, y: c.y + first * r.dy, repeat: { kind: 'none' } });
    const step = r.dx || r.dy;
    const skip = r.skip.filter((i) => i > first).map((i) => i - first);
    if (r.count - first < 2) return [lone(s)];
    return [{ s, name, of, about: null, pattern: (ents, _, id) => ({ id, of: ents, skip, kind: 'row', dir: r.dx ? 'x' : 'y', sign: step > 0 ? 1 : -1, n: r.count - first, spread: 'step', step: Math.abs(step), edge: 0 }) }];
  }
  if (r.skip.includes(0)) return singles(c).map(lone);
  const s = shape({ ...c, repeat: { kind: 'none' } });
  return [
    {
      s,
      name,
      of,
      about: null,
      pattern: (ents, _, id) => ({ id, of: ents, skip: r.skip, kind: 'grid', nx: r.columns, ny: r.rows, dx: Math.abs(r.dx), dy: Math.abs(r.dy), sx: r.dx < 0 ? -1 : 1, sy: r.dy < 0 ? -1 : 1, stagger: false }),
    },
  ];
}

/** The sketch of a plan, and the entities of the outline (0) and each cutout. Throws a BuildError when a shape cannot be drawn. */
export function build(plan: Plan): { sketch: Sketch; ents: number[][] } {
  const s = emptySketch();
  const outline = take(s, drawn(plan.outline, 'outline'));
  const P = (id: number) => point(s, id);
  const lines = outline.filter((e): e is LineEnt => e.kind === 'line');
  const lowest = (at: (e: LineEnt) => number, is: (e: LineEnt) => boolean) => lines.filter(is).sort((e, f) => at(e) - at(f) || length(s, f) - length(s, e))[0];
  const isUpright = (e: LineEnt) => Math.abs(P(e.a).x - P(e.b).x) < EPS;
  const isLevel = (e: LineEnt) => Math.abs(P(e.a).y - P(e.b).y) < EPS;
  const left = lowest((e) => P(e.a).x, isUpright);
  const bottom = lowest((e) => P(e.a).y, isLevel);
  const o = outline[0]!;
  /** Where sizes start when the outline has no level and upright side: its centre or first corner. In a free contour a shape is held by its own place. */
  const origin = o.kind === 'path' ? o.v[0]! : o.kind === 'line' ? o.a : o.c;

  const all = plan.cutouts.flatMap((c, i) => items(c, `cutouts[${i}]`, i + 1));
  const by: number[][] = [outline.map((e) => e.id), ...plan.cutouts.map(() => [])];
  const away = all.filter((i) => Math.hypot(i.s.x - P(origin).x, i.s.y - P(origin).y) > EPS);

  for (const it of all) {
    const ents = take(s, drawn(it.s, it.name));
    by[it.of]!.push(...ents.map((x) => x.id));
    const e = ents[0]!;
    const arc = ents.filter((x): x is ArcEnt => x.kind === 'arc').sort((f, g) => P(f.c).x + P(f.c).y - P(g.c).x - P(g.c).y)[0];
    const round = e.kind === 'circle' ? e : arc;
    const own = ents.filter((x): x is LineEnt => x.kind === 'line');
    const forX = round ?? own.filter(isUpright).sort((f, g) => P(f.a).x - P(g.a).x)[0];
    const forY = round ?? own.filter(isLevel).sort((f, g) => P(f.a).y - P(g.a).y)[0];
    const c = e.kind === 'circle' ? e.c : 0;
    const same = c ? outline.find((x): x is Exclude<typeof x, LineEnt | Path> => x.kind !== 'line' && x.kind !== 'path' && Math.hypot(P(c).x - P(x.c).x, P(c).y - P(x.c).y) < EPS) : undefined;
    if (o.kind === 'path' || e.kind === 'path') {
      // Nothing to measure from, or nothing to measure to.
    } else if (same) {
      // Round in round, one centre: the same point, no size needed.
      mergePoints(s, c, same.c);
    } else if (left && bottom && forX && forY) {
      for (const [side, f] of [[left, forX], [bottom, forY]] as const) {
        const g = gap(s, side, f);
        if (g) addCon(s, { kind: 'distance', e: side.id, f: f.id, value: g.value, side: g.side });
      }
    } else if (c && o.kind === 'circle' && away.length === 1) {
      // The only hole off the centre: which way it lies turns with the part.
      addCon(s, { kind: 'distance', e: o.id, f: e.id, value: gap(s, o, e)!.value, side: 1 });
    } else {
      // A helper line from the outline's centre or corner carries distance and direction.
      const to = round ? round.c : own[0]!.a;
      if (to !== origin && Math.hypot(P(to).x - P(origin).x, P(to).y - P(origin).y) > EPS) {
        const h = entity(s, addEnt(s, { kind: 'line', a: origin, b: to, help: true })) as LineEnt;
        addCon(s, isLevel(h) ? { kind: 'horizontal', e: h.id } : isUpright(h) ? { kind: 'vertical', e: h.id } : { kind: 'angle', e: h.id, ...slope(s, h) });
        addCon(s, { kind: 'length', e: h.id, value: length(s, h) });
      }
    }
    if (it.pattern) {
      const at = it.about;
      const centre = at && s.ents.find((x) => x.kind === 'circle' && !ents.includes(x) && Math.hypot(P(x.c).x - at.x, P(x.c).y - at.y) < EPS);
      s.pats.push(it.pattern(ents.map((x) => x.id), centre && centre.kind === 'circle' ? centre.c : (at ?? { x: 0, y: 0 }), s.next++));
    }
  }
  return { sketch: s, ents: by };
}
