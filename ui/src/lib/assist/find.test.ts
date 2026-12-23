import { describe, expect, it } from 'vitest';
import { seek } from './find';

describe('a size from the photo in the drawing', () => {
  const labels = ['75', 'R5', '25', '40', 'Ø9', '5', '45°', '3 × 20 = 60', '12,5'];
  const found = (raw: string) => [...seek(raw, [1]).labels(labels)];
  it('is found by its number and its sign', () => {
    expect(found('75')).toEqual(['75']);
    expect(found('R5')).toEqual(['R5']);
    expect(found('5')).toEqual(['5']);
    expect(found('4x ⌀9')).toEqual(['Ø9']);
    expect(found('45°')).toEqual(['45°']);
    expect(found('12.5')).toEqual(['12,5']);
  });
  it('a diameter written without its sign is one all the same, an angle is not', () => {
    expect(found('9')).toEqual(['Ø9']);
    expect(found('45')).toEqual([]);
  });
  it('the step and the whole of a row count, how many there are does not', () => {
    expect(found('20')).toEqual(['3 × 20 = 60']);
    expect(found('60')).toEqual(['3 × 20 = 60']);
    expect(found('3')).toEqual([]);
  });
  it('sides are meant by plain numbers only', () => {
    expect(seek('120', []).side(120)).toBe(true);
    expect(seek('R120', []).side(120)).toBe(false);
    expect(seek('M10', []).side(10)).toBe(false);
  });
});
