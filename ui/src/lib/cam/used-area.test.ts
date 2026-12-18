// The areas a job cut (S1): one per part, holes belong to it, read back from storage.
import { describe, expect, it } from 'vitest';
import { centreIn, cutAreas, cutsIntoUsed, onArea, readUsed, usedLabels } from './used-area';

const box = (minX: number, minY: number, maxX: number, maxY: number) => ({ minX, minY, maxX, maxY });

describe('the areas of a cut job', () => {
  it('one per part, its holes and a part in its ring belong to it, grown by the gap', () => {
    const ring = box(0, 0, 100, 100);
    const hole = box(30, 30, 70, 70);
    const inner = box(35, 35, 65, 65);
    const plate = box(150, 0, 250, 50);
    expect(cutAreas([ring, hole, inner, plate], 10)).toEqual([box(-10, -10, 110, 110), box(140, -10, 260, 60)]);
  });

  it('keeps one of two equal boxes, and both of two that only overlap', () => {
    expect(cutAreas([box(0, 0, 10, 10), box(0, 0, 10, 10)], 0)).toEqual([box(0, 0, 10, 10)]);
    expect(cutAreas([box(0, 0, 10, 10), box(5, 5, 15, 15)], 0).length).toBe(2);
  });
});

describe('a box against an area', () => {
  it('touching is no overlap, a millimetre in is', () => {
    const a = box(0, 0, 100, 100);
    expect(onArea(box(100, 0, 150, 50), a)).toBe(false);
    expect(onArea(box(99, 0, 150, 50), a)).toBe(true);
  });

  it('a part was cut where its middle lies', () => {
    expect(centreIn(box(10, 10, 20, 20), box(0, 0, 30, 30))).toBe(true);
    expect(centreIn(box(25, 10, 45, 20), box(0, 0, 30, 30))).toBe(false);
  });
});

describe('stored areas', () => {
  it('keeps the complete ones with their outlines and drops the rest', () => {
    const good = { ...box(0, 0, 10, 10), at: 5, d: 'M0 0' };
    expect(
      readUsed([good, { ...box(0, 0, 10, 10), at: 'x' }, { ...box(10, 0, 0, 10), at: 1 }, null, 3, { ...box(1, 1, 2, 2), at: 1, d: 7 }]),
    ).toEqual([good, { ...box(1, 1, 2, 2), at: 1 }]);
    expect(readUsed({})).toEqual([]);
  });
});

describe('a job against the locked areas', () => {
  // The cut part 100..200 (centre line) with 10 mm safety distance around it; the old cut's metal
  // reaches 2.2 mm past its centre line (half a 1.4 mm kerf and the 1.5 mm crater).
  const used = [box(90, 90, 210, 210)];
  const reach = 2.2;

  it('cuts into one when a contour reaches the old cut itself', () => {
    expect(cutsIntoUsed([box(150, 150, 250, 250)], used, 10, reach)).toBe(true);
    expect(cutsIntoUsed([box(120, 120, 180, 180)], used, 10, reach)).toBe(true);
  });

  it('a contour touching the old centre line, or inside its kerf and crater, cuts into it', () => {
    expect(cutsIntoUsed([box(200, 100, 300, 200)], used, 10, reach)).toBe(true);
    expect(cutsIntoUsed([box(202, 100, 300, 200)], used, 10, reach)).toBe(true);
    // Just past the old cut's metal: clear.
    expect(cutsIntoUsed([box(202.3, 100, 300, 200)], used, 10, reach)).toBe(false);
  });

  it('not when a lead-in only reaches into the rest of the safety distance, or the job lies beside', () => {
    expect(cutsIntoUsed([box(205, 100, 300, 200)], used, 10, reach)).toBe(false);
    expect(cutsIntoUsed([box(300, 0, 400, 100)], used, 10, reach)).toBe(false);
    expect(cutsIntoUsed([box(0, 0, 50, 50)], [], 10, reach)).toBe(false);
  });
});

describe('the label of a cut', () => {
  const long = (at: number) => `cut ${at} locked`; // 12 characters
  const short = (at: number) => `${at} locked`; // 8 characters
  const used = [
    { ...box(0, 0, 50, 40), at: 1 },
    { ...box(60, 0, 300, 80), at: 1 },
    { ...box(0, 200, 30, 260), at: 2 },
  ];

  it('once per cut, above the upper left of its areas while nothing lies there', () => {
    expect(usedLabels(used, 10, [], long, short)).toEqual([
      { at: 1, text: 'cut 1 locked', x: 0, y: 83.5 },
      { at: 2, text: 'cut 2 locked', x: 0, y: 263.5 },
    ]);
  });

  it('inside the widest area at its top when a part lies above, else below the sheet', () => {
    const parts = [box(0, 85, 100, 140), box(0, 265, 100, 300)];
    const [first, second] = usedLabels(used, 10, parts, long, short, 160);
    expect(first).toEqual({ at: 1, text: 'cut 1 locked', x: 64, y: 68.5 });
    // 30 mm wide: no room for either text inside, a part above: below the sheet, past the corner's label.
    expect(second).toEqual({ at: 2, text: 'cut 2 locked', x: 160, y: -13 });
  });

  it('never over an order number of a new part, inside an area either', () => {
    // A number of a new part reaches into the top of the widest area: the next area takes it.
    const taken = [box(0, 85, 100, 140), box(60, 72, 80, 82)];
    const areas = [{ ...box(0, 0, 50, 40), at: 1 }, { ...box(60, 0, 300, 80), at: 1 }, { ...box(0, 40, 200, 70), at: 1 }];
    expect(usedLabels(areas, 10, taken, long, short)).toEqual([{ at: 1, text: 'cut 1 locked', x: 4, y: 58.5 }]);
  });
});
