/**
 * Jog commands. Tap = one step, hold = move until released (then jog cancel).
 * Continuous jogs aim at the soft limit, so a lost "release" can never drive past the travel.
 */
import type { Position } from './backend/types';
import { TRAVEL } from './machine-limits';

export type Axis = 'x' | 'y' | 'z';
export type Dir = 1 | -1;

export const STEPS = [0.1, 1, 10, 100] as const;

/** mm/min for steps and for continuous jogging. */
export const JOG_RATE = { xy: { step: 2000, hold: 3000 }, z: { step: 500, hold: 800 } } as const;

/** Keep this far from the soft limit on continuous jogs (mm). */
const LIMIT_MARGIN = 0.5;

/** Hold longer than this (ms) to start a continuous jog. */
export const HOLD_MS = 400;

function rate(axis: Axis, kind: 'step' | 'hold'): number {
  return JOG_RATE[axis === 'z' ? 'z' : 'xy'][kind];
}

export function stepJog(axis: Axis, dir: Dir, step: number): string {
  return `$J=G91 G21 ${axis.toUpperCase()}${fmt(dir * step)} F${rate(axis, 'step')}`;
}

/**
 * Jog towards the soft limit, or `null` when already there.
 * Without a known machine position the distance is limited to one full travel length.
 */
export function holdJog(axis: Axis, dir: Dir, mpos: Position | null | undefined): string | null {
  const [min, max] = TRAVEL[axis];
  const span = max - min;
  const room = mpos ? (dir > 0 ? max - mpos[axis] : mpos[axis] - min) - LIMIT_MARGIN : span;
  if (room <= 0.01) return null;
  return `$J=G91 G21 ${axis.toUpperCase()}${fmt(dir * Math.min(room, span))} F${rate(axis, 'hold')}`;
}

/** Sets the work zero (G54) of the given axes at the current position. */
export function zeroHere(axes: Axis[]): string {
  return `G10 L20 P1 ${axes.map((a) => `${a.toUpperCase()}0`).join(' ')}`;
}

/** Test probe: down until the float switch triggers (max. 100 mm), then 5 mm back up. */
export const PROBE_TEST = ['G91 G21', 'G38.2 Z-100 F300', 'G0 Z5', 'G90'];

function fmt(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}
