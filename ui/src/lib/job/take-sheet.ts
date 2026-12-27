/**
 * "Prüfen und an die Maschine" / "Aus Schneiden holen": the sheet from Schneiden becomes the job.
 * Shared by Schneiden and the job tab, so both load the same thing in the same way.
 */
import { plate } from '../cam/plate.svelte';
import { m } from '../i18n/i18n.svelte';
import type { PlannedJob } from '../cam/types';
import { job } from './job.svelte';
import { takeReason, takeStep, type JobOrigin, type TakeStep } from './sheet-job';

/** Told when the sheet goes to the machine: it may change in Schneiden before it is cut. */
const taken: ((p: PlannedJob) => void)[] = [];
export const onSheetTaken = (fn: (p: PlannedJob) => void) => void taken.push(fn);
export const sheetTaken = (p: PlannedJob) => taken.forEach((fn) => fn(p));

/** The planned job for the sheet, or null (nothing to plan, or the planner failed). */
export function sheetPlan(): PlannedJob | null {
  const p = plate.planned;
  return p && !('error' in p) ? p : null;
}

/** Why the sheet cannot be loaded now, or null. */
export function sheetReason(): string | null {
  const p = plate.planned;
  return takeReason({
    busy: job.busy,
    blocker: plate.blocker,
    planError: p && 'error' in p ? p.error : p ? null : m().sheetJob.noPlan,
    needsAck: plate.needsAck,
  });
}

/** What taking the sheet would do with the job at the machine (see takeStep); null without a plan. */
export function sheetStep(): TakeStep | null {
  const p = sheetPlan();
  if (!p) return null;
  const cur = { origin: job.origin, name: job.name, text: job.full?.text ?? job.text, resumedAt: job.resumedAt, stopAt: job.stopPoint?.contour ?? null };
  return takeStep(cur, plate.fingerprint, p.gcode);
}

/**
 * After a restart: an interrupted job from the sheet was saved without its text (see
 * saveStopPoint); the sheet makes it again once the planner is loaded, if it is still the same
 * sheet. Otherwise the record cannot go on and is dropped, with a notice.
 */
export function restoreSheetJob() {
  if (!job.awaitsSheet) return;
  const origin = job.stopPoint?.origin;
  const p = sheetPlan();
  job.restoreSheet(p && origin?.kind === 'sheet' && origin.key === plate.fingerprint ? p.gcode : null);
}

/** Where a job made from Schneiden now comes from: the sheet, or the hole pattern shown there. */
export function sheetOrigin(): JobOrigin {
  return plate.holes ? { kind: 'sheet', key: plate.fingerprint, holes: plate.holes.how } : { kind: 'sheet', key: plate.fingerprint };
}

/**
 * Loads the sheet as the job, remembering the sheet state. False when it cannot (see sheetReason),
 * and while a job is interrupted unless `end`: the operator said yes to ending it (sheetStep's
 * question).
 */
export function takeSheet(end = false): boolean {
  const p = sheetPlan();
  if (!p || sheetReason()) return false;
  if (!job.load(`${plate.jobName}.nc`, p.gcode, sheetOrigin(), end)) return false;
  sheetTaken(p);
  return true;
}
