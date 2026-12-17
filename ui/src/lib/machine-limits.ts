/** Machine travel in machine coordinates (mm), as in Corgi/config.yaml and kerf-sim. */
export const TRAVEL = {
  x: [0, 1000],
  y: [0, 1500],
  z: [-100, 0],
} as const;

/**
 * Highest XY rate (mm/min): Y, the slower axis, in Corgi/config.yaml (X 10000, Y 8000). FluidNC
 * caps every move at it, so a higher cut feed would only be a number on paper.
 */
export const MAX_XY_RATE = 8000;

/** Rapid rate used for time estimates (mm/min); acceleration is ignored. */
export const RAPID_RATE = MAX_XY_RATE;
