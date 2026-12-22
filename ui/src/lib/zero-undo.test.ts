import { afterEach, describe, expect, it } from 'vitest';
import { locale } from './i18n/i18n.svelte';
import { NO_ZERO } from './job/preflight';
import { axisList, backAtBefore, probeFailedText, settle, takeUndo, undoBlock, undoLine, undoText, zeroResult } from './zero-undo';

const before = { x: 5.853, y: 25.802, z: -15.8 };
const after = { x: 452, y: 25.802, z: -15.8 };
const wpos = { x: 446.147, y: 207.698, z: 3.8 };
const take = (axes: ('x' | 'y' | 'z')[] = ['x'], at = wpos) => takeUndo(axes, before, at, NO_ZERO, null, 3, 1);

describe('zero undo', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('speaks English', () => {
    locale.lang = 'en';
    expect(undoText(['x', 'y'])).toBe('X and Y set to zero.');
    expect(axisList(['x', 'y', 'z'])).toBe('X, Y and Z');
    expect(probeFailedText('Stopped')).toBe('Probe Z aborted (Stopped). Check the Z zero.');
    expect(undoBlock(take(), { wco: after, idle: true, starts: 3, session: 2 })).toBe('the connection was set up again since');
  });

  it('sets the old offset of the zeroed axes back, without a move', () => {
    expect(undoLine(take(['x']))).toBe('G10 L2 P1 X5.853 G21');
    expect(undoLine(take(['x', 'y']))).toBe('G10 L2 P1 X5.853 Y25.802 G21');
    expect(undoLine(takeUndo(['z'], { x: 0, y: 0, z: -15.80049 }, wpos, NO_ZERO, null, 0, 1))).toBe('G10 L2 P1 Z-15.8 G21');
  });

  it('is offered only for a zero the controller took', () => {
    const u = take();
    expect(zeroResult(u, after, true)).toBe('pending');
    expect(zeroResult(u, null, false)).toBe('pending');
    expect(zeroResult(u, after, false)).toBe('taken');
    // The wait ended without a new offset: rejected (e.g. error 9 in alarm) ...
    expect(zeroResult(u, before, false)).toBe('refused');
    // ... unless the axis stood at zero already.
    expect(zeroResult(take(['x'], { ...wpos, x: 0.0004 }), before, false)).toBe('same');
  });

  it('can be done only at rest, with no job and no other zero since', () => {
    const u = settle(take(), after);
    const ok = { wco: after, idle: true, starts: 3, session: 1 };
    expect(undoBlock(u, ok)).toBeNull();
    expect(undoBlock(u, { ...ok, wco: { ...after, x: after.x + 0.0005 } })).toBeNull();
    expect(undoBlock(u, { ...ok, starts: 4 })).toBe('inzwischen lief ein Job');
    expect(undoBlock(u, { ...ok, session: 2 })).toBe('die Verbindung wurde inzwischen neu aufgebaut');
    expect(undoBlock(u, { ...ok, idle: false })).toBe('die Maschine muss stehen');
    expect(undoBlock(u, { ...ok, wco: { ...after, z: -14 } })).toBe('der Nullpunkt wurde inzwischen geändert');
    expect(undoBlock(take(), ok)).toBe('der Nullpunkt wurde inzwischen geändert'); // not taken yet
  });

  it('lets the sheet rotation follow only once the old offset shows', () => {
    const u = settle(take(), after);
    expect(backAtBefore(u, after)).toBe(false);
    expect(backAtBefore(u, null)).toBe(false);
    expect(backAtBefore(u, { ...before })).toBe(true);
  });

  it('keeps its own copy of the old offset', () => {
    const wco = { ...before };
    const u = takeUndo(['x'], wco, wpos, NO_ZERO, null, 0, 1);
    wco.x = 99;
    expect(u.before.x).toBe(5.853);
  });

  it('names the axes', () => {
    expect(undoText(['x'])).toBe('X auf null gesetzt.');
    expect(undoText(['x', 'y'])).toBe('X und Y auf null gesetzt.');
    expect(axisList(['x', 'y', 'z'])).toBe('X, Y und Z');
  });
});

describe('Z antasten', () => {
  it('undoes the Z offset alone', () => {
    const u = takeUndo(['z'], { x: 5.853, y: 25.802, z: 0 }, { x: 1, y: 2, z: -3 }, NO_ZERO, null, 0, 1);
    expect(undoLine(u)).toBe('G10 L2 P1 Z0 G21');
  });

  it('says why it ended early', () => {
    expect(probeFailedText('Antasten: kein Blech gefunden')).toBe('Z antasten abgebrochen (Antasten: kein Blech gefunden). Z-Nullpunkt prüfen.');
    expect(probeFailedText('Gestoppt')).toBe('Z antasten abgebrochen (Gestoppt). Z-Nullpunkt prüfen.');
    expect(probeFailedText('')).toBe('Z antasten abgebrochen. Z-Nullpunkt prüfen.');
  });
});
