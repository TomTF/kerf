import type { Vec3 } from './job/program';

/**
 * Status reports come every 200 ms, so a torch marker drawn at each report jumps. Between two
 * reports the marker moves from where it is shown to the new report, over about one report
 * interval: it lags one report behind and moves evenly. A big jump (reconnect, new zero) snaps.
 */
export const SMOOTH_MS = 200;
export const SNAP_MM = 100;

/** The point between `from` and `to` at fraction `f` (clamped to 0…1). */
export function lerp3(from: Vec3, to: Vec3, f: number): Vec3 {
  const k = Math.min(1, Math.max(0, f));
  return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k];
}

/** Whether the marker should jump straight to `to` instead of gliding there. */
export function snaps(from: Vec3 | null, to: Vec3 | null): boolean {
  if (!from || !to) return true;
  return Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) > SNAP_MM;
}
