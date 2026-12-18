/**
 * Where an interrupted job goes on (phase "Unterbrochen"), kept apart from the loaded program:
 * loading the rest job, a cancelled start confirmation or a reload of the window must not lose
 * it. Only "Job beenden" or a run that cuts the rest ends it. Saved in the browser storage, so a
 * restart of Kerf finds the job, the corner lock and the contour again.
 */
import type { Target } from '../backend/types';
import { sameHost, type KeyStore } from '../connection';
import type { Vec3 } from './program';
import type { EndKind, RunNote } from './run';
import type { JobOrigin } from './sheet-job';

export const STOP_KEY = 'kerf.interrupted';

export interface StopPoint {
  /**
   * The whole job as it was opened (for a rest job: the job it continues). A job from the sheet is
   * saved without its text: the sheet in Schneiden makes it again (see take-sheet restoreSheetJob).
   */
  name: string;
  text: string;
  origin: JobOrigin | null;
  /** The machine the run cut on: the rest only goes on there. */
  target: Target | null;
  /** Sheet rotation the run cut with. */
  rotation: number;
  /** Work offset the run cut with: the rest only fits while the controller reports the same. */
  wco: Vec3 | null;
  /** The run started homed: without a homing since (link loss, restart) the position is unsure. */
  homed: boolean;
  /** Contour to go on with, counted in the whole job (1-based). */
  contour: number;
  /** Ended by Stopp, by an alarm, or otherwise (a fault, the link, a restart of Kerf). */
  cause: 'stop' | 'alarm' | 'other';
  /** The run's end, for the reason line; null when Kerf does not know it. */
  note: RunNote | null;
  /** Limit switches that reported "triggered" when it ended, e.g. `X`. */
  limits: string;
  /** When the run ended (ms); null while it still runs (saved at the start, see job.svelte.ts). */
  at: number | null;
}

/** How a job run's end reads as the cause of an interruption. */
export function stopCause(end: EndKind): StopPoint['cause'] {
  return end === 'cancelled' ? 'stop' : end === 'alarm' ? 'alarm' : 'other';
}

/**
 * Saves the stop point (null: none). False when the storage refused it (full): then no older
 * record is left behind either, so a restart cannot bring back a stop that is not this one.
 */
export function saveStopPoint(store: KeyStore | null, p: StopPoint | null): boolean {
  if (!store) return true;
  try {
    store.setItem(STOP_KEY, p ? JSON.stringify(p.origin?.kind === 'sheet' ? { ...p, text: '' } : p) : '');
    return true;
  } catch {
    try {
      store.removeItem?.(STOP_KEY);
    } catch {
      // Nothing more to do: the interruption lasts as long as the window.
    }
    return false;
  }
}

/** The same machine: the simulator, or the controller at the same address. */
export function sameTarget(a: Target, b: Target): boolean {
  if (a.kind === 'simulator' || b.kind === 'simulator') return a.kind === b.kind;
  return sameHost(a.url, b.url);
}

const isTarget = (t: unknown): t is Target =>
  typeof t === 'object' && t !== null && ((t as Target).kind === 'simulator' || ((t as Target).kind === 'controller' && typeof (t as { url?: unknown }).url === 'string'));

const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** The saved interruption, or null when there is none or it cannot be read. */
export function readStopPoint(store: KeyStore | null): StopPoint | null {
  let raw: unknown;
  try {
    const text = store?.getItem(STOP_KEY);
    if (!text) return null;
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const origin = p.origin as StopPoint['origin'] | undefined;
  const originOk =
    origin === null || (typeof origin === 'object' && (origin?.kind === 'file' || (origin?.kind === 'sheet' && typeof origin.key === 'string')));
  const note = p.note as { kind?: unknown } | null;
  const ok =
    typeof p.name === 'string' &&
    typeof p.text === 'string' &&
    (p.text !== '' || origin?.kind === 'sheet') &&
    originOk &&
    (p.target === null || isTarget(p.target)) &&
    typeof p.rotation === 'number' &&
    (p.wco === null || isVec3(p.wco)) &&
    typeof p.homed === 'boolean' &&
    typeof p.contour === 'number' &&
    Number.isInteger(p.contour) &&
    p.contour >= 1 &&
    (p.cause === 'stop' || p.cause === 'alarm' || p.cause === 'other') &&
    (note === null || (typeof note === 'object' && typeof note.kind === 'string')) &&
    typeof p.limits === 'string' &&
    (p.at === null || typeof p.at === 'number');
  return ok ? (p as unknown as StopPoint) : null;
}

/**
 * A stop point read back after a restart. One saved at the start of a run (`at` null) belongs to
 * a run Kerf lost sight of: it stopped somewhere after the contour it started with, so it goes on
 * from there (cutting a contour twice is safe, leaving one out is not).
 */
export function restoredStop(p: StopPoint, now: number): StopPoint {
  return p.at === null ? { ...p, cause: 'other', note: null, at: now } : p;
}
