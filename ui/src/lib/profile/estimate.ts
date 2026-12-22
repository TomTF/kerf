/**
 * Estimated cut values for a plasma source Kerf has no chart for: something to start a test cut
 * from, by material, thickness and the current of the nozzle. Never checked; the operator's own
 * values take their place.
 *
 * Where they come from: in Hypertherm's SYNC charts (45 to 105 A, sources/*.json) the feed follows
 * the amps per mm of thickness, `c · (A/mm)^n`, to about ±30 %. The estimate takes 70 % of that: a
 * simpler torch cuts slower, and too slow only leaves dross while too fast does not cut through.
 */
import type { CutParams } from '../cam/types';
import { OWN_TORCH, type MATERIALS } from './read';

const FEED: Record<(typeof MATERIALS)[number], { c: number; n: number }> = {
  Baustahl: { c: 78.6, n: 1.41 },
  Edelstahl: { c: 46.8, n: 1.6 },
  Aluminium: { c: 96.2, n: 1.38 },
};
const SLOWER = 0.7;
const MAX_FEED = 6000;
/** Amps per mm: below, the sheet is too thick to pierce; above, too thin for the nozzle. */
const PIERCES = 5;
const THIN = 50;
const THICKNESSES = [0.5, 0.8, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];
/** An arc the machine does not hear about takes about this long to ignite (s). */
const IGNITION = 0.5;

/** A chart counts the pierce delay from the burning arc: without arc OK the time to ignite comes on top. */
export const withIgnition = (rows: readonly CutParams[]): CutParams[] => rows.map((r) => ({ ...r, pierceDelay: to(0.01, r.pierceDelay + IGNITION) }));

const to = (step: number, v: number) => Math.round(Math.round(v / step) * step * 100) / 100;

/** The rows for the nozzle `key` at `amps`; `arcOk`: the machine waits for the arc by itself. */
export function estimateRows(key: string, amps: number, arcOk: boolean): CutParams[] {
  const fits = THICKNESSES.filter((t) => amps / t >= PIERCES && amps / t <= THIN);
  return Object.entries(FEED).flatMap(([material, { c, n }]) =>
    fits.map((thickness): CutParams => {
      const feed = Math.min(MAX_FEED, SLOWER * c * (amps / thickness) ** n);
      return {
        torch: OWN_TORCH,
        cartridge: key,
        material,
        thickness,
        current: amps,
        feed: to(feed < 1000 ? 10 : 50, feed),
        // A shielded or drag torch: about 1.5 mm above the sheet, pierced from further up.
        pierceHeight: thickness < 10 ? 3.8 : 5,
        pierceDelay: to(0.1, 0.2 + 0.07 * thickness + (arcOk ? 0 : IGNITION)),
        cutHeight: 1.5,
        kerf: to(0.1, 0.85 + 0.0135 * amps + 0.015 * thickness),
        volts: Math.round(115 + 1.2 * thickness + (material === 'Aluminium' ? 5 : 0)),
        checked: false,
      };
    }),
  );
}
