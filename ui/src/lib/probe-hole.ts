/**
 * The test hole for the laser offset (Design-Konzept 11.9, E6 to E6c): a small hole is cut under
 * the torch, the laser crosshair is moved onto its middle, and the difference is the new offset.
 * Everything here is the logic without state: where a hole may go, how big it is, what the
 * measurement says. The flow itself is in probe-hole.svelte.ts.
 *
 * A crosshair point is the torch position plus the offset (laserPoint), so the torch stands at
 * `crosshair - offset`. The hole is cut at the torch target; the crosshair stands on it when the
 * torch is at `target - offset`; the offset is right when that is where the crosshair meets the
 * hole's middle, else the torch position there gives `target - torch` as the offset.
 */
import { TRAVEL } from './machine-limits';
import { edgeDist, pointInPolygon, type Pt } from './sheet-shape';

export type Offset = { x: number; y: number };
type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** Free metal around the torch target while the offset was never checked, and once it was (mm). */
export const CLEAR_UNCHECKED = 100;
export const CLEAR_CHECKED = 15;
/** Under this difference the offset is right; over `FAR_MM` the crosshair is probably on another hole. */
export const SAME_MM = 0.2;
export const FAR_MM = 5;
/** The crosshair is jogged in steps of this (mm) to the hole's middle. */
export const MID_STEP = 0.1;
/** A sheet this thick (mm) and more gets a hole twice as wide as it is thick. */
const THICK = 5;
const HOLE_MM = 10;

const round = (v: number, f = 100) => Math.round(v * f) / f;

/** The hole's diameter (mm): 10, from 5 mm sheet twice its thickness (the hole must stay round). */
export const holeDiameter = (thickness: number): number => (thickness >= THICK ? 2 * thickness : HOLE_MM);

export const clearance = (checked: boolean): number => (checked ? CLEAR_CHECKED : CLEAR_UNCHECKED);

/** Where the torch stands when the laser crosshair is at `crosshair`. */
export const torchAt = (crosshair: Pt, laser: Offset): Pt => [round(crosshair[0] - laser.x), round(crosshair[1] - laser.y)];

/** Where the torch goes so the crosshair stands on a hole cut with the torch at `target`. */
export const expectedTorch = (target: Pt, laser: Offset): Pt => [round(target[0] - laser.x), round(target[1] - laser.y)];

const inTravel = ([x, y]: Pt) => x >= TRAVEL.x[0] && x <= TRAVEL.x[1] && y >= TRAVEL.y[0] && y <= TRAVEL.y[1];

const boxDist = ([x, y]: Pt, b: Box) => Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minY - y, 0, y - b.maxY));

/** Why a torch target is no place for the hole. */
export type SpotProblem = 'travel' | 'offSheet' | 'edge' | 'part' | 'locked';

export interface SpotFacts {
  /** The torch target (machine X/Y). */
  target: Pt;
  /** The work zero's machine X/Y: sheet mm are machine mm less this. */
  zero: Pt;
  laser: Offset;
  /** The sheet as a polygon (sheet mm). */
  sheet: readonly Pt[];
  /** Planned parts (their boxes) and locked areas, sheet mm. */
  parts: readonly Box[];
  locked: readonly Box[];
  /** Free metal wanted around the hole's edge (mm). */
  clear: number;
  /** The hole's diameter and the lead-in length (mm): the cut reaches that far from the target. */
  dia: number;
  leadIn: number;
}

/** How far the cut reaches from the torch target: the hole's radius and the lead-in. */
export const holeReach = (dia: number, leadIn: number): number => dia / 2 + leadIn;

/** The distance from the torch target to an edge, part or locked area: `clear` from the hole's edge. */
export const centreClear = (f: Pick<SpotFacts, 'clear' | 'dia' | 'leadIn'>): number => f.clear + holeReach(f.dia, f.leadIn);

/**
 * The first reason the hole cannot go at the torch target, else null: the target and the move of
 * the crosshair onto the hole must lie in the travel, the target on the sheet, and `clear` from
 * the sheet's edge, the planned parts and the locked areas, `clear` counted from the hole's edge
 * (so the target keeps `centreClear` from them).
 */
export function spotProblem(f: SpotFacts): SpotProblem | null {
  if (!inTravel(f.target) || !inTravel(expectedTorch(f.target, f.laser))) return 'travel';
  const at: Pt = [f.target[0] - f.zero[0], f.target[1] - f.zero[1]];
  const far = centreClear(f);
  if (!pointInPolygon(at, f.sheet)) return 'offSheet';
  if (edgeDist(at, f.sheet) < far) return 'edge';
  if (f.parts.some((b) => boxDist(at, b) < far)) return 'part';
  if (f.locked.some((b) => boxDist(at, b) < far)) return 'locked';
  return null;
}

/** What the measurement says: `same` under SAME_MM, `far` over FAR_MM, else `change`. */
export type Verdict = 'same' | 'change' | 'far';

export interface Measured {
  next: Offset;
  /** How far the hole lay from where the old offset put it (mm), per axis and in all. */
  dx: number;
  dy: number;
  dist: number;
  verdict: Verdict;
}

/** The new offset from the torch position where the crosshair stands on the hole's middle. */
export function measureHole(cutAt: Pt, torch: Pt, old: Offset): Measured {
  const next = { x: round(cutAt[0] - torch[0]), y: round(cutAt[1] - torch[1]) };
  const dx = round(next.x - old.x);
  const dy = round(next.y - old.y);
  const dist = Math.hypot(dx, dy);
  return { next, dx, dy, dist, verdict: dist < SAME_MM ? 'same' : dist > FAR_MM ? 'far' : 'change' };
}

/** The locked area of a hole: its box, with the safety distance `gap` (sheet mm). */
export function holeArea(centre: Pt, dia: number, gap: number): Box {
  const r = dia / 2 + gap;
  return { minX: centre[0] - r, minY: centre[1] - r, maxX: centre[0] + r, maxY: centre[1] + r };
}

/** The sheet as a polygon: its free shape, else the rectangle. */
export function sheetPolygon(sheet: { w: number; h: number; outline?: readonly Pt[] }): Pt[] {
  return sheet.outline ? sheet.outline.map((p) => [p[0], p[1]] as Pt) : [[0, 0], [sheet.w, 0], [sheet.w, sheet.h], [0, sheet.h]];
}

/** A sheet clearly thicker or thinner than the one the offset was checked with (2 mm or by a third). */
export function thicknessDiffers(checked: number | null, now: number): boolean {
  return checked !== null && (Math.abs(now - checked) >= 2 || Math.abs(now - checked) / checked >= 1 / 3);
}
