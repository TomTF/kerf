import { describe, expect, it } from 'vitest';
import { joinWarnings } from './warnings';

describe('planner warnings joined', () => {
  it('names a repeated text once, with its count, in the order it first came', () => {
    expect(joinWarnings(['Ring: 139 mm', 'Loch zu klein', 'Ring: 139 mm'])).toBe('2 × Ring: 139 mm · Loch zu klein');
    expect(joinWarnings([])).toBe('');
  });
});
