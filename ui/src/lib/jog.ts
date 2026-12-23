/**
 * Jog commands. Tap = one step, hold = move until released (then jog cancel).
 * Continuous jogs aim at the soft limit, so a lost "release" can never drive past the travel.
 */
import type { MachineState, Position } from './backend/types';
import type { RunState } from './job/job.svelte';
import { m } from './i18n/i18n.svelte';
import { BACK_TO_CONTACT } from './job/program';
import { jogRate, TRAVEL } from './machine-limits';

export type Axis = 'x' | 'y' | 'z';
export type Dir = 1 | -1;

export const STEPS = [0.1, 1, 10, 100] as const;


/** Keep this far from the soft limit on continuous jogs (mm). */
const LIMIT_MARGIN = 0.5;

/** Hold longer than this (ms) to start a continuous jog. */
export const HOLD_MS = 400;

function rate(axis: Axis, kind: 'step' | 'hold'): number {
  return jogRate(axis === 'z' ? 'z' : 'xy', kind);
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

/** What decides whether the machine may be jogged, zeroed or probed now. */
export interface JogFacts {
  connected: boolean;
  /** No status for a while: the shown position is old. */
  stale: boolean;
  /** The job store's run. A detached SD job still runs on the controller, also after a reconnect. */
  run: RunState;
  state: MachineState['kind'] | undefined;
}

/** Why the jog pad (and zero and probe test) is locked, in the UI language; null when the machine is ready. */
export function jogBlock(f: JogFacts): string | null {
  const t = m().machine.block;
  if (!f.connected) return t.notConnected;
  if (f.run === 'running' || f.run === 'detached') return t.job;
  if (f.state === 'alarm') return t.alarm;
  if (f.stale) return t.noData;
  if (f.state !== 'idle' && f.state !== 'jog') return t.notReady;
  return null;
}

export interface ProbeZeroFacts {
  /** What jogBlock says. */
  jog: string | null;
  homed: boolean;
  /** probeZero found no room below Z (or no machine position). */
  noRoom: boolean;
  /** Why the work zero may not change (phase.zeroLock); null when it may. */
  zeroLock: string | null;
}

/**
 * Why "Z antasten" is locked; null when it can run. It needs a homing: the search reaches down to
 * the soft limit, which is only where Kerf thinks it is once the machine knows its position.
 */
export function probeZeroBlock(f: ProbeZeroFacts): string | null {
  if (f.jog) return f.jog;
  const t = m().machine.block;
  if (!f.homed) return t.homeFirst;
  if (f.zeroLock) return f.zeroLock;
  if (f.noRoom) return t.zBottom;
  return null;
}

/** The probe test searches at most this far down (mm). */
const PROBE_TEST_DEPTH = 30;
/** Feed of the probe test and of "Z antasten" (mm/min): slow, so the float switch stops it in time. */
const PROBE_FEED = 300;
/** "Z antasten" lifts this far above the new Z0 (mm). */
const PROBE_LIFT = 5;

/**
 * How far a probe may search down from `mpos`: at most `depth`, never below the soft limit
 * (FluidNC refuses a target outside the travel with ALARM:2); `null` when Z is already at the
 * bottom. Without a known machine position, `depth`.
 */
function probeRoom(mpos: Position | null | undefined, depth: number): number | null {
  const room = mpos ? mpos.z - TRAVEL.z[0] - LIMIT_MARGIN : depth;
  return room <= 0.01 ? null : Math.min(room, depth);
}

/**
 * Test probe: down until the float switch triggers (at most 30 mm), then 5 mm back up. With ohmic
 * sensing also the way back to the contact, where Kerf sees which one it was; `closed`: one of the
 * contacts has the sheet now (the torch stands on it), so it lifts first. `floor` (machine Z): a
 * probe there ended without a contact, so the torch may press on the sheet already. Near it the test
 * lifts first too, and it never searches below it: both contacts may be dead.
 */
export function probeTest(mpos: Position | null | undefined, ohmic: { closed: boolean; floor?: number | null } | null = null): string[] | null {
  const room = probeRoom(mpos, PROBE_TEST_DEPTH);
  if (ohmic) {
    const lift = mpos ? Math.min(5, TRAVEL.z[1] - LIMIT_MARGIN - mpos.z) : 5;
    const above = mpos && ohmic.floor != null ? mpos.z - ohmic.floor : Infinity;
    const down = Math.max(0, Math.min(room ?? 0, above));
    if ((ohmic.closed || above < 10) && lift > 0) return ['G91 G21', `G0 Z${fmt(lift)}`, `G38.2 Z${fmt(-down - lift)} F${PROBE_FEED}`, BACK_TO_CONTACT, 'G0 Z5', 'G90'];
    if (down > 0) return ['G91 G21', `G38.2 Z${fmt(-down)} F${PROBE_FEED}`, BACK_TO_CONTACT, 'G0 Z5', 'G90'];
  }
  if (room === null) return null;
  return ['G91 G21', `G38.2 Z${fmt(-room)} F${PROBE_FEED}`, 'G0 Z5', 'G90'];
}

/**
 * "Z antasten": down until the float switch triggers, Z0 on the sheet surface, then 5 mm above
 * it. Where the switch triggers the head has pressed in by the switch travel (`Schaltweg`), so
 * that point is Z −switchTravel, as in the job's own probes. It searches down to the soft limit:
 * after homing the torch stands at the top, far above the sheet. Needs a known machine position;
 * `null` without one or at the bottom.
 */
export function probeZero(mpos: Position | null | undefined, switchTravel: number): string[] | null {
  if (!mpos) return null;
  const room = probeRoom(mpos, TRAVEL.z[1] - TRAVEL.z[0]);
  if (room === null) return null;
  return [
    'G91 G21',
    `G38.2 Z${fmt(-room)} F${PROBE_FEED}`,
    BACK_TO_CONTACT,
    `G10 L20 P1 Z${fmt(-switchTravel)}`,
    // G10 L20 P1 sets G54: the lift is meant in it.
    'G90 G54',
    `G0 Z${PROBE_LIFT}`,
  ];
}

function fmt(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}
