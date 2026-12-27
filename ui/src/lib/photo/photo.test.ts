import { afterEach, describe, expect, it, vi } from 'vitest';
import { draw, origin, sketchOut } from '../cam/draw.svelte';
import { sketch } from '../sketch/sketch.svelte';
import { emptySketch } from '../sketch/model';
import { unchecked } from '../sketch/sizes';
import { walk } from '../sketch/walk.svelte';
import { drawn, odd, PENS, PhotoPart, SHEET_W, unsure } from './photo.svelte';
import { lensOf } from './read';
import type { Ask, Found, Reader } from './reader';
import type { Edge, Pair, Part, Seg } from './shapes';

const loop = (v: Pair[]): Edge => ({ kind: 'path', segs: v.map((a, i): Seg => ({ kind: 'line', a, b: v[(i + 1) % v.length]! })) });
const box = (x0: number, y0: number, x1: number, y1: number) => loop([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const round = (x: number, y: number, d: number): Edge => ({ kind: 'circle', c: [x, y], r: d / 2 });
const part = (edges: Edge[], more: Partial<Part> = {}): Part => ({ shapes: edges.map((edge, i) => ({ hole: i > 0, edge })), spots: [], guessed: 0, lo: [-50, -50], hi: [250, 160], ...more });
const PLATE = [box(0, 0, 160, 110), round(20, 20, 14), round(140, 90, 14)];
/** The line of a pen round the plate, seen as a thin part: outer edge, and inside it as a hole. */
const LINE = [box(-1, -1, 161, 111), box(0, 0, 160, 110)];

/** The same drawn by hand, as it comes from the reader; `shake` in mm. */
const hand = (edges: Edge[], shake = 0): Part => {
  const p = part(edges);
  const wave = (i: number) => shake * Math.sin(i / 9);
  const points = (e: Edge): Pair[] =>
    e.kind === 'circle'
      ? Array.from({ length: 80 }, (_, i): Pair => [e.c[0] + (e.r + wave(i) / 4) * Math.cos(i / 12.732), e.c[1] + (e.r + wave(i) / 4) * Math.sin(i / 12.732)])
      : e.segs.flatMap((s) => {
          const [dx, dy] = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
          const l = Math.hypot(dx, dy);
          const n = Math.round(l * 3);
          return Array.from({ length: n }, (_, i): Pair => [s.a[0] + (dx * i) / n - (dy / l) * wave(i), s.a[1] + (dy * i) / n + (dx / l) * wave(i)]);
        });
  return { ...p, shapes: p.shapes.map((s) => ({ ...s, drawn: { points: points(s.edge), calm: s.edge } })) };
};

const FOUND: Found = { ok: true, marks: 14, sheets: 1, uneven: 0.1 };
const settled = () => new Promise((r) => setTimeout(r, 0));
/** Answers with what `trace` gives for what is asked. */
function made(trace: (a: Ask) => Part | null, found = FOUND) {
  const asked: Ask[] = [];
  const reader: Reader = {
    open: vi.fn(async () => found),
    trace: async (a) => (asked.push(a), trace(a)),
    flat: async (_x, _y, _s, w, h) => new Uint8Array(w * h * 4),
    close: vi.fn(),
  };
  const p = new PhotoPart(reader, async () => ({ rgba: new Uint8ClampedArray(4), width: 1, height: 1, lens: 0 }), () => 'data:,');
  return { p, asked, reader };
}
const PHOTO = new Blob(['x']);

afterEach(() => {
  walk.leave();
  sketch.load(emptySketch());
});

describe('a photo of a part', () => {
  it('asks for the thickness, then goes into the sketch; undo brings the old one back with its name', async () => {
    sketchOut.name = 'Alt';
    origin.sketch = { id: 4, name: 'Alt' };
    const { p, asked } = made(() => part(PLATE));
    await p.take(PHOTO);
    expect([p.phase, p.open, p.use()]).toEqual(['part', 'thick', false]);
    await p.setThick(5);
    expect(asked.at(-1)).toMatchObject({ thick: 5, pen: null });
    expect(p.open).toBe(null);
    p.confirm();
    expect(p.use()).toBe(true);
    expect(draw.mode).toBe('sketch');
    expect(sketchOut.name).toBe('');
    expect(sketch.s.ents).toHaveLength(6);
    expect(sketch.behind).toMatchObject({ url: 'data:,' });
    // The width was measured on the part: it is not asked for any more.
    const left = unchecked(sketch.s);
    expect(left.map((z) => z.name)).not.toContain('width');
    expect(left[0]).toMatchObject({ name: 'height', value: 110 });
    sketch.undo();
    expect([sketch.s.ents.length, sketchOut.name, origin.sketch?.id, sketch.behind]).toEqual([0, 'Alt', 4, null]);
    sketch.redo();
    expect(sketch.behind).not.toBe(null);
  });

  it('sees by itself that it is the line of a pen, and needs no thickness then', async () => {
    expect([drawn(part(LINE)), drawn(part(PLATE)), drawn(part([box(0, 0, 200, 8)]))]).toEqual([true, false, false]);
    const { p, asked } = made((a) => (a.drawing ? hand(PLATE) : part(a.pen === null ? LINE : PLATE)));
    await p.take(PHOTO);
    // Straight sides and right angles: a part may have lain there. Kerf asks.
    expect([p.kind, p.open, p.use()]).toEqual([null, 'kind', false]);
    await p.setKind('round');
    expect([p.kind, p.pen, p.open, p.width, asked.at(-1)!.pen]).toEqual(['round', 'ballpoint', null, 160, PENS.ballpoint]);
    await p.setPen('felt');
    expect([p.pen, asked.at(-1)!.pen]).toEqual(['felt', PENS.felt]);
  });

  it('a drawing is told from it by its shake; its sizes are nothing to check', async () => {
    const { p, asked } = made((a) => (a.drawing ? hand(PLATE, 0.5) : a.pen === null ? part(LINE) : null));
    await p.take(PHOTO);
    expect([p.kind, p.open, p.width]).toEqual(['drawing', null, 160]);
    // Not to be had: all stays.
    await p.setKind('round');
    expect([p.kind, asked.at(-1)!.drawing]).toEqual(['drawing', true]);
    p.measure(200);
    expect([p.width, p.half, p.read!.found[1]!.w]).toEqual([200, true, 17.5]);
    p.measure(100.3);
    expect([p.width, p.half]).toEqual([100.3, true]);
    p.measure(200);
    expect(p.use()).toBe(true);
    expect(unchecked(sketch.s)).toEqual([]);
  });

  it('a gap that was closed is looked at once, each by itself', async () => {
    const { p } = made((a) => (a.drawing ? { ...hand(PLATE, 0.5), spots: [{ shape: 0, at: [80, 0], len: 5 }, { shape: 0, at: [90, 0], len: 4 }], open: [[[10, 130], [60, 131]]] } : part(LINE)));
    await p.take(PHOTO);
    expect([p.open, p.left.length, p.loose.length]).toEqual(['spots', 2, 1]);
    p.pass(p.left[0]!);
    expect(p.left).toHaveLength(1);
    p.pass(p.left[0]!);
    expect(p.open).toBe(null);
  });

  it('a narrow part without a line in the photo stays a part', async () => {
    const { p, asked } = made((a) => (a.drawing ? null : part([box(0, 0, 200, 2)])));
    await p.take(PHOTO);
    expect([p.phase, p.kind]).toEqual(['part', 'part']);
    // The reader holds the part again, not the search for a line.
    expect(asked.at(-1)!.drawing).toBe(false);
    expect(asked.some((a) => a.drawing)).toBe(true);
  });

  it('one size measured on the part corrects all, and stays right when the thickness changes', async () => {
    const { p } = made((a) => part([box(0, 0, 160 - a.thick, 110)]));
    await p.take(PHOTO);
    await p.setThick(0);
    p.measure(163.2);
    expect([p.firm, p.half, p.width]).toEqual([true, false, 163.2]);
    expect(p.read!.found[0]!.h).toBeCloseTo(112.2, 6);
    await p.setThick(4);
    expect(p.width).toBeCloseTo(163.2, 6);
  });

  it('the sheet measured only at the result corrects what is there, and what is traced later', async () => {
    const { p, asked } = made(() => part(PLATE));
    p.sheet = null;
    await p.take(PHOTO);
    await p.setThick(4);
    p.setSheet(SHEET_W * 0.95);
    expect([p.width, p.firm]).toEqual([152, false]);
    expect(p.read!.found[1]!.w).toBeCloseTo(13.5, 1);
    // The reader measures in the sheet it was given: the thickness goes in as it would see it.
    await p.setThick(3.8);
    expect(asked.at(-1)!.thick).toBeCloseTo(4, 6);
    // Set right again: no trace of the first value.
    p.setSheet(SHEET_W);
    expect(p.width).toBe(160);
  });

  it('a hole that did not come out round is looked at, whatever the photo said of its edge', () => {
    const bent: Edge = { kind: 'path', segs: [
      { kind: 'arc', a: [27, 20], b: [13, 20], c: [20, 20], r: 7, ccw: true },
      { kind: 'line', a: [13, 20], b: [16, 14.5] },
      { kind: 'line', a: [16, 14.5], b: [24, 14.5] },
      { kind: 'line', a: [24, 14.5], b: [27, 20] },
    ] };
    const p = part([PLATE[0]!, bent, round(140, 90, 14)]);
    const looks = [{ of: 0, look: 'rect' as const }, { of: 1, look: 'free' as const }, { of: 2, look: 'circle' as const }];
    expect(odd(p, looks)).toEqual([1]);
    expect(unsure(p, new Set(), [1]).map((s) => [s.hole, s.x, s.y])).toEqual([[true, -1, -1]]);
    // A long cutout is no hole gone wrong.
    expect(odd(part([PLATE[0]!, { kind: 'path', segs: [{ kind: 'arc', a: [40, 50], b: [40, 60], c: [40, 55], r: 5, ccw: true }, { kind: 'line', a: [40, 60], b: [100, 60] }, { kind: 'line', a: [100, 60], b: [100, 50] }, { kind: 'line', a: [100, 50], b: [40, 50] }] }]), looks.slice(0, 2))).toEqual([]);
  });

  it('places Kerf is unsure of are looked at before the sketch; a hole left out is none', async () => {
    const spots = [
      { at: [0, 55] as Pair, len: 9, shape: 0 },
      { at: [140, 84] as Pair, len: 5, shape: 2 },
      { at: [0, 60] as Pair, len: 3, shape: 0 },
    ];
    expect(unsure(part(PLATE, { spots }), new Set()).map((s) => [s.hole, s.x, s.y])).toEqual([[false, -1, 0], [true, 1, 1]]);
    const { p } = made(() => part(PLATE, { spots }));
    await p.take(PHOTO);
    await p.setThick(3);
    expect([p.open, p.left.length]).toEqual(['spots', 2]);
    p.toggle([2]);
    expect(p.left).toHaveLength(1);
    // Traced anew, the hole left out stays out.
    await p.setThick(2);
    expect([...p.off]).toEqual([2]);
    p.pass(p.left[0]!);
    expect(p.open).toBe(null);
    await p.widen(1);
    expect(p.open).toBe('spots');
  });

  it('says why there is nothing', async () => {
    const none = made(() => part(PLATE), { ...FOUND, ok: false });
    await none.p.take(PHOTO);
    expect([none.p.phase, none.p.why]).toEqual(['failed', 'sheet']);
    const empty = made(() => null);
    await empty.p.take(PHOTO);
    expect([empty.p.phase, empty.p.why]).toEqual(['failed', 'part']);
  });

  it('one that comes from the phone waits while another is worked on, and starts right away otherwise', async () => {
    const { p, reader } = made(() => part(PLATE));
    p.watch(true);
    p.accept(PHOTO);
    await settled();
    await settled();
    expect([p.phase, p.news]).toEqual(['part', false]);
    p.accept(new Blob(['y']));
    expect(p.waiting).not.toBe(null);
    expect(reader.open).toHaveBeenCalledTimes(1);
    p.useWaiting();
    expect([p.waiting, p.phase]).toEqual([null, 'reading']);
  });
});

describe('the lens in the file', () => {
  /** A JPEG head with an EXIF part that says `mm` as focal length on 35 mm film. */
  function jpeg(mm: number, little: boolean): ArrayBuffer {
    const d = new DataView(new ArrayBuffer(64));
    [0xffd8, 0xffe1].forEach((v, i) => d.setUint16(i * 2, v));
    d.setUint16(4, 52);
    d.setUint32(6, 0x45786966);
    const [t, u16, u32] = [12, (at: number, v: number) => d.setUint16(12 + at, v, little), (at: number, v: number) => d.setUint32(12 + at, v, little)];
    d.setUint16(t, little ? 0x4949 : 0x4d4d);
    u16(2, 42);
    u32(4, 8);
    // One entry that leads to the camera's own list, there one with the focal length.
    u16(8, 1);
    u16(10, 0x8769);
    u16(12, 4);
    u32(14, 1);
    u32(18, 26);
    u16(26, 1);
    u16(28, 0xa405);
    u16(30, 3);
    u32(32, 1);
    u16(36, mm);
    return d.buffer;
  }
  it('is read in both byte orders, and nothing is made up', () => {
    expect(lensOf(jpeg(26, true))).toBeCloseTo(26 / 36);
    expect(lensOf(jpeg(26, false))).toBeCloseTo(26 / 36);
    expect(lensOf(jpeg(26, true).slice(0, 30))).toBe(0);
    expect(lensOf(new ArrayBuffer(0))).toBe(0);
  });
});
