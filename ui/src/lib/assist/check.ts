/** Whether a plan makes the part it promises: drawn, solved and read by the CAM core like any sketch. */
import { cam } from '../cam/wasm';
import type { Sketch } from '../sketch/model';
import { check, cutSegments } from '../sketch/pattern';
import { solve } from '../sketch/solve';
import { build, BuildError } from './build';
import { places, type Plan } from './plan';

/** `why` in English, for the model. */
export type Drawn = { sketch: Sketch; ents: number[][] } | { why: string };

export function drawPlan(plan: Plan): Drawn {
  let made: { sketch: Sketch; ents: number[][] };
  try {
    made = build(plan);
  } catch (e) {
    if (e instanceof BuildError) return { why: e.message };
    throw e;
  }
  const s = made.sketch;
  if (!solve(s).ok) return { why: 'The sizes contradict each other.' };
  const want = plan.cutouts.reduce((n, c) => n + places(c), 0);
  try {
    const { parts } = cam.sketch(cutSegments(s));
    const holes = parts.reduce((n, p) => n + p.shape.holes.length, 0);
    if (parts.length !== 1) return { why: 'Some cutouts lie outside the outline.' };
    if (holes !== want) return { why: `The outline holds ${holes} separate cutouts instead of ${want}: some overlap, or lie in one another.` };
  } catch {
    return { why: 'Some shapes cross each other or the outline.' };
  }
  if (check(s).some((f) => f.out.length)) return { why: 'Some repeated cutouts lie outside the outline.' };
  return made;
}
