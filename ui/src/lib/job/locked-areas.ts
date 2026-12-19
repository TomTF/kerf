import type { Box } from './program';

/** A locked area of the sheet (sheet mm), as the plate keeps them. */
type Area = Box;

/**
 * The locked areas of earlier jobs in the job's coordinates (11.3). The job's zero is the sheet's
 * front left corner, so sheet mm are work mm. A turned sheet or a job from a file has no such
 * link: no areas then, rather than hatching in the wrong place.
 */
export function lockedForJob(used: readonly Area[], f: { fromSheet: boolean; rotation: number }): Box[] {
  if (!f.fromSheet || Math.abs(f.rotation) > 1e-9) return [];
  return used.map(({ minX, minY, maxX, maxY }) => ({ minX, minY, maxX, maxY }));
}

/** The sheet in the job's coordinates (a straight sheet job); null for a file or a turned sheet. */
export function sheetForJob(sheet: { w: number; h: number }, f: { fromSheet: boolean; rotation: number }): Box | null {
  return f.fromSheet && Math.abs(f.rotation) <= 1e-9 ? { minX: 0, minY: 0, maxX: sheet.w, maxY: sheet.h } : null;
}
