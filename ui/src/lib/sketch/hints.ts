/**
 * What the sketch tells the operator (Z2): which open size to point at first, how an element is
 * called, and where an outline is still open, so the fix can sit in the same box (rule 3).
 */
import { carrier, isHelp, length, middle, point, type Con, type Ent, type Sketch } from './model';

export type ElementKind = 'line' | 'horizontal' | 'vertical' | 'circle' | 'arc' | 'path';

/** A line held waagrecht or senkrecht is called so ("Senkrechte Linie"). */
export function elementKind(s: Sketch, e: Ent): ElementKind {
  if (e.kind !== 'line') return e.kind;
  const held = s.cons.find((c) => c.e === e.id && (c.kind === 'horizontal' || c.kind === 'vertical'));
  return held?.kind === 'horizontal' || held?.kind === 'vertical' ? held.kind : 'line';
}

/** Whether the element has a size (a length, a diameter or a radius), its own or by being held equal to one that has. */
export function hasSize(s: Sketch, e: Ent): boolean {
  return !!carrier(s, e.id, e.kind === 'line' ? 'length' : 'radius');
}

/**
 * The open elements in the order to point at them: first those without a size of their own,
 * straight lines before slanted ones (a slanted line usually follows from the others: "ergibt
 * sich"), rounds in between; then the rest as drawn. Helper lines never need a size of their
 * own (they only carry the distances to the edges): they are left out.
 */
export function openOrder(s: Sketch, free: number[]): number[] {
  const rank = (e: Ent) => {
    const k = elementKind(s, e);
    const base = k === 'horizontal' || k === 'vertical' ? 0 : k === 'line' ? 2 : 1;
    return hasSize(s, e) ? base + 3 : base;
  };
  const es = free.map((id) => s.ents.find((e) => e.id === id)).filter((e): e is Ent => !!e && !isHelp(e));
  return es
    .map((e, i) => ({ e, i, r: rank(e) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e.id);
}

/**
 * Ends of lines and arcs that meet no other end: points used by an odd number of ends, and the
 * elements they belong to, in drawing order.
 */
export function looseEnds(s: Sketch): { pts: number[]; ents: number[] } {
  // Helper lines are open on purpose: their ends are no gap.
  const cut = s.ents.filter((e) => !isHelp(e));
  const count = new Map<number, number>();
  for (const e of cut) if (e.kind !== 'circle' && e.kind !== 'path') for (const p of [e.a, e.b]) count.set(p, (count.get(p) ?? 0) + 1);
  const pts = [...count].filter(([, k]) => k % 2 === 1).map(([p]) => p);
  const ents = cut.filter((e) => e.kind !== 'circle' && e.kind !== 'path' && [e.a, e.b].some((p) => pts.includes(p))).map((e) => e.id);
  return { pts, ents };
}

/**
 * For a distance from an upright or level line: the side it is measured from ("Abstand von
 * links"). Between two lines the longer one is the reference (the outline, not the hole).
 */
export function distanceSide(s: Sketch, c: Extract<Con, { kind: 'distance' }>): 'left' | 'right' | 'bottom' | 'top' | null {
  const e = s.ents.find((x) => x.id === c.e);
  const f = s.ents.find((x) => x.id === c.f);
  if (!e || !f) return null;
  let [line, other] = e.kind === 'line' ? [e, f] : [f, e];
  if (line.kind !== 'line') return null;
  if (other.kind === 'line' && length(s, other) > length(s, line)) [line, other] = [other, line];
  if (line.kind !== 'line') return null;
  const a = point(s, line.a);
  const b = point(s, line.b);
  const m = middle(s, other);
  const tol = 1e-6 * Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
  if (Math.abs(b.x - a.x) < tol) return m.x > a.x ? 'left' : 'right';
  if (Math.abs(b.y - a.y) < tol) return m.y > a.y ? 'bottom' : 'top';
  return null;
}
