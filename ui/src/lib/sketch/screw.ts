/**
 * "Loch für Schraube" (Design-Konzept 20b): the hole a metric screw goes through (ISO 273, medium),
 * and the core hole a regular thread is tapped into (DIN 13 / ISO 2306 drill sizes).
 */
export type ScrewUse = 'through' | 'thread';

export interface Screw {
  m: number;
  through: number;
  thread: number;
}

export const SCREWS: readonly Screw[] = [
  { m: 4, through: 4.5, thread: 3.3 },
  { m: 5, through: 5.5, thread: 4.2 },
  { m: 6, through: 6.6, thread: 5 },
  { m: 8, through: 9, thread: 6.8 },
  { m: 10, through: 11, thread: 8.5 },
  { m: 12, through: 13.5, thread: 10.2 },
  { m: 16, through: 17.5, thread: 14 },
  { m: 20, through: 22, thread: 17.5 },
  { m: 24, through: 26, thread: 21 },
];

/** The screw a hole of this diameter is for already, if any. A round size such as ⌀ 14 was hardly meant as a core hole. */
export function screwOf(d: number): { m: number; use: ScrewUse } | null {
  for (const use of ['through', 'thread'] as const) {
    const s = use === 'thread' && Number.isInteger(d) ? undefined : SCREWS.find((x) => Math.abs(x[use] - d) < 0.05);
    if (s) return { m: s.m, use };
  }
  return null;
}

/** Plasma cuts a hole cleanly from about the sheet's thickness on (kerf-cam says so of any smaller one). */
export const tooSmall = (d: number, thickness: number): boolean => d < thickness - 1e-9;
