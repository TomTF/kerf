import { beforeAll, describe, expect, it } from 'vitest';
import { cam, loadCamSync } from '../cam/wasm';
import { build } from '../assist/build';
import { shape, type Plan } from '../assist/plan';
import { contourSegs, contourTrace, cornersOf, roundings, segPoints, type Contour } from './contour';
import { addCorner, boxAround, canFree, hardCorners, makeFree, placeAt, placeIn, removeCorner, resize, soften, tangled } from './free';
import { addCon, addEnt, addPoint, bounds, distance, emptySketch, entity, length, mergePoints, point, repair, type Path, type Sketch } from './model';
import { crossed, cutSegments, expand } from './pattern';
import { quiet, shownSizes } from './quiet';
import { SketchStore } from './sketch.svelte';
import { freedom, solve } from './solve';

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

/** An animal as a language model describes it: 39 corners, most of them rounded, hardly a level side. */
const ANIMAL: [number, number, number][] = [
  [33.1, 0, 0], [34.1, 11.9, 0], [34.1, 39.8, 10], [28.1, 65.9, 10], [28.9, 91.9, 1.5], [16.4, 76, 10], [9.3, 46.3, 8], [0, 39.8, 0], [4, 69.7, 20], [18.2, 104.2, 15],
  [38.2, 113.9, 20], [60, 118, 30], [94.9, 109.7, 40], [127.1, 117.6, 15], [150.3, 145.3, 20], [169.9, 155.8, 3], [178, 167.7, 0], [182, 151.9, 0], [200, 117.6, 3], [200, 109.7, 3],
  [190.5, 105.7, 4], [177.2, 125.3, 6], [169.7, 125.1, 3], [164, 111.7, 10], [157.8, 87.9, 10], [150.1, 67.7, 20], [142, 37.6, 15], [142, 11.9, 0], [144, 0, 0], [133.1, 0, 0],
  [134.1, 11.9, 0], [134.1, 34.9, 10], [129.9, 59.8, 10], [120.2, 63.8, 8], [75, 67.9, 20], [52.9, 64.2, 10], [42, 37.8, 15], [42, 11.9, 0], [44, 0, 0],
];
const animal = (cutouts: Plan['cutouts'] = []) =>
  build({ name: 'Tier', cutouts, assumptions: [], missing: [], read: [], outline: shape({ kind: 'polygon', points: ANIMAL.map(([x, y, r]) => ({ x, y, r })) }) }).sketch;

function contour(s: Sketch, at: [number, number, number?][], b?: number[]): number {
  return addEnt(s, { kind: 'path', v: at.map(([x, y]) => addPoint(s, x, y)), r: at.map((p) => p[2] ?? 0), b: b ?? at.map(() => 0) });
}
const path = (s: Sketch, id: number) => entity(s, id) as Path;
const at = (s: Sketch) => (id: number) => point(s, id);
/** Area inside a contour, to compare two courses. */
function area(s: Sketch, e: Contour): number {
  const t = contourTrace(at(s), e, 0.001);
  return Math.abs(t.slice(1).reduce((a, q, i) => a + t[i]!.x * q.y - q.x * t[i]!.y, 0) / 2);
}

describe('the course of a contour', () => {
  it('rounds its corners and stays closed', () => {
    const s = emptySketch();
    const e = path(s, contour(s, [[0, 0, 10], [100, 0, 10], [100, 60], [0, 60]]));
    const segs = contourSegs(at(s), e);
    expect(segs.filter((g) => g.b)).toHaveLength(2);
    segs.forEach((g, i) => expect(Math.hypot(g.z[0] - segs[(i + 1) % segs.length]!.a[0], g.z[1] - segs[(i + 1) % segs.length]!.a[1])).toBeLessThan(1e-9));
    expect(area(s, e)).toBeCloseTo(6000 - 2 * (100 - (Math.PI * 100) / 4), 1);
    expect(distance(s, e, 50, 5)).toBeCloseTo(5);
    expect(length(s, e)).toBeCloseTo(320 - 40 + 10 * Math.PI);
  });
  it('gives way where two roundings do not fit on a side, the set radius stays', () => {
    const s = emptySketch();
    const e = path(s, contour(s, [[0, 0, 40], [50, 0, 40], [50, 200], [0, 200]]));
    expect(roundings(at(s), e).map((w) => Math.round(w.r))).toEqual([25, 25, 0, 0]);
    expect(e.r[0]).toBe(40);
    expect(area(s, e)).toBeLessThan(10000);
  });
  it('an arc counts with what is drawn of it', () => {
    const s = emptySketch();
    const e = path(s, contour(s, [[0, 0], [100, 0], [100, 50], [0, 50]], [0, 1, 0, 0]));
    expect(bounds(s)).toMatchObject({ minX: 0, maxY: 50 });
    expect(bounds(s)!.maxX).toBeCloseTo(125);
    expect(Math.max(...segPoints(contourSegs(at(s), e)[1]!, 0.01).map((q) => q.x))).toBeCloseTo(125);
  });
});

describe('lines and arcs turned into a contour', () => {
  /** What the CAM core cuts: box and number of contours. */
  const cut = (s: Sketch) => {
    const { parts } = cam.sketch(cutSegments(s));
    return parts.map((p) => ({ holes: p.shape.holes.length, verts: p.shape.outer.verts.length }));
  };
  function slot(): Sketch {
    return build({ name: 'L', cutouts: [], assumptions: [], missing: [], read: [], outline: shape({ kind: 'slot', width: 100, height: 30 }) }).sketch;
  }
  it('keeps the course: a slot, a rounded plate with a hole', () => {
    for (const [s, size] of [
      [slot(), 70 * 30 + Math.PI * 225],
      [build({ name: 'P', cutouts: [shape({ kind: 'circle', x: 20, y: 0, diameter: 10 })], assumptions: [], missing: [], read: [], outline: shape({ kind: 'rect', width: 100, height: 60, corner: 8 }) }).sketch, 6000 - (4 - Math.PI) * 64],
    ] as const) {
      const before = bounds(s)!;
      const holes = cut(s)[0]!.holes;
      const id = makeFree(s, [s.ents[0]!.id])!;
      expect(path(s, id).v).toHaveLength(4);
      for (const k of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(bounds(s)![k]).toBeCloseTo(before[k]);
      expect(area(s, path(s, id))).toBeCloseTo(size, 0);
      expect(cut(s)).toMatchObject([{ holes }]);
      expect(freedom(s).open).toBe(0);
      expect(repair(structuredClone(s))).toEqual(s);
    }
  });
  it('an arc that meets its neighbours at an angle stays one', () => {
    const s = emptySketch();
    const [a, b, c, d, m] = [addPoint(s, 0, 0), addPoint(s, 100, 0), addPoint(s, 100, 50), addPoint(s, 0, 50), addPoint(s, 50, 50)];
    const first = addEnt(s, { kind: 'line', a, b });
    addEnt(s, { kind: 'line', a: b, b: c });
    // Drawn against the direction of the lines: the notch goes into the plate.
    addEnt(s, { kind: 'arc', c: m, a: d, b: c });
    addEnt(s, { kind: 'line', a: d, b: a });
    const e = path(s, makeFree(s, [first])!);
    expect(e.v).toHaveLength(4);
    expect(e.b.map((x) => Math.round(Math.abs(x) * 1000) / 1000).sort()).toEqual([0, 0, 0, 1]);
    expect(area(s, e)).toBeCloseTo(Math.abs(5000 - (Math.PI * 2500) / 2), 0);
  });
  it('is offered for one closed outline only', () => {
    const s = emptySketch();
    const p = [addPoint(s, 0, 0), addPoint(s, 50, 0), addPoint(s, 0, 50)];
    const l = [addEnt(s, { kind: 'line', a: p[0]!, b: p[1]! }), addEnt(s, { kind: 'line', a: p[1]!, b: p[2]! })];
    const round = addEnt(s, { kind: 'circle', c: addPoint(s, 200, 0), r: 5 });
    expect(canFree(s, [l[0]!])).toBe(false);
    l.push(addEnt(s, { kind: 'line', a: p[2]!, b: p[0]! }));
    expect(canFree(s, [l[0]!])).toBe(true);
    expect(canFree(s, l)).toBe(true);
    expect(canFree(s, [l[0]!, round])).toBe(false);
    expect(canFree(s, [round])).toBe(false);
    expect(cornersOf([])).toEqual([]);
  });
});

describe('a contour changed at its corners', () => {
  it('a new corner changes nothing until it is moved, a side that is an arc stays one', () => {
    const s = emptySketch();
    const id = contour(s, [[0, 0, 5], [100, 0], [100, 50], [0, 50]], [0, 1, 0, 0]);
    const before = area(s, path(s, id));
    const p = addCorner(s, id, 50, -3)!;
    expect(point(s, p)).toMatchObject({ x: 50, y: 0 });
    const q = addCorner(s, id, 130, 25)!;
    expect(point(s, q).x).toBeCloseTo(125);
    expect(path(s, id).v).toHaveLength(6);
    expect(area(s, path(s, id))).toBeCloseTo(before, 1);
    expect(removeCorner(s, p)).toBe(true);
    expect(s.pts.some((x) => x.id === p)).toBe(false);
    expect(repair(structuredClone(s))).toEqual(s);
  });
  it('keeps three corners', () => {
    const s = emptySketch();
    const id = contour(s, [[0, 0], [50, 0], [0, 50]]);
    expect(removeCorner(s, path(s, id).v[0]!)).toBe(false);
    // Points joined: a corner that falls onto the next one goes, and with too few left the contour.
    mergePoints(s, path(s, id).v[0]!, path(s, id).v[1]!);
    expect(s.ents).toEqual([]);
  });
  it('grows as a whole, its radii too', () => {
    const s = emptySketch();
    const id = contour(s, [[10, 10, 6], [110, 10], [110, 60]]);
    const was = boxAround(s, path(s, id));
    const r = 6 * (200 / (was.maxX - was.minX));
    resize(s, id, { w: 200 });
    const b = boxAround(s, path(s, id));
    expect(b.maxX - b.minX).toBeCloseTo(200);
    expect(b.minX).toBeCloseTo(was.minX);
    expect(b.minY).toBeCloseTo(was.minY);
    expect(path(s, id).r[0]).toBeCloseTo(r);
    resize(s, id, { h: 50 });
    const c = boxAround(s, path(s, id));
    expect(c.maxY - c.minY).toBeCloseTo(50);
  });
  it('a hole in it is placed by its middle and stays there', () => {
    const s = emptySketch();
    const id = contour(s, [[10, 10], [110, 10], [110, 60], [10, 60]]);
    const c = addEnt(s, { kind: 'circle', c: addPoint(s, 40, 40), r: 5 });
    expect(freedom(s).open).toBe(1);
    addCon(s, { kind: 'radius', e: c, value: 5 });
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    expect(placeIn(s, c)).toMatchObject({ x: 30, y: 30 });
    placeAt(s, c, { x: 20 });
    expect(solve(s).ok).toBe(true);
    expect(placeIn(s, c)).toMatchObject({ x: 20, y: 30 });
    expect(placeIn(s, id)).toBeNull();
  });
  it('copies in a pattern keep its course', () => {
    const s = emptySketch();
    const id = contour(s, [[0, 0, 2], [10, 0], [10, 10]], [0, 0.3, 0]);
    s.pats.push({ id: s.next++, of: [id], skip: [], kind: 'row', dir: 'x', sign: 1, n: 3, spread: 'step', step: 20, edge: 0 });
    const x = expand(s).s;
    const all = x.ents.filter((e): e is Path => e.kind === 'path');
    expect(all).toHaveLength(3);
    for (const e of all) expect(area(x, e)).toBeCloseTo(area(s, path(s, id)));
    expect(cam.sketch(cutSegments(s)).parts).toHaveLength(3);
  });
});

describe('an animal, described in words', () => {
  it('becomes one contour with nothing left open and no sizes on it', () => {
    const s = animal([shape({ kind: 'circle', x: 100, y: 90, diameter: 8 })]);
    expect(s.ents.map((e) => e.kind)).toEqual(['path', 'circle']);
    expect(s.pts).toHaveLength(40);
    expect(s.cons).toHaveLength(1);
    expect(freedom(s)).toEqual({ open: 0, free: [] });
    expect(crossed(s)).toBe(false);
    // The size asked for is that of the finished part, its corners rounded.
    const b = boxAround(s, s.ents[0] as Path);
    expect(b.minX).toBeCloseTo(0, 2);
    expect(b.maxX).toBeCloseTo(200, 2);
    expect(b.maxY).toBeCloseTo(167.7, 2);
    expect(cam.sketch(cutSegments(s)).parts).toMatchObject([{ shape: { holes: [{}] } }]);
  });
  it('dragging a corner moves that corner and nothing else', () => {
    const store = new SketchStore();
    store.load(animal());
    const e = store.s.ents[0] as Path;
    const before = store.s.pts.map((p) => ({ ...p }));
    store.drag(e.v[9]!, 15, 100);
    store.dragEnd();
    expect(store.s.pts.filter((p, i) => p.x !== before[i]!.x || p.y !== before[i]!.y).map((p) => p.id)).toEqual([e.v[9]]);
    expect(store.open).toBe(0);
    store.undo();
    expect(store.s.pts).toEqual(before);
  });
  it('a corner dragged across the outline, or over a hole, is noticed', () => {
    const drag = (s: Sketch, x: number, y: number) => {
      const store = new SketchStore();
      store.load(s);
      const e = store.s.ents[0] as Path;
      store.drag(e.v.find((id) => point(store.s, id).x === 18.2)!, x, y);
      store.dragEnd();
      return store.s;
    };
    expect(tangled(animal())).toBe(false);
    expect(tangled(drag(animal(), 15, 100))).toBe(false);
    expect(tangled(drag(animal(), 60, 40))).toBe(true);
    const hole = [shape({ kind: 'circle', x: 60, y: 90, diameter: 8 })];
    expect(tangled(animal(hole))).toBe(false);
    expect(tangled(drag(animal(hole), 60, 90))).toBe(true);
  });
  it('a corner chosen is what "remove" takes, not the whole contour', () => {
    const store = new SketchStore();
    store.load(animal());
    const e = store.s.ents[0] as Path;
    store.pickContour(e.id, { corner: e.v[4]! });
    expect(store.corner).toBe(e.v[4]);
    store.setCorner({ r: 3 });
    expect((store.s.ents[0] as Path).r[4]).toBe(3);
    store.removeSelected();
    expect((store.s.ents[0] as Path).v).toHaveLength(38);
    expect(store.corner).toBeNull();
    store.pickContour(e.id, { x: 34.1, y: 25 });
    store.splitSide();
    expect((store.s.ents[0] as Path).v).toHaveLength(39);
    expect(point(store.s, store.corner!)).toMatchObject({ x: 34.1, y: 25 });
    store.pick([e.id]);
    store.removeSelected();
    expect(store.s.ents).toEqual([]);
  });
});

describe('soft corners', () => {
  const round = (s: Sketch, e: Path) => roundings(at(s), e);
  /** Largest jump in direction where two pieces of the outline meet, away from its tips (degrees). */
  const kink = (s: Sketch, e: Path) => {
    const segs = contourSegs(at(s), e);
    const dir = (g: (typeof segs)[number], end: boolean) => Math.atan2(g.z[1] - g.a[1], g.z[0] - g.a[0]) + (end ? 2 : -2) * Math.atan(g.b);
    const d = segs.map((g, i) => {
      const x = dir(segs[(i + 1) % segs.length]!, false) - dir(g, true);
      return (Math.abs(Math.atan2(Math.sin(x), Math.cos(x))) * 180) / Math.PI;
    });
    return Math.max(...d.filter((x) => x < 34));
  };
  const straight = (s: Sketch, e: Path) => contourSegs(at(s), e).reduce((a, g) => a + (g.b ? 0 : Math.hypot(g.z[0] - g.a[0], g.z[1] - g.a[1])), 0) / length(s, e);

  it('take what their sides leave: half next to a sharp one, nothing from a set radius', () => {
    const s = emptySketch();
    const e = path(s, contour(s, [[0, 0], [100, 0], [100, 60], [0, 60]]));
    e.r = ['soft', 0, 0, 0];
    expect(round(s, e).map((w) => w.r)[0]).toBeCloseTo(30);
    e.r = ['soft', 0, 0, 50];
    expect(round(s, e).map((w) => Math.round(w.r))).toEqual([10, 0, 0, 50]);
    e.r = ['soft', 'soft', 'soft', 'soft'];
    expect(round(s, e).map((w) => Math.round(w.r))).toEqual([30, 30, 30, 30]);
    expect(area(s, e)).toBeCloseTo(6000 - (4 - Math.PI) * 900, 0);
    // Next to an arc a corner stays sharp.
    e.b = [0.5, 0, 0, 0];
    expect(round(s, e).map((w) => Math.round(w.r))).toEqual([0, 0, 30, 30]);
    expect(repair(structuredClone(s))).toEqual(s);
  });
  it('an animal runs smoothly but for its tips, as large as before, and the CAM core cuts it', () => {
    const s = animal([shape({ kind: 'circle', x: 100, y: 90, diameter: 8 })]);
    const e = s.ents[0] as Path;
    const [was, hard] = [boxAround(s, e), straight(s, e)];
    soften(s, e.id);
    expect(e.r.filter((r) => r === 0)).toHaveLength(6);
    expect(hardCorners(s, e)).toEqual([]);
    expect(straight(s, e)).toBeLessThan(hard / 2);
    expect(kink(s, e)).toBeLessThan(0.5);
    for (const k of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(boxAround(s, e)[k]).toBeCloseTo(was[k], 2);
    expect(tangled(s)).toBe(false);
    expect(cam.sketch(cutSegments(s)).parts).toMatchObject([{ shape: { holes: [{}] } }]);
  });
  it('in an outline without any rounding all of them are meant', () => {
    const s = emptySketch();
    const e = path(s, contour(s, [[0, 0], [100, 0], [100, 60], [0, 60]]));
    soften(s, e.id);
    expect(e.r).toEqual(['soft', 'soft', 'soft', 'soft']);
    expect(boxAround(s, e)).toMatchObject({ minX: 0, minY: 0, maxX: 100, maxY: 60 });
    // One made sharp again is a tip now.
    e.r[2] = 0;
    expect(hardCorners(s, e)).toEqual([]);
  });
  it('a corner added between them hardly changes the course, and grows without a jump', () => {
    const s = animal();
    const e = s.ents[0] as Path;
    soften(s, e.id);
    const before = area(s, e);
    // On the back, where two roundings meet.
    const p = addCorner(s, e.id, 78, 116)!;
    expect(e.r[e.v.indexOf(p)]).toBe('soft');
    expect(Math.abs(area(s, e) - before)).toBeLessThan(before * 0.002);
    let last = area(s, e);
    for (let i = 0; i < 20; i++) {
      point(s, p).y += 0.2;
      expect(Math.abs(area(s, e) - last)).toBeLessThan(25);
      last = area(s, e);
    }
    expect(kink(s, e)).toBeLessThan(0.5);
  });
  it('goes back to a set radius and grows with the contour', () => {
    const store = new SketchStore();
    store.load(animal());
    const id = store.s.ents[0]!.id;
    store.pick([id]);
    const e = () => store.s.ents[0] as Path;
    const was = e().r[4];
    store.soften();
    store.setExtent({ w: 400 });
    expect(e().r[4]).toBe('soft');
    store.pickContour(id, { corner: e().v[4]! });
    store.setCorner({ r: 2 });
    expect(e().r[4]).toBe(2);
    store.undo();
    store.undo();
    store.undo();
    expect(e().r[4]).toBe(was);
  });
});

describe('the quiet view', () => {
  /** A comb: level and upright sides only, so it stays a measured shape, with many sizes. */
  const comb = (n: number) => {
    const points = Array.from({ length: n }, (_, i) => [[i * 20, 40], [i * 20, 10], [i * 20 + 10, 10], [i * 20 + 10, 40]]).flat().slice(1);
    return build({ name: 'K', cutouts: [], assumptions: [], missing: [], read: [], outline: shape({ kind: 'polygon', points: [[0, 0], ...points.slice(0, -1), [(n - 1) * 20 + 10, 0]].map(([x, y]) => ({ x: x!, y: y!, r: 0 })) }) }).sketch;
  };
  it('starts with many sizes and then shows those of what is chosen', () => {
    const few = comb(3);
    expect(quiet(few)).toBe(false);
    expect(shownSizes(few, [])).toBe(few.cons);
    const many = comb(10);
    expect(quiet(many)).toBe(true);
    expect(shownSizes(many, [])).toEqual([]);
    const line = many.cons.find((c) => c.kind === 'length')!.e;
    expect(shownSizes(many, [line]).filter((c) => c.kind === 'length')).toHaveLength(1);
    // Everything chosen would be all of them again.
    expect(shownSizes(many, many.ents.map((e) => e.id)).filter((c) => c.kind === 'length')).toEqual([]);
  });
});
