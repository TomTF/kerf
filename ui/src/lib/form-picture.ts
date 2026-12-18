/**
 * The picture of the free sheet shape (Design-Konzept 4a, M9, M9b, M9c, M9d, rule 5): the
 * points numbered, the sheet edge as a solid line, the margin dashed inside it, a dashed line from
 * the last point to the laser crosshair and the closing line to point 1 while open, a crossing in
 * amber, the probe spot and the job on it. X to the right, Y away from the operator (up). Fits
 * everything into the picture, keeping the aspect.
 */
import type { Crossing, Pt } from './sheet-shape';

export interface FormPictureFacts {
  /** Machine X/Y (mm). */
  points: Pt[];
  closed: boolean;
  /** The laser crosshair now; null without a position. */
  here: Pt | null;
  /** The margin line; null while open. */
  inner: Pt[] | null;
  probe: Pt | null;
  crossing: Crossing | null;
  /** The job's contours as segments in machine X/Y, and which of them reach over the margin. */
  job: { segs: [Pt, Pt][]; out: boolean }[] | null;
  /** A proposed place for the job (M9d), drawn dashed; null without one. */
  ghost?: [Pt, Pt][] | null;
  /** Picture size, the room kept free around the drawing and below it for the legend (px). */
  size: { w: number; h: number; pad: number; foot: number };
  /** Width of the probe spot's label (px), to place it beside the cuts rather than on them. */
  labelW?: number;
}

export interface FormPicture {
  /** The sheet edge: polygon points (`x,y x,y`) once closed, else the open line through the points. */
  edge: string;
  /** The numbered points. */
  marks: { n: number; at: Pt }[];
  /** Dashed from the last point to the crosshair; null when closed or without either. */
  toHere: string | null;
  /** From the crosshair back to point 1 (dotted), with its label's place; null when closed or under 2 points. */
  closing: { d: string; label: Pt } | null;
  here: Pt | null;
  inner: string | null;
  probe: Pt | null;
  /** Where the probe spot's label goes: the side of the spot that covers the fewest cuts. */
  probeLabel: { at: Pt; anchor: 'start' | 'end' } | null;
  /** The new line of a crossing (amber) and where it crosses. */
  cross: { d: string; at: Pt } | null;
  job: { d: string; out: boolean }[];
  /** The proposed place, one path; null without one. */
  ghost: string | null;
}

/** Room around a single point or a short line (mm), so the picture does not zoom in on nothing. */
const MIN_SPAN = 200;

export function formPicture(f: FormPictureFacts): FormPicture {
  const all: Pt[] = [...f.points, ...(f.here && !f.closed ? [f.here] : []), ...(f.probe ? [f.probe] : [])];
  for (const c of f.job ?? []) for (const [a, b] of c.segs) all.push(a, b);
  for (const [a, b] of f.ghost ?? []) all.push(a, b);
  if (!all.length) all.push([0, 0]);
  let minX = Math.min(...all.map((p) => p[0]));
  let maxX = Math.max(...all.map((p) => p[0]));
  let minY = Math.min(...all.map((p) => p[1]));
  let maxY = Math.max(...all.map((p) => p[1]));
  const grow = (lo: number, hi: number): [number, number] => {
    const add = Math.max(0, MIN_SPAN - (hi - lo)) / 2;
    return [lo - add, hi + add];
  };
  [minX, maxX] = grow(minX, maxX);
  [minY, maxY] = grow(minY, maxY);
  const { w, h, pad, foot } = f.size;
  const s = Math.min((w - 2 * pad) / (maxX - minX), (h - 2 * pad - foot) / (maxY - minY));
  const ox = (w - (maxX - minX) * s) / 2;
  const oy = (h - foot - (maxY - minY) * s) / 2;
  const to = (p: Pt): Pt => [round(ox + (p[0] - minX) * s), round(h - foot - oy - (p[1] - minY) * s)];
  const list = (ps: Pt[]) => ps.map((p) => to(p).join(',')).join(' ');
  const line = (a: Pt, b: Pt) => `M${to(a).join(' ')}L${to(b).join(' ')}`;

  const n = f.points.length;
  const first = f.points[0];
  const last = f.points[n - 1];
  const open = !f.closed;
  const here = f.here && open ? to(f.here) : null;
  let cross: FormPicture['cross'] = null;
  if (f.crossing) {
    const a = f.points[f.crossing.a]!;
    const b = f.points[(f.crossing.a + 1) % n]!;
    const at = meet(a, b, f.points[f.crossing.b]!, f.points[f.crossing.b + 1]!);
    cross = { d: line(a, b), at: to(at ?? a) };
  }
  const closingFrom = f.here && open ? f.here : last;
  const probe = f.probe ? to(f.probe) : null;
  const jobPx = (f.job ?? []).flatMap((c) => c.segs.map(([a, b]) => [to(a), to(b)] as [Pt, Pt]));
  return {
    edge: list(f.points),
    marks: f.points.map((p, i) => ({ n: i + 1, at: to(p) })),
    toHere: open && last && f.here ? line(last, f.here) : null,
    closing:
      open && first && closingFrom && n >= 2
        ? { d: line(closingFrom, first), label: to([(closingFrom[0] + first[0]) / 2, (closingFrom[1] + first[1]) / 2]) }
        : null,
    here,
    inner: f.inner ? list(f.inner) : null,
    probe,
    probeLabel: probe ? labelPlace(probe, f.labelW ?? 80, jobPx, w) : null,
    cross,
    job: (f.job ?? []).map((c) => ({ d: c.segs.map(([a, b]) => line(a, b)).join(''), out: c.out })),
    ghost: f.ghost?.length ? f.ghost.map(([a, b]) => line(a, b)).join('') : null,
  };
}

/** Label height (px) for the placing. */
const LABEL_H = 14;

/**
 * The probe label's place: right or left of the spot, above or below, the first one that covers
 * the fewest cut segments and stays in the picture (`w` wide).
 */
function labelPlace(p: Pt, lw: number, segs: [Pt, Pt][], w: number): { at: Pt; anchor: 'start' | 'end' } {
  const tries: { at: Pt; anchor: 'start' | 'end'; box: [number, number, number, number] }[] = [
    { at: [p[0] + 14, p[1] - 8], anchor: 'start', box: [p[0] + 14, p[1] - 8 - LABEL_H, p[0] + 14 + lw, p[1] - 8] },
    { at: [p[0] - 14, p[1] - 8], anchor: 'end', box: [p[0] - 14 - lw, p[1] - 8 - LABEL_H, p[0] - 14, p[1] - 8] },
    { at: [p[0] + 14, p[1] + 20], anchor: 'start', box: [p[0] + 14, p[1] + 20 - LABEL_H, p[0] + 14 + lw, p[1] + 20] },
    { at: [p[0] - 14, p[1] + 20], anchor: 'end', box: [p[0] - 14 - lw, p[1] + 20 - LABEL_H, p[0] - 14, p[1] + 20] },
  ];
  let best = tries[0]!;
  let bestN = Infinity;
  for (const t of tries) {
    const [x0, y0, x1, y1] = t.box;
    if (x0 < 0 || x1 > w || y0 < 0) continue;
    const n = segs.filter(([a, b]) => segInBox(a, b, x0, y0, x1, y1)).length;
    if (n < bestN) {
      best = t;
      bestN = n;
    }
  }
  return { at: best.at, anchor: best.anchor };
}

/** The segment a–b touches the box (Liang–Barsky clipping). */
function segInBox(a: Pt, b: Pt, x0: number, y0: number, x1: number, y1: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const edges: [number, number][] = [
    [-dx, a[0] - x0],
    [dx, x1 - a[0]],
    [-dy, a[1] - y0],
    [dy, y1 - a[1]],
  ];
  for (const [pp, q] of edges) {
    if (pp === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / pp;
    if (pp < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return true;
}

/** Where the lines a–b and c–d meet; null when parallel. */
function meet(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}
