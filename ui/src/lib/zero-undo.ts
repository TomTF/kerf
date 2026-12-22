/**
 * Undo for "Null", "Nullpunkt X/Y" and "Z antasten": one tap sets the work zero, so a wrong tap must be easy to
 * take back. The undo puts the old work offset back with G10 L2, which does not move the machine.
 * The flow (notice, waiting for the controller) is in zeroing.svelte.ts.
 */
import type { Position } from './backend/types';
import { m } from './i18n/i18n.svelte';
import type { ZeroStamp } from './job/preflight';
import type { JobStamps } from './job/sheet-job';
import type { Axis } from './jog';

/** Within this (mm), two reported positions or offsets are the same. */
const SAME = 1e-3;

export interface ZeroUndo {
  axes: Axis[];
  /** Work offset before the zero: what the undo sets again. */
  before: Position;
  /** The zeroed axes stood at work zero already: the same zero again changes nothing. */
  already: boolean;
  /** Zero times of "Vor dem Start" before the zero; the undo puts them back too. */
  stamp: ZeroStamp;
  /** "Nullpunkt X/Y" clears the sheet rotation; the undo brings it back (null: left alone). */
  sheet: { rotation: number; stamps: JobStamps } | null;
  /** Job runs started when the zero was set; a job since voids the undo. */
  starts: number;
  /** Connection the zero was set on; another one (a switch, a reconnect) voids the undo. */
  session: number;
  /** Offset the controller reported once it took the zero; null until then. */
  after: Position | null;
}

export function takeUndo(
  axes: Axis[],
  before: Position,
  wpos: Position,
  stamp: ZeroStamp,
  sheet: ZeroUndo['sheet'],
  starts: number,
  session: number,
): ZeroUndo {
  const already = axes.every((a) => Math.abs(wpos[a]) <= SAME);
  return { axes, before: { ...before }, already, stamp, sheet, starts, session, after: null };
}

function same(a: Position, b: Position): boolean {
  return Math.abs(a.x - b.x) <= SAME && Math.abs(a.y - b.y) <= SAME && Math.abs(a.z - b.z) <= SAME;
}

/**
 * What became of the zero: `taken` once a report shows a new offset, `same` when nothing had to
 * change, `refused` when the wait ended without a change although one was due (the controller
 * rejected the G10, e.g. error 9 in alarm). `pending` until the controller answered.
 */
export function zeroResult(u: ZeroUndo, wco: Position | null | undefined, pending: boolean): 'pending' | 'taken' | 'same' | 'refused' {
  if (pending || !wco) return 'pending';
  if (!same(wco, u.before)) return 'taken';
  return u.already ? 'same' : 'refused';
}

/** The zero showed: the offset it left. */
export function settle(u: ZeroUndo, wco: Position): ZeroUndo {
  return { ...u, after: { ...wco } };
}

export interface UndoFacts {
  wco: Position | null | undefined;
  /** Connected, idle (not jogging: G10 is refused then), no job and no offset change under way. */
  idle: boolean;
  /** Job runs started so far. */
  starts: number;
  /** The open connection's id. */
  session: number;
}

/**
 * Why the undo cannot be done now; null when it can. It must not set an offset from another
 * situation: after a job (which probes and moves the Z zero), another zero, or on another connection.
 */
export function undoBlock(u: ZeroUndo, f: UndoFacts): string | null {
  const t = m().machine.zeroing.undoBlock;
  if (f.session !== u.session) return t.session;
  if (f.starts !== u.starts) return t.job;
  if (!f.idle) return t.idle;
  if (!u.after || !f.wco || !same(u.after, f.wco)) return t.changed;
  return null;
}

/** The controller reports the old offset again: only then do the sheet rotation and stamps follow. */
export function backAtBefore(u: ZeroUndo, wco: Position | null | undefined): boolean {
  return !!wco && same(wco, u.before);
}

/** The notice after "Z antasten". */
export function probedText(): string {
  return m().machine.zeroing.probed;
}

/** "Z antasten" ended early, `why` as the job store says ("Gestoppt", the alarm …). */
export function probeFailedText(why: string): string {
  return m().machine.zeroing.probeFailed(why);
}

/** "X auf null gesetzt.", "X und Y auf null gesetzt." (English: "X and Y set to zero."). */
export function undoText(axes: Axis[]): string {
  return m().machine.zeroing.done(axisList(axes));
}

/** `X`, `X und Y`, `X, Y und Z` (English: `X, Y and Z`). */
export function axisList(axes: Axis[]): string {
  const names = axes.map((a) => a.toUpperCase());
  const and = m().machine.zeroing.and;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${and} ${names.at(-1)}` : (names[0] ?? '');
}

/**
 * Sets the work offset (G54) of the zeroed axes back to `before`. The controller reports the
 * offset including G92 and tool length; Kerf uses neither, so it is the G54 value. G21: after a
 * program in inches the controller still reads inches.
 */
export function undoLine(u: ZeroUndo): string {
  return `G10 L2 P1 ${u.axes.map((a) => `${a.toUpperCase()}${fmt(u.before[a])}`).join(' ')} G21`;
}

function fmt(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}
