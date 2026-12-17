/**
 * Undo for "Null" and "Nullpunkt X/Y": one tap sets the work zero, so a wrong tap must be easy to
 * take back. Kept for a few seconds; the undo puts the old work offset back with G10 L2, which
 * does not move the machine.
 */
import type { Position } from './backend/types';
import type { ZeroStamp } from './job/preflight';
import type { JobStamps } from './job/sheet-job';
import type { Axis } from './jog';

/** How long "Rückgängig" is offered (ms). */
export const UNDO_MS = 10_000;

/** Within this (mm), two reported work offsets are the same. */
const SAME = 1e-3;

export interface ZeroUndo {
  axes: Axis[];
  /** Work offset before the zero: what the undo sets again. */
  before: Position;
  /** Zero times of "Vor dem Start" before the zero; the undo puts them back too. */
  stamp: ZeroStamp;
  /** "Nullpunkt X/Y" clears the sheet rotation; the undo brings it back (null: left alone). */
  sheet: { rotation: number; stamps: JobStamps } | null;
  /** Offset the controller reported once it took the zero; null until then. */
  after: Position | null;
}

export function takeUndo(axes: Axis[], before: Position, stamp: ZeroStamp, sheet: ZeroUndo['sheet'] = null): ZeroUndo {
  return { axes, before: { ...before }, stamp, sheet, after: null };
}

/** The zero showed in a report (or the wait for it ended): the offset it left. */
export function settle(u: ZeroUndo, wco: Position): ZeroUndo {
  return u.after ? u : { ...u, after: { ...wco } };
}

function same(a: Position, b: Position): boolean {
  return Math.abs(a.x - b.x) <= SAME && Math.abs(a.y - b.y) <= SAME && Math.abs(a.z - b.z) <= SAME;
}

/**
 * The undo still fits: the controller took the zero and nothing changed the offset since (another
 * zero, a job that probed). Otherwise it would set an offset from a different situation.
 */
export function undoFits(u: ZeroUndo, wco: Position | null | undefined): boolean {
  return !!u.after && !!wco && same(u.after, wco);
}

/** `X auf null gesetzt`, `X und Y auf null gesetzt`. */
export function undoText(axes: Axis[]): string {
  const names = axes.map((a) => a.toUpperCase());
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} und ${names.at(-1)}` : (names[0] ?? '');
  return `${list} auf null gesetzt`;
}

/**
 * Sets the work offset (G54) of the zeroed axes back to `before`. The controller reports the
 * offset including G92 and tool length; Kerf uses neither, so it is the G54 value.
 */
export function undoLine(u: ZeroUndo): string {
  return `G10 L2 P1 ${u.axes.map((a) => `${a.toUpperCase()}${fmt(u.before[a])}`).join(' ')}`;
}

function fmt(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}
