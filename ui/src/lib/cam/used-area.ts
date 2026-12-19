/**
 * The rest sheet (Design-Konzept section 4, S1): after "Weitere Teile aus diesem Blech" every part
 * that was cut is locked as its rectangle plus a safety distance, not as one rectangle around the
 * whole job. New parts keep out of them; a tap on one frees it again.
 */
import type { Box } from './layout';

/** A locked area of the sheet (sheet mm, the safety distance included). */
export interface UsedArea extends Box {
  /** When the cut that made it ended (ms), for "geschnitten 12:48". */
  at: number;
  /** Outlines of the parts cut there (SVG path, sheet mm), drawn faintly; absent when not known. */
  d?: string;
  /** A test hole for the laser offset (11.9), not a cut job: its label says "Probeloch". */
  probe?: true;
}

const E = 1e-6;

const within = (a: Box, b: Box) => a.minX >= b.minX - E && a.minY >= b.minY - E && a.maxX <= b.maxX + E && a.maxY <= b.maxY + E;

/**
 * The areas a job cut, from the boxes of its contours (lead-ins included): a contour inside
 * another one's box (a hole, a small part in a ring) belongs to it. Each area grows by `gap` on
 * every side, so a new part's lead-in stays clear of the old cut.
 */
export function cutAreas(contours: Box[], gap: number): Box[] {
  const outer = contours.filter((c, i) => !contours.some((o, j) => j !== i && within(c, o) && (!within(o, c) || j < i)));
  return outer.map((b) => ({ minX: b.minX - gap, minY: b.minY - gap, maxX: b.maxX + gap, maxY: b.maxY + gap }));
}

/** The box overlaps the area (more than a touch: parts may lie right at its edge). */
export function onArea(b: Box, a: Box): boolean {
  return b.minX < a.maxX - E && a.minX < b.maxX - E && b.minY < a.maxY - E && a.minY < b.maxY - E;
}

/**
 * A contour of a job (its box, lead-in included) cuts into a locked area: into the old cut, which
 * is the area without its safety distance `gap` grown by `reach` (half the kerf and the pierce
 * crater: the box holds the torch's centre line, the metal goes that much further). A new lead-in
 * may reach into the rest of the distance, as the nesting leaves it there.
 */
export function cutsIntoUsed(contours: Box[], used: Box[], gap: number, reach: number): boolean {
  const s = Math.max(0, gap - reach);
  const cuts = used
    .map((a) => ({ minX: a.minX + s, minY: a.minY + s, maxX: a.maxX - s, maxY: a.maxY - s }))
    .filter((a) => a.maxX > a.minX && a.maxY > a.minY);
  return contours.some((c) => cuts.some((a) => onArea(c, a)));
}

/** The middle of the box lies in the area: the part was cut there. */
export function centreIn(b: Box, a: Box): boolean {
  const x = (b.minX + b.maxX) / 2;
  const y = (b.minY + b.maxY) / 2;
  return x > a.minX && x < a.maxX && y > a.minY && y < a.maxY;
}

/** Stored areas may come from an older version or be damaged: only complete ones count. */
export function readUsed(raw: unknown): UsedArea[] {
  if (!Array.isArray(raw)) return [];
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return raw.flatMap((a: unknown) => {
    if (!a || typeof a !== 'object') return [];
    const { minX, minY, maxX, maxY, at, d, probe } = a as Record<string, unknown>;
    if (![minX, minY, maxX, maxY, at].every(finite) || (maxX as number) <= (minX as number) || (maxY as number) <= (minY as number)) return [];
    const area: UsedArea = { minX: minX as number, minY: minY as number, maxX: maxX as number, maxY: maxY as number, at: at as number };
    return [{ ...area, ...(typeof d === 'string' && d ? { d } : {}), ...(probe === true ? { probe } : {}) }];
  });
}

/** A label of a cut: its text and where it starts (sheet mm, Y up: `y` is the text's foot). */
export interface UsedLabel {
  at: number;
  text: string;
  x: number;
  y: number;
}

/**
 * Where "geschnitten 12:48 · gesperrt" stands, once per cut, clear of the parts and order numbers
 * (`taken`, the new parts' too): above the upper left of its areas, else inside one of its areas at
 * the top, the widest first, else the short text so, else below the sheet's lower edge, from
 * `belowX` on (nothing lies there). `font` is the text height in mm; widths are estimated.
 */
export function usedLabels(
  used: UsedArea[],
  font: number,
  taken: Box[],
  long: (at: number) => string,
  short: (at: number) => string,
  belowX = 0,
): UsedLabel[] {
  const width = (text: string) => text.length * font * 0.56;
  const free = (b: Box) => !taken.some((t) => onArea(b, t));
  const byCut = new Map<number, UsedArea[]>();
  for (const a of used) byCut.set(a.at, [...(byCut.get(a.at) ?? []), a]);
  return [...byCut].map(([at, areas]) => {
    const x = Math.min(...areas.map((a) => a.minX));
    const top = Math.max(...areas.map((a) => a.maxY));
    const byWidth = areas.toSorted((a, b) => b.maxX - b.minX - (a.maxX - a.minX));
    const above = (text: string): UsedLabel | null => {
      const b = { minX: x, minY: top, maxX: x + width(text), maxY: top + font * 1.3 };
      return free(b) ? { at, text, x, y: top + font * 0.35 } : null;
    };
    const inside = (text: string): UsedLabel | null => {
      for (const a of byWidth) {
        if (a.maxX - a.minX < width(text) + font * 0.8 || a.maxY - a.minY < font * 1.6) continue;
        const lx = a.minX + font * 0.4;
        const b = { minX: lx, minY: a.maxY - font * 1.4, maxX: lx + width(text), maxY: a.maxY - font * 0.1 };
        if (free(b)) return { at, text, x: lx, y: a.maxY - font * 1.15 };
      }
      return null;
    };
    return (
      above(long(at)) ??
      inside(long(at)) ??
      inside(short(at)) ??
      above(short(at)) ?? { at, text: long(at), x: Math.max(x, belowX), y: -font * 1.3 }
    );
  });
}
