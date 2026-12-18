/** Machine travel in machine coordinates (mm), as in Corgi/config.yaml and kerf-sim. */
export const TRAVEL = {
  x: [0, 1000],
  y: [0, 1500],
  z: [-100, 0],
} as const;

/**
 * Highest XY rate (mm/min), mirroring max_rate_mm_per_min in Corgi/config.yaml: Y, the slower
 * axis (X 10000, Y 8000). FluidNC caps every move at it, so a higher cut feed would only be a
 * number on paper. Also the XY rapid rate for time estimates (kerf-cam's `RAPID_RATE_XY`).
 */
export const MAX_XY_RATE = 8000;

/** Highest Z rate (mm/min), max_rate_mm_per_min in Corgi/config.yaml (kerf-cam's `RAPID_RATE_Z`). */
export const MAX_Z_RATE = 2500;

/**
 * Minutes a rapid takes (acceleration ignored): FluidNC keeps every axis within its own maximum,
 * so the slowest axis sets the time.
 */
export function rapidMinutes(from: readonly number[], to: readonly number[]): number {
  return Math.max(
    Math.abs(to[0]! - from[0]!) / MAX_XY_RATE,
    Math.abs(to[1]! - from[1]!) / MAX_XY_RATE,
    Math.abs(to[2]! - from[2]!) / MAX_Z_RATE,
  );
}
