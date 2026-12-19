import { describe, expect, it } from 'vitest';
import type { ZeroFacts } from './job/preflight';
import {
  canAlign,
  holeTargets,
  outsideTravel,
  partAngle,
  probeTarget,
  standsAt,
  tourLines,
  tourMissing,
  tourState,
  zeroForKind,
  type TourFacts,
  type TourRecord,
} from './holes-setup';

const box = (x: number, y: number, r: number) => ({ bbox: { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r } });

describe('hole pattern at the machine', () => {
  const base: TourFacts = { job: 100, zero: 200, text: 'a', rotation: 0, record: null, first: null, touring: false };
  const rec = (over: Partial<TourRecord> = {}): TourRecord => ({ job: 100, zero: 200, text: 'a', rotation: 0, at: 250, ...over });

  it('knows the tour per job and reference', () => {
    expect(tourState(base)).toBe('open');
    expect(tourState({ ...base, touring: true })).toBe('touring');
    expect(tourState({ ...base, record: rec() })).toBe('done');
    expect(tourState({ ...base, record: rec({ at: null }) })).toBe('skipped');
    // A new reference (the next part, or "Neu setzen") wants it again …
    expect(tourState({ ...base, zero: 300, record: rec() })).toBe('open');
    // … unless the first part of this job was toured: then it is optional.
    expect(tourState({ ...base, zero: 300, record: rec(), first: 100 })).toBe('first');
    // Another job knows nothing of it.
    expect(tourState({ ...base, job: 101, record: rec(), first: 100 })).toBe('open');
    // No reference yet: nothing toured.
    expect(tourState({ ...base, zero: null, record: rec({ zero: null }) })).toBe('open');
    expect(tourMissing('open')).toBe(true);
    expect(tourMissing('skipped')).toBe(true);
    expect(tourMissing('done')).toBe(false);
    expect(tourMissing('first')).toBe(false);
  });

  it('forgets the tour for other holes or after "Ausrichten" turned them', () => {
    expect(tourState({ ...base, text: 'b', record: rec() })).toBe('open');
    expect(tourState({ ...base, rotation: 1.2, record: rec() })).toBe('open');
    expect(tourState({ ...base, rotation: 1.2, record: rec({ rotation: 1.2 }) })).toBe('done');
  });

  describe('zeros of the other kind do not count', () => {
    const facts = (x: number | null): ZeroFacts => ({ zTop: false, zero: { x, y: x, z: 50 }, unhomed: false, cutAt: null, doneAt: null, restAfter: null });

    it('a hole pattern after a sheet corner: the corner is no reference', () => {
      expect(zeroForKind(facts(100), true, null).zero).toEqual({ x: null, y: null, z: 50 });
      expect(zeroForKind(facts(100), true, 90).zero).toEqual({ x: null, y: null, z: 50 });
      // Its own "Bezug hier".
      expect(zeroForKind(facts(100), true, 100)).toEqual(facts(100));
    });

    it('a sheet after a hole pattern: the reference is no corner', () => {
      expect(zeroForKind(facts(100), false, 100).zero).toEqual({ x: null, y: null, z: 50 });
      expect(zeroForKind(facts(120), false, 100)).toEqual(facts(120));
      expect(zeroForKind(facts(120), false, null)).toEqual(facts(120));
    });

    it('a reference measured with another laser offset counts for neither', () => {
      // "Bezug hier", then the laser offset changed: the hole job's reference is open …
      expect(zeroForKind(facts(100), true, 100, false).zero).toEqual({ x: null, y: null, z: 50 });
      // … and a sheet job does not take it as its corner either.
      expect(zeroForKind(facts(100), false, 100, false).zero).toEqual({ x: null, y: null, z: 50 });
      // A corner set later counts for the sheet as before.
      expect(zeroForKind(facts(120), false, 100, false)).toEqual(facts(120));
    });

    it('nothing set stays nothing set', () => {
      expect(zeroForKind(facts(null), true, null)).toEqual(facts(null));
    });
  });

  it('puts the crosshair on every hole middle, in cut order, from the work offset', () => {
    // Work zero at machine 100/50, the laser 40 mm right of and 10 mm behind the torch.
    const t = holeTargets([box(25, 20, 6), box(75, 20, 6)], { x: 100, y: 50 }, { x: 40, y: 10 });
    expect(t).toEqual([
      [85, 60],
      [135, 60],
    ]);
    expect(tourLines(t, 99)).toEqual(['G90 G21', 'G53 G0 Z99', 'G53 G0 X85 Y60', 'G4 P1.5', 'G53 G0 X135 Y60', 'G4 P1.5']);
  });

  it('names the first hole the torch cannot reach for the laser', () => {
    expect(outsideTravel([[10, 10], [500, 700]])).toBeNull();
    // Reference near the left end of the travel, laser 40 mm right of the torch: hole 2 is out.
    expect(outsideTravel(holeTargets([box(50, 20, 6), box(-30, 20, 6)], { x: 20, y: 50 }, { x: 40, y: 0 }))).toBe(1);
    expect(outsideTravel([[10, 1600]])).toBe(0);
  });

  it('probes the surface with the torch over the first hole', () => {
    expect(probeTarget([box(25, 20, 6), box(75, 20, 6)], { x: 100, y: 50 })).toEqual([125, 70]);
    expect(probeTarget([], { x: 100, y: 50 })).toBeNull();
    expect(standsAt([125, 70], [125.05, 70])).toBe(true);
    expect(standsAt([125, 70], [130, 70])).toBe(false);
    expect(standsAt([125, 70], null)).toBe(false);
  });

  it('takes the angle of the front edge from the reference and a second point', () => {
    const r = partAngle([100, 50], [300, 50 + 200 * Math.tan((2 * Math.PI) / 180)]);
    expect(r.error).toBeNull();
    expect(r.deg).toBeCloseTo(2);
    expect(partAngle([100, 50], [105, 50]).error?.kind).toBe('close');
  });

  it('aligns only with the reference on the front edge', () => {
    expect(canAlign('corner')).toBe(true);
    // A circle centre lies off the edge: point 1 would measure a wrong angle.
    expect(canAlign('centre')).toBe(false);
    expect(canAlign('point')).toBe(false);
  });
});
