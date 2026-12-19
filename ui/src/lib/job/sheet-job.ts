/** Where the loaded job came from, and whether it still matches the sheet in Schneiden. */
import { fixed, num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { minutesText } from './preflight';
import { readProgram } from './program';

import type { RefHow } from '../sketch/holes';

/**
 * A job from the sheet remembers the sheet state it was made from (see cam/fingerprint).
 * `holes`: a hole pattern for a part on the table (6b), with how its reference was chosen; its
 * zero is that reference point, not a sheet corner.
 */
export type JobOrigin = { kind: 'sheet'; key: string; holes?: RefHow } | { kind: 'file' };

/**
 * The loaded job against the sheet: `current` made from this sheet state, `stale` from an older
 * one, `file` opened from a file, `none` no job loaded.
 */
export type SheetMatch = 'none' | 'current' | 'stale' | 'file';

export function sheetMatch(origin: JobOrigin | null, sheetKey: string): SheetMatch {
  if (!origin) return 'none';
  if (origin.kind === 'file') return 'file';
  return origin.key === sheetKey ? 'current' : 'stale';
}

/** The loaded job, as far as taking the sheet cares. */
export interface TakeState {
  origin: JobOrigin | null;
  name: string | null;
  /** The whole program (for a rest job: the job it continues). */
  text: string;
  /** Contour a rest job starts with (0: the whole job). */
  resumedAt: number;
  /** Contour an interrupted job goes on with (job.stopPoint); null when none is interrupted. */
  stopAt: number | null;
}

/**
 * What taking the sheet does: `open` the job at the machine is this sheet already (only go
 * there, a rest job stays), `ask` first before an interrupted job, a rest job or a job from a file
 * goes, `load`. After an interruption the question is "Job beenden": its yes ends the job (the
 * job store refuses a load without it, see job.load).
 */
export type TakeStep = { kind: 'open' } | { kind: 'ask'; question: string } | { kind: 'load' };

export function takeStep(cur: TakeState, sheetKey: string, planText: string): TakeStep {
  if (cur.origin?.kind === 'sheet' && cur.origin.key === sheetKey && cur.text === planText) return { kind: 'open' };
  const t = m().sheetJob;
  if (cur.stopAt !== null) return { kind: 'ask', question: t.endStop(cur.stopAt) };
  if (cur.resumedAt > 0) return { kind: 'ask', question: t.dropRest(cur.resumedAt) };
  if (cur.origin?.kind === 'file') return { kind: 'ask', question: t.replaceFile(cur.name ?? '') };
  return { kind: 'load' };
}

/** What happened with the loaded job before the start, for the list "Vor dem Start". */
export interface JobStamps {
  /** When the job was loaded (ms). A work zero set later belongs to this sheet. */
  loadedAt: number;
  /** The playhead reached the end of the preview once. */
  previewSeen: boolean;
  /** When the outline run finished (ms). */
  framedAt: number | null;
  /** The job was started on the machine. */
  started: boolean;
  /**
   * When a run of this job last ended after the controller took it (ms): the sheet is cut, or
   * partly. A zero, outline run or preview from before belong to that run, not to the next.
   */
  doneAt: number | null;
}

export interface LoadedJob {
  origin: JobOrigin | null;
  text: string;
  stamps: JobStamps;
}

/**
 * Stamps for a job that is loaded over `prev`.
 * - Once the job was started, the next one is for a new plate: everything starts fresh, but the
 *   same program keeps its preview (it belongs to the job, not to the plate).
 * - The same program again keeps everything.
 * - A newer state of the same sheet keeps the load time: it is still the same plate on the
 *   table, so its zero still counts. Preview and outline start over. Not for a hole pattern:
 *   other holes (or holes instead of a sheet) want the tour again.
 * - Anything else starts fresh.
 */
export function nextStamps(prev: LoadedJob | null, origin: JobOrigin, text: string, now: number): JobStamps {
  const fresh: JobStamps = { loadedAt: now, previewSeen: false, framedAt: null, started: false, doneAt: null };
  if (!prev?.origin) return fresh;
  const same = prev.text === text && prev.origin.kind === origin.kind;
  if (prev.stamps.started) return same ? { ...fresh, previewSeen: prev.stamps.previewSeen } : fresh;
  if (same) return prev.stamps;
  if (prev.origin.kind === 'sheet' && origin.kind === 'sheet' && !prev.origin.holes && !origin.holes) return { ...fresh, loadedAt: prev.stamps.loadedAt };
  return fresh;
}

export interface PlanSummary {
  pierces: number;
  /** Cut length in metres, two decimals in the current language. */
  length: string;
  /** Estimated time (s), the same estimate as in the job tab and the preview. */
  duration: number;
}

/** Pierces, cut length and time of a program, read the way the job tab and the preview read it. */
export function planSummary(gcode: string): PlanSummary {
  const p = readProgram(gcode);
  const length = p.contours.reduce((sum, c) => sum + c.length, 0);
  return { pierces: p.contours.length, length: fixed(length / 1000, 2), duration: p.duration };
}

/** "Baustahl 3 mm · 8 Teile · ca. 2:05 min", under "Aus Schneiden holen". */
export function sheetSubtitle(material: string, thickness: number, parts: number, summary: PlanSummary | null): string {
  const t = m().sheetJob;
  return [t.material(material, num(thickness, 3)), t.parts(parts), summary ? t.time(minutesText(summary.duration)) : '']
    .filter(Boolean)
    .join(' · ');
}

export interface TakeFacts {
  /** A job runs on the machine. */
  busy: boolean;
  /** Why the sheet makes no job (no parts, clash …), see plate.blocker. */
  blocker: string | null;
  /** The planner failed. */
  planError: string | null;
  /** Planner warnings not yet confirmed. */
  needsAck: boolean;
}

/** Why the sheet cannot go to the machine now, or null. A running job is never replaced. */
export function takeReason(f: TakeFacts): string | null {
  if (f.busy) return m().sheetJob.busy;
  return f.blocker ?? f.planError ?? (f.needsAck ? m().sheetJob.ack : null);
}
