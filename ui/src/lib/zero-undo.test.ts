import { describe, expect, it } from 'vitest';
import { NO_ZERO } from './job/preflight';
import { settle, takeUndo, undoFits, undoLine, undoText } from './zero-undo';

const before = { x: 5.853, y: 25.802, z: -15.8 };
const after = { x: 452, y: 233.5, z: -15.8 };

describe('zero undo', () => {
  it('sets the old offset of the zeroed axes back, without a move', () => {
    expect(undoLine(takeUndo(['x'], before, NO_ZERO))).toBe('G10 L2 P1 X5.853');
    expect(undoLine(takeUndo(['x', 'y'], before, NO_ZERO))).toBe('G10 L2 P1 X5.853 Y25.802');
    expect(undoLine(takeUndo(['z'], { x: 0, y: 0, z: -15.80049 }, NO_ZERO))).toBe('G10 L2 P1 Z-15.8');
  });

  it('fits only once the zero showed and while the offset is still the one it left', () => {
    const u = takeUndo(['x'], before, NO_ZERO);
    expect(undoFits(u, after)).toBe(false); // not taken yet
    const s = settle(u, after);
    expect(undoFits(s, after)).toBe(true);
    expect(undoFits(s, { ...after, x: after.x + 0.0005 })).toBe(true);
    expect(undoFits(s, { ...after, z: -14 })).toBe(false); // a probe or another zero since
    expect(undoFits(s, null)).toBe(false);
    // The first report counts; a later one does not move it.
    expect(settle(s, before).after).toEqual(after);
  });

  it('keeps its own copy of the old offset', () => {
    const wco = { ...before };
    const u = takeUndo(['x'], wco, NO_ZERO);
    wco.x = 99;
    expect(u.before.x).toBe(5.853);
  });

  it('names the axes', () => {
    expect(undoText(['x'])).toBe('X auf null gesetzt');
    expect(undoText(['x', 'y'])).toBe('X und Y auf null gesetzt');
    expect(undoText(['x', 'y', 'z'])).toBe('X, Y und Z auf null gesetzt');
  });
});
