/** Holes of a sketch that are only marked, as places on the parts made from it. */
import type { ImportedPart, Shape } from '../cam/types';
import { segPoints } from './contour';
import type { XY } from './pattern';
import { inside } from './solve';

const trace = (c: Shape['outer']): XY[] => {
  const n = c.verts.length;
  return c.verts.flatMap((v, i) => {
    const z = c.verts[(i + 1) % n]!;
    const q = segPoints({ a: [v.x, v.y], z: [z.x, z.y], b: v.b }, 0.05);
    return i === n - 1 ? q : q.slice(0, -1);
  });
};

/** Those of `at` (as drawn) that lie on the material of the part, measured from its corner. */
export function marksOn(p: ImportedPart, at: XY[]): [number, number][] {
  if (!at.length) return [];
  const all = [p.shape.outer, ...p.shape.holes].map(trace);
  return at.map((q) => ({ x: q.x - p.x, y: q.y - p.y })).filter((q) => inside(q, all)).map((q) => [q.x, q.y]);
}
