import { afterEach, describe, expect, it } from 'vitest';
import { locale } from '../i18n/i18n.svelte';
import { checkProgram, type Finding } from './checks';
import { PLATE_WITH_HOLE } from './fixtures';
import { errorLine, previewNext, reachedEnd, resumeOffer, watchHint, watchStep } from './preview';
import { readProgram } from './program';

const travel: Finding = { level: 'error', text: 'X verlässt den Verfahrweg', fix: 'zero' };
const probe: Finding = { level: 'error', text: 'Kontur 1: Zündung ohne vorheriges Antasten.', fix: 'sheet' };
const zTop: Finding = { level: 'error', text: 'Z-Nullpunkt liegt nicht auf dem Blech.', fix: 'zeroZ' };

describe('previewNext', () => {
  it('goes on without errors', () => {
    expect(previewNext([], true)).toBe('go');
    expect(previewNext([], false)).toBe('go');
  });

  it('sends errors the zero can fix to the machine', () => {
    expect(previewNext([travel, travel], true)).toBe('zero');
    expect(previewNext([travel], false)).toBe('zero');
  });

  it('sends a Z zero error to "Z antasten", after the X/Y zero when both are wrong', () => {
    expect(previewNext([zTop], true)).toBe('zeroZ');
    expect(previewNext([zTop], false)).toBe('zeroZ');
    expect(previewNext([zTop, travel], true)).toBe('zero');
    expect(previewNext([zTop, probe], true)).toBe('sheet');
  });

  it('sends other errors back to the sheet, or nowhere for a file', () => {
    expect(previewNext([travel, probe], true)).toBe('sheet');
    expect(previewNext([probe], false)).toBe('stuck');
  });
});

describe('errorLine', () => {
  it('shows the first error and counts the others', () => {
    expect(errorLine([])).toBe('');
    expect(errorLine([travel])).toBe('X verlässt den Verfahrweg');
    expect(errorLine([travel, probe])).toBe('X verlässt den Verfahrweg (und 1 weiterer Fehler)');
    expect(errorLine([travel, probe, probe])).toBe('X verlässt den Verfahrweg (und 2 weitere Fehler)');
  });
});

describe('reachedEnd', () => {
  it('counts the end, played or dragged, never an empty program', () => {
    expect(reachedEnd(10, 10)).toBe(true);
    expect(reachedEnd(12, 10)).toBe(true);
    expect(reachedEnd(9.99, 10)).toBe(false);
    expect(reachedEnd(0, 0)).toBe(false);
  });
});

describe('who can fix a check error', () => {
  const p = readProgram(PLATE_WITH_HOLE);

  it('a job that fits the table but not at this zero: the zero', () => {
    const errors = checkProgram(p, [1490, 10, -15]).findings.filter((f) => f.level === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((f) => f.fix === 'zero')).toBe(true);
    expect(errors[0]!.text).toMatch(/^X verlässt den Verfahrweg \(1488 … 1540 mm/);
  });

  it('a Z out of travel: the Z zero', () => {
    // Probed too high: the job's heights no longer fit below the top.
    const errors = checkProgram(p, [10, 10, -5]).findings.filter((f) => f.level === 'error');
    expect(errors.map((f) => f.fix)).toEqual(['zeroZ']);
    // The case from the simulator: X/Y set, Z0 still at the top after homing. Not set yet is no
    // error: on to the machine, where "Oberfläche antasten" sets it before the start.
    const top = checkProgram(p, [100, 100, 0]).findings.filter((f) => f.level === 'error');
    expect(top).toEqual([]);
    expect(previewNext(top, true)).toBe('go');
  });

  it('a job larger than the table: the program, with or without a zero', () => {
    const big = readProgram('G0 X0 Y0\nG0 X1700 Y0\n');
    expect(checkProgram(big, null).findings.map((f) => f.fix)).toEqual(['sheet']);
    expect(checkProgram(big, [0, 10, 0]).findings.map((f) => f.fix)).toEqual(['sheet']);
  });

  it('a pierce without probing, the torch left on: the program', () => {
    const bad = readProgram('G0 X10 Y10 Z5\nM3 S1000\nG1 X20 F1000\n');
    const errors = checkProgram(bad, null).findings.filter((f) => f.level === 'error');
    expect(errors.length).toBe(2);
    expect(errors.every((f) => f.fix === 'sheet')).toBe(true);
  });

  it('decimal comma in the travel message', () => {
    const errors = checkProgram(p, [1490.25, 10, -15]).findings.filter((f) => f.level === 'error');
    expect(errors[0]!.text).toContain('1488,3 … 1540,3');
  });
});

describe('preview watched', () => {
  const contours = [
    { index: 0, t0: 0, t1: 2 },
    { index: 1, t0: 3, t1: 3.2 },
    { index: 2, t0: 20, t1: 25 },
  ];

  it('counts the contours the playback passes, also short ones between two frames', () => {
    let seen = watchStep(new Set(), contours, 0, 2.5, true);
    seen = watchStep(seen, contours, 2.5, 3.5, true);
    expect([...seen]).toEqual([0, 1]);
    seen = watchStep(seen, contours, 3.5, 25, true);
    expect(seen.size).toBe(3);
  });

  it('does not count a jump to the end, but a drag along the way', () => {
    expect(watchStep(new Set(), contours, 0, 25, false).size).toBe(0);
    let seen = new Set<number>();
    for (let t = 0; t < 25; t += 1) seen = watchStep(seen, contours, t, t + 1, false);
    expect(seen.size).toBe(3);
    // Backwards counts nothing.
    expect(watchStep(new Set(), contours, 25, 20, false).size).toBe(0);
  });

  it('says how to make it count', () => {
    expect(watchHint(0, 12, false)).toBe('Bis zum Ende abspielen, dann gilt sie als angesehen.');
    expect(watchHint(3, 12, false)).toBe('Bis zum Ende abspielen, dann gilt sie als angesehen (3 von 12 Konturen gesehen).');
    expect(watchHint(12, 12, true)).toBeNull();
  });
});

describe('resume offer', () => {
  const base = { contour: 4, resumedAt: 0, atEnd: false, running: false, stopped: false };

  it('is plain without a stop, with its explanation after one', () => {
    expect(resumeOffer(base)).toBe('plain');
    expect(resumeOffer({ ...base, stopped: true })).toBe('stop');
  });

  it('is not offered at the end, at the first contour, or while running', () => {
    expect(resumeOffer({ ...base, atEnd: true })).toBeNull();
    expect(resumeOffer({ ...base, contour: 0 })).toBeNull();
    expect(resumeOffer({ ...base, contour: 0, resumedAt: 3 })).toBe('plain');
    expect(resumeOffer({ ...base, running: true })).toBeNull();
    expect(resumeOffer({ ...base, contour: undefined })).toBeNull();
  });
});

describe('in English', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('counts the further errors and the contours seen', () => {
    locale.lang = 'en';
    expect(errorLine([travel, probe, zTop])).toBe('X verlässt den Verfahrweg (and 2 more errors)');
    expect(errorLine([travel, probe])).toBe('X verlässt den Verfahrweg (and 1 more error)');
    expect(watchHint(1, 3, false)).toBe('Play to the end to mark it as viewed (1 of 3 contours viewed).');
  });
});
