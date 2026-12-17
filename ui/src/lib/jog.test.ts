import { describe, expect, it } from 'vitest';
import { holdJog, stepJog, zeroHere } from './jog';

describe('jog', () => {
  it('builds step jogs with axis feed', () => {
    expect(stepJog('x', -1, 10)).toBe('$J=G91 G21 X-10 F2000');
    expect(stepJog('z', 1, 0.1)).toBe('$J=G91 G21 Z0.1 F500');
  });

  it('holds towards the soft limit, never beyond', () => {
    expect(holdJog('x', 1, { x: 900, y: 0, z: 0 })).toBe('$J=G91 G21 X99.5 F3000');
    expect(holdJog('z', -1, { x: 0, y: 0, z: -40 })).toBe('$J=G91 G21 Z-59.5 F800');
    expect(holdJog('y', -1, { x: 0, y: 0.2, z: 0 })).toBeNull();
    expect(holdJog('y', 1, null)).toBe('$J=G91 G21 Y1500 F3000');
  });

  it('sets work zero on the chosen axes', () => {
    expect(zeroHere(['x', 'y'])).toBe('G10 L20 P1 X0 Y0');
  });
});
