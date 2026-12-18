/**
 * "Prüfen und an die Maschine" / "Von der Tafel holen": the sheet from Schneiden becomes the job.
 * Shared by Schneiden and the job tab, so both load the same thing in the same way.
 */
import { plate } from '../cam/plate.svelte';
import { m } from '../i18n/i18n.svelte';
import type { PlannedJob } from '../cam/types';
import { job } from './job.svelte';
import { takeReason, takeStep, type TakeStep } from './sheet-job';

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
  const cur = { origin: job.origin, name: job.name, text: job.full?.text ?? job.text, resumedAt: job.resumedAt };
  return takeStep(cur, plate.fingerprint, p.gcode);
}

/** Loads the sheet as the job, remembering the sheet state. False when it cannot (see sheetReason). */
export function takeSheet(): boolean {
  const p = sheetPlan();
  if (!p || sheetReason()) return false;
  return job.load(`${plate.jobName}.nc`, p.gcode, { kind: 'sheet', key: plate.fingerprint });
}
