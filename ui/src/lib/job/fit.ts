/**
 * A job on a free sheet shape (Design-Konzept 4a, M9b, M9d): which contours reach over the
 * margin, and for a finished G-code file a place where it fits, turned by 0, 90, 180 or 270°
 * and moved. The file is not rewritten: the turn is the job's sheet rotation (rotateProgram),
 * the move is where the work zero goes. Everything in machine X/Y (mm).
 */
import { bounds, clearance, segments, type Pt } from '../sheet-shape';
import type { Program } from './program';

/** Arcs drawn in steps of at most this (radians) for the check: a chord lies 0.4 ‰ of the radius inside. */
const ARC_STEP = Math.PI / 36;

/** The cutting moves of each contour as straight segments in work X/Y (arcs in short steps). */
export function contourSegments(p: Program): Map<number, [Pt, Pt][]> {
  const out = new Map<number, [Pt, Pt][]>();
  for (const mv of p.moves) {
    if (mv.contour < 0) continue;
    const list = out.get(mv.contour) ?? [];
    const a: Pt = [mv.from[0], mv.from[1]];
    const b: Pt = [mv.to[0], mv.to[1]];
    if (!mv.arc) {
      if (a[0] !== b[0] || a[1] !== b[1]) list.push([a, b]);
    } else {
      const { cx, cy, ccw } = mv.arc;
      const r = Math.hypot(a[0] - cx, a[1] - cy);
      const a0 = Math.atan2(a[1] - cy, a[0] - cx);
      let sweep = Math.atan2(b[1] - cy, b[0] - cx) - a0;
      if (ccw && sweep <= 0) sweep += 2 * Math.PI;
      if (!ccw && sweep >= 0) sweep -= 2 * Math.PI;
      const k = Math.max(2, Math.ceil(Math.abs(sweep) / ARC_STEP));
      let prev = a;
      for (let i = 1; i <= k; i++) {
        const t = a0 + (sweep * i) / k;
        const q: Pt = i === k ? b : [cx + r * Math.cos(t), cy + r * Math.sin(t)];
        list.push([prev, q]);
        prev = q;
      }
    }
    out.set(mv.contour, list);
  }
  return out;
}

/** `p` turned by `deg` counter-clockwise around the work zero, the zero at `zero` (machine X/Y). */
export function place(p: Pt, deg: number, zero: Pt): Pt {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0] * c - p[1] * s + zero[0], p[0] * s + p[1] * c + zero[1]];
}

/** Contours (their index) that reach closer than `margin` to the shape's edge, or over it. */
export function contoursOutside(p: Program, deg: number, zero: Pt, poly: readonly Pt[], margin: number): number[] {
  const out: number[] = [];
  for (const [i, segs] of contourSegments(p)) {
    const placed = segs.map(([a, b]) => [place(a, deg, zero), place(b, deg, zero)] as [Pt, Pt]);
    if (clearance(placed, poly) < margin - 1e-6) out.push(i);
  }
  return out.sort((a, b) => a - b);
}

/** The convex hull, counter-clockwise (Andrew's monotone chain). */
export function convexHull(points: readonly Pt[]): Pt[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const turn = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]) => {
    const h: Pt[] = [];
    for (const p of list) {
      while (h.length >= 2 && turn(h[h.length - 2]!, h[h.length - 1]!, p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half(pts.toReversed())];
}

/** A place for the job: turned by `rot` degrees, the work zero at `zero` (machine X/Y). */
export interface Lay {
  rot: number;
  zero: Pt;
}

export type Fit =
  /** It fits; `clearance` is the room left to the edge (mm). */
  | ({ kind: 'fits'; clearance: number } & Lay)
  /** It does not fit, at best `missing` mm over the margin; `small`: it fits with the smaller margin. */
  | ({ kind: 'none'; missing: number; small: boolean } & Lay);

const ROTATIONS = [0, 90, 180, 270];

/**
 * Searches a place for the job's points (work X/Y, unturned) inside the shape with `margin`: the
 * four turns, and moves on a grid over the shape, refined around the best. Of the places that fit
 * it takes one at the turn now (`rot`) if there is one, else the one with the most room. Its
 * outline is the convex hull: what fits that way surely fits.
 */
export function findFit(points: readonly Pt[], poly: readonly Pt[], margin: number, small: number, rot = 0): Fit | null {
  const hull = convexHull(points);
  if (hull.length < 2 || poly.length < 3) return null;
  const sheet = bounds(poly);
  let best: (Lay & { room: number }) | null = null;
  const better = (c: Lay & { room: number }) => {
    if (!best) return true;
    const fits = c.room >= margin - 1e-6;
    const bestFits = best.room >= margin - 1e-6;
    if (fits !== bestFits) return fits;
    if (fits && (c.rot === rot) !== (best.rot === rot)) return c.rot === rot;
    return c.room > best.room + 1e-9;
  };
  for (const deg of ROTATIONS) {
    const turned = hull.map((p) => place(p, deg, [0, 0]));
    const b = bounds(turned);
    const segs = segments(turned, true);
    const room = (zero: Pt) => clearance(segs.map(([p, q]) => [[p[0] + zero[0], p[1] + zero[1]], [q[0] + zero[0], q[1] + zero[1]]] as [Pt, Pt]), poly);
    // The zero so the job's box lies in the shape's box; centred on an axis where it is too big.
    const range = (lo: number, hi: number, jlo: number, jhi: number): [number, number] => {
      const a = lo - jlo;
      const z = hi - jhi;
      return a <= z ? [a, z] : [(a + z) / 2, (a + z) / 2];
    };
    const [x0, x1] = range(sheet.minX, sheet.maxX, b.minX, b.maxX);
    const [y0, y1] = range(sheet.minY, sheet.maxY, b.minY, b.maxY);
    let step = Math.max(10, (x1 - x0) / 50, (y1 - y0) / 50);
    let local: (Lay & { room: number }) | null = null;
    for (let x = x0; x <= x1 + 1e-9; x += step) {
      for (let y = y0; y <= y1 + 1e-9; y += step) {
        const r = room([x, y]);
        if (!local || r > local.room) local = { rot: deg, zero: [x, y], room: r };
      }
    }
    // Refine around the best of this turn.
    for (let k = 0; k < 3 && local; k++) {
      const c = local;
      step /= 4;
      for (let dx = -4; dx <= 4; dx++) {
        for (let dy = -4; dy <= 4; dy++) {
          const z: Pt = [c.zero[0] + dx * step, c.zero[1] + dy * step];
          const r = room(z);
          if (r > local.room) local = { rot: deg, zero: z, room: r };
        }
      }
    }
    if (local && better(local)) best = local;
  }
  if (!best) return null;
  const b: Lay & { room: number } = best;
  if (b.room >= margin - 1e-6) return { kind: 'fits', rot: b.rot, zero: b.zero, clearance: b.room };
  return { kind: 'none', rot: b.rot, zero: b.zero, missing: Math.max(1, Math.round(margin - b.room)), small: b.room >= small - 1e-6 };
}
