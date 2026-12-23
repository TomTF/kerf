/**
 * Draws a program on a canvas: rapids dashed, cuts in two colours (already cut / still open),
 * pierce points, the sheet (machine travel placed by the work offset) and the torch head.
 */
import { arcPoints, positionAt, type Box, type Move, type Program, type Vec3 } from './program';
import { TRAVEL } from '../machine-limits';
import { num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { sheetBreaks, viewBox } from '../sheet-view-box';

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
  /** Where the laser crosshair points (work X/Y), with a laser on the torch. */
  laser?: readonly [number, number] | null;
  /** With both shown: the one the operator moves now is drawn strong, the other faint. */
  lead?: 'torch' | 'laser';
  /** A label at the start of the `current` contour ("Kontur 7" where an interrupted job goes on). */
  mark?: string | null;
  /** The work zero is locked (an interrupted job needs it): a lock at the corner, with `lockText`. */
  zeroLocked?: boolean;
  lockText?: string;
  /** The corner the job is set to (the work zero) in blue, always in the picture (run, Fertig). */
  corner?: boolean;
  /** Areas of earlier jobs that stay locked (work mm): hatched with a dashed edge (11.3). */
  locked?: Box[];
  /**
   * The sheet in work mm (a sheet job, straight): the picture then follows the zoom rule of 11.4,
   * the whole sheet or only the used area plus 50 mm, with an overview inset when it shows less.
   */
  sheet?: Box | null;
  /** Hand zoom and "Alles" of the large run picture (like Schneiden); see ViewFacts. */
  zoom?: number;
  whole?: boolean;
  /**
   * "Bohrpunkte markieren" (M11): the start holes B1 … (work mm) as dashed drill circles at their
   * size, the punched ones faint with a tick, `next` with a blue ring.
   */
  drills?: { at: readonly (readonly [number, number])[]; punched: readonly number[]; next: number | null } | null;
}

/** Diameter of a start hole (mm), as in cam/types (DRILL_DIAMETER). */
const DRILL_MM = 8;

interface Palette {
  bg: string;
  table: string;
  grid: string;
  strong: string;
  rapid: string;
  open: string;
  /** Blue: chosen, do now. Never for what is cut (that is `done` grey, 11.3 B). */
  accent: string;
  arc: string;
  /** Cut already. */
  done: string;
  hatch: string;
  /** Rim of words that lie on the sheet. */
  paper: string;
  head: string;
  highlight: string;
  laser: string;
}

function palette(el: Element): Palette {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    bg: v('--canvas'),
    table: v('--surface'),
    grid: v('--border'),
    strong: v('--border-strong'),
    rapid: v('--text-muted'),
    open: v('--text-2'),
    accent: v('--accent'),
    arc: v('--arc'),
    done: v('--done'),
    hatch: v('--hatch'),
    paper: v('--paper'),
    head: v('--text'),
    highlight: v('--warn'),
    laser: v('--laser'),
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

/**
 * Where a label of `size` goes beside the point `at`: above right of it, flipped to the other side
 * where the canvas ends, and never outside it.
 */
export function labelSpot(at: { x: number; y: number }, size: { w: number; h: number }, w: number, h: number, gap = 10): Rect {
  let x = at.x + gap;
  let y = at.y - gap - size.h;
  if (x + size.w > w - 2) x = at.x - gap - size.w;
  if (y < 2) y = at.y + gap;
  return { x: Math.max(2, Math.min(x, w - size.w - 2)), y: Math.max(2, Math.min(y, h - size.h - 2)), w: size.w, h: size.h };
}

/** A cut contour: thin and grey, never a band and never the blue of "chosen". */
const CUT_WIDTH = 1.5;

/** Locked areas: hatched, with a dashed edge (the sheet picture's look, 11.3). */
function lockedAreas(ctx: CanvasRenderingContext2D, areas: Box[], T: ReturnType<typeof fit>, edge: string, hatch: string) {
  ctx.save();
  for (const a of areas) {
    const x = T.x(a.minX);
    const y = T.y(a.maxY);
    const w = (a.maxX - a.minX) * T.s;
    const h = (a.maxY - a.minY) * T.s;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = hatch;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let d = -h; d < w; d += 9) {
      ctx.moveTo(x + d, y + h);
      ctx.lineTo(x + d + h, y);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = edge;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
}

/** The overview of a zoomed picture (11.4): the whole sheet and the frame of what is shown, top right. */
function overviewInset(ctx: CanvasRenderingContext2D, sheet: Box, shown: Box, w: number, c: Palette) {
  const k = 64 / Math.max(sheet.maxX - sheet.minX, sheet.maxY - sheet.minY, 1);
  const sw = (sheet.maxX - sheet.minX) * k;
  const sh = (sheet.maxY - sheet.minY) * k;
  const x = w - 12 - sw;
  const y = 12;
  ctx.save();
  ctx.fillStyle = c.bg;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(x - 3, y - 3, sw + 6, sh + 6);
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.table;
  ctx.strokeStyle = c.rapid;
  ctx.lineWidth = 1;
  ctx.fillRect(x, y, sw, sh);
  ctx.strokeRect(x, y, sw, sh);
  ctx.strokeStyle = c.accent;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + (shown.minX - sheet.minX) * k, y + (sheet.maxY - shown.maxY) * k, (shown.maxX - shown.minX) * k, (shown.maxY - shown.minY) * k);
  ctx.restore();
}

/** A small padlock with its top left at (x, y), 10 × 13 px. */
function padlock(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(x + 5, y + 5, 3.2, Math.PI, 0);
  ctx.lineTo(x + 8.2, y + 6);
  ctx.moveTo(x + 1.8, y + 5);
  ctx.lineTo(x + 1.8, y + 6);
  ctx.stroke();
  ctx.fillRect(x, y + 6, 10, 7);
}

/** A text label in a box of the canvas colour, framed in `color`. */
function tag(ctx: CanvasRenderingContext2D, r: Rect, text: string, color: string, bg: string, pad: number) {
  ctx.fillStyle = bg;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, r.x + pad, r.y + r.h / 2);
  ctx.textBaseline = 'alphabetic';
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
  // With the playhead's marker also the way to the job: the marker starts there.
  if (o.head) {
    for (const mv of p.moves) {
      if (mv.line) break;
      for (const [x, y] of [mv.from, mv.to]) {
        view.minX = Math.min(view.minX, x);
        view.minY = Math.min(view.minY, y);
        view.maxX = Math.max(view.maxX, x);
        view.maxY = Math.max(view.maxY, y);
      }
    }
  }
  if (o.ghost?.bounds) {
    view.minX = Math.min(view.minX, o.ghost.bounds.minX);
    view.minY = Math.min(view.minY, o.ghost.bounds.minY);
    view.maxX = Math.max(view.maxX, o.ghost.bounds.maxX);
    view.maxY = Math.max(view.maxY, o.ghost.bounds.maxY);
  }
  for (const a of o.locked ?? []) {
    view.minX = Math.min(view.minX, a.minX);
    view.minY = Math.min(view.minY, a.minY);
    view.maxX = Math.max(view.maxX, a.maxX);
    view.maxY = Math.max(view.maxY, a.maxY);
  }
  if (o.corner) {
    view.minX = Math.min(view.minX, 0);
    view.minY = Math.min(view.minY, 0);
    view.maxX = Math.max(view.maxX, 0);
    view.maxY = Math.max(view.maxY, 0);
  }
  const table = o.wco
    ? { minX: TRAVEL.x[0] - o.wco[0], minY: TRAVEL.y[0] - o.wco[1], maxX: TRAVEL.x[1] - o.wco[0], maxY: TRAVEL.y[1] - o.wco[1] }
    : null;
  const pad = Math.max(view.maxX - view.minX, view.maxY - view.minY) * 0.08 + 5;
  let area = { minX: view.minX - pad, minY: view.minY - pad, maxX: view.maxX + pad, maxY: view.maxY + pad };
  let overview: Box | null = null;
  if (o.sheet) {
    const sheet = { w: o.sheet.maxX - o.sheet.minX, h: o.sheet.maxY - o.sheet.minY };
    const used = [p.bounds, o.ghost?.bounds, ...(o.locked ?? [])].filter((b): b is Box => !!b);
    const v = viewBox({ sheet, used, zoom: o.zoom, whole: o.whole });
    area = { ...v.area };
    // The torch and the corner are always inside, whatever the rule says.
    for (const at of [o.torch, o.laser, o.corner ? ([0, 0] as const) : null]) {
      if (!at) continue;
      area = { minX: Math.min(area.minX, at[0] - 15), minY: Math.min(area.minY, at[1] - 15), maxX: Math.max(area.maxX, at[0] + 15), maxY: Math.max(area.maxY, at[1] + 15) };
    }
    const room = Math.max(area.maxX - area.minX, area.maxY - area.minY) * 0.03;
    area = { minX: area.minX - room, minY: area.minY - room, maxX: area.maxX + room, maxY: area.maxY + room };
    if (v.zoomed && h >= 160) overview = v.area;
    // A picture with room to spare shows more of the sheet behind and to the right, up to its
    // edges, instead of an empty band (Review-D1 Runde 2, 1): the corner stays at the bottom left,
    // and a break line is drawn only where the sheet still runs out.
    const s = Math.min((w - 24) / (area.maxX - area.minX), (h - 24) / (area.maxY - area.minY));
    const spareH = (h - 24) / s - (area.maxY - area.minY);
    const spareW = (w - 24) / s - (area.maxX - area.minX);
    const top = o.sheet.maxY + room;
    const right = o.sheet.maxX + room;
    if (spareH > 0 && area.maxY < top) area = { ...area, maxY: Math.min(top, area.maxY + spareH) };
    if (spareW > 0 && area.maxX < right) area = { ...area, maxX: Math.min(right, area.maxX + spareW) };
    if (overview && area.maxY >= o.sheet.maxY && area.maxX >= o.sheet.maxX) overview = null;
  }
  const T = fit(area, w, h, 12);

  if (table) {
    const r = { x: T.x(table.minX), y: T.y(table.maxY), w: (table.maxX - table.minX) * T.s, h: (table.maxY - table.minY) * T.s };
    // Outside the travel stays plain dark: hatching means "locked" (11.2).
    ctx.fillStyle = c.table;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // Not in the small picture of the job tab.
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
  // The sheet of a sheet job: its edge as a line, so it reads apart from the table around it.
  const sheetRect = o.sheet
    ? { x: T.x(o.sheet.minX), y: T.y(o.sheet.maxY), w: (o.sheet.maxX - o.sheet.minX) * T.s, h: (o.sheet.maxY - o.sheet.minY) * T.s }
    : null;
  if (sheetRect) {
    ctx.strokeStyle = c.strong;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(sheetRect.x, sheetRect.y, sheetRect.w, sheetRect.h);
  }
  // Table or sheet running out of the picture end in a break line there, as in a technical
  // drawing: "goes on, cut off here", neither an edge nor something to scroll (Nutzer 21.12.).
  const tableRect = table ? { x: T.x(table.minX), y: T.y(table.maxY), w: (table.maxX - table.minX) * T.s, h: (table.maxY - table.minY) * T.s } : null;
  const outer = [tableRect, sheetRect].filter((r): r is Rect => !!r);
  if (outer.length) {
    const x = Math.min(...outer.map((r) => r.x));
    const y = Math.min(...outer.map((r) => r.y));
    const span = { x, y, w: Math.max(...outer.map((r) => r.x + r.w)) - x, h: Math.max(...outer.map((r) => r.y + r.h)) - y };
    for (const b of sheetBreaks({ x: 0, y: 0, w, h }, span, 1)) {
      ctx.fillStyle = c.bg;
      ctx.beginPath();
      b.cover.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = c.rapid;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      b.line.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
      // How much is beyond it, only where the picture has room for words (not the small one).
      if (h >= 160) {
        ctx.font = `13px ${getComputedStyle(canvas).fontFamily}`;
        ctx.fillStyle = c.rapid;
        ctx.save();
        ctx.textAlign = b.label.anchor === 'end' ? 'right' : 'left';
        if (b.label.hang) ctx.textBaseline = 'top';
        ctx.translate(b.label.x, b.label.y);
        // Left and right: up along the edge, so the words stay out of the parts.
        if (b.label.turned) ctx.rotate(-Math.PI / 2);
        const words = m().cut.board.beyond(b.side, num(Math.round(b.hidden / T.s / 10) * 10), b.label.turned);
        // A halo in the sheet's colour, so the words stay readable where they lie on a part.
        ctx.strokeStyle = c.paper;
        ctx.lineWidth = 4;
        ctx.lineJoin = 'round';
        ctx.strokeText(words, 0, 0);
        ctx.fillText(words, 0, 0);
        ctx.restore();
      }
    }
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
    // Cut already in an earlier run: a thin grey outline as in the sheet picture (11.3), fainter
    // than what this run has cut, so the legend can tell them apart.
    ctx.strokeStyle = c.rapid;
    ctx.lineWidth = CUT_WIDTH;
    ctx.globalAlpha = 0.6;
    for (const mv of o.ghost.moves) if (mv.kind === 'cut') path(mv);
    ctx.globalAlpha = 1;
  }
  if (o.locked?.length) lockedAreas(ctx, o.locked, T, c.rapid, c.hatch);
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
      // Contours before the current one are cut, also when no run of this program says so (after a restart).
      const cut = (mv.t1 <= o.t || mv.contour < o.current) && !cur;
      ctx.strokeStyle = cur ? c.arc : cut ? c.done : c.open;
      ctx.lineWidth = cur ? 3.5 : cut ? CUT_WIDTH : 2;
      path(mv);
      continue;
    }
    const lit = o.highlight != null && mv.contour === o.highlight;
    ctx.lineWidth = lit ? 3.5 : 2;
    ctx.strokeStyle = lit ? c.highlight : c.open;
    path(mv);
    if (mv.t0 < o.t) {
      ctx.strokeStyle = lit ? c.highlight : mv.t1 <= o.t ? c.done : c.arc;
      ctx.lineWidth = lit ? 3.5 : mv.t1 <= o.t ? CUT_WIDTH : 2.5;
      path(mv, o.t);
    }
  }

  // Pierce points.
  for (const ct of p.contours) {
    const run = o.current != null;
    // On the machine only the current contour's pierce is lit; those before it are done. In the
    // simulation the same by the playhead; a picture of the whole job (t infinite) lights them all.
    const done = run ? ct.index < o.current! : Number.isFinite(o.t) && ct.t1 <= o.t;
    const now = run ? ct.index === o.current : !Number.isFinite(o.t) || (ct.t0 <= o.t && o.t < ct.t1);
    ctx.fillStyle = now ? c.arc : done ? c.done : c.open;
    ctx.globalAlpha = done ? 0.6 : 1;
    ctx.beginPath();
    ctx.arc(T.x(ct.pierce[0]), T.y(ct.pierce[1]), 3.5, 0, Math.PI * 2);
    ctx.fill();
    // A pierce without a probe before it: an amber ring (Design-Konzept M4), not on the machine.
    if (!ct.probed && !run) {
      ctx.strokeStyle = c.highlight;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(T.x(ct.pierce[0]), T.y(ct.pierce[1]), 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  const font = getComputedStyle(canvas).fontFamily;
  const mark = o.mark ? p.contours.find((ct) => ct.index === o.current) : undefined;
  if (mark && o.mark) {
    ctx.font = `600 13px ${font}`;
    const pt = { x: T.x(mark.pierce[0]), y: T.y(mark.pierce[1]) };
    tag(ctx, labelSpot(pt, { w: ctx.measureText(o.mark).width + 16, h: 22 }, w, h), o.mark, c.arc, c.table, 8);
  }
  if (o.drills?.at.length) {
    const r = Math.max((DRILL_MM / 2) * T.s, 5);
    ctx.font = `700 12px ${font}`;
    ctx.lineWidth = 1.5;
    o.drills.at.forEach(([x, y], i) => {
      const done = o.drills!.punched.includes(i);
      const px = T.x(x);
      const py = T.y(y);
      ctx.strokeStyle = done ? c.rapid : c.open;
      ctx.setLineDash([2.5, 2]);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (o.drills!.next === i) {
        ctx.strokeStyle = c.accent;
        ctx.beginPath();
        ctx.arc(px, py, r + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      // The name centred above the point: beside it, it runs into the part's edge.
      // A rim in the sheet's colour keeps the name readable where it crosses a contour.
      const label = `B${i + 1}${done ? ' ✓' : ''}`;
      const ly = py - r - (o.drills!.next === i ? 9 : 4);
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = c.paper;
      ctx.strokeText(label, px, ly);
      ctx.lineWidth = 1.5;
      ctx.fillStyle = done ? c.rapid : c.open;
      ctx.fillText(label, px, ly);
      ctx.textAlign = 'left';
    });
  }
  // Torch and laser under the corner: standing on it, the blue corner stays whole on top.
  const at = o.torch ?? (o.head ? headAt(p, o.t) : null);
  const faint = (on: boolean, draw: () => void) => {
    ctx.globalAlpha = on ? 1 : 0.45;
    draw();
    ctx.globalAlpha = 1;
  };
  const laserLeads = !!o.laser && o.lead === 'laser';
  // The faint one first, the leading one on top.
  const marks = [
    () => at && faint(!laserLeads, () => torchMark(ctx, T.x(at[0]), T.y(at[1]), c)),
    () => o.laser && faint(laserLeads, () => laserMark(ctx, T.x(o.laser![0]), T.y(o.laser![1]), c)),
  ];
  for (const draw of laserLeads ? marks : marks.reverse()) draw();

  if (o.zeroLocked) {
    // The corner the rest needs: the zero cross and a lock in amber, the words where there is room.
    const z = { x: T.x(0), y: T.y(0) };
    ctx.strokeStyle = c.highlight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(z.x - 8, z.y);
    ctx.lineTo(z.x + 8, z.y);
    ctx.moveTo(z.x, z.y - 8);
    ctx.lineTo(z.x, z.y + 8);
    ctx.stroke();
    const text = h >= 160 && o.lockText ? o.lockText : '';
    ctx.font = `600 12px ${font}`;
    const r = labelSpot({ x: z.x, y: z.y + 34 }, { w: 28 + (text ? ctx.measureText(text).width + 4 : 0), h: 22 }, w, h, 6);
    tag(ctx, r, '', c.highlight, c.bg, 0);
    padlock(ctx, r.x + 9, r.y + 4.5, c.highlight);
    if (text) {
      ctx.fillStyle = c.highlight;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, r.x + 26, r.y + r.h / 2);
      ctx.textBaseline = 'alphabetic';
    }
  }

  if (o.corner && !o.zeroLocked) {
    // The corner as in the sheet picture of Einrichten: two legs along the sheet edges and a dot.
    const z = { x: T.x(0), y: T.y(0) };
    ctx.strokeStyle = c.accent;
    ctx.fillStyle = c.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(z.x, z.y - 22);
    ctx.lineTo(z.x, z.y);
    ctx.lineTo(z.x + 22, z.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(z.x, z.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  if (overview && o.sheet) overviewInset(ctx, o.sheet, overview, w, c);

}

/**
 * The torch: a filled orange dot on a dark rim (orange = torch, 11.2). A white ring read as a hole,
 * a ring with ticks as a lamp; the cross belongs to the laser alone.
 */
function torchMark(ctx: CanvasRenderingContext2D, x: number, y: number, c: Palette) {
  ctx.fillStyle = c.bg;
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = c.arc;
  ctx.beginPath();
  ctx.arc(x, y, 7.5, 0, Math.PI * 2);
  ctx.fill();
}

/** The laser crosshair as in Antasten (11.2): a ring with a cross, in the laser colour, on a dark halo. */
function laserMark(ctx: CanvasRenderingContext2D, x: number, y: number, c: Palette) {
  const shape = () => {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.moveTo(x - 15, y);
    ctx.lineTo(x + 15, y);
    ctx.moveTo(x, y - 15);
    ctx.lineTo(x, y + 15);
  };
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.bg;
  ctx.lineWidth = 6;
  shape();
  ctx.stroke();
  ctx.strokeStyle = c.laser;
  ctx.lineWidth = 2.5;
  shape();
  ctx.stroke();
  ctx.lineCap = 'butt';
}

/** Torch position at time `t`; during a pause between moves (dwell, probe offset) it stays where the last move ended. */
export function headAt(p: Program, t: number): Vec3 {
  let lo = 0;
  let hi = p.moves.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (p.moves[mid]!.t0 <= t) {
      last = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const mv = p.moves[last];
  if (mv) return positionAt(mv, t);
  return p.moves[0]?.from ?? [0, 0, 0];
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
