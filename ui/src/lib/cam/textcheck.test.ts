import { beforeAll, describe, expect, it } from 'vitest';
import { checkText, holeFault, holeSize, letterGaps, minBridge, polygon, quoted, segmentGap, smallCounters, spacingFor } from './textcheck';
import type { Contour, ImportedPart, TextOptions } from './types';
import { cam, loadCamSync } from './wasm';
import { locale } from '../i18n/i18n.svelte';

const square = (x: number, y: number, a = 10): ImportedPart => ({
  shape: {
    outer: {
      verts: [
        { x: 0, y: 0, b: 0 },
        { x: a, y: 0, b: 0 },
        { x: a, y: a, b: 0 },
        { x: 0, y: a, b: 0 },
      ],
    },
    holes: [],
  },
  x,
  y,
});

/** A round hole of diameter d as kerf-cam writes it: two half arcs. */
const round = (d: number): Contour => ({
  verts: [
    { x: 0, y: 0, b: 1 },
    { x: d, y: 0, b: 1 },
  ],
});

describe('gaps between letters', () => {
  it('measures segments that cross, touch and stand apart', () => {
    expect(segmentGap([0, 0], [10, 10], [0, 10], [10, 0])).toBe(0);
    expect(segmentGap([0, 0], [10, 0], [3, 2], [7, 5])).toBeCloseTo(2, 9);
    expect(segmentGap([0, 0], [10, 0], [12, 0], [20, 0])).toBeCloseTo(2, 9);
  });

  it('samples arcs: a round outline keeps its size', () => {
    const pts = polygon(round(20), 5, 5);
    for (const [x, y] of pts) expect(Math.hypot(x - 15, y - 5)).toBeCloseTo(10, 9);
    // Both halves, below and above.
    expect(Math.min(...pts.map((p) => p[1]))).toBeCloseTo(-5, 1);
    expect(Math.max(...pts.map((p) => p[1]))).toBeCloseTo(15, 1);
  });

  it('tells letters side by side from pieces above each other', () => {
    const g = letterGaps([square(0, 0), square(10.8, 0), square(0, 11.2)], 1.5);
    expect(g.side).toBeCloseTo(0.8, 9);
    expect(g.other).toBeCloseTo(1.2, 9);
  });

  it('reports nothing at or beyond the limit', () => {
    expect(letterGaps([square(0, 0), square(11.5, 0)], 1.5)).toEqual({ side: Infinity, other: Infinity });
  });

  it('measures outlines, not boxes: a slanted gap', () => {
    const tri = (x: number, flip: boolean): ImportedPart => ({
      shape: {
        outer: {
          verts: flip
            ? [
                { x: 10, y: 0, b: 0 },
                { x: 10, y: 10, b: 0 },
                { x: 0, y: 10, b: 0 },
              ]
            : [
                { x: 0, y: 0, b: 0 },
                { x: 10, y: 0, b: 0 },
                { x: 0, y: 10, b: 0 },
              ],
        },
        holes: [],
      },
      x,
      y: 0,
    });
    // The boxes overlap, the slanted sides are 1 mm apart.
    const g = letterGaps([tri(0, false), tri(Math.SQRT2, true)], 3);
    expect(g.side).toBeCloseTo(1, 9);
  });

  it('finds the smallest spacing that keeps letters a kerf apart', () => {
    const layout = (s: number) => [0, 1, 2].map((k) => square(k * (10.4 + s), 0));
    expect(spacingFor(layout, 0, 1.5)).toBeCloseTo(1.1, 9);
    // Already wide enough: unchanged.
    expect(spacingFor(layout, 2, 1.5)).toBe(2);
    // Spacing that does not move them apart: no answer.
    expect(spacingFor(() => [square(0, 0), square(10.5, 0)], 0, 1.5)).toBeNull();
  });
});

describe('inner forms', () => {
  it('sizes a hole as kerf-cam does', () => {
    expect(holeSize(round(6))).toBeCloseTo(6, 6);
    expect(holeSize(square(0, 0, 4).shape.outer)).toBe(4);
  });

  it('mirrors kerf-cam: lost up to the kerf, rough below the thickness', () => {
    expect(holeFault(1.5, 1.5, 3)).toBe('lost');
    expect(holeFault(2, 1.5, 3)).toBe('rough');
    expect(holeFault(3, 1.5, 3)).toBeNull();
  });

  it('lists each character once, by its worst inner form', () => {
    const holes: Record<string, Contour[]> = { e: [round(2)], a: [round(1)], o: [round(5)], B: [round(4), round(1.2)] };
    expect(smallCounters('Bee ao', (ch) => holes[ch] ?? [], 1.5, 3)).toEqual({ lost: ['B', 'a'], rough: ['e'] });
    expect(quoted(['e', 'a'])).toBe('„e“, „a“');
  });
});

describe('hints for the panel', () => {
  const holes: Record<string, Contour[]> = { e: [round(1.2)], a: [round(2)], o: [round(5)] };
  const base = { text: 'eao', spacing: 0, kerf: 1.4, thickness: 3, holesOf: (ch: string) => holes[ch] ?? [] };

  it('names the kerf, offers wider spacing and lists the small inner forms', () => {
    const r = checkText({ ...base, layout: (s) => [square(0, 0), square(10.5 + s, 0)] });
    expect(r).toEqual({
      widen: true,
      hints: [
        'Buchstaben liegen zu eng für den Schnittspalt (1,4 mm). Abstand erhöhen oder größer schreiben.',
        'Innenformen von „e“ kleiner als der Schnittspalt, werden nicht ausgeschnitten.',
        'Innenformen von „a“ zu klein, werden nicht sauber.',
      ],
    });
  });

  it('asks for larger letters when only pieces above each other are too close', () => {
    const r = checkText({ ...base, text: 'o', layout: () => [square(0, 0), square(0, 11)] });
    expect(r).toEqual({ widen: false, hints: ['Teile der Buchstaben liegen zu eng für den Schnittspalt (1,4 mm), etwa der Punkt auf dem i. Größer schreiben.'] });
  });

  it('says nothing when all is well', () => {
    expect(checkText({ ...base, text: 'o', layout: () => [square(0, 0), square(12, 0)] })).toEqual({ widen: false, hints: [] });
  });

  it('asks for wider bridges on a sign when the kerf would burn them away', () => {
    const sign = { ...base, text: 'o', layout: () => [square(0, 0), square(12, 0)] };
    // Kerf 1,4 mm: a bridge needs 2,8 mm.
    expect(minBridge(1.4)).toBe(2.8);
    expect(checkText({ ...sign, bridge: 1.4 }).hints).toEqual(['Stege zu schmal für den Schnittspalt, mindestens 2,8 mm.']);
    expect(checkText({ ...sign, bridge: 2.7 }).hints).toEqual(['Stege zu schmal für den Schnittspalt, mindestens 2,8 mm.']);
    expect(checkText({ ...sign, bridge: 2.8 }).hints).toEqual([]);
    expect(checkText({ ...sign, bridge: 4 }).hints).toEqual([]);
    // Single letters have no bridges.
    expect(checkText(sign).hints).toEqual([]);
  });

  it('keeps the spacing hint first, so its button stays beside it', () => {
    const r = checkText({ ...base, bridge: 1, layout: (s) => [square(0, 0), square(10.5 + s, 0)] });
    expect(r.widen).toBe(true);
    expect(r.hints[0]).toContain('Abstand erhöhen');
    expect(r.hints[1]).toBe('Stege zu schmal für den Schnittspalt, mindestens 2,8 mm.');
  });

  it('speaks English, with its decimal point and quotes', () => {
    locale.lang = 'en';
    try {
      const r = checkText({ ...base, bridge: 1, layout: (s) => [square(0, 0), square(10.5 + s, 0)] });
      expect(r.hints).toEqual([
        'Letters too close for the kerf (1.4 mm). Increase the spacing or make the text larger.',
        'Bridges too narrow for the kerf, at least 2.8 mm.',
        'Inner shapes of "e" smaller than the kerf, they will not be cut.',
        'Inner shapes of "a" too small, they will not come out clean.',
      ]);
    } finally {
      locale.lang = 'de';
    }
  });

  it('rounds the narrowest bridge up to a tenth', () => {
    expect(minBridge(1.5)).toBe(3);
    expect(minBridge(1.73)).toBe(3.5);
  });
});

describe('with a real font', () => {
  let font: Uint8Array | null = null;
  beforeAll(async () => {
    const fs = 'node:fs';
    const { readFileSync, existsSync } = (await import(/* @vite-ignore */ fs)) as {
      readFileSync: (u: URL | string) => Uint8Array<ArrayBuffer>;
      existsSync: (p: string) => boolean;
    };
    loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
    const arial = 'C:/Windows/Fonts/arial.ttf';
    if (existsSync(arial)) font = readFileSync(arial);
  });
  const options = (text: string, height: number, spacing = 0): TextOptions => ({ text, height, spacing, mode: 'letters', margin: 10, radius: 0, bridge: 4 });

  it('small letters sit closer than the kerf; the spacing found keeps them apart', ({ skip }) => {
    if (!font) return skip();
    const f = font;
    const layout = (s: number) => cam.text(f, options('Kerbe', 8, s)).parts;
    expect(letterGaps(layout(0), 1.5).side).toBeLessThan(1.5);
    const s = spacingFor(layout, 0, 1.5)!;
    expect(s).toBeGreaterThan(0);
    expect(letterGaps(layout(s), 1.5).side).toBe(Infinity);
    // The smallest such spacing, to 0.1 mm.
    expect(letterGaps(layout(s - 0.1), 1.5).side).toBeLessThan(1.5);
    // Large letters are far enough apart as drawn.
    expect(letterGaps(cam.text(f, options('Kerbe', 40)).parts, 1.5).side).toBe(Infinity);
  });

  it('finds the small inner forms of e and a at 8 mm, none at 40 mm', ({ skip }) => {
    if (!font) return skip();
    const f = font;
    const holes = (height: number) => (ch: string) => cam.text(f, options(ch, height)).parts.flatMap((p) => p.shape.holes);
    const small = smallCounters('ea', holes(8), 1.5, 3);
    expect([...small.lost, ...small.rough].sort()).toEqual(['a', 'e']);
    expect(smallCounters('ea', holes(40), 1.5, 3)).toEqual({ lost: [], rough: [] });
  });
});
