/**
 * What the machine can do, from the machine profile in use (profile/). Everything here is read
 * when it is needed, never kept in a constant: another profile holds at once.
 */
import type { SimConfig } from './backend/types';
import { profiles } from './profile/profile.svelte';
import type { MachineProfile, Range } from './profile/profile';

const data = () => profiles.active.machine;

/**
 * Machine travel in machine coordinates (mm). On the machine Kerf was built for X is the long axis
 * with two motors (to the right as the operator stands at the long side), Y the gantry (to the
 * back), zero at the front left (Hardware-ToDo H21).
 */
export const TRAVEL = {
  get x(): Range {
    return data().travel.x;
  },
  get y(): Range {
    return data().travel.y;
  },
  get z(): Range {
    return data().travel.z;
  },
};

/** Size of the table: the largest sheet. */
export const tableSize = () => ({ w: TRAVEL.x[1] - TRAVEL.x[0], h: TRAVEL.y[1] - TRAVEL.y[0] });

/**
 * Highest XY rate (mm/min): the slower axis stands for both. FluidNC caps every move at it, so a
 * higher cut feed would only be a number on paper. Also the XY rapid rate for time estimates.
 */
export const maxXyRate = () => motionLimits().rateXy;

/** A cut the machine is clearly too slow for: up to 15 % below the feed hardly shows. */
export const tooFast = (feed: number) => feed > maxXyRate() * 1.15;

/** What the time estimate and the CAM core need (kerf-cam's `Machine`). */
export interface MotionLimits {
  rateXy: number;
  rateZ: number;
  /** XY acceleration (mm/s²): the slower axis stands for both. */
  accelXy: number;
  accelZ: number;
  /** How fast the planner takes a corner (mm). */
  junctionDeviation: number;
}

function limitsOf({ maxRate, accel, junctionDeviation }: MachineProfile['machine']): MotionLimits {
  return {
    rateXy: Math.min(maxRate.x, maxRate.y),
    rateZ: maxRate.z,
    accelXy: Math.min(accel.x, accel.y),
    accelZ: accel.z,
    junctionDeviation,
  };
}

/** The last one made: a job of thousands of moves asks for it with each. */
let made: { from: MachineProfile['machine']; limits: MotionLimits } | null = null;

export function motionLimits(): MotionLimits {
  const from = data();
  if (made?.from !== from) made = { from, limits: limitsOf(from) };
  return made.limits;
}

/** The machine as the CAM core takes it with a job: motion, and whether a THC is switched. */
export function camMachine(p: MachineProfile = profiles.active): MotionLimits & { thc: boolean; thcOutput: number } {
  const { thc, thcOutput } = p.equipment;
  return { ...limitsOf(p.machine), thc, thcOutput };
}

/** The machine as the simulator plays it. */
export function simConfig(): SimConfig {
  const { travel, stepsPerMm } = data();
  return {
    min: [travel.x[0], travel.y[0], travel.z[0]],
    max: [travel.x[1], travel.y[1], travel.z[1]],
    rapidMmMin: maxXyRate(),
    stepsPerMm: [stepsPerMm.x, stepsPerMm.y, stepsPerMm.z],
    thcOutput: thcOutput(),
  };
}

/** Jog rates (mm/min): one step, and while a key is held. */
export const jogRate = (axis: 'xy' | 'z', kind: 'step' | 'hold') => data().jog[axis][kind];

/**
 * How far (mm) the position can be off the program after a probe: half a step on X and on Y, as
 * FluidNC takes the position from the step counters.
 */
export const probeSnap = () => Math.hypot(0.5 / data().stepsPerMm.x, 0.5 / data().stepsPerMm.y);

/** Z of a move over the sheet (machine, mm): 1 mm below the top of the travel, clear of the sheet. */
export const moveZ = () => TRAVEL.z[1] - 1;

/** A laser crosshair sits on the torch. */
export const hasLaser = () => profiles.active.equipment.laser;
/** The machine has a THC Kerf can talk to. */
export const hasThc = () => profiles.active.equipment.thc;
/** The digital output that enables it (`M62 P…`). */
export const thcOutput = () => profiles.active.equipment.thcOutput;

/**
 * A rectangle that only fits the table turned, as `w × h` (a sheet saved before X became the
 * long axis, 1000 × 1500): turned to fit, anything else as it is.
 */
export function turnToTable<T extends { w: number; h: number }>(r: T): T {
  const { w: tw, h: th } = tableSize();
  const fits = r.w <= tw && r.h <= th;
  return !fits && r.h <= tw && r.w <= th ? { ...r, w: r.h, h: r.w } : r;
}
