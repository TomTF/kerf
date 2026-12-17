/**
 * Checks a text against the cut before it goes on the sheet: letters closer together than the
 * kerf (the cut of one eats into the next), and inner forms (the middle of an e, a, o) too small
 * for the torch. Works on the letters as kerf-cam lays them out (`cam.text`, mode "letters").
 */
import { contourBox, type Box } from './layout';
import type { Contour, ImportedPart } from './types';

type Pt = [number, number];

/** Points along a contour, moved by (dx, dy); arcs sampled every 10° at most. */
export function polygon(c: Contour, dx = 0, dy = 0): Pt[] {
  const out: Pt[] = [];
  c.verts.forEach((a, i) => {
    out.push([a.x + dx, a.y + dy]);
    if (a.b === 0) return;
    const b = c.verts[(i + 1) % c.verts.length]!;
    const sweep = 4 * Math.atan(a.b);
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    if (chord === 0) return;
    const r = chord / (2 * Math.abs(Math.sin(sweep / 2)));
    // Centre left of a→b for a counter-clockwise arc under half a turn, else right.
    const h = chord / 2 / Math.tan(sweep / 2);
    const cx = (a.x + b.x) / 2 - ((b.y - a.y) / chord) * h;
    const cy = (a.y + b.y) / 2 + ((b.x - a.x) / chord) * h;
    const a0 = Math.atan2(a.y - cy, a.x - cx);
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 18)));
    for (let k = 1; k < n; k++) {
      const t = a0 + (sweep * k) / n;
      out.push([cx + r * Math.cos(t) + dx, cy + r * Math.sin(t) + dy]);
    }
  });
  return out;
}

/** Distance from p to the segment a–b. */
function pointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Distance between the segments a–b and c–d (0 where they cross). */
export function segmentGap(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}

interface Outline {
  pts: Pt[];
  box: Box;
}

function outlineOf(p: ImportedPart): Outline {
  const pts = polygon(p.shape.outer, p.x, p.y);
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of pts) {
    box.minX = Math.min(box.minX, x);
    box.minY = Math.min(box.minY, y);
    box.maxX = Math.max(box.maxX, x);
    box.maxY = Math.max(box.maxY, y);
  }
  return { pts, box };
}

const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(0, b.minX - a.maxX, a.minX - b.maxX), Math.max(0, b.minY - a.maxY, a.minY - b.maxY));

/** Smallest distance between two outlines, or `limit` when it is not below it. */
function outlineGap(a: Outline, b: Outline, limit: number): number {
  let best = limit;
  // Only the sides of one that come near the other's box can be the closest.
  const near = (o: Outline, box: Box) => {
    const segs: [Pt, Pt][] = [];
    o.pts.forEach((p, i) => {
      const q = o.pts[(i + 1) % o.pts.length]!;
      const s = { minX: Math.min(p[0], q[0]), minY: Math.min(p[1], q[1]), maxX: Math.max(p[0], q[0]), maxY: Math.max(p[1], q[1]) };
      if (boxGap(s, box) < limit) segs.push([p, q]);
    });
    return segs;
  };
  const sa = near(a, b.box);
  const sb = near(b, a.box);
  for (const [p, q] of sa) {
    for (const [r, t] of sb) {
      best = Math.min(best, segmentGap(p, q, r, t));
      if (best === 0) return 0;
    }
  }
  return best;
}

export interface Gaps {
  /** Smallest gap between letters side by side (mm): wider spacing helps. */
  side: number;
  /** Smallest gap between other pieces: the dot over an i, a line above the next one. */
  other: number;
}

/** Smallest gaps between the outlines of the parts, each Infinity when it is not below `limit`. */
export function letterGaps(parts: ImportedPart[], limit: number): Gaps {
  const out = parts.map(outlineOf);
  const gaps = { side: Infinity, other: Infinity };
  out.forEach((a, i) => {
    for (const b of out.slice(i + 1)) {
      if (boxGap(a.box, b.box) >= limit) continue;
      const g = outlineGap(a, b, limit);
      if (g >= limit) continue;
      const side = a.box.maxY > b.box.minY && b.box.maxY > a.box.minY;
      if (side) gaps.side = Math.min(gaps.side, g);
      else gaps.other = Math.min(gaps.other, g);
    }
  });
  return gaps;
}

/**
 * Smallest width of a hole as kerf-cam measures it (`hole_size` in crates/kerf-cam/src/cam.rs):
 * the smaller side of its box, which is the diameter of a round one.
 */
export function holeSize(c: Contour): number {
  const b = contourBox(c);
  return Math.min(b.maxX - b.minX, b.maxY - b.minY);
}

/**
 * How kerf-cam cuts a hole of this size (`plan` in cam.rs): not at all when it is not wider than
 * the kerf, unclean below the sheet thickness.
 */
export function holeFault(size: number, kerf: number, thickness: number): 'lost' | 'rough' | null {
  if (size <= kerf) return 'lost';
  if (size < thickness) return 'rough';
  return null;
}

/** Characters whose inner forms are too small, in the order of the text; `holesOf` gives one character's inner forms. */
export function smallCounters(text: string, holesOf: (ch: string) => Contour[], kerf: number, thickness: number): { lost: string[]; rough: string[] } {
  const out = { lost: [] as string[], rough: [] as string[] };
  for (const ch of new Set(text.replace(/\s/g, ''))) {
    const faults = holesOf(ch).map((h) => holeFault(holeSize(h), kerf, thickness));
    if (faults.includes('lost')) out.lost.push(ch);
    else if (faults.includes('rough')) out.rough.push(ch);
  }
  return out;
}

/**
 * The smallest spacing from `spacing` up (0.1 mm steps) at which letters side by side are at
 * least `kerf` apart, or null when a few tries do not get there. `layout` lays the text out at a
 * spacing. A wider spacing moves neighbours apart by as much, their gap grows by at most that.
 */
export function spacingFor(layout: (spacing: number) => ImportedPart[], spacing: number, kerf: number): number | null {
  let s = spacing;
  for (let k = 0; k < 8; k++) {
    const g = letterGaps(layout(s), kerf).side;
    if (g >= kerf) return s;
    s = Math.max(s + 0.1, Math.ceil((s + kerf - g) * 10 - 1e-9) / 10);
  }
  return null;
}

/** A list of characters for a hint: „e“, „a“ and at most six. */
export function quoted(chars: string[]): string {
  const q = chars.slice(0, 6).map((c) => `„${c}“`);
  return q.join(', ') + (chars.length > 6 ? ' …' : '');
}

const mm = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

/**
 * Narrowest bridge of a sign that holds (mm): the cuts on both sides of it bring their heat and
 * their spread, so a bridge not clearly wider than the kerf burns through and the inner form
 * falls out. Two kerfs, rounded up to 0.1 mm.
 */
export function minBridge(kerf: number): number {
  return Math.ceil(2 * kerf * 10 - 1e-9) / 10;
}

export interface TextCheck {
  /** Hints in plain words, for the panel. */
  hints: string[];
  /** Letters side by side are too close (the first hint says so): a wider spacing helps. */
  widen: boolean;
}

/**
 * What the text panel tells about a text. `layout` lays it out as single letters at a spacing
 * (a sign is checked by its letters too: the webs between them are as narrow), `holesOf` gives
 * the inner forms of one character.
 */
export function checkText(t: {
  text: string;
  spacing: number;
  kerf: number;
  thickness: number;
  /** A sign's bridge width; absent for single letters. */
  bridge?: number;
  layout: (spacing: number) => ImportedPart[];
  holesOf: (ch: string) => Contour[];
}): TextCheck {
  const hints: string[] = [];
  const gaps = letterGaps(t.layout(t.spacing), t.kerf);
  const widen = gaps.side < t.kerf;
  if (widen) hints.push(`Buchstaben liegen zu eng für den Schnittspalt (${mm(t.kerf)} mm). Abstand erhöhen oder größer schreiben.`);
  else if (gaps.other < t.kerf) hints.push(`Teile der Buchstaben liegen zu eng für den Schnittspalt (${mm(t.kerf)} mm), etwa der Punkt auf dem i. Größer schreiben.`);
  if (t.bridge !== undefined && t.bridge < minBridge(t.kerf)) hints.push(`Stege zu schmal für den Schnittspalt, mindestens ${mm(minBridge(t.kerf))} mm.`);
  const small = smallCounters(t.text, t.holesOf, t.kerf, t.thickness);
  if (small.lost.length) hints.push(`Innenformen von ${quoted(small.lost)} kleiner als der Schnittspalt, werden nicht ausgeschnitten.`);
  if (small.rough.length) hints.push(`Innenformen von ${quoted(small.rough)} zu klein, werden nicht sauber.`);
  return { hints, widen };
}
