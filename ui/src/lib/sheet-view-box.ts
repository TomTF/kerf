/**
 * Which part of the sheet a sheet picture shows (Design-Konzept 11.4). The same rule for the three
 * sizes: fitted to the whole sheet, unless parts and locked areas use less than a third of its
 * height; then only the used area plus 50 mm, with the corner. Never turned. The laser cross, the
 * torch and the probe hole always lie inside the view.
 */
import type { Box } from './job/program';

export type Pt = [number, number];

/** Large: Schneiden and the run picture; medium: job tab, Fertig; small: step "Blech", start dialog. */
export type PictureSize = 'large' | 'medium' | 'small';

/** Room kept around the used area when only that is shown (mm). */
export const EXTRA_MM = 50;
/** Parts and locked areas below this share of the sheet's height: zoom to them. */
export const ZOOM_SHARE = 1 / 3;
/** The least height of a small picture (px), so a locked block is at least 24 px high. */
export const SMALL_MIN_PX = 120;
export const LOCKED_MIN_PX = 24;
/** A point to keep in view gets this much room around it (mm). */
const KEEP_MM = 15;

export interface ViewFacts {
  sheet: { w: number; h: number };
  /** Parts and locked areas (sheet mm). */
  used: readonly Box[];
  /** Laser cross, torch, probe hole spot (sheet mm): always inside the view. */
  keep?: readonly Pt[];
  /** The user asked for the whole sheet ("Alles"; large only). */
  whole?: boolean;
  /** Hand zoom of the large picture: 1 as the rule says, above 1 closer, below 1 further away. */
  zoom?: number;
}

export interface ViewBox {
  area: Box;
  /** Less than the whole sheet is shown: large and medium add an overview inset then. */
  zoomed: boolean;
}

const whole = (s: { w: number; h: number }): Box => ({ minX: 0, minY: 0, maxX: s.w, maxY: s.h });

const widen = (b: Box, p: Pt, room: number): Box => ({
  minX: Math.min(b.minX, p[0] - room),
  minY: Math.min(b.minY, p[1] - room),
  maxX: Math.max(b.maxX, p[0] + room),
  maxY: Math.max(b.maxY, p[1] + room),
});

const clamp = (b: Box, s: { w: number; h: number }): Box => ({
  minX: Math.max(0, b.minX),
  minY: Math.max(0, b.minY),
  maxX: Math.min(s.w, b.maxX),
  maxY: Math.min(s.h, b.maxY),
});

/** The area to draw: the rule above, then the hand zoom, then the points to keep. */
export function viewBox(f: ViewFacts): ViewBox {
  const all = whole(f.sheet);
  const keep = f.keep ?? [];
  if (f.whole || (!f.used.length && !keep.length)) return { area: all, zoomed: false };
  // The corner is always part of it (rule 5: the front left corner is the zero).
  let used: Box = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  for (const b of f.used) used = { minX: 0, minY: 0, maxX: Math.max(used.maxX, b.maxX), maxY: Math.max(used.maxY, b.maxY) };
  let area = all;
  if (f.used.length && used.maxY < f.sheet.h * ZOOM_SHARE) {
    area = clamp({ minX: 0, minY: 0, maxX: used.maxX + EXTRA_MM, maxY: used.maxY + EXTRA_MM }, f.sheet);
  }
  if (f.zoom && f.zoom !== 1) area = scaled(area, f.zoom, f.sheet);
  for (const p of keep) area = widen(area, p, KEEP_MM);
  area = clamp(area, f.sheet);
  const zoomed = area.maxX - area.minX < f.sheet.w - 1e-9 || area.maxY - area.minY < f.sheet.h - 1e-9;
  return { area, zoomed };
}

/** `area` closer (`zoom` > 1) or further away, about its centre, kept on the sheet. */
function scaled(area: Box, zoom: number, s: { w: number; h: number }): Box {
  const w = Math.min((area.maxX - area.minX) / zoom, s.w);
  const h = Math.min((area.maxY - area.minY) / zoom, s.h);
  const cx = Math.min(Math.max((area.minX + area.maxX) / 2, w / 2), s.w - w / 2);
  const cy = Math.min(Math.max((area.minY + area.maxY) / 2, h / 2), s.h - h / 2);
  return { minX: cx - w / 2, minY: cy - h / 2, maxX: cx + w / 2, maxY: cy + h / 2 };
}

/**
 * The height of a small picture (px): at least 120, more where the area is so tall that a locked
 * block of `lockedMm` height (the smallest one) would get under 24 px; never above `max`.
 */
export function smallHeight(area: Box, lockedMm: number | null, max = 220): number {
  const areaH = Math.max(area.maxY - area.minY, 1);
  const need = lockedMm ? Math.ceil((LOCKED_MIN_PX * areaH) / lockedMm) : 0;
  return Math.min(Math.max(SMALL_MIN_PX, need), max);
}

/** Numbers beside parts only where two of them are at least 18 px apart (large picture). */
export const NUMBER_GAP_PX = 18;

/** Whether the order numbers fit: the nearest two points (screen px) keep `NUMBER_GAP_PX`. */
export function numbersFit(points: readonly Pt[], pxPerMm: number): boolean {
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i]!;
      const b = points[j]!;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) * pxPerMm < NUMBER_GAP_PX) return false;
    }
  }
  return true;
}

/** The small picture's view and height for a job outline and the locked areas (rotation 0). */
export function smallView(sheet: { w: number; h: number }, job: Box | null, locked: readonly Box[]): { view: Box | null; height: number } {
  const v = viewBox({ sheet, used: [...(job ? [job] : []), ...locked] });
  const lowest = locked.length ? Math.min(...locked.map((b) => b.maxY - b.minY)) : null;
  return { view: v.zoomed ? v.area : null, height: smallHeight(v.area, lowest) };
}

/** A rectangle in Y-down coordinates (screen, SVG view box or canvas pixels). */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One break line: the zigzag and the area beyond it that hides the rest of the sheet. */
export interface SheetBreak {
  side: 'top' | 'bottom' | 'left' | 'right';
  line: Pt[];
  cover: Pt[];
  /** How much of the sheet is hidden beyond the line, in the units of `sheet`. */
  hidden: number;
  /**
   * Where "noch 760 mm" goes: beside the kink, inside the picture. At the left and right edge
   * `turned`: it runs up along the edge (turned −90°), so it does not reach into the parts;
   * `x` is then its baseline, `hang` puts the letters on the side of the baseline away from the line.
   */
  label: { x: number; y: number; anchor: 'start' | 'end'; turned?: boolean; hang?: boolean };
}

/**
 * Inset of the break line from the picture edge, height and width of its kink, and how far it runs
 * past the sheet's own edges (screen px; Review-D1 Runde 2, 2).
 */
const BREAK = { inset: 14, amp: 9, width: 12, over: 8 };

/**
 * Break lines where the sheet runs past the picture (Nutzer 21.12.): the technical drawing's sign
 * for "goes on, cut off here". `px` is one screen pixel in the coordinates of `view` and `sheet`.
 */
export function sheetBreaks(view: Area, sheet: Area, px: number): SheetBreak[] {
  const out: SheetBreak[] = [];
  const inset = BREAK.inset * px;
  const amp = BREAK.amp * px;
  const kw = BREAK.width * px;
  const over = BREAK.over * px;
  const vx1 = view.x + view.w;
  const vy1 = view.y + view.h;
  const sx1 = sheet.x + sheet.w;
  const sy1 = sheet.y + sheet.h;
  /**
   * The drawing's long break line from `a` to `b` along one axis at `at` on the other: straight,
   * with one Z-kink in the middle. `flip` swaps x and y.
   */
  const zig = (a: number, b: number, at: number, flip: boolean): Pt[] => {
    const mid = (a + b) / 2;
    const uv: Pt[] = [
      [a, at],
      [mid - kw, at],
      [mid - kw / 3, at - amp],
      [mid + kw / 3, at + amp],
      [mid + kw, at],
      [b, at],
    ];
    return flip ? uv.map(([u, v]) => [v, u]) : uv;
  };
  const cut = {
    top: sheet.y < view.y && sy1 > view.y + 2 * inset,
    bottom: sy1 > vy1 && sheet.y < vy1 - 2 * inset,
    left: sheet.x < view.x && sx1 > view.x + 2 * inset,
    right: sx1 > vx1 && sheet.x < vx1 - 2 * inset,
  };
  // Two break lines meet at their corner: neither runs past the other (Nutzer 21.12.).
  const xa = cut.left ? view.x + inset : Math.max(view.x, sheet.x - over);
  const xb = cut.right ? vx1 - inset : Math.min(vx1, sx1 + over);
  const ya = cut.top ? view.y + inset : Math.max(view.y, sheet.y - over);
  const yb = cut.bottom ? vy1 - inset : Math.min(vy1, sy1 + over);
  // The covers reach the picture's corners, so a corner between two breaks is hidden too.
  const xaE = cut.left ? view.x - px : xa;
  const xbE = cut.right ? vx1 + px : xb;
  const yaE = cut.top ? view.y - px : ya;
  const ybE = cut.bottom ? vy1 + px : yb;
  if (xb > xa && cut.top) {
    const line = zig(xa, xb, view.y + inset, false);
    const at = view.y + inset;
    const label = { x: (xa + xb) / 2 + kw + 6 * px, y: at + 18 * px, anchor: 'start' as const };
    out.push({ side: 'top', line, cover: [...line, [xbE, at], [xbE, view.y - px], [xaE, view.y - px], [xaE, at]], hidden: at - sheet.y, label });
  }
  if (xb > xa && cut.bottom) {
    const line = zig(xa, xb, vy1 - inset, false);
    const at = vy1 - inset;
    const label = { x: (xa + xb) / 2 + kw + 6 * px, y: at - 8 * px, anchor: 'start' as const };
    out.push({ side: 'bottom', line, cover: [...line, [xbE, at], [xbE, vy1 + px], [xaE, vy1 + px], [xaE, at]], hidden: sy1 - at, label });
  }
  if (yb > ya && cut.left) {
    const line = zig(ya, yb, view.x + inset, true);
    const at = view.x + inset;
    const label = { x: at + 6 * px, y: (ya + yb) / 2 - kw - 8 * px, anchor: 'start' as const, turned: true, hang: true };
    out.push({ side: 'left', line, cover: [...line, [at, ybE], [view.x - px, ybE], [view.x - px, yaE], [at, yaE]], hidden: at - sheet.x, label });
  }
  if (yb > ya && cut.right) {
    const line = zig(ya, yb, vx1 - inset, true);
    const at = vx1 - inset;
    const label = { x: at - 6 * px, y: (ya + yb) / 2 - kw - 8 * px, anchor: 'start' as const, turned: true };
    out.push({ side: 'right', line, cover: [...line, [at, ybE], [vx1 + px, ybE], [vx1 + px, yaE], [at, yaE]], hidden: sx1 - at, label });
  }
  return out;
}
