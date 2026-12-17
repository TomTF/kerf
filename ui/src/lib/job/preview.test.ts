import { describe, expect, it } from 'vitest';
import { checkProgram, type Finding } from './checks';
import { PLATE_WITH_HOLE } from './fixtures';
import { errorLine, previewNext, reachedEnd } from './preview';
import { readProgram } from './program';

const travel: Finding = { level: 'error', text: 'X verlässt den Verfahrweg', fix: 'zero' };
const probe: Finding = { level: 'error', text: 'Kontur 1: Zündung ohne vorheriges Antasten.', fix: 'sheet' };

describe('previewNext', () => {
  it('goes on without errors', () => {
    expect(previewNext([], true)).toBe('go');
    expect(previewNext([], false)).toBe('go');
  });

  it('sends errors the zero can fix to the machine', () => {
    expect(previewNext([travel, travel], true)).toBe('zero');
    expect(previewNext([travel], false)).toBe('zero');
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
    const errors = checkProgram(p, [990, 10, -15]).findings.filter((f) => f.level === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((f) => f.fix === 'zero')).toBe(true);
    expect(errors[0]!.text).toMatch(/^X verlässt den Verfahrweg \(988 … 1040 mm/);
  });

  it('a Z out of travel: the Z zero', () => {
    const errors = checkProgram(p, [10, 10, 5]).findings.filter((f) => f.level === 'error');
    expect(errors.map((f) => f.fix)).toEqual(['zero']);
  });

  it('a job larger than the table: the program, with or without a zero', () => {
    const big = readProgram('G0 X0 Y0\nG0 X1200 Y0\n');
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
    const errors = checkProgram(p, [990.25, 10, -15]).findings.filter((f) => f.level === 'error');
    expect(errors[0]!.text).toContain('988,3 … 1040,3');
  });
});
