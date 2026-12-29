/**
 * What "Bemaßen" measures (Design-Konzept 22): the size an element has of its own, those between
 * two targets (elements, corners, ends of lines), what they are now, what holds them already and
 * what stands against a new value.
 */
import { DEG, addCon, alike, between, carrier, endOf, entity, gap, gapValue, isHelp, length, point, pointsOf, radius, spanValue, sweep, slope, type Con, type Dir, type Ent, type Lay, type New, type Sized, type Sketch } from './model';
import { loops, type Loop } from './pattern';
import { slotMore } from './sizes';
import { impliedBy, solve } from './solve';

/** A condition with a number. */
export type SizeCon = Extract<Con, { value: number }>;
/** A size that may not be there yet: a condition without its id. */
export type Gauge = New<SizeCon>;

const clone = <T>(s: T): T => JSON.parse(JSON.stringify(s)) as T;

/** A corner or the end of a line or an arc, by its point. */
export const isPoint = (s: Sketch, id: number): boolean => s.pts.some((p) => p.id === id);

/** Points one can measure from: ends of lines and arcs. A round is one target, its centre is none of its own. */
export function corners(s: Sketch): number[] {
  return [...new Set(s.ents.flatMap((e) => (e.kind === 'line' || e.kind === 'arc' ? [e.a, e.b] : [])))];
}

/** The size an element has of its own: length, or radius; none for a corner and a free contour. */
export function ownGauge(s: Sketch, id: number): Gauge | null {
  const e = entity(s, id);
  if (!e || e.kind === 'path') return null;
  return e.kind === 'line' ? { kind: 'length', e: id, value: length(s, e) } : { kind: 'radius', e: id, value: radius(s, e) };
}

/** Between two targets: which of the variants is meant. */
export interface Choice {
  dir: Dir;
  rim: boolean;
  outer: boolean;
}

/** A round inside the part, or one of a sketch of holes only: its size says nothing about the rest. */
export function isHole(s: Sketch, id: number): boolean {
  if (entity(s, id)?.kind !== 'circle') return false;
  if (s.holes) return true;
  const ls = loops(s);
  const own = shapeOf(ls, id);
  return !!own && ls.some((l) => l !== own && l.closed && within(own, l) && !within(l, own));
}

/**
 * No size in mm so far that says how large the part is: a hole's own diameter does not. Patterns
 * have steps, and a free contour (from a photo or a file) is as large as it was made. `own`: a size
 * not to count.
 */
export function unsized(s: Sketch, own?: number): boolean {
  if (s.ents.some((e) => e.kind === 'path') || s.pats.some((p) => p.kind === 'row' || p.kind === 'grid')) return false;
  return !s.cons.some((c) => c.id !== own && (c.kind === 'length' || c.kind === 'distance' || c.kind === 'span' || (c.kind === 'radius' && !isHole(s, c.e))));
}

/**
 * Whether the sketch grows as a whole with this size: it is the only one so far, also when it is
 * changed. Drawn roughly by hand any size counts, that of a hole as well.
 */
export function leads(s: Sketch, g: Gauge, id?: number): boolean {
  if (g.kind === 'angle' || g.kind === 'between') return false;
  if (s.rough) return !s.cons.some((c) => c.kind === 'length' || c.kind === 'radius' || c.kind === 'distance' || c.kind === 'span');
  return !(g.kind === 'radius' && isHole(s, g.e)) && unsized(s, id ?? existing(s, g)?.id);
}

/** What can be measured between two targets. */
export interface Pair {
  e: number;
  f: number;
  /** `spots`: level, upright or straight; `line`: square onto a line; `lines`: between parallel ones; `angle`. */
  kind: 'spots' | 'line' | 'lines' | 'angle';
  /** To the rim of a hole can be chosen; both ends are rounds (`Rand zu Rand`) or one. */
  rims: 0 | 1 | 2;
}

/** The size between two targets, or null when there is none to give. */
export function pairOf(s: Sketch, e: number, f: number): Pair | null {
  if (e === f) return null;
  const [E, F] = [entity(s, e), entity(s, f)];
  if (E?.kind === 'path' || F?.kind === 'path') return null;
  if (E?.kind === 'line' && F?.kind === 'line') return { e, f, kind: gap(s, E, F) ? 'lines' : 'angle', rims: 0 };
  const line = E?.kind === 'line' ? E : F?.kind === 'line' ? F : null;
  const other = line === E ? f : e;
  // The end of a line lies on it.
  if (line && (line.a === other || line.b === other)) return null;
  const round = [E, F].filter((x) => x?.kind === 'circle') as Extract<Ent, { kind: 'circle' }>[];
  // From rim to rim makes no sense where one lies in the other.
  const [a, b] = [endOf(s, e), endOf(s, f)];
  if (!a || !b) return null;
  const nested = !line && 'at' in a && 'at' in b && Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) < Math.max(a.r, b.r);
  return { e, f, kind: line ? 'line' : 'spots', rims: nested ? 0 : (round.length as 0 | 1 | 2) };
}

/** The variant of a pair as a size, measured now. */
export function pairGauge(s: Sketch, p: Pair, c: Choice): Gauge {
  const [E, F] = [entity(s, p.e), entity(s, p.f)];
  if (p.kind === 'angle') {
    const b = between(s, E as Extract<Ent, { kind: 'line' }>, F as Extract<Ent, { kind: 'line' }>);
    return { kind: 'between', e: p.e, f: p.f, ...b, ...(c.outer ? { outer: true as const } : {}) };
  }
  const centres = p.kind !== 'spots' || c.dir === 'd';
  if (E && F && centres && !(c.rim && p.rims)) {
    const g = gapValue((id) => point(s, id), E as Sized, F as Sized);
    return { kind: 'distance', e: p.e, f: p.f, value: Math.abs(g.d), side: g.d < 0 ? -1 : 1 };
  }
  const dir = p.kind === 'spots' ? c.dir : 'd';
  const g = spanValue(endOf(s, p.e)!, endOf(s, p.f)!, dir);
  const rim = c.rim && p.rims > 0;
  return { kind: 'span', e: p.e, f: p.f, dir, value: Math.abs(g.d) - (rim ? g.off : 0), side: g.d < 0 ? -1 : 1, ...(rim ? { rim: true as const } : {}) };
}

/** The variant a size is, for its pair. */
export const choiceOf = (g: Gauge | SizeCon): Choice => ({ dir: g.kind === 'span' ? g.dir : 'd', rim: g.kind === 'span' && !!g.rim, outer: g.kind === 'between' && !!g.outer });

/** What to start with between two targets: the way they lie further apart; of two lines that meet, the acute angle. */
export function firstChoice(s: Sketch, p: Pair): Choice {
  if (p.kind === 'angle') return { dir: 'd', rim: false, outer: pairGauge(s, p, { dir: 'd', rim: false, outer: false }).value > 90 + 1e-6 };
  if (p.kind !== 'spots') return { dir: 'd', rim: false, outer: false };
  const v = (dir: Dir) => Math.abs(spanValue(endOf(s, p.e)!, endOf(s, p.f)!, dir).d);
  return { dir: v('y') > v('x') ? 'y' : 'x', rim: false, outer: false };
}

/** A slot is measured from end to end, but held by its straight side or the middles of its rounds: what that is more. */
const slot = (s: Sketch, g: Gauge | SizeCon) => (g.kind === 'length' ? slotMore(s, [g.e]) : g.kind === 'distance' ? slotMore(s, [g.e, g.f]) : 0);

/** The number as typed: a diameter, an angle outside, a slot from end to end; the rest as kept. */
export function shown(s: Sketch, g: Gauge | SizeCon, value = g.value): number {
  if (g.kind === 'radius' && entity(s, g.e)?.kind === 'circle') return value * 2;
  return g.kind === 'between' && g.outer ? 180 - value : value + slot(s, g);
}

/** The other way: the value to keep for a number typed. */
export function keptValue(s: Sketch, g: Gauge | SizeCon, typed: number): number {
  if (g.kind === 'radius' && entity(s, g.e)?.kind === 'circle') return typed / 2;
  return g.kind === 'between' && g.outer ? 180 - typed : typed - slot(s, g);
}

/** A size with the value the drawing has now. */
export function measured<T extends Gauge | SizeCon>(s: Sketch, g: T): T {
  const E = entity(s, g.e);
  switch (g.kind) {
    case 'length':
      return { ...g, value: E ? length(s, E) : 0 };
    case 'radius':
      return { ...g, value: E ? radius(s, E) : 0 };
    case 'angle':
      return E?.kind === 'line' ? { ...g, ...slope(s, E) } : E?.kind === 'arc' ? { ...g, value: sweep(s, E) / DEG } : g;
    default: {
      const p = pairOf(s, g.e, g.f);
      return p ? { ...g, ...pairGauge(s, p, choiceOf(g)) } : g;
    }
  }
}

/** Both measure the same thing the same way. */
export function same(a: Gauge | SizeCon, b: Gauge | SizeCon): boolean {
  if (a.kind !== b.kind) return false;
  if (!('f' in a) || !('f' in b)) return a.e === b.e;
  if (!((a.e === b.e && a.f === b.f) || (a.e === b.f && a.f === b.e))) return false;
  return a.kind !== 'span' || b.kind !== 'span' || (a.dir === b.dir && !!a.rim === !!b.rim);
}

const isSize = (c: Con): c is SizeCon => 'value' in c;

/** The size that is there already for `g`, also one held by an element equal to it. */
export function existing(s: Sketch, g: Gauge): SizeCon | null {
  if (g.kind === 'length' || g.kind === 'radius') return carrier(s, g.e, g.kind) ?? null;
  return s.cons.filter(isSize).find((c) => same(c, g)) ?? null;
}

/** Any size between the two targets. */
export function anyBetween(s: Sketch, p: Pair): SizeCon | null {
  return s.cons.filter(isSize).find((c) => 'f' in c && ((c.e === p.e && c.f === p.f) || (c.e === p.f && c.f === p.e))) ?? null;
}

/** Whether a size takes 0: only the level and upright ones do, there it says "in line". */
export const mayBeZero = (g: Gauge): boolean => g.kind === 'span' && g.dir !== 'd' && !g.rim;

/**
 * Puts the size into `s` with the value it keeps: in place of `id`, or of the same one that is
 * there; else as a new one. Straight angles become the plain conditions. Returns its id.
 */
export function putGauge(s: Sketch, g: Gauge, value: number, id?: number): number {
  const old = id !== undefined ? s.cons.find((c) => c.id === id) : (existing(s, g) ?? undefined);
  const lay: Lay | undefined = old?.lay;
  let next = { ...g, value } as New<Con>;
  if (g.kind === 'length' || g.kind === 'radius') next = { kind: g.kind, e: old && 'value' in old ? old.e : g.e, value };
  if (g.kind === 'between') {
    // They would hold the angle that is typed anew.
    s.cons = s.cons.filter((c) => c === old || !('f' in c && ((c.e === g.e && c.f === g.f) || (c.e === g.f && c.f === g.e)) && (c.kind === 'parallel' || c.kind === 'perpendicular' || c.kind === 'between')));
    if (value === 0 || value === 180) next = { kind: 'parallel', e: g.e, f: g.f };
    else if (value === 90) next = { kind: 'perpendicular', e: g.e, f: g.f };
  }
  if (g.kind === 'angle') {
    s.cons = s.cons.filter((c) => c === old || !(c.e === g.e && (c.kind === 'horizontal' || c.kind === 'vertical' || c.kind === 'angle')));
    if (entity(s, g.e)?.kind === 'line' && (value === 0 || value === 90)) next = { kind: value ? 'vertical' : 'horizontal', e: g.e };
  }
  if (s.follow) {
    s.follow = s.follow.filter((c) => !isSize(c) || !same(c, g));
    if (!s.follow.length) delete s.follow;
  }
  if (!old) return addCon(s, next);
  s.cons = s.cons.map((c) => (c === old ? ({ ...next, id: old.id, ...(lay && 'value' in next ? { lay } : {}) } as Con) : c));
  return old.id;
}

/** The shape a target belongs to: its points, and the box around it. */
function shapeOf(ls: Loop[], id: number): Loop | undefined {
  return ls.find((l) => l.ents.some((e) => e.id === id || pointsOf(e).includes(id)));
}

const within = (x: Loop, y: Loop) => x.box.minX >= y.box.minX && x.box.maxX <= y.box.maxX && x.box.minY >= y.box.minY && x.box.maxY <= y.box.maxY;
const allOf = (l: Loop) => l.ents.flatMap(pointsOf);

/** The points of the closed shapes around these ones: the part stays when something in it moves. */
const aroundOf = (ls: Loop[], own: (Loop | undefined)[]) => ls.filter((l) => l.closed && !own.includes(l) && own.some((x) => x && within(x, l) && !within(l, x))).flatMap(allOf);

/**
 * What stays put for a size between two targets, in the order to try: first what the one that
 * should not move belongs to, then the other; the part around them as long as that works. A hole
 * moves rather than the edge around it, else what was tapped last (`f`).
 */
function anchors(s: Sketch, e: number, f: number): number[][] {
  const ls = loops(s);
  const [a, b] = [shapeOf(ls, e), shapeOf(ls, f)];
  const part = aroundOf(ls, [a, b]);
  const both = (l: number[][]) => (part.length ? [...l.map((x) => [...x, ...part]), ...l] : l);
  const own = (id: number) => {
    const x = entity(s, id);
    return x ? pointsOf(x) : [id];
  };
  if (a && a === b) return both([own(e), own(f)]);
  const all = (l: Loop | undefined, id: number) => (l ? allOf(l) : own(id));
  const round = (id: number) => entity(s, id)?.kind === 'circle';
  const first = a && b ? (within(a, b) && !within(b, a)) || (!within(b, a) && round(e) && !round(f)) : round(e) && !round(f);
  const out = [all(b, f), all(a, e)];
  return both(first ? out : out.reverse());
}

/**
 * What stays put for a size of one element: the part around it, else the end of the line further
 * left (or down), so that the part grows to the right and up instead of moving as a whole. Of two
 * lines with an angle the first one.
 */
function still(s: Sketch, g: Gauge): number[][] {
  const part = aroundOf(loops(s), [shapeOf(loops(s), g.e)]);
  const x = entity(s, g.e);
  if (x?.kind !== 'line') return [part];
  if (g.kind === 'between') return [[...part, x.a, x.b], part];
  const [a, b] = [point(s, x.a), point(s, x.b)];
  const first = Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? a.x <= b.x : a.y <= b.y;
  return [[...part, first ? x.a : x.b], part];
}

/**
 * Whether a line the size is not about points the other way afterwards: the sizes would hold, but
 * the outline folds over itself (a side longer than the slant at its end allows).
 */
function turnedOver(s: Sketch, g: Gauge): () => number[] {
  const own = [g.e, ...('f' in g ? [g.f] : [])];
  const ways = () => new Map(s.ents.flatMap((e) => (e.kind === 'line' && !own.includes(e.id) ? [[e.id, [point(s, e.b).x - point(s, e.a).x, point(s, e.b).y - point(s, e.a).y]] as const] : [])));
  const before = ways();
  return () => [...ways()].flatMap(([id, [x, y]]) => {
    const [u, v] = before.get(id) ?? [x, y];
    return x! * u! + y! * v! < 0 ? [id] : [];
  });
}

/**
 * Starts for a value from which the sides keep their ways: the shape the size belongs to, with what
 * lies in it, is stretched between the ends of the size and moved along beyond them. A slant can grow
 * its own way, or only upright or level. What has a size is pulled back by solving. `from` is the end
 * that stays; none where that says nothing (a round, an angle, two shapes).
 */
function stretches(s: Sketch, g: Gauge): { from: number; go: (s: Sketch) => void }[] {
  if (g.kind === 'radius' || g.kind === 'angle' || g.kind === 'between') return [];
  const to = existing(s, g)?.value ?? 0;
  const ls = loops(s);
  const l = shapeOf(ls, g.e);
  if (!l || !(to > 0) || ('f' in g && shapeOf(ls, g.f) !== l)) return [];
  const e = entity(s, g.e);
  const first = (id: number) => { const x = entity(s, id); return x ? pointsOf(x)[0]! : id; };
  let from = first(g.e);
  let end = from;
  if ('f' in g) end = first(g.f);
  else if (e?.kind === 'line') {
    from = still(s, g)[0]!.at(-1)!;
    end = from === e.a ? e.b : e.a;
  }
  const [a, b] = [point(s, from), point(s, end)];
  const v = { x: b.x - a.x, y: b.y - a.y };
  const ways: { x: number; y: number }[] = [];
  const now = Math.hypot(v.x, v.y);
  const [level, upright] = [Math.abs(v.x) > 1e-6, Math.abs(v.y) > 1e-6];
  if (g.kind === 'distance' || (g.kind === 'span' && g.dir !== 'd')) {
    const q = e?.kind === 'line' ? point(s, e.b) : null;
    const flat = g.kind === 'span' ? g.dir === 'y' : !!q && Math.abs(q.y - a.y) < 1e-6;
    if (!flat && q && g.kind === 'distance' && Math.abs(q.x - a.x) > 1e-6) return [];
    ways.push(flat ? { x: v.x, y: Math.sign(v.y) * to } : { x: Math.sign(v.x) * to, y: v.y });
  } else if (now > 0.05) {
    ways.push({ x: (v.x * to) / now, y: (v.y * to) / now });
    if (level && upright) {
      const only = [
        { x: v.x, y: Math.sign(v.y) * Math.sqrt(to * to - v.x * v.x) },
        { x: Math.sign(v.x) * Math.sqrt(to * to - v.y * v.y), y: v.y },
      ].filter((w) => Number.isFinite(w.x) && Number.isFinite(w.y));
      ways.push(...(Math.abs(v.y) >= Math.abs(v.x) ? only : only.reverse()));
    }
  }
  const ids = [...new Set([l, ...ls.filter((x) => x !== l && within(x, l))].flatMap(allOf))];
  // Along one axis: before the end that stays nothing moves, beyond the other all moves alike.
  const along = (t: number, o: number, was: number, next: number) => {
    const k = (t - o) * Math.sign(was);
    const w = Math.abs(was);
    return w < 1e-6 || k <= 0 ? t : k >= w ? t + next - was : o + ((t - o) * next) / was;
  };
  return ways.map((w) => ({
    from,
    go: (to) => {
      for (const id of ids) {
        const p = point(to, id);
        [p.x, p.y] = [along(p.x, a.x, v.x, w.x), along(p.y, a.y, v.y, w.y)];
      }
    },
  }));
}

/**
 * Solves `s` with a size just put between two targets: what is fixed stays, and only one of the two
 * moves where that is possible. Where a side would turn round, the shape is stretched instead;
 * `loose`: it may turn round, nothing stands against it.
 */
export function settle(s: Sketch, g: Gauge, loose = false): boolean {
  const apart = g.kind === 'distance' || g.kind === 'span';
  const rounds = apart ? s.ents.filter((e) => e.kind === 'circle').map((e) => e.id) : [];
  const was = clone({ pts: s.pts, ents: s.ents });
  const turned = turnedOver(s, g);
  for (const stay of apart ? anchors(s, g.e, g.f) : still(s, g)) {
    if (!stay.length) continue;
    if (solve(s, { fixed: new Set([...stay, ...rounds]), count: false }).ok && !turned().length) return true;
    Object.assign(s, clone(was));
  }
  const free = (fixed: number[], start?: (s: Sketch) => void) => {
    start?.(s);
    if (solve(s, { fixed: new Set(fixed), count: false }).ok && !turned().length) return true;
    Object.assign(s, clone(was));
    return false;
  };
  const starts = stretches(s, g);
  if (starts.some((x) => free([x.from, ...rounds], x.go)) || free([]) || starts.some((x) => free([], x.go))) return true;
  return loose && solve(s, { count: false }).ok;
}

/** Which of the two targets a new value would move; null when it cannot be told (both, or none). */
export function mover(now: Sketch, g: Gauge, id?: number): 'e' | 'f' | null {
  if (g.kind !== 'distance' && g.kind !== 'span') return null;
  const s = clone(now);
  putGauge(s, g, measured(s, g).value + 1, id);
  if (!settle(s, g)) return null;
  const ls = loops(now);
  const moved = (t: number) => {
    const l = shapeOf(ls, t);
    const x = entity(now, t);
    const ids = l && shapeOf(ls, g.e) !== shapeOf(ls, g.f) ? l.ents.flatMap(pointsOf) : x ? pointsOf(x) : [t];
    return ids.some((p) => Math.hypot(point(s, p).x - point(now, p).x, point(s, p).y - point(now, p).y) > 1e-4);
  };
  const [e, f] = [moved(g.e), moved(g.f)];
  return e === f ? null : e ? 'e' : 'f';
}

/** At most this many are named when a value does not go. */
const NAMED = 4;
/** Trying without one size after the other stops after this (ms). */
const BUDGET = 700;

const sizesFirst = (s: Sketch, ids: number[], most = ids.length): number[] => {
  const cons = ids.flatMap((id) => s.cons.find((c) => c.id === id) ?? []);
  const sizes = cons.filter(isSize);
  return (sizes.length ? sizes : cons).slice(0, most).map((c) => c.id);
};

/** The sizes `g` follows from already ("ergibt sich schon"), or the conditions if there are none; null when it would be new. */
export function follows(s: Sketch, g: Gauge): number[] | null {
  const by = impliedBy(s, g);
  return by && sizesFirst(s, by);
}

/** What stands against `g` with this value, put in place of `id`: without any one of them it would go. */
export function against(now: Sketch, g: Gauge, value: number, id?: number): number[] {
  const own = id ?? existing(now, g)?.id;
  const rest = { ...now, cons: now.cons.filter((c) => c.id !== own) };
  const by = impliedBy(rest, g);
  if (by) return sizesFirst(rest, by, NAMED);
  const near = new Set([g.e, ...('f' in g ? [g.f] : [])].flatMap((t) => [t, ...alike(now, t)]));
  const touches = (c: Con) => near.has(c.e) || ('f' in c && near.has(c.f));
  const until = Date.now() + BUDGET;
  const tried = (list: Con[]) => {
    const out: number[] = [];
    for (const c of list.sort((a, b) => Number(touches(b)) - Number(touches(a)))) {
      if (out.length === NAMED || Date.now() > until) break;
      const s = clone(now);
      s.cons = s.cons.filter((x) => x.id !== c.id);
      putGauge(s, g, value, own);
      if (settle(s, g)) out.push(c.id);
    }
    return out;
  };
  const sizes = tried(rest.cons.filter(isSize));
  // Where a side would turn round, all it follows from is in the way.
  if (sizes.length) return sizesFirst(now, [...new Set([...folding(now, g, value, own), ...sizes])], NAMED);
  const cons = tried(rest.cons.filter((c) => !isSize(c) && touches(c)));
  return cons.length ? cons : folding(now, g, value, own);
}

/** The value would go but for a line that turns round (12 wide with a slant of 20): the sizes that line follows from. */
function folding(now: Sketch, g: Gauge, value: number, own?: number): number[] {
  const s = clone(now);
  const turned = turnedOver(s, g);
  putGauge(s, g, value, own);
  if (!solve(s, { fixed: new Set(still(now, g)[0]), count: false }).ok) return [];
  const by = turned().flatMap((e) => impliedBy(now, measured(now, { kind: 'length', e, value: 0 })) ?? []);
  return sizesFirst(now, [...new Set(by)].filter((id) => id !== own && now.cons.some((c) => c.id === id && isSize(c))), NAMED);
}

/** Where a corner lies in the part, for its name ("Ecke rechts oben"); a loose end, or a corner in the middle of a side, has none. */
export function cornerName(s: Sketch, id: number): 'rightTop' | 'rightBottom' | 'leftTop' | 'leftBottom' | 'end' | null {
  const at = s.ents.filter((e) => !isHelp(e) && (e.kind === 'line' || e.kind === 'arc') && (e.a === id || e.b === id));
  if (at.length < 2) return 'end';
  const l = shapeOf(loops(s), id);
  if (!l) return null;
  const p = point(s, id);
  const [w, h] = [l.box.maxX - l.box.minX, l.box.maxY - l.box.minY];
  const [x, y] = [(p.x - l.box.minX) / (w || 1), (p.y - l.box.minY) / (h || 1)];
  const side = x > 0.6 ? 'right' : x < 0.4 ? 'left' : null;
  const end = y > 0.6 ? 'Top' : y < 0.4 ? 'Bottom' : null;
  return side && end ? (`${side}${end}` as const) : null;
}

/** Which of the corners of one name it is ("die obere"), when a shape has more than one there; null when it is the only one. */
export function cornerWhich(s: Sketch, id: number): 'upper' | 'lower' | null {
  const name = cornerName(s, id);
  if (!name || name === 'end') return null;
  const l = shapeOf(loops(s), id)!;
  const ys = [...new Set(allOf(l))].filter((q) => q !== id && cornerName(s, q) === name).map((q) => point(s, q).y);
  const y = point(s, id).y;
  return !ys.length ? null : ys.every((v) => v < y) ? 'upper' : ys.every((v) => v > y) ? 'lower' : null;
}

/** The size two targets have already under another name: the length of the line between two corners, the angle of a slant to a level line. */
export function known(s: Sketch, p: Pair, g: Gauge): SizeCon | null {
  const by = follows(s, g);
  const c = by?.length === 1 ? s.cons.find((x) => x.id === by[0]) : undefined;
  if (!c || !isSize(c) || Math.abs(shown(s, c) - shown(s, g)) > 1e-6) return null;
  const e = entity(s, c.e);
  if (c.kind === 'length' && e?.kind === 'line') return [p.e, p.f].every((q) => q === e.a || q === e.b) ? c : null;
  return c.kind === 'angle' && g.kind === 'between' && (c.e === p.e || c.e === p.f) ? c : null;
}

/** What a size is called in the panel. */
export type GaugeName =
  | 'lengthTop' | 'lengthBottom' | 'lengthLeft' | 'lengthRight' | 'lengthSlant' | 'length' | 'slot'
  | 'diameter' | 'radius' | 'angle' | 'slope' | 'sweep'
  | 'holes' | 'holeLine' | 'lines' | 'cornerHole' | 'corners' | 'cornerLine';

export function nameOf(s: Sketch, g: Gauge | SizeCon): GaugeName {
  const E = entity(s, g.e);
  if (g.kind === 'length') return slotMore(s, [g.e]) ? 'slot' : lineName(s, g.e);
  if (g.kind === 'radius') return E?.kind === 'circle' ? 'diameter' : 'radius';
  if (g.kind === 'angle') return E?.kind === 'arc' ? 'sweep' : 'slope';
  if (g.kind === 'between') return 'angle';
  if (!('f' in g)) return 'length';
  const F = entity(s, g.f);
  if (g.kind === 'distance' && slotMore(s, [g.e, g.f])) return 'slot';
  const kinds = [E, F].map((x) => (!x ? 'corner' : x.kind === 'line' ? 'line' : 'hole'));
  const has = (k: (typeof kinds)[number]) => kinds.includes(k);
  if (has('corner')) return has('hole') ? 'cornerHole' : has('line') ? 'cornerLine' : 'corners';
  return has('hole') ? (has('line') ? 'holeLine' : 'holes') : 'lines';
}

/** Which side of its shape a line is. */
export function lineName(s: Sketch, id: number): 'lengthTop' | 'lengthBottom' | 'lengthLeft' | 'lengthRight' | 'lengthSlant' | 'length' {
  const e = entity(s, id);
  if (e?.kind !== 'line') return 'length';
  const [a, b] = [point(s, e.a), point(s, e.b)];
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const [flat, up] = [Math.abs(b.y - a.y) < 1e-3 * l, Math.abs(b.x - a.x) < 1e-3 * l];
  if (!flat && !up) return 'lengthSlant';
  const box = shapeOf(loops(s), id)?.box;
  if (!box) return 'length';
  const near = (v: number, lo: number, hi: number) => (hi - lo < 1e-6 ? 0 : v < lo + (hi - lo) * 0.35 ? -1 : v > lo + (hi - lo) * 0.65 ? 1 : 0);
  const at = flat ? near(a.y, box.minY, box.maxY) : near(a.x, box.minX, box.maxX);
  if (!at) return 'length';
  return flat ? (at > 0 ? 'lengthTop' : 'lengthBottom') : at > 0 ? 'lengthRight' : 'lengthLeft';
}
