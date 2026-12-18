import { describe, expect, it } from 'vitest';
import { checkProgram } from './checks';
import { PLATE_WITH_HOLE } from './fixtures';
import { readProgram } from './program';
import { locale } from '../i18n/i18n.svelte';
import { edgeAngle, edgeErrorText, restFrom, rotateProgram } from './transform';

describe('restFrom', () => {
  const p = readProgram(PLATE_WITH_HOLE);

  it('starts after the torch-off of the contour before, lifted and with feed restored', () => {
    const rest = restFrom(PLATE_WITH_HOLE, p, 1, [0, 0, -50]);
    if (typeof rest === 'string') throw new Error(rest);
    expect(rest.skipped).toBe(1);
    const lines = rest.text.split('\n');
    expect(lines.slice(1, 4)).toEqual(['M5', 'M63 P0', 'G90 G21']);
    expect(lines).toContain('G0 Z15');
    expect(lines).toContain('F2500');
    // The rest moves to X/Y and Z itself before the torch comes on: no extra move.
    expect(lines).not.toContain('G0 X25 Y20');
    expect(lines.slice(0, rest.head).filter((l) => l.startsWith('G0 Z'))).toEqual(['G0 Z15']);
    expect(rest.head).toBe(lines.indexOf('F2500') + 1);
    expect(PLATE_WITH_HOLE.split('\n')[rest.fromLine - 1]).toBe(lines[rest.head]);
    // The retract after the hole is the first original line.
    expect(lines[lines.indexOf('F2500') + 1]).toBe('G0 Z15');
    const r = readProgram(rest.text);
    expect(r.problems).toEqual([]);
    expect(r.contours).toHaveLength(1);
    expect(r.contours[0]!.probed).toBe(true);
    expect(r.contours[0]!.length).toBeCloseTo(52 + 150, 3);
  });

  it('caps the lift below the top of Z travel', () => {
    const rest = restFrom(PLATE_WITH_HOLE, p, 1, [0, 0, -10]);
    expect(typeof rest !== 'string' && rest.text.split('\n')).toContain('G0 Z9');
  });

  it('returns nothing for the first contour or a missing one', () => {
    expect(typeof restFrom(PLATE_WITH_HOLE, p, 0, null)).toBe('string');
    expect(typeof restFrom(PLATE_WITH_HOLE, p, 5, null)).toBe('string');
  });

  it('adds the modal motion mode when the first line has none', () => {
    const text = ['G90 G21', 'G1 X0 Y0 F1000', 'M3', 'X10', 'M5', 'X20', 'M3', 'X30', 'M5'].join('\n');
    const prog = readProgram(text);
    const rest = restFrom(text, prog, 1, null);
    if (typeof rest === 'string') throw new Error(rest);
    const lines = rest.text.split('\n');
    expect(lines).toContain('G1 X20');
    expect(lines).toContain('F1000');
    // No Z in the rest before the torch: the original Z (0) is restored after the XY move.
    expect(lines.slice(3, 6)).toEqual(['G0 Z15', 'G0 X10 Y0', 'G0 Z0']);
  });

  it('refuses programs in relative mode at the cut-off', () => {
    const text = ['G91 G21', 'G1 X0 F1000', 'M3', 'X10', 'M5', 'X20', 'M3', 'X30', 'M5'].join('\n');
    expect(restFrom(text, readProgram(text), 1, null)).toMatch(/G91/);
  });
});

describe('rotateProgram', () => {
  it('rotates end points and arc centres around the work zero', () => {
    const r = rotateProgram('G0 X10 Y0\nG2 X10 Y0 I0 J5\nG1 Z1', 90);
    expect(r.problems).toEqual([]);
    expect(r.text.split('\n')).toEqual(['G0 X0 Y10', 'G2 X0 Y10 I-5 J0', 'G1 Z1']);
  });

  it('fills in the missing axis of modal moves', () => {
    const r = rotateProgram('G1 X10 Y0 F100\nY10', 90);
    expect(r.text.split('\n')[1]).toBe('X-10 Y10');
  });

  it('rotates relative moves as vectors', () => {
    const r = rotateProgram('G91\nG1 X10', 90);
    expect(r.text.split('\n')[1]).toBe('G1 X0 Y10');
  });

  it('keeps the cut length and shape of a whole job', () => {
    const r = rotateProgram(PLATE_WITH_HOLE, 3);
    const a = readProgram(PLATE_WITH_HOLE);
    const b = readProgram(r.text);
    expect(b.problems).toEqual([]);
    expect(b.contours.map((c) => c.length)).toEqual(a.contours.map((c) => expect.closeTo(c.length, 3)));
    expect(checkProgram(b, [100, 100, -50]).findings.filter((f) => f.level === 'error')).toEqual([]);
    expect(r.text.split('\n')).toHaveLength(PLATE_WITH_HOLE.split('\n').length);
  });

  it('refuses a single axis before both are known', () => {
    expect(rotateProgram('G0 X10\nG0 X10 Y5', 2).problems.map((p) => p.line)).toEqual([1]);
  });

  it('refuses X/Y in machine or offset commands', () => {
    expect(rotateProgram('G53 G0 X10 Y10', 2).problems).toHaveLength(1);
    expect(rotateProgram('G53 G0 Z-5', 2).problems).toHaveLength(0);
  });
});

describe('edgeAngle', () => {
  it('measures the edge and rejects points too close together', () => {
    expect(edgeAngle([100, 100], [400, 100 + 300 * Math.tan(Math.PI / 90)])).toMatchObject({ deg: expect.closeTo(2, 6), error: null, unusual: false });
    const close = edgeAngle([100, 100], [120.04, 100]).error!;
    expect(close).toEqual({ kind: 'close', mm: expect.closeTo(20.04, 6) });
    expect(edgeErrorText(close)).toBe('Punkte zu nah beieinander (20 mm, mindestens 50 mm)');
  });

  it('takes an edge between 15° and 45°, but marks it as unusual (asked before it is taken), both ways', () => {
    const steep = edgeAngle([100, 100], [200, 128]);
    expect(steep).toMatchObject({ deg: expect.closeTo(15.64, 2), error: null, unusual: true });
    expect(edgeAngle([100, 100], [200, 72])).toMatchObject({ deg: expect.closeTo(-15.64, 2), error: null, unusual: true });
    expect(edgeAngle([100, 100], [400, 100 - 300 * Math.tan((14 * Math.PI) / 180)]).unusual).toBe(false);
    expect(edgeAngle([100, 100], [200, 199]).error).toBeNull();
  });

  it('refuses an edge steeper than 45° or point 2 not right of point 1: almost always a wrong point', () => {
    const up = edgeAngle([100, 100], [100, 400]).error!;
    expect(up).toEqual({ kind: 'right' });
    expect(edgeErrorText(up)).toBe('Punkt 2 muss rechts von Punkt 1 liegen, an der Vorderkante.');
    // Point 2 left of point 1 (about 180°): refused, not taken as a half turn.
    expect(edgeAngle([400, 100], [100, 110]).error).toEqual({ kind: 'right' });
    const steep = edgeAngle([100, 100], [200, 250]).error!;
    expect(steep).toEqual({ kind: 'steep', deg: expect.closeTo(56.31, 2) });
    expect(edgeErrorText(steep)).toBe(
      'Kante steht 56,3° schräg; mehr als 45° ist vermutlich falsch gemessen (Punkt 2 entlang der Vorderkante, rechts von Punkt 1).',
    );
    expect(edgeErrorText(edgeAngle([100, 100], [200, -50]).error!)).toContain('56,3°');
  });

  it('keeps the refusal as a fact, so its text follows the language', () => {
    const close = edgeAngle([100, 100], [130, 100]).error!;
    locale.lang = 'en';
    try {
      expect(edgeErrorText(close)).toBe('Points too close together (30 mm, at least 50 mm)');
    } finally {
      locale.lang = 'de';
    }
  });
});
