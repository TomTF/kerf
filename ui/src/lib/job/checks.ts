/**
 * Checks before a job runs. Errors block the start; hints only inform. The texts are made in the
 * current language; `job.checks` is derived, so they follow a switch.
 */
import { minus, num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { hasThc, probeSnap, TRAVEL } from '../machine-limits';
import { arcPoints, arcTolerance, type Box, type Contour, type Move, type Program, type Vec3 } from './program';


/**
 * Who can fix an error: `zero` at the machine (X/Y work zero, sheet rotation), `zeroZ` at the
 * machine with "Z antasten", `sheet` only a changed program (for a Kerf job: the sheet in
 * Schneiden; for a file: another file).
 */
export type Fix = 'zero' | 'zeroZ' | 'sheet';

/** Z0 this close (mm) to the top of the travel was never set on a sheet (FluidNC starts with 0). */
export const Z_TOP_ROOM = 1;

/** The Z work zero sits at the top of the travel: not on a sheet. */
export function zeroZAtTop(wcoZ: number): boolean {
  return wcoZ > TRAVEL.z[1] - Z_TOP_ROOM;
}

export interface Finding {
  level: 'error' | 'hint';
  text: string;
  line?: number;
  contour?: number;
  /** Set for errors. */
  fix?: Fix;
  /** Where in the run the finding is (s), when not at the start of its contour: e.g. a rapid after it. */
  at?: number;
  /** A line that cannot be turned with the sheet (fixed by measuring the corner straight again). */
  turn?: true;
  /** A pierce without a probe before it ("Antasten einfügen" fixes it). */
  unprobed?: true;
}

export interface CheckResult {
  findings: Finding[];
  /**
   * X and Y stay inside the travel: the outline run can go, also while the Z zero is not on the
   * sheet (it moves at a height clamped below the top).
   */
  xyTravelOk: boolean;
  /** One entry per check, for the checklist in the simulation view. */
  summary: { label: string; ok: boolean; level: 'error' | 'hint' }[];
}

/** A rest job: the whole one and how many of its contours were cut before. */
export interface CutBefore {
  program: Program;
  count: number;
}

export function checkProgram(p: Program, wco: Vec3 | null, before?: CutBefore): CheckResult {
  // The operator reads the contours as counted in the whole job.
  const nr = (index: number) => index + 1 + (before?.count ?? 0);
  const t = m().checks;
  const findings: Finding[] = [];

  for (const pr of p.problems) findings.push({ level: 'error', text: pr.text, line: pr.line, fix: 'sheet' });
  if (!p.moves.length) findings.push({ level: 'error', text: t.noMoves, fix: 'sheet' });

  // 1. Inside the machine travel.
  const travel = checkTravel(p, wco);
  findings.push(...travel);

  // 2. Every pierce probed first, THC off before torch off, torch off at the end.
  for (const c of p.contours) {
    if (!c.probed) findings.push({ level: 'error', text: t.notProbed(nr(c.index)), line: c.firstLine, contour: c.index, fix: 'sheet', unprobed: true });
  }
  for (const c of p.thcOnAtTorchOff) findings.push({ level: 'error', text: t.thcOnAtTorchOff(nr(c)), contour: c, fix: 'sheet' });
  if (p.torchOnAtEnd) findings.push({ level: 'error', text: t.torchOnAtEnd, fix: 'sheet' });
  for (const a of p.arcsAfterProbe) {
    // The start is off by up to half a step on X and Y. Within the arc tolerance it cannot fail;
    // beyond it, it fails or not depending on where the probe stopped.
    if (probeSnap() <= arcTolerance(a.radius)) continue;
    findings.push({
      level: 'error',
      text: t.arcAfterProbe,
      line: a.line,
      fix: 'sheet',
    });
  }

  // A file made for another machine: nothing follows the sheet here, whatever it switches.
  if (!hasThc() && p.moves.some((mv) => mv.thc)) findings.push({ level: 'hint', text: t.noThc });

  // 3. Inner contours before the outer contour around them.
  const order = checkOrder(p, nr);
  findings.push(...order);

  // 4. Rapids across parts that are already cut (they can tip up and catch the torch).
  const rapids = checkRapidsOverParts(p, nr, before);
  findings.push(...rapids);

  const procFindings = findings.filter((f) => !travel.includes(f) && !order.includes(f) && !rapids.includes(f));
  return {
    findings,
    xyTravelOk: travel.every((f) => f.fix === 'zeroZ'),
    summary: [
      {
        label: !wco ? t.summary.fits : zeroZAtTop(wco[2]) ? t.summary.travelXY : t.summary.travel,
        ok: travel.length === 0,
        level: 'error',
      },
      { label: t.summary.process, ok: procFindings.every((f) => f.level !== 'error'), level: 'error' },
      { label: t.summary.order, ok: order.length === 0, level: 'hint' },
      { label: t.summary.rapids, ok: rapids.length === 0, level: 'hint' },
    ],
  };
}

function checkTravel(p: Program, wco: Vec3 | null): Finding[] {
  if (!p.bounds) return [];
  const b = p.bounds;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  // A job larger than the table needs another program; one that fits needs another zero.
  const fits = w <= TRAVEL.x[1] - TRAVEL.x[0] && h <= TRAVEL.y[1] - TRAVEL.y[0];
  const t = m().checks;
  if (!wco) return fits ? [] : [{ level: 'error', text: t.tooBig(fmt(w), fmt(h)), fix: 'sheet' }];
  const out: Finding[] = [];
  const axis = (name: string, lo: number, hi: number, [min, max]: readonly [number, number], fix: Fix) => {
    if (lo < min - 1e-6 || hi > max + 1e-6) {
      const then = fix === 'zero' ? t.thenZero : t.thenBigger;
      out.push({ level: 'error', text: `${t.outOfTravel(name, fmt(lo), fmt(hi), fmt(min), fmt(max))} ${then}`, fix });
    }
  };
  const xy = fits ? 'zero' : 'sheet';
  axis('X', b.minX + wco[0], b.maxX + wco[0], TRAVEL.x, xy);
  axis('Y', b.minY + wco[1], b.maxY + wco[1], TRAVEL.y, xy);
  const z = p.zRange && checkZ(p.zRange, wco[2]);
  if (z) out.push(z);
  return out;
}

/**
 * The job's Z range against the travel at this Z zero. The numbers are work coordinates, as in
 * the program: the job's heights against the room above and below Z0.
 */
function checkZ([lo, hi]: [number, number], wcoZ: number): Finding | null {
  const [min, max] = TRAVEL.z;
  const t = m().checks;
  const error = (text: string): Finding => ({ level: 'error', text: `${text} ${t.probeHere}`, fix: 'zeroZ' });
  // Z0 still at the top (power-on, homing): not set yet, not wrong. "Oberfläche antasten" sets it,
  // and Start waits for that step anyway (preflight zTop); the preview checks X/Y only then.
  if (zeroZAtTop(wcoZ)) return null;
  if (hi + wcoZ > max + 1e-6) return error(t.zTooHigh(fmt(hi), fmt(max - wcoZ)));
  if (lo + wcoZ < min - 1e-6) return error(t.zTooLow(fmt(lo), fmt(min - wcoZ)));
  return null;
}

function contains(outer: Box, inner: Box): boolean {
  return outer.minX < inner.minX && outer.minY < inner.minY && outer.maxX > inner.maxX && outer.maxY > inner.maxY;
}

function checkOrder(p: Program, nr: (index: number) => number): Finding[] {
  const out: Finding[] = [];
  for (const outer of p.contours) {
    const late = p.contours.find((inner) => inner.index > outer.index && contains(outer.bbox, inner.bbox));
    if (late) {
      out.push({
        level: 'hint',
        text: m().checks.innerLate(nr(late.index), nr(outer.index)),
        contour: late.index,
      });
    }
  }
  return out;
}

/** Lead-ins and -outs reach about this far beyond the part (mm), when the program has no THC marks. */
const LEAD_MARGIN = 5;

/**
 * The part's outline as a polygon: the moves with THC on (between M62 and M63, so without
 * lead-in and lead-out), arcs sampled. Null if the program has no THC marks for it.
 */
function outline(p: Program, c: Contour): [number, number][] | null {
  const pts: [number, number][] = [];
  for (const mv of p.moves) {
    if (mv.contour !== c.index || !mv.thc || mv.kind === 'rapid') continue;
    if (pts.length === 0) pts.push([mv.from[0], mv.from[1]]);
    const along = mv.arc ? arcPoints(mv.from, mv.to, mv.arc) : [mv.to];
    for (const q of along) pts.push([q[0], q[1]]);
  }
  return pts.length >= 3 ? pts : null;
}

function inPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Does the rapid pass over the part? Its first and last 2 mm do not count (start and end beside it). */
function rapidOverPart(p: Program, part: Contour, from: Vec3, to: Vec3): boolean {
  // Straight up or down, or hardly moved: over nothing new.
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (len < 4) return false;
  const poly = outline(p, part);
  if (!poly) return segmentCrossesBox(from, to, shrink(part.bbox, LEAD_MARGIN));
  const steps = Math.ceil(len);
  for (let k = 0; k <= steps; k++) {
    const f = (2 + ((len - 4) * k) / steps) / len;
    if (inPolygon(from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, poly)) return true;
  }
  return false;
}

function checkRapidsOverParts(p: Program, nr: (index: number) => number, before?: CutBefore): Finding[] {
  // Only outer contours are parts; holes inside them are not.
  const partsOf = (q: Program) => q.contours.filter((c) => !q.contours.some((o) => o !== c && contains(o.bbox, c.bbox)));
  const parts = partsOf(p);
  const out: Finding[] = [];
  // A job from Kerf says in its head whether its rapids go round cut parts (M13): then what is left
  // had no room; or they were switched off; or the file is from elsewhere.
  const { lines } = before?.program ?? p;
  const first = lines.findIndex((l) => /^[GMT]/i.test(l.trim()));
  const head = (first < 0 ? lines : lines.slice(0, first)).map((l) => l.trim());
  const said = head.find((l) => /^\((Eilgaenge|Rapids):/.test(l));
  const mode = !said ? 'other' : /(Luft|air) 0\)$/.test(said) ? 'off' : 'round';
  const found = (nrOf: number, crossing: Move, contour: number | undefined) =>
    out.push({
      level: 'hint',
      text: m().checks.rapidOverPart(nrOf, num(Math.min(crossing.from[2], crossing.to[2]), 1), mode),
      line: crossing.line,
      contour,
      at: crossing.t0,
    });
  if (before) {
    // Parts cut before the stop. The way to the first place is made at the start, round them
    // (approach.ts); it counts from the next rapid on.
    const start = p.moves.findIndex((mv) => mv.from[0] !== mv.to[0] || mv.from[1] !== mv.to[1]);
    const later = p.moves.slice(start + 1).filter((mv) => mv.kind === 'rapid');
    for (const part of partsOf(before.program).filter((c) => c.index < before.count)) {
      const crossing = later.find((mv) => rapidOverPart(before.program, part, mv.from, mv.to));
      if (crossing) found(part.index + 1, crossing, (p.contours.find((c) => c.t0 >= crossing.t0) ?? p.contours.at(-1))?.index);
    }
  }
  for (const part of parts) {
    const crossing = p.moves.find(
      (mv) => mv.kind === 'rapid' && mv.t0 >= part.t1 && rapidOverPart(p, part, mv.from, mv.to),
    );
    if (crossing) found(nr(part.index), crossing, part.index);
  }
  return out;
}

function shrink(b: Box, d: number): Box {
  return { minX: b.minX + d, minY: b.minY + d, maxX: b.maxX - d, maxY: b.maxY - d };
}

/** Liang–Barsky clip of the XY segment against the box. */
function segmentCrossesBox(a: Vec3, b: Vec3, box: Box): boolean {
  if (box.minX >= box.maxX || box.minY >= box.maxY) return false;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a[0] - box.minX],
    [dx, box.maxX - a[0]],
    [-dy, a[1] - box.minY],
    [dy, box.maxY - a[1]],
  ];
  for (const [pp, q] of edges) {
    if (Math.abs(pp) < 1e-12) {
      if (q < 0) return false;
    } else {
      const r = q / pp;
      if (pp < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/** One decimal at most, real minus sign: `−12,5`. */
function fmt(v: number): string {
  return minus(num(v, 1));
}

export interface ListedFinding {
  text: string;
  line?: number;
  contour?: number;
  /** See [`Finding.at`]. */
  at?: number;
  /** Red for a fault, amber for a hint or what Kerf can fix itself. */
  tone: 'bad' | 'warn';
}

/**
 * The findings as a list shows them (Design-Konzept M4): the pierces without probing as one amber
 * line at the first of them (Kerf can add the probes), the rest as they are.
 */
export function listFindings(findings: Finding[]): ListedFinding[] {
  const unprobed = findings.filter((f) => f.unprobed);
  const out: ListedFinding[] = [];
  for (const f of findings) {
    if (f.unprobed) {
      if (f === unprobed[0]) out.push({ text: m().checks.unprobedAll(unprobed.length), line: f.line, contour: f.contour, tone: 'warn' });
      continue;
    }
    out.push({ text: f.text, line: f.line, contour: f.contour, at: f.at, tone: f.level === 'error' ? 'bad' : 'warn' });
  }
  return out;
}
