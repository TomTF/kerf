import { describe, expect, it } from 'vitest';
import { lockedForJob, sheetForJob } from './locked-areas';

const used = [{ minX: 0, minY: 0, maxX: 200, maxY: 100, at: 1 }];

describe('lockedForJob', () => {
  it('gives the areas of a straight sheet job, without extra fields', () => {
    expect(lockedForJob(used, { fromSheet: true, rotation: 0 })).toEqual([{ minX: 0, minY: 0, maxX: 200, maxY: 100 }]);
  });
  it('gives none for a file or a turned sheet', () => {
    expect(lockedForJob(used, { fromSheet: false, rotation: 0 })).toEqual([]);
    expect(lockedForJob(used, { fromSheet: true, rotation: 1.5 })).toEqual([]);
  });
});

describe('sheetForJob', () => {
  it('is the sheet from its corner for a straight sheet job, else null', () => {
    expect(sheetForJob({ w: 1000, h: 500 }, { fromSheet: true, rotation: 0 })).toEqual({ minX: 0, minY: 0, maxX: 1000, maxY: 500 });
    expect(sheetForJob({ w: 1000, h: 500 }, { fromSheet: false, rotation: 0 })).toBeNull();
    expect(sheetForJob({ w: 1000, h: 500 }, { fromSheet: true, rotation: 3 })).toBeNull();
  });
});
