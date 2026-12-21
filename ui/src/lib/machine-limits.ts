/**
 * Machine travel in machine coordinates (mm), as in Corgi/config.yaml and kerf-sim: X the long
 * axis with two motors (to the right as the operator stands at the long side), Y the gantry (to
 * the back), zero at the front left (Hardware-ToDo H21).
 */
export const TRAVEL = {
  x: [0, 1500],
  y: [0, 1000],
  z: [-100, 0],
} as const;

/**
 * Highest XY rate (mm/min), mirroring max_rate_mm_per_min in Corgi/config.yaml: X, the long
 * axis with two motors, the slower one (X 8000, Y 10000). FluidNC caps every move at it, so a higher cut feed would only be a
 * number on paper. Also the XY rapid rate for time estimates (kerf-cam's `RAPID_RATE_XY`).
 */
export const MAX_XY_RATE = 8000;

/** Highest Z rate (mm/min), max_rate_mm_per_min in Corgi/config.yaml (kerf-cam's `RAPID_RATE_Z`). */
export const MAX_Z_RATE = 2500;

/**
 * XY acceleration (mm/s²), mirroring acceleration_mm_per_sec2 in Corgi/config.yaml: X, the
 * long axis, the slower one (X 400, Y 500), stands for both (kerf-cam's `ACCEL_XY`).
 */
export const ACCEL_XY = 400;

/** Z acceleration (mm/s²), acceleration_mm_per_sec2 in Corgi/config.yaml (kerf-cam's `ACCEL_Z`). */
export const ACCEL_Z = 250;

/** junction_deviation_mm in Corgi/config.yaml: how fast the planner takes a corner. */
export const JUNCTION_DEVIATION = 0.01;

/**
 * A rectangle that only fits the table turned, as `w × h` (a sheet saved before X became the
 * long axis, 1000 × 1500): turned to fit, anything else as it is.
 */
export function turnToTable<T extends { w: number; h: number }>(r: T): T {
  const tw = TRAVEL.x[1] - TRAVEL.x[0];
  const th = TRAVEL.y[1] - TRAVEL.y[0];
  const fits = r.w <= tw && r.h <= th;
  return !fits && r.h <= tw && r.w <= th ? { ...r, w: r.h, h: r.w } : r;
}
