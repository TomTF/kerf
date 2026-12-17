import { describe, expect, it } from 'vitest';
import { checkProgram } from './checks';
import { PLATE_WITH_HOLE } from './fixtures';
import { parseLine, positionAt, readProgram, sendableLines } from './program';

describe('readProgram', () => {
  const p = readProgram(PLATE_WITH_HOLE);

  it('finds both contours with pierce, probe and length', () => {
    expect(p.problems).toEqual([]);
    expect(p.contours).toHaveLength(2);
    expect(p.contours.every((c) => c.probed)).toBe(true);
    expect(p.contours[0]!.length).toBeCloseTo(2 * Math.PI * 5, 3); // full circle r=5
    expect(p.contours[1]!.length).toBeCloseTo(52 + 50 + 50 + 50, 3);
    expect(p.torchOnAtEnd).toBe(false);
  });

  it('includes the arc in the bounds and the hole bbox', () => {
    expect(p.contours[0]!.bbox).toMatchObject({ minX: 20, maxX: 30, minY: 20, maxY: 30 });
    expect(p.bounds!.minX).toBeCloseTo(-2);
    expect(p.bounds!.maxY).toBeCloseTo(50);
  });

  it('estimates time from feed and rapid rate, plus dwell', () => {
    const cut = p.moves.filter((m) => m.kind === 'cut').reduce((s, m) => s + m.length, 0);
    expect(p.duration).toBeGreaterThan((cut / 2500) * 60 + 1); // cuts + two dwells
    expect(p.moves.at(-1)!.t1).toBeCloseTo(p.duration);
  });

  it('interpolates arcs on the circle', () => {
    const arc = p.moves.find((m) => m.arc)!;
    const mid = positionAt(arc, (arc.t0 + arc.t1) / 2);
    expect(Math.hypot(mid[0] - 25, mid[1] - 25)).toBeCloseTo(5, 6);
  });

  it('reads R arcs, G91 and inches', () => {
    const q = readProgram('G21 G90 G0 X0 Y0\nG91 G1 X10 F100\nG20 G1 X1');
    expect(q.moves.at(-1)!.to[0]).toBeCloseTo(35.4);
    const half = readProgram('G0 X0 Y0\nG2 X10 Y0 R5 F100');
    expect(half.moves[0]!.length).toBeCloseTo(Math.PI * 5, 6);
    expect(half.bounds!.maxY).toBeCloseTo(5); // G2 from left to right goes over the top
    expect(readProgram('G0 X0 Y0\nG2 X30 Y0 R5 F100').problems[0]!.text).toContain('Radius');
  });

  it('marks unreadable lines', () => {
    expect(readProgram('G1 X1 F100\nG1 X=2').problems).toEqual([{ line: 2, text: 'Zeile nicht lesbar' }]);
    expect(parseLine('N10 G1 X1.5 (Kommentar) ; Rest')).toEqual([
      { l: 'G', v: 1 },
      { l: 'X', v: 1.5 },
    ]);
  });

  it('drops comments, blanks and % for sending', () => {
    expect(sendableLines('%\n(a)\nG0 X1 ; b\n\nM5')).toEqual(['G0 X1', 'M5']);
  });
});

describe('checkProgram', () => {
  it('passes the reference job', () => {
    const r = checkProgram(readProgram(PLATE_WITH_HOLE), [100, 100, -20]);
    expect(r.findings).toEqual([]);
    expect(r.summary.every((s) => s.ok)).toBe(true);
  });

  it('catches travel, missing probe, THC on at M5 and torch left on', () => {
    const p = readProgram('G0 X-50 Y0\nM3\nM62 P0\nG1 X10 F1000\nM5\nM3\nG1 X20');
    const texts = checkProgram(p, [0, 0, 0]).findings.map((f) => f.text);
    expect(texts.some((t) => t.startsWith('X verlässt den Verfahrweg'))).toBe(true);
    expect(texts.filter((t) => t.includes('ohne vorheriges Antasten'))).toHaveLength(2);
    expect(texts.some((t) => t.includes('THC ist beim Abschalten'))).toBe(true);
    expect(texts.some((t) => t.includes('Brenner noch an'))).toBe(true);
  });

  it('hints outer-before-inner and rapids over cut parts', () => {
    const square = (x: number, s: number) =>
      `G0 X${x} Y${x}\nG38.2 Z-5 F500\nM3\nG1 X${x + s} F1000\nG1 Y${x + s}\nG1 X${x}\nG1 Y${x}\nM5`;
    const p = readProgram([square(0, 100), square(40, 10), 'G0 X200 Y200', 'G0 X-20 Y50'].join('\n'));
    const hints = checkProgram(p, null).findings.filter((f) => f.level === 'hint').map((f) => f.text);
    expect(hints.some((t) => t.includes('Kontur 2 liegt innerhalb von Kontur 1'))).toBe(true);
    expect(hints.some((t) => t.includes('Eilgang nach Kontur 1'))).toBe(true);
  });

  it('checks rapids against the outline cut with THC on, not its box', () => {
    // Round part r 50 around (100, 100), lead-out ends just outside it at the upper right.
    const disc = 'G0 X150 Y96\nG38.2 Z-5 F500\nM3\nG1 X150 Y100 F1000\nM62 P0\nG2 X150 Y100 I-50 J0\nM63 P0\nG1 X138 Y138\nM5';
    const hint = (rapid: string) =>
      checkProgram(readProgram(`G21 G90\n${disc}\n${rapid}`), null).findings.some((f) => f.text.includes('Eilgang nach Kontur 1'));
    // Away from the disc through the empty corner of its box: fine.
    expect(hint('G0 X300 Y140')).toBe(false);
    // Over the disc: hint.
    expect(hint('G0 X60 Y60')).toBe(true);
  });

  it('reports codes it does not model', () => {
    const p = readProgram('G21 G90\nG92 X0 Y0\nG18\nM6\nG0 X5');
    expect(p.problems.map((x) => x.text)).toEqual(['G92 wird nicht unterstützt', 'G18 wird nicht unterstützt', 'M6 wird nicht unterstützt']);
  });

  it('reads an arc with I/J and no end point as a full circle', () => {
    const p = readProgram('G21 G90\nG0 X10 Y0\nM3\nG2 I-10 J0 F1000\nM5');
    expect(p.contours[0]!.length).toBeCloseTo(2 * Math.PI * 10, 3);
    expect(p.bounds!.minX).toBeCloseTo(-10, 3);
  });

  it('flags a rapid with the torch on and switches the torch before the motion', () => {
    const p = readProgram('G21 G90\nM3\nG0 X10 F1000\nG1 X20 M5');
    expect(p.problems.map((x) => x.text)).toContain('Eilgang bei brennendem Brenner');
    expect(p.moves.at(-1)!.kind).toBe('travel');
  });

  it('flags program pauses and lines after the end', () => {
    const p = readProgram('G21 G90\nM0\nG0 X5\nM30\nG0 X10');
    expect(p.problems.map((x) => x.text)).toEqual([
      'M0 hält das Programm an; im Job nicht unterstützt',
      'Zeile nach dem Programmende (M2/M30)',
    ]);
  });
});
