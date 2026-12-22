import { afterEach, describe, expect, it } from 'vitest';
import { checkProgram } from './checks';
import { PLATE_WITH_HOLE } from './fixtures';
import { locale, m as messages } from '../i18n/i18n.svelte';
import { arcExtremes, arcTolerance, beyondAscii, parseLine, positionAt, readProgram, sendableLine, sendableLines, type Vec3 } from './program';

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

  it('times a rapid by its slowest axis, with its ramps up and down', () => {
    const time = (code: string) => readProgram(code).duration;
    // 100 mm in X: 0.75 s at 8000 mm/min plus v/a = 133/400 s for the ramps.
    const x = 100 / (8000 / 60) + 8000 / 60 / 400;
    const z = 30 / (2500 / 60) + 2500 / 60 / 250;
    expect(time('G0 X100')).toBeCloseTo(x, 6);
    expect(time('G0 Z30')).toBeCloseTo(z, 6);
    // Together the slower axis decides, and scales the other's speed and acceleration with it.
    expect(time('G0 X100 Y100 Z30')).toBeCloseTo(x, 6);
    expect(time('G0 X10 Z30')).toBeCloseTo(z, 6);
    // 12 mm never reach full speed: up and down at 400 mm/s².
    expect(time('G0 X12')).toBeCloseTo(2 * Math.sqrt(12 / 400), 6);
  });

  it('runs on through a straight junction and nearly stops at a corner or an M code', () => {
    const time = (code: string) => readProgram(code).duration;
    const one = time('G1 X200 F3000');
    expect(time('G1 X100 F3000\nX200')).toBeCloseTo(one, 6);
    const corner = time('G1 X100 F3000\nY100');
    const stop = time('G1 X100 F3000\nM62 P0\nY100');
    expect(corner).toBeLessThan(stop);
    expect(stop - corner).toBeLessThan(0.05);
  });

  it('lets the next probe stop where the last one did on a flat sheet', () => {
    const probes = readProgram(PLATE_WITH_HOLE).moves.filter((m) => m.kind === 'probe');
    expect(probes.map((m) => m.to[2])).toEqual([0, -1.5]);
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

  it('sends what the reader reads: a bare line number or an unreadable line goes nowhere', () => {
    expect(sendableLine('N10')).toBeNull();
    expect(sendableLine('G1 X=2')).toBeNull();
    expect(sendableLine('  %  ')).toBeNull();
    expect(sendableLine('N10 G0 X10 (a) Y5 ; rest')).toBe('N10 G0 X10 Y5');
    expect(sendableLine('G1\tX5  Y6')).toBe('G1 X5 Y6');
  });

  it('refuses characters beyond ASCII outside comments: the controller reads them as realtime commands', () => {
    expect(beyondAscii('G0 X1 (Tür auf) ; Größe')).toBe(false);
    // A no-break space goes out as a plain space.
    expect(beyondAscii('G0\u00a0X1')).toBe(false);
    expect(beyondAscii('G0 X1 Ü')).toBe(true);
    // "ſ" reads as S, yet would go out as two bytes from 0x80 up.
    expect(beyondAscii('G1 X5 ſ100')).toBe(true);
    const p = readProgram('G90 G21\nG0 X1 Y1\nG1 X5 F100 ſ100');
    expect(p.problems).toEqual([{ line: 3, text: messages().jobProgram.beyondAscii }]);
  });
});

describe('parseLine', () => {
  const w = (l: string, v: number) => ({ l, v });

  it('reads words in any case and spacing, after a line number', () => {
    expect(parseLine('N10 G1 X5')).toEqual([w('G', 1), w('X', 5)]);
    expect(parseLine('g1x-.5')).toEqual([w('G', 1), w('X', -0.5)]);
    expect(parseLine('G1 X+2. Y.25')).toEqual([w('G', 1), w('X', 2), w('Y', 0.25)]);
  });

  it('drops comments and %, also a comment holding a semicolon', () => {
    expect(parseLine('  %  ')).toEqual([]);
    expect(parseLine('G1 X5;(c)')).toEqual([w('G', 1), w('X', 5)]);
    expect(parseLine('(a;b) G0 X1')).toEqual([w('G', 0), w('X', 1)]);
    expect(parseLine('(nur Kommentar)')).toEqual([]);
  });

  it('refuses what the controller would not read', () => {
    expect(parseLine('G1 X5 (open')).toBeNull();
    expect(parseLine('X1.2.3')).toBeNull();
    expect(parseLine('G1 X--1')).toBeNull();
    expect(parseLine('G1 X')).toBeNull();
  });
});

describe('arcs', () => {
  /** Point on the circle of radius r around the origin at `deg` degrees. */
  const on = (r: number, deg: number): [number, number] => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
  const f = (v: number) => v.toFixed(6);

  it('bounds a large circle by its real extremes, not by samples', () => {
    // Starting 2.5° above the X axis: samples every 5° never hit 0°.
    const [x, y] = on(400, 2.5);
    for (const g of ['G2', 'G3']) {
      const p = readProgram(`G0 X${f(x)} Y${f(y)}\n${g} X${f(x)} Y${f(y)} I${f(-x)} J${f(-y)} F1000`);
      expect(p.problems).toEqual([]);
      expect(p.bounds!.maxX).toBeCloseTo(400, 6);
      expect(p.bounds!.minX).toBeCloseTo(-400, 6);
      expect(p.bounds!.maxY).toBeCloseTo(400, 6);
      expect(p.bounds!.minY).toBeCloseTo(-400, 6);
    }
  });

  it('adds only the extremes the arc passes', () => {
    const c = { cx: 0, cy: 0, ccw: true };
    const from: Vec3 = [...on(10, 10), 0];
    // 10° → 100°, counter-clockwise: passes 90° only.
    const up = arcExtremes(from, [...on(10, 100), 2], c);
    expect(up).toHaveLength(1);
    expect(up[0]![0]).toBeCloseTo(0, 9);
    expect(up[0]![1]).toBeCloseTo(10, 9);
    expect(up[0]![2]).toBeCloseTo((2 * 80) / 90, 9); // 80° of the 90° turn
    // The same ends clockwise: the long way round, past 0°, 270° and 180°.
    expect(arcExtremes(from, [...on(10, 100), 0], { ...c, ccw: false }).map((p) => [Math.round(p[0]), Math.round(p[1])])).toEqual([
      [10, 0],
      [-10, 0],
      [-0, -10],
    ]);
    // An arc that ends on an axis does not list it again (the end is in the bounds anyway).
    expect(arcExtremes([10, 0, 0], [0, 10, 0], c)).toEqual([]);
  });

  it('a contour box holds the arc’s extremes', () => {
    const [x, y] = on(200, 2.5);
    const p = readProgram(`G0 X${f(x)} Y${f(y)}\nG38.2 Z-5 F500\nM3\nG3 X${f(x)} Y${f(y)} I${f(-x)} J${f(-y)} F1000\nM5`);
    expect(p.contours[0]!.bbox.maxX).toBeCloseTo(200, 6);
    expect(p.contours[0]!.bbox.minY).toBeCloseTo(-200, 6);
  });

  it('flags an arc whose end is not on its circle, as FluidNC does (error:33)', () => {
    const p = readProgram('G0 X0 Y0\nM3\nG2 X10 Y0 I4 J0 F1000\nM5');
    expect(p.problems).toHaveLength(1);
    expect(p.problems[0]).toMatchObject({ line: 3 });
    expect(p.problems[0]!.text).toContain('Bogen endet nicht auf dem Kreis (2,000 mm daneben)');
    // Within 0.005 mm on a small arc: fine; beyond: flagged.
    expect(readProgram('G0 X0 Y0\nG2 X10.004 Y0 I5 J0 F1000').problems).toEqual([]);
    expect(readProgram('G0 X0 Y0\nG2 X10.006 Y0 I5 J0 F1000').problems).toHaveLength(1);
    // On a large arc 0.1 % of the radius: 0.4 mm at r = 400.
    expect(readProgram('G0 X0 Y0\nG2 X800.39 Y0 I400 J0 F1000').problems).toEqual([]);
    expect(readProgram('G0 X0 Y0\nG2 X800.41 Y0 I400 J0 F1000').problems).toHaveLength(1);
    expect(arcTolerance(1)).toBe(0.005);
    expect(arcTolerance(400)).toBeCloseTo(0.4, 9);
  });

  it('accepts the arcs of the reference job and R arcs', () => {
    expect(readProgram(PLATE_WITH_HOLE).problems).toEqual([]);
    expect(readProgram('G0 X0 Y0\nG2 X10 Y0 R5 F100').problems).toEqual([]);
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

  describe('travel', () => {
    const travel = (gcode: string, wco: Vec3 | null) =>
      checkProgram(readProgram(gcode), wco)
        .findings.filter((f) => /Verfahrweg|Tisch|Z-Nullpunkt/.test(f.text))
        .map((f) => f.text);

    it('takes the travel edges themselves', () => {
      expect(travel('G0 X0 Y0 Z0\nG0 X1500 Y1000 Z-100', [0, 0, 0])).toEqual([]);
      const r = checkProgram(readProgram('G0 X0 Y0 Z0\nG0 X1500 Y1000 Z-100'), [0, 0, 0]);
      // Z0 at the top here (as after homing): the summary names X/Y, Z follows the probing.
      expect(r.summary[0]).toEqual({ label: 'Alle Bahnen im Verfahrweg X/Y (Z erst nach dem Antasten)', ok: true, level: 'error' });
      const set = checkProgram(readProgram('G0 X0 Y0 Z0\nG0 X1500 Y1000 Z-50'), [0, 0, -40]);
      expect(set.summary[0]).toEqual({ label: 'Alle Bahnen im Verfahrweg', ok: true, level: 'error' });
    });

    it('names each axis that leaves it, a thousandth beyond the edge', () => {
      expect(travel('G0 X1500.001', [0, 0, 0])).toEqual(['X verlässt den Verfahrweg (0 … 1500 mm, erlaubt 0 … 1500). Der Job ist größer als der Tisch.']);
      expect(travel('G0 Y1000.01', [0, 0, 0])).toEqual(['Y verlässt den Verfahrweg (0 … 1000 mm, erlaubt 0 … 1000). Der Job ist größer als der Tisch.']);
      // In machine coordinates: the work offset moves the job on the table.
      expect(travel('G0 X10 Y10', [-20, 0, 0])).toEqual(['X verlässt den Verfahrweg (−20 … −10 mm, erlaubt 0 … 1500). Nullpunkt X/Y neu setzen.']);
      const r = checkProgram(readProgram('G0 X1500.001'), [0, 0, 0]);
      expect(r.summary[0]!.ok).toBe(false);
      // Wider than the table: only another program helps.
      expect(r.findings[0]!.fix).toBe('sheet');
      // A job that fits the table needs another zero.
      expect(checkProgram(readProgram('G0 X500'), [1100, 0, 0]).findings[0]!.fix).toBe('zero');
    });

    it('names the Z zero, in work coordinates, and leads to "Z antasten"', () => {
      const probe = 'An der Maschine den Brenner über das Blech fahren und „Z antasten“.';
      // Z0 still at the top of the travel (power-on, homing): not set yet, no error. Start waits
      // for "Oberfläche antasten" anyway; the summary says Z comes then.
      expect(travel('G0 X10 Y10 Z15\nG1 Z-1.5 F500', [0, 0, 0])).toEqual([]);
      expect(travel('G0 X10 Y10 Z1', [0, 0, -0.9])).toEqual([]);
      expect(checkProgram(readProgram('G0 X10 Y10 Z15'), [0, 0, 0]).summary[0]).toEqual({
        label: 'Alle Bahnen im Verfahrweg X/Y (Z erst nach dem Antasten)',
        ok: true,
        level: 'error',
      });
      expect(travel('G0 X10 Y10 Z15', [0, 0, -10])).toEqual([
        `Z-Nullpunkt liegt zu hoch: Der Job fährt auf Z 15 mm, über dem Nullpunkt ist nur Platz bis Z 10 mm. ${probe}`,
      ]);
      expect(travel('G0 X10 Y10 Z-50', [0, 0, -60])).toEqual([
        `Z-Nullpunkt liegt zu tief: Der Job fährt hinunter bis Z −50 mm, unter dem Nullpunkt ist nur Platz bis Z −40 mm. ${probe}`,
      ]);
      const r = checkProgram(readProgram('G0 X10 Y10 Z15'), [0, 0, -10]);
      expect(r.findings.map((f) => f.fix)).toEqual(['zeroZ']);
      expect(r.summary[0]!.ok).toBe(false);
      // The outline run goes: it stays below the top of the travel.
      expect(r.xyTravelOk).toBe(true);
      expect(checkProgram(readProgram('G0 X10 Y10 Z15'), [-20, 0, 0]).xyTravelOk).toBe(false);
      expect(travel('G0 X10 Y10 Z15\nG1 Z-1.5 F500', [0, 0, -60])).toEqual([]);
    });

    it('without a zero only asks whether the job fits on the table', () => {
      expect(travel('G0 X-500 Y0\nG0 X1001 Y10', null)).toEqual(['Der Job ist 1501 × 10 mm groß und passt nicht auf den Tisch.']);
      expect(travel('G0 X-500 Y0\nG0 X1000 Y1000', null)).toEqual([]);
      const r = checkProgram(readProgram('G0 X-500 Y0\nG0 X1001 Y10'), null);
      expect(r.summary[0]).toMatchObject({ label: 'Job passt auf den Tisch (Nullpunkt noch nicht gesetzt)', ok: false });
      expect(r.findings[0]!.fix).toBe('sheet');
    });

    it('counts an arc’s bulge, not only its ends', () => {
      // Ends at Y 995, the arc reaches Y 1005 at its top.
      expect(travel('G0 X500 Y995\nG2 X520 Y995 I10 J0 F3000', [0, 0, 0])).toEqual([
        'Y verlässt den Verfahrweg (0 … 1005 mm, erlaubt 0 … 1000). Der Job ist größer als der Tisch.',
      ]);
    });
  });

  it('hints outer-before-inner and rapids over cut parts', () => {
    const square = (x: number, s: number) =>
      `G0 X${x} Y${x}\nG38.2 Z-5 F500\nM3\nG1 X${x + s} F1000\nG1 Y${x + s}\nG1 X${x}\nG1 Y${x}\nM5`;
    const p = readProgram([square(0, 100), square(40, 10), 'G0 X200 Y200', 'G0 X-20 Y50'].join('\n'));
    const hints = checkProgram(p, null).findings.filter((f) => f.level === 'hint').map((f) => f.text);
    expect(hints.some((t) => t.includes('Kontur 2 liegt innerhalb von Kontur 1'))).toBe(true);
    expect(hints.some((t) => t.includes('über das Teil von Kontur 1'))).toBe(true);
  });

  it('checks rapids against the outline cut with THC on, not its box', () => {
    // Round part r 50 around (100, 100), lead-out ends just outside it at the upper right.
    const disc = 'G0 X150 Y96\nG38.2 Z-5 F500\nM3\nG1 X150 Y100 F1000\nM62 P0\nG2 X150 Y100 I-50 J0\nM63 P0\nG1 X138 Y138\nM5';
    const hint = (rapid: string) =>
      checkProgram(readProgram(`G21 G90\n${disc}\n${rapid}`), null).findings.some((f) => f.text.includes('über das Teil von Kontur 1'));
    // Away from the disc through the empty corner of its box: fine.
    expect(hint('G0 X300 Y140')).toBe(false);
    // Over the disc: hint.
    expect(hint('G0 X60 Y60')).toBe(true);
  });

  it('says there was no room to go round, that detours are off, or only to watch (M13)', () => {
    const disc = 'G0 X150 Y96 Z15\nG38.2 Z-5 F500\nM3\nG1 X150 Y100 F1000\nG2 X150 Y100 I-50 J0\nG1 X138 Y138\nM5';
    const text = (head: string) =>
      checkProgram(readProgram(`${head}G21 G90\n${disc}\nG0 Z15\nG0 X60 Y60`), null).findings.find((f) => f.text.includes('über das Teil von Kontur 1'))?.text;
    expect(text('(Kerf: Demo)\n(Eilgaenge: um geschnittene Teile, Luft 10 mm)\n')).toContain('für einen Umweg ist kein Platz');
    expect(text('(Kerf: Demo)\n(Eilgaenge: um geschnittene Teile, Luft 10 mm)\n')).toContain('auf 15 mm');
    expect(text('(Kerf: Demo)\n(Eilgaenge: gerade, Luft 0)\n')).toContain('Umwege sind aus');
    expect(text('(Fusion)\n')).not.toContain('kein Platz');
    expect(text('(Fusion)\n')).toContain('Beim Lauf hinsehen.');
    // A tap on it goes to the rapid, not to the start of the contour.
    const p = readProgram(`G21 G90\n${disc}\nG0 Z15\nG0 X60 Y60`);
    const f = checkProgram(p, null).findings.find((x) => x.text.includes('über das Teil von Kontur 1'));
    expect(f?.at).toBe(p.moves.find((mv) => mv.kind === 'rapid' && mv.to[0] === 60)?.t0);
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

describe('back to the probe contact (Z#5063)', () => {
  const job = (z: string) => readProgram(`G90 G21\nG0 X10 Y10 Z6\nG38.2 Z-8 F1000\n${z}\nG10 L20 P1 Z-1.5\nG0 X10 Y10 Z3.8\nG0 X50\nG38.2 Z-8 F1000\n${z}\nG10 L20 P1 Z-1.5\nG0 Z15`);

  it('is read as the place where the probe stopped: the same job as without the line', () => {
    const [a, b] = [job('G53 G0 Z#5063 (zurueck zum Kontakt)'), job('')];
    expect(a.problems).toEqual([]);
    expect(a.moves).toEqual(b.moves);
    expect(a.duration).toBe(b.duration);
    // Flat sheet: the second probe stops where the first one did.
    expect(a.moves.filter((m) => m.kind === 'probe').map((m) => m.to[2])).toEqual([0, -1.5]);
  });

  it('goes back there from elsewhere, also after a new zero', () => {
    const p = readProgram('G90 G21\nG0 Z6\nG38.2 Z-8 F1000\nG10 L20 P1 Z-1.5\nG0 Z15\nG53 G0 Z#5063');
    expect(p.problems).toEqual([]);
    expect(p.moves.at(-1)!.to[2]).toBe(-1.5);
  });

  it('goes to the controller unchanged', () => {
    expect(sendableLine('G53 G0 Z#5063 (zurueck zum Kontakt)')).toBe('G53 G0 Z#5063');
  });

  it('cannot be read without a probe before, without G53, on another axis or with another parameter', () => {
    for (const l of ['G53 G0 Z#5063', 'G38.2 Z-5 F500\nG0 Z#5063', 'G38.2 Z-5 F500\nG53 G0 X#5063', 'G38.2 Z-5 F500\nG53 G0 Z#5064', 'G38.2 Z-5 F500\nG53 G0 Z#50631'])
      expect(readProgram(`G90 G21\nG0 Z6\n${l}`).problems, l).toHaveLength(1);
  });
});

describe('arcs right after a probe', () => {
  const job = (afterProbe: string, arc: string) =>
    ['G90 G21', 'G0 X100 Y100', 'G38.2 Z-50 F1000', 'G10 L20 P1 Z-1.5', afterProbe, 'M3 S1000', 'G4 P0.5', 'G1 Z1.5 F500', arc, 'M5', 'G0 Z15'].join('\n');
  const findings = (text: string) => checkProgram(readProgram(text), null).findings.filter((f) => f.text.startsWith('Bogen direkt nach dem Antasten'));

  it('flags a small arc without X/Y after the probe as an error', () => {
    const f = findings(job('G0 Z3.8', 'G2 X100 Y100 I4 J0 F2500'));
    expect(f).toEqual([expect.objectContaining({ level: 'error', line: 9, fix: 'sheet' })]);
  });

  it('says the controller can reject it', () => {
    expect(findings(job('G0 Z3.8', 'G2 X100 Y100 I4 J0 F2500'))[0]!.text).toContain('kann ihn ablehnen');
  });

  it('leaves out an arc so large that the offset stays within its tolerance', () => {
    // Tolerance 0.1 % of r: 0.053 mm from r 53 mm on. r 52 can fail, r 60 cannot.
    expect(findings(job('G0 Z3.8', 'G2 X100 Y100 I52 J0 F2500'))).toHaveLength(1);
    expect(findings(job('G0 Z3.8', 'G2 X100 Y100 I60 J0 F2500'))).toEqual([]);
  });

  it('accepts the arc once X and Y are set again', () => {
    expect(findings(job('G0 X100 Y100 Z3.8', 'G2 X100 Y100 I4 J0 F2500'))).toEqual([]);
    // A straight move with X and Y before the arc does it too.
    expect(findings(job('G0 Z3.8', 'G1 X101 Y100 F2500\nG2 X101 Y100 I4 J0'))).toEqual([]);
  });
});

describe('findings in English', () => {
  afterEach(() => {
    locale.lang = 'de';
  });

  it('come from the same checks, with a decimal point', () => {
    locale.lang = 'en';
    const texts = checkProgram(readProgram('G0 X-50.3 Y0\nM3\nG1 X10 F1000\nG4 G28\nM5'), [0, 0, 0]).findings.map((f) => f.text);
    expect(texts).toContain('G28 is not supported');
    expect(texts).toContain('Contour 1: pierce without probing first.');
    expect(texts).toContain('X goes outside the travel limits (−50.3 … 10 mm, allowed 0 … 1500). Set the X/Y zero again.');
    const arc = readProgram('G0 X0 Y0\nG2 X10 Y0.5 I5 J0 F500').problems.map((pr) => pr.text);
    expect(arc[0]).toMatch(/^Arc move \(G2\/G3\) does not end on the circle \(0\.\d{3} mm off\)/);
  });
});
