/**
 * "Prüfen und an die Maschine" / "Von der Tafel holen": the sheet from Schneiden becomes the job.
 * Shared by Schneiden and the job tab, so both load the same thing in the same way.
 */
import { plate } from '../cam/plate.svelte';
import type { PlannedJob } from '../cam/types';
import { job } from './job.svelte';
import { takeReason } from './sheet-job';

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
    planError: p && 'error' in p ? p.error : p ? null : 'Kein Job berechnet',
    needsAck: plate.needsAck,
  });
}

/** Loads the sheet as the job, remembering the sheet state. False when it cannot (see sheetReason). */
export function takeSheet(): boolean {
  const p = sheetPlan();
  if (!p || sheetReason()) return false;
  return job.load(`${plate.jobName}.nc`, p.gcode, { kind: 'sheet', key: plate.fingerprint });
}
