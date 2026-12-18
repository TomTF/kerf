/**
 * The machine view in phases (Design-Konzept section 3): Einrichten, Läuft, Pause, Unterbrochen,
 * Fertig. The phase decides what the left column shows (rule 2), so buttons of two phases never
 * stand side by side. It is derived from the run of the loaded job, never kept beside it:
 * - Läuft / Pause: a job run is on; Pause while the controller holds.
 * - Unterbrochen: a run stopped (Stopp, an alarm, a lost link, a restart of Kerf) with contours
 *   left; the job store keeps where (job.stopPoint) over the rest job, a refused start and a
 *   restart. Only "Job beenden" (job.endInterrupted) ends it; until then the corner, the zero and
 *   the rotation stay as the cut needs them.
 * - Fertig: the last run ended with every contour cut, until the operator picks a way on (next
 *   sheet at the same stop, more parts from this sheet, a new sheet; see next-sheet.ts).
 * - Einrichten: everything else.
 */
import { m } from './i18n/i18n.svelte';
import { endReason, resumeBlock, type Outcome, type ResumeBlock } from './job/run';
import type { Vec3 } from './job/program';
import { sameTarget, type StopPoint } from './job/stop-point';
import type { Target } from './backend/types';

export type Phase = 'setup' | 'running' | 'paused' | 'interrupted' | 'finished';

export interface PhaseFacts {
  /** A job run is on (not an outline run or probe). */
  jobRuns: boolean;
  /** The controller holds (Pause). */
  held: boolean;
  /** A run stopped with contours left and the job was not ended (job.stopPoint). */
  stopped: boolean;
  /** How the last job run ended (job.outcome); null while one runs or before the first. */
  outcome: Pick<Outcome, 'kind'> | null;
  /** The last start was refused: the controller never took the job, nothing was cut. */
  refused: boolean;
  /** A way on from Fertig was picked after the last cut (phase.choice): back to Einrichten. */
  left: boolean;
}

export function machinePhase(f: PhaseFacts): Phase {
  if (f.jobRuns) return f.held ? 'paused' : 'running';
  if (f.stopped) return 'interrupted';
  // Stopped after the last contour is as good as done: nothing is left to cut.
  if (f.outcome && !f.refused && !f.left) return 'finished';
  return 'setup';
}

export interface InterruptFacts {
  stop: Pick<StopPoint, 'contour' | 'cause' | 'homed' | 'wco' | 'at' | 'target'>;
  /** Why the run ended, in the operator's words (from the stop point); null after Stopp. */
  reason: string | null;
  /** Contour a loaded rest job starts with (1-based); 0 for the whole job. */
  resumedAt: number;
  /** Contours of the whole job. */
  total: number;
  /** The controller is in alarm now (a code, or locked). */
  alarm: boolean;
  /** A homing finished since the operator connected, and when (ms). */
  homed: boolean;
  homedAt: number | null;
  /** Work offset the controller reports now. */
  wco: Vec3 | null;
  /**
   * Every contour of the job probes before it ignites: each probe sets Z anew (G10 L20 Z), so the
   * Z of the offset changes during the run and only X/Y must match.
   */
  probes: boolean;
  /** The machine connected or chosen now; null before the first choice. */
  target: Target | null;
  connected: boolean;
  /** Connected, at rest and the reports fresh: the start confirmation can open. */
  idle: boolean;
}

export interface Interruption {
  /** Contour the run stopped in, counted in the whole job (1-based). */
  contour: number;
  /** Contour going on starts with: the loaded rest job's (picked in the preview), else `contour`. */
  from: number;
  total: number;
  /**
   * Where "Ab Kontur N fortsetzen" loads the rest job from (contour index in the loaded program);
   * null when the loaded program starts with that contour already.
   */
  index: number | null;
  /** Ended by an alarm, or the controller is in alarm now: red. */
  alarm: boolean;
  /** Ended by Stopp: the time reads "Stopp 12:31". */
  stopped: boolean;
  /** Why it ended; null after Stopp (the contours say it then). */
  reason: string | null;
  /** When it ended (ms). */
  at: number | null;
  /**
   * The homing comes first: an alarm stands, or the position is lost since the run (an alarm
   * ended it, or the run started homed and the link or the controller was restarted since).
   */
  home: boolean;
  /** When the homing was done after the stop (ms); null before, or when it was done before the stop. */
  homedAfter: number | null;
  /** The machine the run stopped on, when it is not the one connected now; null when it is. */
  elsewhere: Target | null;
  /** Why "Ab Kontur N fortsetzen" cannot be tapped; null when it can. */
  lock: ResumeBlock | null;
}

/**
 * Why the run ended, for the card: which limit switch, and that the plasma is off after an alarm;
 * null after Stopp. Without the run's end (Kerf lost sight of it) it says so.
 */
export function stopReason(s: Pick<StopPoint, 'cause' | 'note' | 'limits'>): string | null {
  const t = m().machine.interrupted;
  if (s.cause === 'stop') return null;
  if (!s.note) return t.lostSight;
  const why = s.note.kind === 'alarm' && s.note.code === 1 && s.limits ? t.limitHit(s.limits) : endReason(s.note);
  return s.cause === 'alarm' ? `${why} · ${t.plasmaOff}` : why;
}

/** A work offset this close to the one the run cut with is the same (mm). */
const SAME_ZERO = 0.01;

/** The facts of the phase Unterbrochen. */
export function interruption(f: InterruptFacts): Interruption {
  const s = f.stop;
  const from = f.resumedAt || s.contour;
  const home = f.alarm || (!f.homed && (s.homed || s.cause === 'alarm'));
  const now = f.wco;
  const axes = f.probes ? 2 : 3;
  const zeroMoved = !!(s.wco && now && s.wco.slice(0, axes).some((v, i) => Math.abs(v - now[i]!) > SAME_ZERO));
  const elsewhere = s.target && f.target && !sameTarget(s.target, f.target) ? s.target : null;
  return {
    contour: s.contour,
    from,
    total: f.total,
    index: f.resumedAt || from === 1 ? null : from - 1,
    alarm: f.alarm || s.cause === 'alarm',
    stopped: s.cause === 'stop',
    reason: f.reason,
    at: s.at,
    home,
    homedAfter: f.homed && f.homedAt !== null && s.at !== null && f.homedAt > s.at ? f.homedAt : null,
    elsewhere,
    lock: resumeBlock({ connected: f.connected, elsewhere: elsewhere !== null, home, zeroMoved, idle: f.idle }),
  };
}

/**
 * Why the work zero and the sheet rotation may not change now; null when they may. While a job is
 * interrupted, or a rest job is loaded, its rest needs the corner, the zero and the angle it was
 * cut with: zeroing X, Y or Z would put it somewhere else. Once the rest job cut everything
 * (Fertig) nothing is left that needs them: the next sheet may get a new corner.
 */
export function zeroLock(f: { phase: Phase; resumedAt: number }): string | null {
  const t = m().machine.block;
  if (f.phase === 'interrupted') return t.interrupted;
  return f.phase !== 'finished' && f.resumedAt > 0 ? t.restLoaded : null;
}

/**
 * Why the X/Y zero and the sheet rotation may not change now; null when they may. Everything
 * zeroLock locks, and under "Weitere Teile aus diesem Blech" while the sheet has locked areas
 * (`usedMore`): they lie where they were cut only with that corner and angle (S1). Z stays free
 * there (the next job may need "Oberfläche antasten"), and so does "Neues Blech …", the way out.
 */
export function cornerLock(f: { phase: Phase; resumedAt: number; usedMore: boolean }): string | null {
  return zeroLock(f) ?? (f.usedMore ? m().machine.block.usedLocked : null);
}
