/**
 * The sizes of a sketch one by one: which came from a photo and were not checked yet, what each
 * is called and where it lies, so they can be gone through in turn.
 */
import { boxAround } from './free';
import { distanceSide, elementKind } from './hints';
import { addCon, alike, bounds, entity, gap, isHelp, middle, point, radius, slope, sweep, between, length, total, type Con, type Ent, type New, type Pattern, type PatternSize, type Sketch } from './model';
import { circleAt, whole, type Loop } from './pattern';
import { freedom, inside } from './solve';
import type { SizeField } from './sketch.svelte';

/** What a size is called in a sentence of its own ("Breite", "Abstand von links"). */
export type SizeName = 'width' | 'height' | 'length' | 'diameter' | 'radius' | 'angle' | 'centres' | 'apart' | 'left' | 'right' | 'bottom' | 'top' | 'slotWide' | 'slotLong' | 'slotRound' | 'rounds' | 'slotLeft' | 'slotBottom' | 'rectWide' | 'rectHigh' | 'hole' | 'holes' | 'holeLeft' | 'holeBottom' | PatternSize;

export interface Size {
  /** Stays the same while the size is there: `c4` a condition, `p7:dx` a pattern, `e3` a free contour. */
  key: string;
  /** The elements it belongs to, lit while it is asked for. */
  ids: number[];
  pat?: number;
  field: SizeField | PatternSize;
  name: SizeName;
  value: number;
  /** Typed over all, kept without this much: a slot from end to end, held by the middles of its rounds. */
  less?: number;
  /** Skipped with the size of this key. */
  needs?: string;
}

/** How many places a size of this element holds for: those held equal, with the copies of their patterns. */
export function places(s: Sketch, e: number): number {
  return alike(s, e).reduce((n, id) => {
    const p = s.pats.find((x) => x.of.includes(id));
    return n + (p ? total(p) - p.skip.length : 1);
  }, 0);
}

/**
 * A slot is measured from end to end, but held by its straight sides or the middles of its rounds.
 * How much longer it is than what these elements measure: its width; 0 where they are no slot's.
 */
export function slotMore(s: Sketch, ids: readonly number[]): number {
  const l = whole(s).find((o) => o.closed && o.ents.length === 4 && ids.every((id) => o.ents.some((e) => e.id === id)));
  if (!l) return 0;
  const arcs = l.ents.filter((e) => e.kind === 'arc');
  const own = l.ents.filter((e) => ids.includes(e.id));
  if (arcs.length !== 2 || l.ents.some((e) => e.kind !== 'arc' && e.kind !== 'line') || !own.length || own.length !== ids.length) return 0;
  if (!(own.length === 1 ? own[0]!.kind === 'line' : own.every((e) => e.kind === 'arc'))) return 0;
  const [a, b] = arcs.map((e) => entity(s, e.id)) as [Ent | undefined, Ent | undefined];
  if (!a || !b || Math.abs(radius(s, a) - radius(s, b)) > 0.05) return 0;
  return 2 * radius(s, a);
}

/** Whose radius it is: the end of a slot, or one of several rounds alike. */
function roundOf(s: Sketch, e: Ent): SizeName {
  const l = whole(s).find((o) => o.ents.some((x) => x.id === e.id));
  const arcs = l?.ents.filter((x) => x.kind === 'arc').map((x) => x.id) ?? [];
  if (arcs.length === 2 && slotMore(s, arcs)) return 'slotRound';
  return places(s, e.id) > 1 ? 'rounds' : 'radius';
}

/** A condition with a value as a size of the sketch. */
export function sizeOf(s: Sketch, c: Con): Size | null {
  const e = entity(s, c.e);
  // Between corners there are no elements to light: only the tool "Bemaßen" sets these, they are never asked for.
  if (!e || !('value' in c) || c.kind === 'span') return null;
  const own = { key: `c${c.id}`, ids: [c.e], value: c.value };
  const kind = elementKind(s, e);
  const more = c.kind === 'length' ? slotMore(s, [c.e]) : c.kind === 'distance' ? slotMore(s, [c.e, c.f]) : 0;
  if (more) return { ...own, ids: c.kind === 'distance' ? [c.e, c.f] : own.ids, field: c.kind === 'distance' ? 'distance' : 'length', name: 'slotLong', value: c.value + more, less: more };
  if (c.kind === 'length') return { ...own, field: 'length', name: kind === 'horizontal' || kind === 'vertical' ? overall(s, kind === 'horizontal', c.value) ?? 'length' : 'length' };
  if (c.kind === 'radius') return e.kind === 'circle' ? { ...own, field: 'diameter', name: 'diameter', value: c.value * 2 } : { ...own, field: 'radius', name: roundOf(s, e) };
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

/** With more elements than this only the plain sizes are asked for: trying every distance would take too long. */
const MANY = 40;

type Asked = { con: New<Con>; name?: SizeName; needs?: string };

/** The sizes one would measure on this shape, and where it lies in the one around it. */
function candidates(s: Sketch): Asked[] {
  const size = (l: Loop) => (l.box.maxX - l.box.minX) * (l.box.maxY - l.box.minY);
  const mid = (l: Loop) => ({ x: (l.box.minX + l.box.maxX) / 2, y: (l.box.minY + l.box.maxY) / 2 });
  // Corners cut round are no elements of their own: only what was drawn is asked for.
  const ls = whole(s).map((l) => ({ l, es: l.ents.flatMap((e) => entity(s, e.id) ?? []) })).filter((x) => x.es.length);
  const around = (l: Loop) => ls.filter((o) => o.l !== l && o.l.closed && size(o.l) > size(l) && inside(mid(l), o.l.traces)).sort((a, b) => size(a.l) - size(b.l))[0];
  // Holes one after the other, then slots and the rest.
  const round = (es: Ent[]) => (es.length === 1 && es[0]!.kind === 'circle' ? 0 : 1);
  const outer = ls.filter((x) => !around(x.l)).sort((a, b) => size(b.l) - size(a.l));
  const order = outer.flatMap((o) => [o, ...ls.filter((x) => outer.every((y) => y !== x) && around(x.l) === o).sort((a, b) => (round(a.es) - round(b.es)) || a.l.box.minX - b.l.box.minX)]);
  order.push(...ls.filter((x) => !order.includes(x)));
  const kind = (e: Ent) => elementKind(s, e);
  const long = (e: Ent): Asked => ({ con: { kind: 'length', e: e.id, value: length(s, e) } });
  const apart = (e: Ent | undefined, f: Ent | undefined, name?: SizeName): Asked[] => {
    const g = e && f ? gap(s, e, f) : null;
    return g && g.value > 1e-6 ? [{ con: { kind: 'distance', e: e!.id, f: f!.id, value: g.value, side: g.side }, name }] : [];
  };
  const side = (es: Ent[], k: 'vertical' | 'horizontal') => {
    const at = (e: Ent) => (k === 'vertical' ? middle(s, e).x : middle(s, e).y);
    return es.filter((e) => kind(e) === k).sort((a, b) => at(a) - at(b))[0];
  };
  return order.flatMap(({ l, es }) => {
    const lines = es.filter((e) => e.kind === 'line');
    const arcs = es.filter((e) => e.kind === 'arc');
    const slot = l.closed && lines.length === 2 && arcs.length === 2;
    const box = l.closed && lines.length === 4 && !arcs.length;
    const rank = (e: Ent) => (kind(e) === 'horizontal' ? 0 : kind(e) === 'vertical' ? 1 : 2);
    const own: Asked[] = [
      ...(slot
        ? [
            ...apart(lines[0], lines[1], 'slotWide'),
            ...apart(arcs[0], arcs[1], 'slotLong').map((a) => ({ ...a, needs: `a:distance:${lines[0]!.id}:${lines[1]!.id}` })),
          ]
        : []),
      ...es.filter((e) => e.kind === 'circle').map((e): Asked => ({ con: { kind: 'radius', e: e.id, value: radius(s, e) }, name: around(l) ? (places(s, e.id) > 1 ? 'holes' : 'hole') : 'diameter' })),
      ...lines.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || (rank(a.e) < 2 ? length(s, b.e) - length(s, a.e) : a.i - b.i)).map(({ e }) => ({ ...long(e), ...(box && rank(e) < 2 ? { name: rank(e) ? ('rectHigh' as const) : ('rectWide' as const) } : {}) })),
      ...arcs.map((e): Asked => ({ con: { kind: 'radius', e: e.id, value: radius(s, e) } })),
    ];
    const o = around(l)?.es;
    if (!o) return own;
    const c = es.find((e) => e.kind === 'circle') ?? arcs.sort((a, b) => point(s, a.c).x - point(s, b.c).x || point(s, a.c).y - point(s, b.c).y)[0];
    const to = (k: 'vertical' | 'horizontal'): SizeName | undefined => (c?.kind === 'circle' ? (k === 'vertical' ? 'holeLeft' : 'holeBottom') : slot ? (k === 'vertical' ? 'slotLeft' : 'slotBottom') : undefined);
    return [...own, ...(['vertical', 'horizontal'] as const).flatMap((k) => apart(side(o, k), c ?? side(es, k), to(k)))];
  });
}

/**
 * The sizes to type until nothing is open, in the order one would measure them: the outline, then
 * hole by hole its own and where it lies. Each really holds something the others before it leave open.
 */
export function openSizes(now: Sketch): Size[] {
  const s = JSON.parse(JSON.stringify(now)) as Sketch;
  let f = freedom(s);
  const out: Size[] = [];
  const take = (list: Asked[]) => {
    for (const { con, name, needs } of list) {
      if (!f.open) return;
      if (![con.e, ...('f' in con ? [con.f] : [])].some((id) => f.free.includes(id))) continue;
      const id = addCon(s, con);
      const g = freedom(s);
      if (g.open >= f.open) {
        s.cons.pop();
        continue;
      }
      f = g;
      const z = sizeOf(s, s.cons.find((c) => c.id === id)!)!;
      out.push({ ...z, key: `a:${z.field}:${z.ids.join(':')}`, ...(name ? { name } : {}), ...(needs ? { needs } : {}) });
    }
  };
  take(candidates(s));
  if (!f.open || s.ents.length > MANY) return out;
  // What no plain size settles: angles, then distances between whatever there is.
  const sized = s.ents.filter((e) => e.kind !== 'path');
  const lines = sized.filter((e) => e.kind === 'line');
  take(sized.flatMap((e): Asked[] => (e.kind === 'arc' ? [{ con: { kind: 'angle', e: e.id, value: sweep(s, e) / (Math.PI / 180), side: 1 } }] : [])));
  take(lines.flatMap((e, i) => lines.slice(i + 1).flatMap((g): Asked[] => ([e.a, e.b].some((p) => p === g.a || p === g.b) ? [{ con: { kind: 'between', e: e.id, f: g.id, ...between(s, e, g) } }] : []))));
  take(sized.flatMap((e, i) => sized.slice(i + 1).flatMap((g): Asked[] => {
    const d = gap(s, e, g);
    return d && d.value > 1e-6 ? [{ con: { kind: 'distance', e: e.id, f: g.id, value: d.value, side: d.side } }] : [];
  })));
  take(lines.flatMap((e): Asked[] => (elementKind(s, e) === 'line' ? [{ con: { kind: 'angle', e: e.id, ...slope(s, e) } }] : [])));
  return out;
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
