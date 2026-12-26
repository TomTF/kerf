/**
 * Changes tried on a copy first: "Rundum größer oder kleiner" and "Loch für Schraube" show what
 * they would give beside the sketch as it is, until "Übernehmen".
 */
import { around, type AroundAs } from './around';
import { addCon, alike, carrier, entity, type Sketch } from './model';
import { SCREWS, type ScrewUse } from './screw';
import { solve } from './solve';

export type Trial =
  | { kind: 'around'; of: number[]; dir: 1 | -1; d: number; as: AroundAs }
  /** `m` null: no screw chosen yet. `mark`: only marked, to be drilled. */
  | { kind: 'screw'; id: number; use: ScrewUse; m: number | null; mark: boolean };

/** The sketch with the change, and the elements it is about. */
export interface Draft {
  s: Sketch;
  ents: number[];
}

/** The hole a screw needs (mm). */
export const holeFor = (t: Extract<Trial, { kind: 'screw' }>): number | null => SCREWS.find((x) => x.m === t.m)?.[t.use] ?? null;

/** What the trial would give; null when that cannot be. */
export function draftOf(now: Sketch, t: Trial): Draft | null {
  const s = JSON.parse(JSON.stringify(now)) as Sketch;
  if (t.kind === 'around') {
    const ents = around(s, t.of, t.dir * t.d, t.as);
    return ents && solve(s, { count: false }).ok ? { s, ents } : null;
  }
  const ents = alike(s, t.id);
  const d = holeFor(t);
  if (d === null) return { s, ents };
  setRadius(s, t.id, d / 2);
  mark(s, ents, t.mark);
  return solve(s, { count: false }).ok ? { s, ents } : null;
}

export function setRadius(s: Sketch, id: number, value: number) {
  const old = carrier(s, id, 'radius');
  s.cons = s.cons.filter((c) => c !== old);
  addCon(s, { kind: 'radius', e: old?.e ?? id, value });
}

/** "Nur anzeichnen" for these circles, or cut again. */
export function mark(s: Sketch, ids: number[], on: boolean) {
  for (const id of ids) {
    const e = entity(s, id);
    if (e?.kind !== 'circle') continue;
    if (on) e.mark = true;
    else delete e.mark;
  }
}
