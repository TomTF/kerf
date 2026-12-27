/**
 * "Spiegeln" (Design-Konzept 20b): the other half follows the one that is drawn. A half with two
 * loose ends is closed by its counterpart, the axis runs through both ends; anything else is
 * mirrored about the middle of the part around it, or about a line.
 */
import { addCon, addEnt, entity, isHelp, point, type Ent, type Sketch } from './model';
import { axisOf, expand, loops, middleOf, mirrorOf, offAxis, outline, whole, type Loop, type Mirror, type XY } from './pattern';
import { inside } from './solve';

export type Axis = Mirror['axis'];

const mid = (l: Loop): XY => ({ x: (l.box.minX + l.box.maxX) / 2, y: (l.box.minY + l.box.maxY) / 2 });

/** Points of an open chain that only one of its ends uses. */
function ends(l: Loop): number[] {
  const n = new Map<number, number>();
  for (const e of l.ents) if (e.kind === 'line' || e.kind === 'arc') for (const p of [e.a, e.b]) n.set(p, (n.get(p) ?? 0) + 1);
  return [...n].filter(([, k]) => k % 2 === 1).map(([p]) => p);
}

export interface Mirrorable {
  of: number[];
  /** The loose ends of a half that its counterpart closes. */
  half: [number, number] | null;
}

/** What "Spiegeln" takes from the chosen elements: whole shapes with what lies in them; null when there is nothing new to mirror. */
export function mirrorable(s: Sketch, sel: readonly number[]): Mirrorable | null {
  const ls = loops(s);
  const chosen = ls.filter((l) => l.ents.some((e) => sel.includes(e.id)));
  if (!chosen.length || chosen.some((l) => l.ents.some((e) => mirrorOf(s, e.id)))) return null;
  const open = chosen.filter((l) => !l.closed);
  const loose = open.length === 1 ? ends(open[0]!) : [];
  const half = loose.length === 2 ? (loose as [number, number]) : null;
  const around = chosen.map((l) => (l.closed ? l.traces : half && l === open[0] ? [...l.traces, half.map((id) => point(s, id))] : null));
  const with_ = ls.filter((l) => l.closed && !chosen.includes(l) && !l.ents.some((e) => mirrorOf(s, e.id)) && around.some((t) => t && inside(mid(l), t)));
  return { of: [...chosen, ...with_].flatMap((l) => l.ents.map((e) => e.id)), half };
}

/** An axis closer to upright or level than this is meant so. */
const STRAIGHT = Math.tan((5 * Math.PI) / 180);

/** Mirrors the shapes of `sel`; the id of the mirror, a new one or the one they joined. `auto`: the axis of a half is held upright or level. */
export function makeMirror(s: Sketch, sel: readonly number[], auto = true): number | null {
  const it = mirrorable(s, sel);
  if (!it) return null;
  const { of, half } = it;
  if (half) {
    const [a, b] = half;
    const [p, q] = [point(s, a), point(s, b)];
    const [dx, dy] = [Math.abs(q.x - p.x), Math.abs(q.y - p.y)];
    if (Math.hypot(dx, dy) < 1e-6) return null;
    const axis = s.ents.find((e) => isHelp(e) && e.kind === 'line' && [e.a, e.b].includes(a) && [e.a, e.b].includes(b))?.id ?? addEnt(s, { kind: 'line', a, b, help: true });
    if (auto && !s.cons.some((c) => c.e === axis && (c.kind === 'vertical' || c.kind === 'horizontal'))) {
      if (dx <= dy * STRAIGHT) addCon(s, { kind: 'vertical', e: axis });
      else if (dy <= dx * STRAIGHT) addCon(s, { kind: 'horizontal', e: axis });
    }
    return add(s, of, axis, p);
  }
  const m = middleOf(s, of);
  const all = whole(s);
  const o = outline(s, of, undefined, all);
  if (o) {
    // In a part that is mirrored itself: the same axis.
    const ex = expand(s);
    const own = s.pats.find((x): x is Mirror => x.kind === 'mirror' && typeof x.axis === 'number' && o.ents.some((e) => x.of.includes(e.id) || ex.byEnt.get(e.id)?.pat === x.id));
    if (own) {
      own.of.push(...of);
      return own.id;
    }
  }
  const c = o ? mid(o) : null;
  const axis: Axis = c && o && Math.abs(m.y - c.y) / (o.box.maxY - o.box.minY) > Math.abs(m.x - c.x) / (o.box.maxX - o.box.minX) + 1e-9 ? 'h' : 'v';
  const right = Math.max(...of.map((id) => loops(s).find((l) => l.ents.some((e) => e.id === id))!.box.maxX));
  const same = c && s.pats.find((x): x is Mirror => x.kind === 'mirror' && x.axis === axis && near(axisOf(s, x).at, c, axis));
  if (same) {
    same.of.push(...of);
    return same.id;
  }
  return add(s, of, axis, c ?? { x: right + 10, y: m.y });
}

const near = (a: XY, b: XY, axis: Axis) => Math.abs(axis === 'v' ? a.x - b.x : a.y - b.y) < 1e-6;

function add(s: Sketch, of: number[], axis: Axis, at: XY): number {
  const id = s.next++;
  s.pats.push({ id, of, skip: [], kind: 'mirror', axis, at: { x: at.x, y: at.y } });
  return id;
}

/** Whether the counterpart closes the shape: its axis is given by the two ends, there is nothing to choose. */
export function isHalf(s: Sketch, p: Mirror): boolean {
  return loops(s).some((l) => !l.closed && l.ents.some((e) => p.of.includes(e.id)));
}

/** The side that is drawn, the other one follows it; null when the axis runs aslant. */
export function sideOf(s: Sketch, p: Mirror): 'left' | 'right' | 'bottom' | 'top' | null {
  const x = axisOf(s, p);
  const m = middleOf(s, p.of);
  if (Math.abs(x.u.x) < 1e-3) return m.x < x.at.x ? 'left' : 'right';
  if (Math.abs(x.u.y) < 1e-3) return m.y < x.at.y ? 'bottom' : 'top';
  return null;
}

/** Lines drawn to be the axis of a mirror: not helper lines of the part. */
export const axisLines = (s: Sketch): Set<number> => new Set(s.pats.flatMap((p) => (p.kind === 'mirror' && typeof p.axis === 'number' && isHelpId(s, p.axis) ? [p.axis] : [])));
const isHelpId = (s: Sketch, id: number) => {
  const e = entity(s, id);
  return !!e && isHelp(e);
};

/** Ends of the axis as drawn: past the outline (or the template and its counterpart) by `over`. */
export function axisSpan(s: Sketch, p: Mirror, over: number): [XY, XY] {
  const x = axisOf(s, p);
  const ex = expand(s);
  const ids = new Set([...p.of, ...ex.copies.filter((c) => c.pat === p.id).flatMap((c) => c.ents)]);
  const ls = loops(ex.s);
  const around = outline(s, p.of, undefined, ls);
  const at = ls.filter((l) => l === around || l.ents.some((e) => ids.has(e.id))).flatMap((l) => l.traces.flat()).map((q) => (q.x - x.at.x) * x.u.x + (q.y - x.at.y) * x.u.y);
  const [from, to] = [Math.min(...at) - over, Math.max(...at) + over];
  return [from, to].map((t) => ({ x: x.at.x + x.u.x * t, y: x.at.y + x.u.y * t })) as [XY, XY];
}

/** How far a half and its counterpart reach together, square to the axis: from, to and the size; null when both sides are shapes of their own. */
export function span(s: Sketch, p: Mirror): { from: XY; to: XY; value: number } | null {
  if (!isHalf(s, p)) return null;
  const x = axisOf(s, p);
  let far: XY = x.at;
  for (const l of loops(expand({ ...s, pats: [] }).s)) {
    if (!l.ents.some((e) => p.of.includes(e.id))) continue;
    for (const q of l.traces.flat()) if (Math.abs(offAxis(x, q)) > Math.abs(offAxis(x, far))) far = q;
  }
  const d = offAxis(x, far);
  if (Math.abs(d) < 1e-6) return null;
  return { from: far, to: { x: far.x + 2 * d * x.u.y, y: far.y - 2 * d * x.u.x }, value: 2 * Math.abs(d) };
}

/** Lets the counterpart go; the axis made for it goes with it unless something is measured from it. */
export function dropMirror(s: Sketch, id: number) {
  const p = s.pats.find((x) => x.id === id);
  s.pats = s.pats.filter((x) => x.id !== id);
  if (p?.kind !== 'mirror' || typeof p.axis !== 'number') return;
  const e: Ent | undefined = entity(s, p.axis);
  if (!e || !isHelp(e) || s.pats.some((x) => x.kind === 'row' && x.dir === e.id)) return;
  if (s.cons.some((c) => (c.e === e.id && c.kind !== 'vertical' && c.kind !== 'horizontal') || ('f' in c && c.f === e.id))) return;
  s.ents = s.ents.filter((x) => x.id !== e.id);
  s.cons = s.cons.filter((c) => c.e !== e.id);
}
