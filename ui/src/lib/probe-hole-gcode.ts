import type { CamOptions, CutParams } from './cam/types';
import { cam } from './cam/wasm';
import type { Pt } from './sheet-shape';

/** The frame around the hole in the planned shape; only the hole is cut (holesOnly). */
const FRAME = 20;

/**
 * The G-code of the test hole: the hole alone, cut as Kerf cuts a hole (lead-in from the middle,
 * pierce, THC as the cut table says), in work coordinates around `centre`. Planned as a ring
 * whose outer contour is not cut (holesOnly), so lead-in, pierce height and feed come from the
 * same planner as every job.
 */
export function probeHoleProgram(f: { centre: Pt; dia: number; cut: CutParams; options: CamOptions }): string {
  const size = f.dia + FRAME;
  const shape = cam.shape({ kind: 'ring', d: size, dIn: f.dia });
  const part = { shape, x: f.centre[0] - size / 2, y: f.centre[1] - size / 2, rot: 0, name: 'Probeloch' };
  return cam.plan({ name: 'Probeloch', parts: [part], cut: f.cut, options: { ...f.options, holesOnly: true } }).gcode;
}
