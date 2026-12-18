import { describe, expect, it } from 'vitest';
import type { Pt } from '../sheet-shape';
import { contoursOutside, contourSegments, convexHull, findFit, place } from './fit';
import { PREVIEW_SHAPE, WIDE_BRACKET } from './fixtures';
import { checkProgram } from './checks';
import { readProgram } from './program';
import { rotateProgram } from './transform';

/** A 300 × 100 plate with a round hole, cut from the work zero. */
const PLATE = [
  'G21 G90',
  'G0 X150 Y30',
  'M3',
  'G2 X150 Y30 I0 J20 F1000',
  'M5',
  'G0 X0 Y0',
  'M3',
  'G1 X300 Y0',
  'G1 X300 Y100',
  'G1 X0 Y100',
  'G1 X0 Y0',
  'M5',
].join('\n');

const rect = (w: number, h: number, x = 0, y = 0): Pt[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

describe('contourSegments', () => {
  it('takes the cuts only, arcs in short steps', () => {
    const segs = contourSegments(readProgram(PLATE));
    expect([...segs.keys()]).toEqual([0, 1]);
    expect(segs.get(1)).toHaveLength(4);
    // A full circle in steps of 5°.
    expect(segs.get(0)!.length).toBe(72);
    const far = Math.max(...segs.get(0)!.map(([a]) => Math.hypot(a[0] - 150, a[1] - 50)));
    expect(far).toBeCloseTo(20);
  });
});

describe('contoursOutside', () => {
  const p = readProgram(PLATE);
  it('names the contours over the margin', () => {
    expect(contoursOutside(p, 0, [20, 20], rect(400, 200), 10)).toEqual([]);
    // Moved right: the outline reaches over the edge, the hole stays inside.
    expect(contoursOutside(p, 0, [150, 20], rect(400, 200), 10)).toEqual([1]);
    // Turned by 90°: the plate stands up, out of a low sheet.
    expect(contoursOutside(p, 90, [150, 40], rect(400, 200), 10)).toEqual([0, 1]);
  });
});

describe('convexHull', () => {
  it('drops inner points', () => {
    expect(convexHull([...rect(10, 10), [5, 5], [2, 8]])).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
  });
});

describe('findFit', () => {
  const pts = [...contourSegments(readProgram(PLATE)).values()].flat().flat();

  it('keeps the turn when the file fits as it is, and finds room', () => {
    const f = findFit(pts, rect(500, 300), 10, 5)!;
    expect(f.kind).toBe('fits');
    expect(f.rot).toBe(0);
    for (const p of pts) {
      const [x, y] = place(p, f.rot, f.zero);
      expect(x).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(y).toBeLessThanOrEqual(290 + 1e-6);
    }
  });

  it('turns the file by 90° into a tall sheet', () => {
    const f = findFit(pts, rect(160, 500), 10, 5)!;
    expect(f.kind).toBe('fits');
    expect([90, 270]).toContain(f.rot);
  });

  it('says how much is missing, and whether 5 mm would do', () => {
    const tight = findFit(pts, rect(312, 112), 10, 5)!;
    expect(tight.kind).toBe('none');
    if (tight.kind === 'none') {
      expect(tight.missing).toBe(4);
      expect(tight.small).toBe(true);
    }
    const short = findFit(pts, rect(280, 300), 10, 5)!;
    expect(short.kind).toBe('none');
    if (short.kind === 'none') {
      // Stood up it touches the front and back edge: the whole margin is missing.
      expect(short.small).toBe(false);
      expect(short.missing).toBe(10);
    }
  });

  it('uses the slanted edge of a triangle', () => {
    const tri: Pt[] = [
      [0, 0],
      [900, 0],
      [0, 900],
    ];
    const f = findFit(pts, tri, 10, 5)!;
    expect(f.kind).toBe('fits');
    expect(contoursOutside(readProgram(PLATE), f.rot, f.zero, tri, 10)).toEqual([]);
  });

  it('shows M9d with the preview bracket on the preview shape: a few mm missing, 5 mm margin would do', () => {
    const bracket = [...contourSegments(readProgram(WIDE_BRACKET)).values()].flat().flat();
    const f = findFit(bracket, PREVIEW_SHAPE, 10, 5)!;
    expect(f.kind).toBe('none');
    if (f.kind === 'none') expect(f.small).toBe(true);
    // "Rand auf 5 mm": then it fits (M9d, "Lage übernehmen").
    expect(findFit(bracket, PREVIEW_SHAPE, 5, 5)?.kind).toBe('fits');
  });

  it('the place found holds once the job turns it: the rotated file at that zero is inside', () => {
    // What "Lage übernehmen" does: the zero at f.zero, job.setRotation(f.rot) (rotateProgram).
    const poly = rect(160, 500, 200, 100);
    const f = findFit([...contourSegments(readProgram(PLATE)).values()].flat().flat(), poly, 10, 5)!;
    expect(f.kind).toBe('fits');
    if (f.kind !== 'fits') return;
    expect([90, 270]).toContain(f.rot);
    const turned = readProgram(rotateProgram(PLATE, f.rot).text);
    expect(contoursOutside(turned, 0, f.zero, poly, 10)).toEqual([]);
    expect(contoursOutside(readProgram(PLATE), 0, f.zero, poly, 10)).not.toEqual([]);
  });

  it('the preview bracket is a valid file (M9d shows its fit, not a job error)', () => {
    const errors = checkProgram(readProgram(WIDE_BRACKET), [180, 200, -80]).findings.filter((x) => x.level === 'error');
    expect(errors).toEqual([]);
  });
});
