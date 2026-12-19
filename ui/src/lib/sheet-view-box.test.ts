import { describe, expect, it } from 'vitest';
import { numbersFit, smallHeight, smallView, viewBox } from './sheet-view-box';

const sheet = { w: 1000, h: 1500 };
const box = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY });

describe('viewBox', () => {
  it('shows the whole sheet without anything on it', () => {
    expect(viewBox({ sheet, used: [] })).toEqual({ area: box(0, 0, 1000, 1500), zoomed: false });
  });

  it('shows the whole sheet when parts use a third of the height or more', () => {
    const v = viewBox({ sheet, used: [box(20, 20, 300, 500)] });
    expect(v.zoomed).toBe(false);
    expect(v.area).toEqual(box(0, 0, 1000, 1500));
  });

  it('shows the used area plus 50 mm with the corner when it is under a third', () => {
    const v = viewBox({ sheet, used: [box(100, 100, 400, 300), box(500, 50, 700, 200)] });
    expect(v).toEqual({ area: box(0, 0, 750, 350), zoomed: true });
  });

  it('stays on the sheet', () => {
    const v = viewBox({ sheet, used: [box(10, 10, 990, 100)] });
    expect(v.area.maxX).toBe(1000);
  });

  it('keeps the laser cross, torch and probe hole inside', () => {
    const v = viewBox({ sheet, used: [box(100, 100, 400, 300)], keep: [[800, 700]] });
    expect(v.area.maxX).toBeGreaterThanOrEqual(815);
    expect(v.area.maxY).toBeGreaterThanOrEqual(715);
    // Even on an empty sheet a point to keep is no reason to show less than everything it needs.
    expect(viewBox({ sheet, used: [], keep: [[100, 100]] }).area.minX).toBe(0);
  });

  it('shows all on request, and zooms by hand around the centre', () => {
    expect(viewBox({ sheet, used: [box(0, 0, 100, 100)], whole: true }).zoomed).toBe(false);
    const base = viewBox({ sheet, used: [box(0, 0, 400, 200)] }).area;
    const closer = viewBox({ sheet, used: [box(0, 0, 400, 200)], zoom: 2 }).area;
    expect(closer.maxX - closer.minX).toBeCloseTo((base.maxX - base.minX) / 2);
    const out = viewBox({ sheet, used: [box(0, 0, 400, 200)], zoom: 0.01 }).area;
    expect(out).toEqual(box(0, 0, 1000, 1500));
  });
});

describe('smallHeight', () => {
  it('is 120 px at least and grows until a locked block is 24 px high', () => {
    expect(smallHeight(box(0, 0, 500, 300), null)).toBe(120);
    expect(smallHeight(box(0, 0, 500, 300), 200)).toBe(120); // 24 px at 120 px needs 120 mm of 300
    expect(smallHeight(box(0, 0, 1000, 1500), 150)).toBe(220); // capped
    expect(smallHeight(box(0, 0, 1000, 600), 150)).toBe(120);
    expect(smallHeight(box(0, 0, 1000, 1200), 150)).toBe(192);
  });
});

describe('numbersFit', () => {
  it('needs 18 px between two numbers', () => {
    expect(numbersFit([[0, 0], [30, 0]], 0.5)).toBe(false);
    expect(numbersFit([[0, 0], [40, 0]], 0.5)).toBe(true);
    expect(numbersFit([[0, 0]], 1)).toBe(true);
  });
});

describe('smallView', () => {
  it('crops to the job and locked areas, tall enough for the smallest locked block', () => {
    const v = smallView(sheet, box(300, 20, 500, 150), [box(0, 0, 250, 100)]);
    expect(v.view).toEqual(box(0, 0, 550, 200));
    expect(v.height).toBe(120);
    // A tall area with a flat block: 24 px for 20 mm of 400 mm needs 480 px, capped at 220.
    expect(smallView({ w: 1000, h: 3000 }, null, [box(0, 0, 100, 20), box(0, 300, 100, 400)]).height).toBe(220);
  });
  it('shows the whole sheet when it is well used', () => {
    expect(smallView(sheet, box(0, 0, 900, 1400), []).view).toBeNull();
  });
});
