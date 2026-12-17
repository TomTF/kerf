/** Machine travel in machine coordinates (mm), as in Corgi/config.yaml and kerf-sim. */
export const TRAVEL = {
  x: [0, 1000],
  y: [0, 1500],
  z: [-100, 0],
} as const;

/** Rapid rate used for time estimates (mm/min); acceleration is ignored. */
export const RAPID_RATE = 8000;
