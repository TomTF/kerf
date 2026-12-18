/**
 * Draws a program on a canvas: rapids dashed, cuts in two colours (already cut / still open),
 * pierce points, the sheet (machine travel placed by the work offset) and the torch head.
 */
import { arcPoints, positionAt, type Box, type Move, type Program, type Vec3 } from './program';
import { TRAVEL } from '../machine-limits';
import { m } from '../i18n/i18n.svelte';

export interface DrawOptions {
  /** Simulation time; moves before it count as done. `Infinity` draws everything as done. */
  t: number;
  /** Work offset; with it the machine travel is drawn as the table. */
  wco: Vec3 | null;
  /** Contour to highlight (e.g. from a finding). */
  highlight?: number | null;
  /** Show the torch head at `t`. */
  head?: boolean;
  /** The whole job behind a rest job: its cuts are drawn faintly, as already cut. */
  ghost?: Program | null;
  /**
   * A job on the machine: the contour under the torch (or where it stopped) stands out in the
   * torch colour, what is cut before `t` is dimmed.
   */
  current?: number | null;
  /** Where the machine reports the torch (work coordinates). */
  torch?: Vec3 | null;
}

interface Palette {
  bg: string;
  table: string;
  grid: string;
  rapid: string;
  open: string;
  done: string;
  arc: string;
  head: string;
  highlight: string;
}

function palette(el: Element): Palette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    bg: v('--canvas'),
    table: v('--surface'),
    grid: v('--border'),
    rapid: v('--text-muted'),
    open: v('--text-2'),
    done: v('--accent'),
    arc: v('--arc'),
    head: v('--text'),
    highlight: v('--warn'),
  };
}

/** Fits `box` into the canvas with a margin; y grows upwards like the machine. */
export function fit(box: Box, w: number, h: number, margin = 24) {
  const bw = Math.max(box.maxX - box.minX, 1);
  const bh = Math.max(box.maxY - box.minY, 1);
  const s = Math.min((w - 2 * margin) / bw, (h - 2 * margin) / bh);
  const ox = (w - bw * s) / 2 - box.minX * s;
  const oy = (h + bh * s) / 2 + box.minY * s;
  return { s, x: (x: number) => ox + x * s, y: (y: number) => oy - y * s };
}

/** A rectangle on the canvas (px). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where the note "außerhalb des Verfahrwegs" fits: the centre of the largest strip of the canvas
 * outside the table (left, right, above; the legend of the preview covers the bottom), or null
 * when none is wide and high enough.
 */
export function outsideSpot(w: number, h: number, table: Rect, need = { w: 170, h: 28 }): { x: number; y: number } | null {
  const left = { x: 0, y: 0, w: Math.max(0, table.x), h };
  const right = { x: table.x + table.w, y: 0, w: Math.max(0, w - table.x - table.w), h };
  const top = { x: 0, y: 0, w, h: Math.max(0, table.y) };
  const fits = [left, right, top].filter((r) => r.w >= need.w && r.h >= need.h);
  if (!fits.length) return null;
  const best = fits.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
  return { x: best.x + best.w / 2, y: best.y + best.h / 2 };
}

export function drawProgram(canvas: HTMLCanvasElement, p: Program, o: DrawOptions) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx || !p.bounds) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const c = palette(canvas);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, w, h);

  // Frame the job; with a known work offset, show the table around it.
  const view: Box = { ...p.bounds };
  if (o.ghost?.bounds) {
    view.minX = Math.min(view.minX, o.ghost.bounds.minX);
    view.minY = Math.min(view.minY, o.ghost.bounds.minY);
    view.maxX = Math.max(view.maxX, o.ghost.bounds.maxX);
    view.maxY = Math.max(view.maxY, o.ghost.bounds.maxY);
  }
  const table = o.wco
    ? { minX: TRAVEL.x[0] - o.wco[0], minY: TRAVEL.y[0] - o.wco[1], maxX: TRAVEL.x[1] - o.wco[0], maxY: TRAVEL.y[1] - o.wco[1] }
    : null;
  const pad = Math.max(view.maxX - view.minX, view.maxY - view.minY) * 0.08 + 5;
  const area = { minX: view.minX - pad, minY: view.minY - pad, maxX: view.maxX + pad, maxY: view.maxY + pad };
  const T = fit(area, w, h, 12);

  if (table) {
    const r = { x: T.x(table.minX), y: T.y(table.maxY), w: (table.maxX - table.minX) * T.s, h: (table.maxY - table.minY) * T.s };
    // Outside the travel: lightly hatched, so the dark area does not read as a missing picture.
    ctx.save();
    ctx.strokeStyle = c.grid;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let d = -h; d < w; d += 14) {
      ctx.moveTo(d, h);
      ctx.lineTo(d + h, 0);
    }
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = c.table;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // Not in the small picture of the job tab: the hatch says enough there.
    const spot = h >= 160 ? outsideSpot(w, h, r) : null;
    if (spot) {
      const text = m().jobPreview.outside;
      ctx.font = `13px ${getComputedStyle(canvas).fontFamily}`;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = c.bg;
      ctx.fillRect(spot.x - tw / 2 - 6, spot.y - 11, tw + 12, 22);
      ctx.fillStyle = c.rapid;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, spot.x, spot.y);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
    // The edge of the table, so a visible edge reads as such and not as a drawing fault.
    ctx.strokeStyle = c.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
  }
  // Work zero cross.
  ctx.strokeStyle = c.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(T.x(0) - 8, T.y(0));
  ctx.lineTo(T.x(0) + 8, T.y(0));
  ctx.moveTo(T.x(0), T.y(0) - 8);
  ctx.lineTo(T.x(0), T.y(0) + 8);
  ctx.stroke();

  const path = (mv: Move, until = Infinity) => {
    ctx.beginPath();
    ctx.moveTo(T.x(mv.from[0]), T.y(mv.from[1]));
    if (until < mv.t1) {
      const end = positionAt(mv, until);
      if (mv.arc) {
        // The last arc point is the end point (for a full circle: the start), so leave it out.
        for (const pt of arcPoints(mv.from, mv.to, mv.arc).slice(0, -1)) {
          if (pointBefore(mv, pt, end)) ctx.lineTo(T.x(pt[0]), T.y(pt[1]));
        }
      }
      ctx.lineTo(T.x(end[0]), T.y(end[1]));
    } else {
      const pts = mv.arc ? arcPoints(mv.from, mv.to, mv.arc) : [mv.to];
      for (const pt of pts) ctx.lineTo(T.x(pt[0]), T.y(pt[1]));
    }
    ctx.stroke();
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (o.ghost) {
    // A wide faint band: clearly not a line that is still to be cut.
    ctx.strokeStyle = c.rapid;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.3;
    for (const mv of o.ghost.moves) if (mv.kind === 'cut') path(mv);
    ctx.globalAlpha = 1;
  }
  for (const mv of p.moves) {
    const zOnly = !mv.arc && Math.hypot(mv.to[0] - mv.from[0], mv.to[1] - mv.from[1]) < 1e-9;
    if (mv.kind === 'probe' || zOnly) continue;
    if (mv.kind === 'rapid' || mv.kind === 'travel') {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = c.rapid;
      ctx.lineWidth = 1;
      ctx.globalAlpha = mv.t1 <= o.t ? 0.35 : 0.6;
      path(mv);
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      continue;
    }
    if (o.current != null) {
      const cur = mv.contour === o.current;
      const cut = mv.t1 <= o.t && !cur;
      ctx.globalAlpha = cut ? 0.3 : 1;
      ctx.strokeStyle = cur ? c.arc : cut ? c.rapid : c.open;
      ctx.lineWidth = cur ? 3.5 : cut ? 4 : 2;
      path(mv);
      ctx.globalAlpha = 1;
      continue;
    }
    const lit = o.highlight != null && mv.contour === o.highlight;
    ctx.lineWidth = lit ? 3.5 : 2;
    ctx.strokeStyle = lit ? c.highlight : c.open;
    path(mv);
    if (mv.t0 < o.t) {
      ctx.strokeStyle = lit ? c.highlight : mv.t1 <= o.t ? c.done : c.arc;
      ctx.lineWidth = lit ? 3.5 : 2.5;
      path(mv, o.t);
    }
  }

  // Pierce points.
  for (const ct of p.contours) {
    const run = o.current != null;
    // On the machine only the current contour's pierce is lit; those before it are done.
    ctx.fillStyle = run ? (ct.index === o.current ? c.arc : ct.index < o.current! ? c.rapid : c.open) : ct.t0 <= o.t ? c.arc : c.open;
    ctx.globalAlpha = run && ct.index < o.current! ? 0.4 : 1;
    ctx.beginPath();
    ctx.arc(T.x(ct.pierce[0]), T.y(ct.pierce[1]), 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const at = o.torch ?? (o.head ? headAt(p, o.t) : null);
  if (at) {
    ctx.strokeStyle = c.head;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(T.x(at[0]), T.y(at[1]), 8, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Torch position at time `t`. */
export function headAt(p: Program, t: number): Vec3 {
  const mv = moveAt(p, t);
  if (mv) return positionAt(mv, t);
  return p.moves.length ? (t <= 0 ? p.moves[0]!.from : p.moves.at(-1)!.to) : [0, 0, 0];
}

/** The move running at time `t` (binary search; moves are sorted by time). */
export function moveAt(p: Program, t: number): Move | undefined {
  let lo = 0;
  let hi = p.moves.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const mv = p.moves[mid]!;
    if (t < mv.t0) hi = mid - 1;
    else if (t > mv.t1) lo = mid + 1;
    else return mv;
  }
  return undefined;
}

function pointBefore(mv: Move, pt: Vec3, end: Vec3): boolean {
  // Arc points come in order; keep those not beyond the interpolated end.
  const d = (a: Vec3) => Math.hypot(a[0] - mv.from[0], a[1] - mv.from[1]);
  return mv.arc ? angleFrac(mv, pt) <= angleFrac(mv, end) + 1e-9 : d(pt) <= d(end);
}

function angleFrac(mv: Move, pt: Vec3): number {
  const arc = mv.arc!;
  const a0 = Math.atan2(mv.from[1] - arc.cy, mv.from[0] - arc.cx);
  let a = Math.atan2(pt[1] - arc.cy, pt[0] - arc.cx) - a0;
  if (!arc.ccw) a = -a;
  while (a < 0) a += 2 * Math.PI;
  return a;
}
