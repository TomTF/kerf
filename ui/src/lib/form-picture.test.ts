import { describe, expect, it } from 'vitest';
import { formPicture } from './form-picture';
import type { Pt } from './sheet-shape';

const size = { w: 420, h: 220, pad: 10, foot: 0 };
const four: Pt[] = [
  [0, 0],
  [400, 0],
  [400, 200],
  [0, 200],
];

describe('formPicture', () => {
  it('fits the shape with Y up, point 1 at the lower left', () => {
    const p = formPicture({ points: four, closed: true, here: null, inner: null, probe: null, crossing: null, job: null, size });
    // 400 × 200 mm into 400 × 200 px.
    expect(p.edge).toBe('10,210 410,210 410,10 10,10');
    expect(p.marks.map((k) => k.n)).toEqual([1, 2, 3, 4]);
    // Closed: no line to the crosshair, none back to point 1.
    expect(p.toHere).toBeNull();
    expect(p.closing).toBeNull();
  });

  it('while open: dashed to the crosshair, from there back to point 1', () => {
    const p = formPicture({ points: four.slice(0, 3), closed: false, here: [0, 200], inner: null, probe: null, crossing: null, job: null, size });
    expect(p.toHere).toBe('M410 10L10 10');
    expect(p.closing?.d).toBe('M10 10L10 210');
    expect(p.here).toEqual([10, 10]);
  });

  it('shows a single point with room around it', () => {
    const p = formPicture({ points: [[500, 500]], closed: false, here: null, inner: null, probe: null, crossing: null, job: null, size });
    // 200 mm around it, 1 px/mm: the point in the middle.
    expect(p.marks[0]!.at).toEqual([210, 110]);
    expect(p.closing).toBeNull();
  });

  it('marks where the new line crosses an old one', () => {
    const pts: Pt[] = [...four.slice(0, 3), [200, -100]];
    const p = formPicture({ points: pts, closed: false, here: null, inner: null, probe: null, crossing: { a: 2, b: 0 }, job: null, size });
    // Line 3–4 from (400, 200) to (200, -100) crosses y = 0 at x ≈ 267.
    expect(p.cross!.at[0]).toBeCloseTo(p.marks[0]!.at[0] + (266.7 / 400) * (p.marks[1]!.at[0] - p.marks[0]!.at[0]), 0);
    expect(p.cross!.at[1]).toBeCloseTo(p.marks[0]!.at[1], 0);
  });

  it('draws the job and the probe spot', () => {
    const p = formPicture({
      points: four,
      closed: true,
      here: null,
      inner: null,
      probe: [50, 50],
      crossing: null,
      job: [{ segs: [[[20, 20], [60, 20]]], out: true }],
      size,
    });
    expect(p.probe).toEqual([60, 160]);
    expect(p.job).toEqual([{ d: 'M30 190L70 190', out: true }]);
  });

  it('puts the probe label beside the spot where it covers no cut', () => {
    // A cut right of the spot, through where the label would go first.
    const cut: [Pt, Pt][] = [
      [
        [220, 80],
        [320, 130],
      ],
    ];
    const p = formPicture({ points: four, closed: true, here: null, inner: null, probe: [200, 100], crossing: null, job: [{ segs: cut, out: false }], size });
    expect(p.probeLabel?.anchor).toBe('end');
    const free = formPicture({ points: four, closed: true, here: null, inner: null, probe: [200, 100], crossing: null, job: null, size });
    expect(free.probeLabel?.anchor).toBe('start');
  });

  it('draws a proposed place dashed, as one path', () => {
    const ghost: [Pt, Pt][] = [
      [
        [10, 10],
        [110, 10],
      ],
    ];
    const p = formPicture({ points: four, closed: true, here: null, inner: null, probe: null, crossing: null, job: null, ghost, size });
    expect(p.ghost).toBe('M20 200L120 200');
    expect(formPicture({ points: four, closed: true, here: null, inner: null, probe: null, crossing: null, job: null, size }).ghost).toBeNull();
  });
});
