import { describe, expect, it } from 'vitest';
import { sheetPicture } from './sheet-picture';

const size = { w: 120, h: 84, pad: 6, foot: 0 };
const pts = (s: string) => s.split(' ').map((p) => p.split(',').map(Number));

describe('sheetPicture', () => {
  it('draws the sheet with its front edge at the bottom and the corner at its left', () => {
    const p = sheetPicture({ sheet: { w: 1500, h: 1000 }, job: null, rotation: 0, point2: null, size });
    // 1500 × 1000 into 108 × 72: the height decides, 0.072 px/mm.
    expect(pts(p.sheet)).toEqual([
      [6, 78],
      [114, 78],
      [114, 6],
      [6, 6],
    ]);
    expect(p.corner).toEqual([6, 78]);
    expect(p.job).toBeNull();
    expect(p.legs).toBe('M6 67.9L6 78L16.1 78');
    // Straight: no angle, no points.
    expect(p.angle).toBeNull();
    expect(p.point2).toBeNull();
  });

  it('puts the job outline on the sheet, from the corner', () => {
    const p = sheetPicture({ sheet: { w: 1500, h: 1000 }, job: { minX: 0, minY: 0, maxX: 750, maxY: 500 }, rotation: 0, point2: null, size });
    expect(pts(p.job!)).toEqual([
      [6, 78],
      [60, 78],
      [60, 42],
      [6, 42],
    ]);
  });

  it('turns sheet and job around the corner for a rotated sheet', () => {
    const p = sheetPicture({ sheet: { w: 1000, h: 500 }, job: { minX: 0, minY: 0, maxX: 500, maxY: 100 }, rotation: 22.4, point2: null, size });
    const sheet = pts(p.sheet);
    // The front right corner lies higher than the corner, the back left one further left.
    expect(sheet[1]![1]).toBeLessThan(p.corner[1]);
    expect(sheet[3]![0]).toBeLessThan(p.corner[0]);
    // Everything fits the picture.
    for (const [x, y] of [...sheet, ...pts(p.job!)]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(size.w);
      expect(y).toBeGreaterThanOrEqual(size.pad - 0.1);
      expect(y).toBeLessThanOrEqual(size.h - size.pad + 0.1);
    }
    // The job's front edge runs along the sheet's.
    const job = pts(p.job!);
    const slope = (a: number[], b: number[]) => (b[1]! - a[1]!) / (b[0]! - a[0]!);
    expect(slope(job[0]!, job[1]!)).toBeCloseTo(slope(sheet[0]!, sheet[1]!), 1);
  });

  it('keeps a job larger than the sheet in view', () => {
    const p = sheetPicture({ sheet: { w: 500, h: 500 }, job: { minX: -10, minY: 0, maxX: 1000, maxY: 200 }, rotation: 0, point2: null, size });
    for (const [x] of pts(p.job!)) expect(x).toBeLessThanOrEqual(size.w);
  });

  it('shows the angle of a turned sheet against the X axis, and point 2 on the front edge', () => {
    const p = sheetPicture({ sheet: { w: 1000, h: 500 }, job: null, rotation: 22.4, point2: 400, size: { ...size, foot: 14 } });
    const [cx, cy] = p.corner;
    // Point 2 lies up and to the right of the corner, along the turned edge.
    const [x2, y2] = p.point2!;
    expect(Math.atan2(cy - y2, x2 - cx) * (180 / Math.PI)).toBeCloseTo(22.4, 0);
    // The X axis runs flat from the corner; its number sits between the axis and the edge.
    expect(p.angle!.axis).toMatch(new RegExp(`^M${cx} ${cy}L[\\d.]+ ${cy}$`));
    expect(p.angle!.label[1]).toBeLessThan(cy);
    // The labels below keep their room.
    for (const [, y] of pts(p.sheet)) expect(y).toBeLessThanOrEqual(84 - 6 - 14 + 0.1);
    // Turned the other way, the arc bends down.
    const cw = sheetPicture({ sheet: { w: 1000, h: 500 }, job: null, rotation: -22.4, point2: null, size });
    expect(cw.angle!.label[1]).toBeGreaterThan(cw.corner[1]);
  });
});
