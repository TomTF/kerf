/** For tests only: random sheets, stops and places to go on from. The same seed, the same job. */
import { DEFAULT_OPTIONS } from '../cam/plate.svelte';
import type { CamOptions, CutParams, Placement } from '../cam/types';
import { contourBox } from '../cam/layout';
import { cam } from '../cam/wasm';
import { sourceOf } from '../profile/sources';

export function rng(seed: number): () => number {
  let a = (seed * 0x9e3779b1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface RandomJob {
  text: string;
  cut: CutParams;
  options: CamOptions;
  /** The job is turned on the table by this (degrees). */
  deg: number;
  /** Goes on with this contour (0-based), or null: a job of one contour. */
  index: number;
  /** Where the torch was driven to after the stop, as a share of the travel. */
  at: [number, number];
}

/** Parts in rows on 700 × 500 mm, any cut values of the machine torch that pierce. */
export function randomJob(seed: number): RandomJob {
  const r = rng(seed);
  const mm = (a: number, b: number) => Math.round((a + (b - a) * r()) * 10) / 10;
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)]!;
  const cut = pick(sourceOf('powermax45-sync')!.rows.filter((c) => c.torch === 'Maschinenbrenner' && !c.edgeStart)) as CutParams;
  const options: CamOptions = {
    ...DEFAULT_OPTIONS,
    leadIn: mm(2, 6),
    leadOut: mm(0, 3),
    safeZ: mm(10, 20),
    rapidClearance: pick([0, 5, 10, 20]),
    torchRadius: mm(10, 25),
    slatSpacing: pick([0, 40, 60, 100]),
  };
  const gap = Math.max(10, options.leadIn + cut.kerf + 1.5) + (r() < 0.5 ? 0 : mm(0, 30));
  const parts: Placement[] = [];
  let [x, y, row] = [gap, gap, 0];
  const n = 3 + Math.floor(r() * 7);
  for (let k = 0; k < n; k++) {
    const [w, h] = [mm(50, 220), mm(50, 160)];
    const shape = pick([
      () => cam.shape({ kind: 'rect', w, h, r: r() < 0.5 ? 0 : 8 }),
      () => cam.shape({ kind: 'ring', d: w, dIn: mm(15, w - 20) }),
      () => cam.shape({ kind: 'holePlate', w: w + 40, h: h + 40, r: 5, holeD: mm(8, 25), inset: 22, nx: 2, ny: 1 }),
      () => cam.shape({ kind: 'gusset', a: w, b: h, c: 10 }),
      () => cam.shape({ kind: 'angle', a: w, b: h, t: 20 }),
      () => cam.shape({ kind: 'slot', l: w, w: 30 }),
    ])();
    const b = contourBox(shape.outer);
    if (x + b.maxX - b.minX + gap > 700) [x, y, row] = [gap, y + row + gap, 0];
    if (y + b.maxY - b.minY + gap > 500) break;
    parts.push({ shape, x: x - b.minX, y: y - b.minY, rot: 0, name: `Teil ${k + 1}` });
    x += b.maxX - b.minX + gap;
    row = Math.max(row, b.maxY - b.minY);
  }
  const plan = cam.plan({ name: 'Zufall', parts, cut, options });
  const cuts = plan.toolpaths.length;
  return { text: plan.gcode, cut, options, deg: r() < 0.4 ? 0 : mm(-6, 6), index: 1 + Math.floor(r() * (cuts - 1)), at: [r(), r()] };
}
