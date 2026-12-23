import { describe, expect, it } from 'vitest';
import { bytesOf, fitted } from './photo';

describe('a photo', () => {
  it('is made smaller by its longest side, and never larger', () => {
    expect(fitted(4032, 3024)).toEqual({ width: 2000, height: 1500 });
    expect(fitted(3024, 4032)).toEqual({ width: 1500, height: 2000 });
    expect(fitted(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitted(9000, 2)).toEqual({ width: 2000, height: 1 });
  });
  it('goes to the app core without the head of its address', () => {
    expect(bytesOf({ url: 'data:image/jpeg;base64,/9j/AA', width: 1, height: 1 })).toBe('/9j/AA');
  });
});
