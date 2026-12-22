/**
 * "Bohrpunkte markieren" (Entwurf M11, Bohrpunkte-anzeichnen.md): an optional help for a thick
 * sheet with start holes, so nobody has to measure where to drill. Two ways: a plasma dot on each
 * point (FineCut cartridge, Hypertherm's marking values) or the laser crosshair from point to
 * point, where the operator punches. The rules and the G-code are here; the store with the flow
 * and the machine moves is drill-marks.svelte.ts.
 */
import { BACK_TO_CONTACT } from './job/program';
import type { Pt } from './sheet-shape';

export type DrillWay = 'plasma' | 'laser';

/*
 * What is fitted, the current, the height and the time per dot come from the machine profile
 * (`plasma.marking`). For the Powermax45 SYNC: Hypertherm cut charts 810500MU rev. 4, p. 65,
 * "Marking – Powermax45 SYNC": the FineCut cartridge 428926 at 9 A, 3.5 mm above the sheet, no
 * delay. The chart marks lines, a dot is not in it: its 0.3 s are a first guess until the test on
 * scrap (Hardware-ToDo H22) gives the value.
 */

/** Work Z between the dots: the job's safe height. */
export const DOT_SAFE_Z = 15;
/** Feed of the laser between two points (mm/min): slow, a hand may be near the sheet. */
export const TOUR_FEED = 2000;
/** Rough time per dot (s) for the estimate: travel, probe, dot, up. */
const DOT_SECONDS = 5;

const f = (v: number) => String(Math.round(v * 1000) / 1000);

/** Start holes (work mm, as the program header lists them) turned like the job (`deg` ccw around the work zero). */
export function turned(points: readonly Pt[], deg: number): Pt[] {
  if (Math.abs(deg) < 1e-9) return points.map(([x, y]) => [x, y]);
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return points.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]);
}

/** How the job probes the sheet: from which work Z, down to which, at what feed, and the Z it then sets. */
export interface Probe {
  from: number;
  to: number;
  feed: number;
  setZ: number;
}

/**
 * The probe of the job (its first contour), read from the program: the dots probe exactly as the
 * cut does. Null when the program has none (not Kerf's own).
 */
export function jobProbe(lines: readonly string[]): Probe | null {
  const i = lines.findIndex((l) => /^G38\.2\b/.test(l.trim()));
  if (i < 0) return null;
  const probe = /^G38\.2 Z(-?[\d.]+) F([\d.]+)/.exec(lines[i]!.trim());
  const set = lines.slice(i + 1, i + 3).map((l) => /^G10 L20 P1 Z(-?[\d.]+)/.exec(l.trim())).find(Boolean);
  const before = /^G0 Z(-?[\d.]+)/.exec(lines[i - 1]?.trim() ?? '');
  if (!probe || !set) return null;
  return { from: before ? Number(before[1]) : DOT_SAFE_Z, to: Number(probe[1]), feed: Number(probe[2]), setZ: Number(set[1]) };
}

/**
 * The plasma dots, in work coordinates: per point probe as the job does, up to the marking height,
 * torch on, stand, off, up. THC stays off (too short). The torch must carry the marking cartridge
 * and the plasma source be set to its current: the operator confirms that before.
 */
export function dotLines(points: readonly Pt[], probe: Probe, mark: { height: number; dwell: number }): string[] {
  const out = ['G90 G21 G17 G94 G54', `G0 Z${f(DOT_SAFE_Z)}`];
  for (const [x, y] of points) {
    out.push(
      `G0 X${f(x)} Y${f(y)}`,
      `G0 Z${f(probe.from)}`,
      `G38.2 Z${f(probe.to)} F${f(probe.feed)}`,
      BACK_TO_CONTACT,
      `G10 L20 P1 Z${f(probe.setZ)}`,
      // Restating X/Y puts the position back on the program's after the probe (see gcode.rs).
      `G0 X${f(x)} Y${f(y)} Z${f(mark.height)}`,
      'M3 S1000',
      `G4 P${f(mark.dwell)}`,
      'M5',
      `G0 Z${f(DOT_SAFE_Z)}`,
    );
  }
  return out;
}

/** Rough time for the dots (s). */
export const dotSeconds = (n: number): number => n * DOT_SECONDS;

/** Lines of dotLines before the first point, and per point. */
const DOT_HEAD = 2;
const DOT_PER_POINT = 10;

/** The point (1-based) a dot run of `n` points is at, from the lines the controller took. */
export function dotAt(acked: number, n: number): number {
  return Math.min(n, Math.max(1, Math.floor((acked - DOT_HEAD) / DOT_PER_POINT) + 1));
}

/** The job's current from its header "(Material: Baustahl 16 mm, 45 A, …)", as written; null without. */
export function jobAmps(lines: readonly string[]): string | null {
  for (const l of lines.slice(0, 40)) {
    const m = /^\(Material:[^)]*?,\s*([\d.,]+)\s*A\b/.exec(l.trim());
    if (m) return m[1]!;
  }
  return null;
}

/** Where the torch stands for the crosshair on a point (machine X/Y): the point minus the laser offset. */
export function laserTarget(p: Pt, wco: { x: number; y: number }, laser: { x: number; y: number }): Pt {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [r(p[0] + wco.x - laser.x), r(p[1] + wco.y - laser.y)];
}

/**
 * One step of the laser tour: Z up to `z` (machine) first, then slowly sideways to `to` (machine
 * X/Y). The head stays up where the laser offset was measured, so the crosshair is where it should be.
 */
export function tourStep(to: Pt, z: number): string[] {
  return ['G90 G21', `G53 G0 Z${f(z)}`, `G53 G1 X${f(to[0])} Y${f(to[1])} F${f(TOUR_FEED)}`];
}
