import type { Box } from './program';

/** The rectangle `b` (work mm) at height `z`, torch off: up first, then round it once. */
export function frameLines(b: Box, z: number): string[] {
  return [
    'G90 G21 G54',
    `G0 Z${n(z)}`,
    `G0 X${n(b.minX)} Y${n(b.minY)}`,
    `G0 X${n(b.maxX)}`,
    `G0 Y${n(b.maxY)}`,
    `G0 X${n(b.minX)}`,
    `G0 Y${n(b.minY)}`,
  ];
}

function n(v: number): string {
  return String(Math.round(v * 1000) / 1000);
}
