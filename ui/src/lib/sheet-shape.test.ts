import { describe, expect, it } from 'vitest';
import {
  closesAt,
  closingCrossing,
  edgeDist,
  insetPolygon,
  insideMargin,
  laserPoint,
  lastLineCrossing,
  probeSpot,
  repeatsLast,
  sheetCutMargin,
  shapeProblem,
  signedArea,
  type Pt,
} from './sheet-shape';

const square: Pt[] = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];
const ell: Pt[] = [
  [0, 0],
  [400, 0],
  [400, 150],
  [150, 150],
  [150, 400],
  [0, 400],
];

describe('laserPoint', () => {
  it('adds the laser offset to the torch position', () => {
    expect(laserPoint({ x: 452, y: 233.5 }, { x: 0, y: 0 })).toEqual([452, 233.5]);
    expect(laserPoint({ x: 452, y: 233.5 }, { x: -38.5, y: 12 })).toEqual([413.5, 245.5]);
  });
});

describe('closing', () => {
  it('closes near point 1 with at least three points', () => {
    expect(closesAt(square.slice(0, 2), [1, 1])).toBe(false);
    expect(closesAt(square.slice(0, 3), [3, 3])).toBe(true);
    expect(closesAt(square.slice(0, 3), [4, 4])).toBe(false);
    expect(closesAt([], [0, 0])).toBe(false);
  });
});

describe('crossing lines', () => {
  it('finds the new line crossing an old one (M9c: line 4–5 crosses line 1–2)', () => {
    const pts: Pt[] = [
      [0, 0],
      [200, 0],
      [260, 80],
      [180, 160],
      [50, -20],
    ];
    expect(lastLineCrossing(pts)).toEqual({ a: 3, b: 0 });
    expect(lastLineCrossing(pts.slice(0, 4))).toBeNull();
    expect(shapeProblem(pts)).toBe('cross');
  });

  it('lets adjoining lines meet at their point', () => {
    expect(lastLineCrossing(square)).toBeNull();
    expect(shapeProblem(square)).toBeNull();
  });

  it('checks the closing line too', () => {
    // The closing line 4–1 crosses line 2–3; the lines drawn so far do not cross.
    const open: Pt[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [200, 50],
    ];
    expect(lastLineCrossing(open)).toBeNull();
    expect(closingCrossing(open)).toEqual({ a: 3, b: 1 });
    expect(shapeProblem(open)).toBe('cross');
  });

  it('wants three points and an area', () => {
    expect(shapeProblem(square.slice(0, 2))).toBe('few');
    expect(
      shapeProblem([
        [0, 0],
        [100, 0],
        [200, 0.1],
      ]),
    ).toBe('flat');
  });
});

describe('insetPolygon', () => {
  it('moves a square 10 mm inward, whichever way it was traced', () => {
    const r = insetPolygon(square.toReversed(), 10)!;
    expect(r.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
    ]);
    expect(signedArea(r)).toBeGreaterThan(0);
  });

  it('keeps out of the inner corner of an L', () => {
    const r = insetPolygon(ell, 10)!;
    expect(r).toHaveLength(6);
    expect(r[3]!.map(Math.round)).toEqual([140, 140]);
    expect(r[2]!.map(Math.round)).toEqual([390, 140]);
  });

  it('gives up when the margin eats the shape', () => {
    expect(insetPolygon(square, 50)).toBeNull();
    expect(insetPolygon(square, 60)).toBeNull();
  });
});

describe('inside with margin', () => {
  it('needs the margin to the edge', () => {
    expect(insideMargin([50, 50], square, 10)).toBe(true);
    expect(insideMargin([5, 50], square, 10)).toBe(false);
    expect(insideMargin([200, 200], ell, 10)).toBe(false);
    expect(edgeDist([300, 140], ell)).toBeCloseTo(10);
    expect(edgeDist([140, 140], ell)).toBeCloseTo(Math.SQRT2 * 10);
  });

  it('puts the probe spot inside the margin, near the first part', () => {
    expect(probeSpot(ell, 10, [50, 50])).toEqual([50, 50]);
    // Wanted in the notch: the nearest grid point inside.
    const p = probeSpot(ell, 10, [300, 300])!;
    expect(insideMargin(p, ell, 10)).toBe(true);
    const far = probeSpot(
      [
        [0, 0],
        [15, 0],
        [15, 15],
      ],
      10,
      null,
    );
    expect(far).toBeNull();
  });

  it('keeps the probe spot off the cuts', () => {
    // The first pierce lies on a cut: the spot moves at least 15 mm away from it.
    const cut: [Pt, Pt][] = [
      [
        [0, 50],
        [400, 50],
      ],
    ];
    const p = probeSpot(ell, 10, [50, 50], cut, 15)!;
    expect(Math.abs(p[1] - 50)).toBeGreaterThanOrEqual(15);
    expect(insideMargin(p, ell, 10)).toBe(true);
  });
});

describe('repeatsLast', () => {
  it('takes a second tap on the same spot for a double tap', () => {
    expect(repeatsLast([[10, 10]], [10.4, 10.3])).toBe(true);
    expect(repeatsLast([[10, 10]], [12, 10])).toBe(false);
    expect(repeatsLast([], [0, 0])).toBe(false);
  });
});

describe('sheetCutMargin', () => {
  const cut = { clearance: 7, leadIn: 4, kerf: 1.5, crater: 1.5 };
  it('lets the lead-in and half the kerf into the margin, with 0.5 mm to spare', () => {
    expect(sheetCutMargin({ ...cut, margin: 10 })).toBeCloseTo(4.75);
  });
  it('never lets a cut onto the edge, also with a small margin', () => {
    expect(sheetCutMargin({ ...cut, margin: 5 })).toBeCloseTo(2.25);
    expect(sheetCutMargin({ ...cut, margin: 0 })).toBeCloseTo(2.25);
  });
});

