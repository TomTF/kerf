/**
 * Time of a program's moves with acceleration, planned like FluidNC's (Grbl's) planner: each move
 * accelerates and brakes within its axes' limits, a corner is taken at the speed the junction
 * deviation allows, and every synchronising line (M3, M5, G4, a probe …) lets the machine stop.
 *
 * kerf-cam's `motion.rs` does the same for the time in the program header; both must agree.
 */
import { motionLimits, type MotionLimits } from '../machine-limits';

type V3 = readonly [number, number, number];

/** Highest rate per axis (mm/s). */
const maxRate = (l: MotionLimits): V3 => [l.rateXy / 60, l.rateXy / 60, l.rateZ / 60];
/** Acceleration per axis (mm/s²). */
const maxAccel = (l: MotionLimits): V3 => [l.accelXy, l.accelXy, l.accelZ];

/** One planned move: length (mm), cruise speed (mm/s), acceleration (mm/s²), direction at its ends. */
export interface Block {
  length: number;
  speed: number;
  accel: number;
  start: V3;
  end: V3;
}

/** Smallest `limit / |u_k|` over the axes the unit vector `u` moves: the axis closest to its limit decides. */
function byAxes(u: V3, limit: V3): number {
  let out = Infinity;
  for (let k = 0; k < 3; k++) if (Math.abs(u[k]!) > 1e-9) out = Math.min(out, limit[k]! / Math.abs(u[k]!));
  return out;
}

/** A straight move at `rate` mm/min (Infinity for a rapid: the axes decide); null if it does not move. */
export function lineBlock(from: V3, to: V3, rate: number): Block | null {
  const d: V3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(d[0], d[1], d[2]);
  if (length < 1e-9) return null;
  const u: V3 = [d[0] / length, d[1] / length, d[2] / length];
  const limits = motionLimits();
  return { length, speed: Math.min(rate / 60, byAxes(u, maxRate(limits))), accel: byAxes(u, maxAccel(limits)), start: u, end: u };
}

/**
 * An arc in the XY plane of `length` mm around (cx, cy). A tight arc is slower than its feed:
 * FluidNC splits it into short lines whose corners limit the speed to about √(a·r).
 */
export function arcBlock(from: V3, to: V3, cx: number, cy: number, ccw: boolean, rate: number, length: number): Block | null {
  const r = Math.hypot(from[0] - cx, from[1] - cy);
  if (length < 1e-9 || r < 1e-9) return null;
  const tangent = (p: V3): V3 => {
    const [x, y] = [(p[0] - cx) / r, (p[1] - cy) / r];
    return ccw ? [-y, x, 0] : [y, -x, 0];
  };
  const { rateXy, accelXy } = motionLimits();
  return {
    length,
    speed: Math.min(rate / 60, rateXy / 60, Math.sqrt(accelXy * r)),
    accel: accelXy,
    start: tangent(from),
    end: tangent(to),
  };
}

/** Highest speed (mm/s) from a move ending in direction `a` into one starting in direction `b` (Grbl's junction deviation). */
function junction(a: V3, b: V3): number {
  const cos = -(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
  if (cos > 0.999999) return 0; // reverses
  if (cos < -0.999999) return Infinity; // straight on
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const n = Math.hypot(d[0], d[1], d[2]);
  const limits = motionLimits();
  const accel = byAxes([d[0] / n, d[1] / n, d[2] / n], maxAccel(limits));
  const s = Math.sqrt(0.5 * (1 - cos));
  return Math.sqrt((accel * limits.junctionDeviation * s) / (1 - s));
}

/** Seconds for `length` at up to `speed`, entering at `entry`, leaving at `exit`. */
function trapezoid(length: number, entry: number, exit: number, speed: number, accel: number): number {
  const up = (speed * speed - entry * entry) / (2 * accel);
  const down = (speed * speed - exit * exit) / (2 * accel);
  if (up + down <= length) return (speed - entry) / accel + (speed - exit) / accel + (length - up - down) / speed;
  const peak = Math.max(entry, exit, Math.sqrt((2 * accel * length + entry * entry + exit * exit) / 2));
  return (peak - entry) / accel + (peak - exit) / accel;
}

/** Seconds per move of a chain that starts and ends standing. */
export function chainTimes(blocks: readonly Block[]): number[] {
  const n = blocks.length;
  // Entry speed of each move: at most what the junction allows, then what braking to the end
  // (backward) and accelerating from the start (forward) allow.
  const entry = blocks.map((b, i) => (i === 0 ? 0 : Math.min(junction(blocks[i - 1]!.end, b.start), blocks[i - 1]!.speed, b.speed)));
  let next = 0;
  for (let i = n - 1; i >= 0; i--) {
    const b = blocks[i]!;
    entry[i] = Math.min(entry[i]!, Math.sqrt(next * next + 2 * b.accel * b.length));
    next = entry[i]!;
  }
  for (let i = 0; i + 1 < n; i++) {
    const b = blocks[i]!;
    entry[i + 1] = Math.min(entry[i + 1]!, Math.sqrt(entry[i]! * entry[i]! + 2 * b.accel * b.length));
  }
  return blocks.map((b, i) => trapezoid(b.length, entry[i]!, entry[i + 1] ?? 0, b.speed, b.accel));
}
