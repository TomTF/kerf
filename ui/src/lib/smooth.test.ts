import { describe, expect, it } from 'vitest';
import { lerp3, snaps } from './smooth';

describe('torch marker smoothing', () => {
  it('moves evenly between two reports and stops at the new one', () => {
    expect(lerp3([0, 0, 0], [10, 20, -4], 0.5)).toEqual([5, 10, -2]);
    expect(lerp3([0, 0, 0], [10, 20, -4], 1.7)).toEqual([10, 20, -4]);
    expect(lerp3([0, 0, 0], [10, 20, -4], -1)).toEqual([0, 0, 0]);
  });
  it('snaps when there is nothing to glide from or the jump is big', () => {
    expect(snaps(null, [1, 1, 1])).toBe(true);
    expect(snaps([0, 0, 0], [3, 4, 0])).toBe(false);
    expect(snaps([0, 0, 0], [300, 0, 0])).toBe(true);
  });
});
