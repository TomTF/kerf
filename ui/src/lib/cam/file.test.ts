import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  confirmSize,
  drawing,
  drawingSize,
  leaveSpot,
  lookAt,
  nextSpot,
  openDrawing,
  repairAll,
  repairSpot,
  rereadDrawing,
  resizeDrawing,
  setInch,
  sizeAsMm,
  sizeIn,
  spotAt,
  takeAsMm,
  undoRepairs,
  undoSpot,
} from './file.svelte';
import { dxf as dxfOf, line, OPEN_OUTLINE, PLATE, SIEVE } from './drawings';
import { loadCamSync } from './wasm';
import { locale } from '../i18n/i18n.svelte';

const svg = (head: string, body = '<rect width="320" height="140"/><circle cx="50" cy="50" r="10" fill="white"/>') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${head}>${body}</svg>`;
const size = () => {
  const s = drawingSize(drawing.result!);
  return [s.w, s.h].map((v) => Math.round(v * 100) / 100);
};
const hole = () => {
  const h = drawing.result!.parts[0]!.shape.holes[0]!.verts;
  return Math.hypot(h[0]!.x - h[1]!.x, h[0]!.y - h[1]!.y);
};

beforeAll(async () => {
  // Tests run in Node; the UI's tsconfig has no Node types, so the module name stays a value.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});
beforeEach(() => {
  locale.lang = 'de';
});

describe('an opened drawing', () => {
  it('with its size in mm asks nothing, and can still be resized', () => {
    openDrawing('garderobe.svg', svg('width="320mm" height="140mm" viewBox="0 0 320 140"'));
    expect(drawing).toMatchObject({ file: 'garderobe', on: [true], count: 1, svg: { size: 'stated' } });
    expect(size()).toEqual([320, 140]);
    expect(sizeAsMm()).toBeNull();
    resizeDrawing('h', 70);
    expect(size()).toEqual([160, 70]);
    expect(hole()).toBeCloseTo(10, 6);
    resizeDrawing('w', 320);
    expect(size()).toEqual([320, 140]);
  });

  it('without a size asks, and offers its numbers as mm', () => {
    openDrawing('a.svg', svg('viewBox="0 0 320 140"'));
    expect(drawing.svg!.size).toBe('ask');
    expect(size()).toEqual([84.67, 37.04]);
    expect(sizeAsMm()!.w).toBeCloseTo(320, 6);
    takeAsMm();
    expect(size()).toEqual([320, 140]);
    expect(drawing.svg!.size).toBe('set');
    expect(sizeAsMm()).toBeNull();

    openDrawing('a.svg', svg('viewBox="0 0 320 140"'));
    confirmSize();
    expect(drawing.svg!.size).toBe('set');
    expect(size()).toEqual([84.67, 37.04]);
  });

  it('keeps ticks and count when the size changes', () => {
    openDrawing('a.svg', svg('', '<rect width="10" height="10"/><rect x="20" width="10" height="10"/>'));
    drawing.on = [false, true];
    drawing.count = 3;
    resizeDrawing('w', 300);
    expect(drawing).toMatchObject({ on: [false, true], count: 3 });
  });

  it('says the warnings in the language of the UI, at the size set', () => {
    openDrawing('a.svg', svg('viewBox="0 0 320 140"', '<rect width="320" height="140"/><text>Hallo</text>'));
    resizeDrawing('w', 160);
    expect(drawing.result!.warnings[0]).toContain('Text wird nicht geschnitten');
    locale.lang = 'en';
    rereadDrawing();
    expect(drawing.result!.warnings[0]).toContain('text is not cut');
    expect(size()).toEqual([160, 70]);
  });

  it('a DXF without a unit is in mm, or in inches if the operator says so', () => {
    const dxf = (header: string) =>
      `0\nSECTION\n2\nHEADER\n${header}0\nENDSEC\n0\nSECTION\n2\nENTITIES\n` +
      [0, 10].map((x) => `0\nLWPOLYLINE\n8\n0\n90\n4\n70\n1\n10\n${x}\n20\n0\n10\n${x + 4}\n20\n0\n10\n${x + 4}\n20\n2\n10\n${x}\n20\n2\n`).join('') +
      '0\nENDSEC\n0\nEOF\n';
    openDrawing('a.dxf', dxf(''));
    expect(drawing).toMatchObject({ inch: false, svg: null, result: { unit: 'mm', warnings: [] } });
    expect(size()).toEqual([14, 2]);
    expect(sizeIn(false)!.w).toBeCloseTo(14, 6);
    expect(sizeIn(true)!.w).toBeCloseTo(355.6, 6);
    drawing.on = [false, true];
    setInch(true);
    expect(sizeIn(false)!.w).toBeCloseTo(14, 6);
    expect(sizeIn(true)!.w).toBeCloseTo(355.6, 6);
    expect(drawing).toMatchObject({ inch: true, on: [false, true], result: { unit: 'Zoll' } });
    expect(size()).toEqual([355.6, 50.8]);
    locale.lang = 'en';
    rereadDrawing();
    expect(drawing.result!.unit).toBe('inch');
    expect(size()).toEqual([355.6, 50.8]);
    setInch(false);
    expect(size()).toEqual([14, 2]);

    // The next file starts in mm again; one that states its unit leaves nothing to choose.
    setInch(true);
    openDrawing('b.dxf', dxf(''));
    expect(drawing.inch).toBe(false);
    openDrawing('c.dxf', dxf('9\n$INSUNITS\n70\n1\n'));
    expect(drawing.inch).toBeNull();
    expect(sizeIn(true)).toBeNull();
    setInch(false);
    expect(size()).toEqual([355.6, 50.8]);
  });

  const states = () => drawing.result!.spots.map((s) => s.state);
  const holes = () => drawing.result!.parts.map((p) => [p.shape.holes.length, p.missing ?? 0]);

  it('has its open ends repaired on request only, together or one by one, and back', () => {
    openDrawing('platte.dxf', dxfOf(PLATE));
    expect(drawing.result!.spots.map((s) => [s.kind, s.fix, s.closes])).toEqual([['gap', 'auto', 'hole'], ['over', 'auto', 'hole'], ['line', 'none', null]]);
    expect(holes()).toEqual([[4, 2]]);
    drawing.count = 3;
    lookAt(0, [0, 1, 2]);
    repairSpot(0);
    expect([states(), holes(), spotAt()!.state, nextSpot()]).toEqual([['done', 'open', 'open'], [[5, 1]], 'done', 1]);
    leaveSpot(1);
    expect([states(), holes()]).toEqual([['done', 'left', 'open'], [[5, 1]]]);
    // What was left on purpose is not repaired with the rest.
    undoSpot(0);
    repairAll();
    expect([states(), holes(), drawing.at]).toEqual([['done', 'left', 'open'], [[5, 1]], null]);
    undoRepairs();
    expect([states(), holes()]).toEqual([['open', 'left', 'open'], [[4, 2]]]);
    repairSpot(1);
    repairAll();
    expect([holes(), drawing.count]).toEqual([[[6, 0]], 3]);
    // The next file starts anew, a change of language does not.
    rereadDrawing();
    expect(holes()).toEqual([[6, 0]]);
    openDrawing('platte.dxf', dxfOf(PLATE));
    expect(holes()).toEqual([[4, 2]]);
  });

  it('with its outline open opens without a part, and has one once repaired', () => {
    openDrawing('platte.dxf', dxfOf(OPEN_OUTLINE));
    expect(drawing).toMatchObject({ on: [], result: { parts: [], missingParts: 1 } });
    expect(size()).toEqual([96, 68]);
    repairAll();
    expect([drawing.on, holes(), size()]).toEqual([[true], [[5, 0]], [96, 68]]);
  });

  it('keeps the repairs at another size, as far as they are still small gaps', () => {
    const text = '<path fill="none" stroke="black" d="M50 0H0V30H50V0.4M70 0H100V30H70V0.4"/>';
    openDrawing('a.svg', svg('width="100mm" height="30mm" viewBox="0 0 100 30"', text));
    repairSpot(1);
    leaveSpot(0);
    resizeDrawing('w', 200);
    expect(states().sort()).toEqual(['done', 'left']);
    expect(drawing.result!.spots[0]!.size).toBeCloseTo(0.8, 6);
    // 0.4 mm of a drawing in mm are 10 mm of one in inches: no slip any more.
    openDrawing('a.dxf', dxfOf([line(0, 0, 50, 0), line(50, 0, 50, 30), line(50, 30, 0, 30), line(0, 30, 0, 0.4)], false));
    repairAll();
    expect(drawing.result!.parts).toHaveLength(1);
    setInch(true);
    expect(drawing).toMatchObject({ choice: { repair: [], leave: [] }, result: { parts: [], spots: [{ kind: 'run', fix: 'none' }] } });
  });

  it('with many spots repairs the small ones and leaves the large one to be looked at', () => {
    openDrawing('sieb.dxf', dxfOf(SIEVE));
    repairAll();
    expect(holes()).toEqual([[39, 1]]);
    expect(drawing.result!.spots.filter((s) => s.state === 'open')).toMatchObject([{ fix: 'single' }]);
  });

  it('a file that cannot be read leaves the open one alone', () => {
    openDrawing('gut.svg', svg('width="320mm" viewBox="0 0 320 140"'));
    expect(() => openDrawing('kaputt.svg', '<svg')).toThrow('Keine lesbare SVG-Datei');
    expect(() => openDrawing('job.nc', 'G0 X0')).toThrow('fertiges Programm');
    expect(() => openDrawing('x.dxf', 'nichts')).toThrow();
    expect(drawing.file).toBe('gut');
    expect(size()).toEqual([320, 140]);
  });
});
