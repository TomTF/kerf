/**
 * A hole pattern at the machine (Design-Konzept 6b, M10, M10b): the step "Teil" in place of
 * "Blech". The reference point is set with the laser crosshair and becomes the work zero; Kerf
 * does not know the part's outline, so the laser goes to every hole once ("Löcher abfahren"),
 * offered and recommended, never waited for; "Ausrichten" takes the angle from a second point on
 * the front edge. After Fertig, "Nächstes Teil" keeps the job and opens the reference again; the
 * tour of the first part counts for the next ones.
 */
import { xyZeroAt, type ZeroFacts } from './job/preflight';
import type { Box } from './job/program';
import { edgeAngle } from './job/transform';
import { TRAVEL } from './machine-limits';
import type { Pt } from './sheet-shape';
import type { RefHow } from './sketch/holes';

/**
 * The tour of the holes for the loaded job: `open` not yet for this reference, `touring` the
 * laser is on its way, `done` toured for this reference, `skipped` "Ohne Abfahren weiter", `first`
 * toured at the first part of this job (a next part needs no tour).
 */
export type Tour = 'open' | 'touring' | 'done' | 'skipped' | 'first';

/**
 * What was done for a job (its `loadedAt`): toured or skipped, for the reference set at `zero`,
 * the program `text` (its hash) and the angle `rotation` it had then. Another reference, other
 * holes or another angle put the holes elsewhere: the tour no longer says anything.
 */
export interface TourRecord {
  job: number;
  /** The X/Y zero time it was done for; another reference is another part. */
  zero: number | null;
  text: string;
  rotation: number;
  /** When the tour ended; null when it was skipped. */
  at: number | null;
}

export interface TourFacts {
  /** The loaded job's `loadedAt`. */
  job: number;
  /** When the X/Y zero (the reference) was set; null when not. */
  zero: number | null;
  /** Hash of the loaded program and the job's angle now. */
  text: string;
  rotation: number;
  /** The last tour or skip, of any job. */
  record: TourRecord | null;
  /** The job (its `loadedAt`) whose first part was toured; null when none. */
  first: number | null;
  touring: boolean;
}

export function tourState(f: TourFacts): Tour {
  if (f.touring) return 'touring';
  const r = f.record;
  const same = r && r.job === f.job && r.zero === f.zero && f.zero !== null && r.text === f.text && r.rotation === f.rotation;
  if (same) return r.at !== null ? 'done' : 'skipped';
  return f.first === f.job ? 'first' : 'open';
}

/** The tour is still to be done or decided: the start dialog says "Löcher nicht abgefahren" in amber. */
export const tourMissing = (t: Tour): boolean => t === 'open' || t === 'skipped';

/**
 * The X/Y zero as the loaded job may use it. "Bezug hier" (set at `refAt`) gives a part's
 * reference, any other zero a sheet corner: a hole pattern takes only its reference, a sheet only
 * a corner, so neither cuts relative to the other's zero. A reference measured with another laser
 * offset (`laserSame` false) lies elsewhere than the crosshair stood: it counts for neither. A zero
 * that does not count reads as not set.
 */
export function zeroForKind(f: ZeroFacts, holes: boolean, refAt: number | null, laserSame = true): ZeroFacts {
  const at = xyZeroAt(f.zero);
  if (at === null) return f;
  const fromRef = refAt !== null && at === refAt;
  const counts = fromRef ? holes && laserSame : !holes;
  return counts ? f : { ...f, zero: { ...f.zero, x: null, y: null } };
}

/** "Ausrichten" needs the reference on the front edge: only a corner is (a centre or a free point is not). */
export const canAlign = (how: RefHow): boolean => how === 'corner';

/**
 * Where the torch goes so the laser crosshair stands on each hole's middle, in cut order: the
 * middle of each contour's box (work X/Y, as the program runs, turned with the sheet), on the
 * machine by the work offset `wco`, less the laser's offset to the torch.
 */
export function holeTargets(contours: readonly { bbox: Box }[], wco: { x: number; y: number }, laser: { x: number; y: number }): Pt[] {
  return contours.map(({ bbox: b }) => [round((b.minX + b.maxX) / 2 + wco.x - laser.x), round((b.minY + b.maxY) / 2 + wco.y - laser.y)]);
}

/**
 * Where the surface is probed: the torch over the middle of the first hole (still solid before
 * the cut, and on the face the holes are in), not wherever the tour left it.
 */
export function probeTarget(contours: readonly { bbox: Box }[], wco: { x: number; y: number }): Pt | null {
  const [first] = holeTargets(contours.slice(0, 1), wco, { x: 0, y: 0 });
  return first ?? null;
}

/** The first target (its index) the torch cannot reach; null when all lie in the travel. */
export function outsideTravel(targets: readonly Pt[]): number | null {
  const i = targets.findIndex(([x, y]) => x < TRAVEL.x[0] || x > TRAVEL.x[1] || y < TRAVEL.y[0] || y > TRAVEL.y[1]);
  return i < 0 ? null : i;
}

/** The torch already stands there (within 0.1 mm): no move before probing. */
export const standsAt = (p: Pt, at: Pt | null): boolean => !!at && Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.1;

const round = (v: number) => Math.round(v * 1000) / 1000;

/** How long the laser rests on each hole of the tour (s). */
const TOUR_DWELL = 1.5;

/**
 * The tour as G-code: Z up first, then to each target in machine coordinates (G53, nothing depends
 * on the zero), resting on each so the eye can follow. `z`: the machine Z to travel at.
 */
export function tourLines(targets: readonly Pt[], z: number, dwell = TOUR_DWELL): string[] {
  const f = (v: number) => String(Math.round(v * 1000) / 1000);
  return ['G90 G21', `G53 G0 Z${f(z)}`, ...targets.flatMap(([x, y]) => [`G53 G0 X${f(x)} Y${f(y)}`, `G4 P${f(dwell)}`])];
}

/**
 * "Ausrichten" for a part: the reference (the work zero, machine X/Y) is point 1, the laser
 * crosshair further right on the front edge point 2 (edgeAngle).
 */
export function partAngle(ref: Pt, here: Pt) {
  return edgeAngle(ref, here);
}
