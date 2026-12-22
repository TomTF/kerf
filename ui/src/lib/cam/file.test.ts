import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { confirmSize, drawing, drawingSize, openDrawing, rereadDrawing, resizeDrawing, sizeAsMm, takeAsMm } from './file.svelte';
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

  it('a file that cannot be read leaves the open one alone', () => {
    openDrawing('gut.svg', svg('width="320mm" viewBox="0 0 320 140"'));
    expect(() => openDrawing('kaputt.svg', '<svg')).toThrow('Keine lesbare SVG-Datei');
    expect(() => openDrawing('job.nc', 'G0 X0')).toThrow('fertiges Programm');
    expect(() => openDrawing('x.dxf', 'nichts')).toThrow();
    expect(drawing.file).toBe('gut');
    expect(size()).toEqual([320, 140]);
  });
});
