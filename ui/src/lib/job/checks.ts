/**
 * Checks before a job runs. Errors block the start; hints only inform.
 * Texts are German because they go straight to the operator.
 */
import { TRAVEL } from '../machine-limits';
import { arcPoints, arcTolerance, type Box, type Contour, type Program, type Vec3 } from './program';

/**
 * How far (mm) the position can be off the program after a probe: half a step on X and on Y
 * (Corgi: 13.333 steps/mm), as FluidNC takes the position from the step counters.
 */
const PROBE_SNAP = Math.hypot(0.5 / 13.333, 0.5 / 13.333);

/**
 * Who can fix an error: `zero` at the machine (work zero, sheet rotation), `sheet` only a changed
 * program (for a Kerf job: the sheet in Schneiden; for a file: another file).
 */
export type Fix = 'zero' | 'sheet';

export interface Finding {
  level: 'error' | 'hint';
  text: string;
  line?: number;
  contour?: number;
  /** Set for errors. */
  fix?: Fix;
}

export interface CheckResult {
  findings: Finding[];
  /** One entry per check, for the checklist in the simulation view. */
  summary: { label: string; ok: boolean; level: 'error' | 'hint' }[];
}

export function checkProgram(p: Program, wco: Vec3 | null): CheckResult {
  const findings: Finding[] = [];

  for (const pr of p.problems) findings.push({ level: 'error', text: pr.text, line: pr.line, fix: 'sheet' });
  if (!p.moves.length) findings.push({ level: 'error', text: 'Der Job enthält keine Bewegungen.', fix: 'sheet' });

  // 1. Inside the machine travel.
  const travel = checkTravel(p, wco);
  findings.push(...travel);

  // 2. Every pierce probed first, THC off before torch off, torch off at the end.
  for (const c of p.contours) {
    if (!c.probed) findings.push({ level: 'error', text: `Kontur ${c.index + 1}: Zündung ohne vorheriges Antasten.`, line: c.firstLine, contour: c.index, fix: 'sheet' });
  }
  for (const c of p.thcOnAtTorchOff) findings.push({ level: 'error', text: `Kontur ${c + 1}: THC ist beim Abschalten des Brenners noch an.`, contour: c, fix: 'sheet' });
  if (p.torchOnAtEnd) findings.push({ level: 'error', text: 'Am Ende des Jobs ist der Brenner noch an (M5 fehlt).', fix: 'sheet' });
  for (const a of p.arcsAfterProbe) {
    // The start is off by up to half a step on X and Y. Within the arc tolerance it cannot fail;
    // beyond it, it fails or not depending on where the probe stopped.
    if (PROBE_SNAP <= arcTolerance(a.radius)) continue;
    findings.push({
      level: 'error',
      text: 'Bogen direkt nach dem Antasten ohne X/Y: Steuerung kann ihn ablehnen (error:33). Im Postprozessor nach dem Antasten X/Y neu setzen.',
      line: a.line,
      fix: 'sheet',
    });
  }

  // 3. Inner contours before the outer contour around them.
  const order = checkOrder(p);
  findings.push(...order);

  // 4. Rapids across parts that are already cut (they can tip up and catch the torch).
  const rapids = checkRapidsOverParts(p);
  findings.push(...rapids);

  const procFindings = findings.filter((f) => !travel.includes(f) && !order.includes(f) && !rapids.includes(f));
  return {
    findings,
    summary: [
      { label: wco ? 'Alle Bahnen im Verfahrweg' : 'Job passt auf den Tisch (Nullpunkt noch nicht gesetzt)', ok: travel.length === 0, level: 'error' },
      { label: 'Vor jedem Zünden Höhe gemessen, Höhenregelung vor Brenner aus beendet', ok: procFindings.every((f) => f.level !== 'error'), level: 'error' },
      { label: 'Innenkonturen vor Außenkonturen', ok: order.length === 0, level: 'hint' },
      { label: 'Kein Eilgang über geschnittene Teile', ok: rapids.length === 0, level: 'hint' },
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
  if (!wco) return fits ? [] : [{ level: 'error', text: `Der Job ist ${fmt(w)} × ${fmt(h)} mm groß und passt nicht auf den Tisch.`, fix: 'sheet' }];
  const out: Finding[] = [];
  const axis = (name: string, lo: number, hi: number, [min, max]: readonly [number, number], fix: Fix) => {
    if (lo < min - 1e-6 || hi > max + 1e-6) {
      out.push({ level: 'error', text: `${name} verlässt den Verfahrweg (${fmt(lo)} … ${fmt(hi)} mm, erlaubt ${min} … ${max}). Nullpunkt prüfen.`, fix });
    }
  };
  const xy = fits ? 'zero' : 'sheet';
  axis('X', b.minX + wco[0], b.maxX + wco[0], TRAVEL.x, xy);
  axis('Y', b.minY + wco[1], b.maxY + wco[1], TRAVEL.y, xy);
  if (p.zRange) axis('Z', p.zRange[0] + wco[2], p.zRange[1] + wco[2], TRAVEL.z, 'zero');
  return out;
}

function contains(outer: Box, inner: Box): boolean {
  return outer.minX < inner.minX && outer.minY < inner.minY && outer.maxX > inner.maxX && outer.maxY > inner.maxY;
}

function checkOrder(p: Program): Finding[] {
  const out: Finding[] = [];
  for (const outer of p.contours) {
    const late = p.contours.find((inner) => inner.index > outer.index && contains(outer.bbox, inner.bbox));
    if (late) {
      out.push({
        level: 'hint',
        text: `Kontur ${late.index + 1} liegt innerhalb von Kontur ${outer.index + 1}, wird aber danach geschnitten. Das Teil kann sich vorher lösen.`,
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
  const poly = outline(p, part);
  if (!poly) return segmentCrossesBox(from, to, shrink(part.bbox, LEAD_MARGIN));
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (len < 4) return false;
  const steps = Math.ceil(len);
  for (let k = 0; k <= steps; k++) {
    const f = (2 + ((len - 4) * k) / steps) / len;
    if (inPolygon(from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, poly)) return true;
  }
  return false;
}

function checkRapidsOverParts(p: Program): Finding[] {
  // Only outer contours are parts; holes inside them are not.
  const parts = p.contours.filter((c) => !p.contours.some((o) => o !== c && contains(o.bbox, c.bbox)));
  const out: Finding[] = [];
  for (const part of parts) {
    const crossing = p.moves.find(
      (mv) => mv.kind === 'rapid' && mv.t0 >= part.t1 && rapidOverPart(p, part, mv.from, mv.to),
    );
    if (crossing) {
      out.push({
        level: 'hint',
        text: `Ein Eilgang nach Kontur ${part.index + 1} führt über das schon geschnittene Teil. Kippt es hoch, kann der Brenner hängen bleiben.`,
        line: crossing.line,
        contour: part.index,
      });
    }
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

function fmt(v: number): string {
  return (Math.round(v * 10) / 10).toString().replace('-', '−').replace('.', ',');
}
