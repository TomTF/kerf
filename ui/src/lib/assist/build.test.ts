import { beforeAll, describe, expect, it } from 'vitest';
import { cam, loadCamSync } from '../cam/wasm';
import { bounds, isHelp, repair } from '../sketch/model';
import { check, cutSegments } from '../sketch/pattern';
import { freedom, solve } from '../sketch/solve';
import { build } from './build';
import { drawPlan } from './check';
import { places, readAnswer, shape, sizeOf, type Plan, type Shape } from './plan';

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

/** A plan as it comes out of an answer (read and settled). */
function plan(outline: Shape, cutouts: Shape[] = []): Plan {
  const a = readAnswer(JSON.stringify({ question: '', answers: [], name: 'T', outline, cutouts, assumptions: [], missing: [] }));
  if (a.kind !== 'plan') throw new Error(JSON.stringify(a));
  return a.plan;
}

/** Draws it: solved as it stands, every size set, one part with the holes asked for. */
function drawn(outline: Shape, cutouts: Shape[] = []) {
  const p = plan(outline, cutouts);
  const s = build(p).sketch;
  const before = s.pts.map((q) => [q.x, q.y]);
  const r = solve(s);
  expect(r.ok, 'conditions hold').toBe(true);
  s.pts.forEach((q, i) => expect(Math.hypot(q.x - before[i]![0]!, q.y - before[i]![1]!), 'nothing moves').toBeLessThan(1e-4));
  const f = freedom(s);
  expect(f.open, 'every size set').toBe(0);
  expect(repair(structuredClone(s)), 'survives storage').toEqual(s);
  const made = cam.sketch(cutSegments(s));
  expect(made.parts).toHaveLength(1);
  expect(made.parts[0]!.shape.holes).toHaveLength(cutouts.reduce((n, c) => n + places(c), 0));
  return { s, made, p };
}

const rect = (width: number, height: number, more: Partial<Shape> = {}) => shape({ kind: 'rect', width, height, ...more });
const hole = (x: number, y: number, diameter: number, repeat?: Shape['repeat'] | (Partial<Shape['repeat']> & { kind: Shape['repeat']['kind'] })) => shape({ kind: 'circle', x, y, diameter, repeat });

describe('a plan drawn as a sketch', () => {
  it('a plate with two holes, held from the edges', () => {
    const { s } = drawn(rect(60, 120), [hole(30, 20, 11), hole(30, 100, 11)]);
    expect(bounds(s)).toEqual({ minX: 0, minY: 0, maxX: 60, maxY: 120 });
    expect(s.cons.filter((c) => c.kind === 'distance')).toHaveLength(4);
  });

  it('rounded corners, slots and turned cutouts', () => {
    drawn(rect(100, 60, { corner: 8 }), [hole(50, 30, 20)]);
    drawn(shape({ kind: 'slot', width: 100, height: 30 }), [hole(15, 15, 10), hole(85, 15, 10)]);
    drawn(rect(100, 60), [shape({ kind: 'slot', x: 50, y: 30, width: 40, height: 12 })]);
    drawn(rect(100, 60), [shape({ kind: 'slot', x: 50, y: 30, width: 40, height: 12, angle: 90 })]);
    drawn(rect(100, 60), [shape({ kind: 'slot', x: 50, y: 30, width: 40, height: 12, angle: 30 })]);
    drawn(rect(100, 60), [shape({ kind: 'rect', x: 50, y: 30, width: 30, height: 10, corner: 2 }), shape({ kind: 'rect', x: 50, y: 48, width: 10, height: 10, angle: 45 })]);
    // Fully rounded: a circle.
    expect(drawn(rect(50, 50, { corner: 25 })).s.ents.map((e) => e.kind)).toEqual(['circle']);
  });

  it('polygons: an L, a gusset, a lug with a round end, an inner fillet', () => {
    const points = (...ps: [number, number, number?][]) => ps.map(([x, y, r]) => ({ x, y, r: r ?? 0 }));
    drawn(shape({ kind: 'polygon', points: points([0, 0], [100, 0], [100, 30], [30, 30], [30, 80], [0, 80]) }), [hole(15, 65, 9), hole(85, 15, 9)]);
    drawn(shape({ kind: 'polygon', points: points([0, 0], [150, 0], [0, 100]) }));
    drawn(shape({ kind: 'polygon', points: points([0, 0], [150, 0], [150, 10], [10, 100], [0, 100]) }), [hole(30, 30, 12)]);
    drawn(shape({ kind: 'polygon', points: points([0, 0], [60, 0], [60, 100, 30], [0, 100, 30]) }), [hole(30, 70, 20)]);
    drawn(shape({ kind: 'polygon', points: points([0, 0], [100, 0], [100, 30], [30, 30, 10], [30, 80], [0, 80]) }));
    // Clockwise, and starting somewhere else: still in the corner.
    expect(bounds(drawn(shape({ kind: 'polygon', points: points([-50, 20], [0, 60], [50, 20], [0, 0]) }), [hole(0, 25, 10)]).s)).toMatchObject({ minX: 0, minY: 0 });
    drawn(shape({ kind: 'polygon', points: Array.from({ length: 6 }, (_, i) => ({ x: 50 * Math.cos((i * Math.PI) / 3), y: 50 * Math.sin((i * Math.PI) / 3), r: 0 })) }), [hole(0, 0, 20)]);
  });

  it('soft corners make a free contour, as large as planned, whatever the number of its corners', () => {
    const outline = { ...shape({ kind: 'polygon' }), points: [{ x: 0, y: 0, r: 0 }, { x: 80, y: 0, r: -3 }, { x: 90, y: 50, r: -1 }, { x: 30, y: 70, r: 4 }] };
    const a = readAnswer(JSON.stringify({ question: '', answers: [], name: 'Blatt', outline, cutouts: [], assumptions: [], missing: [] }));
    if (a.kind !== 'plan') throw new Error('no plan');
    expect(a.plan.outline.points.map((p) => p.r)).toEqual([0, -1, -1, 4]);
    const drawn = drawPlan(a.plan);
    if ('why' in drawn) throw new Error(drawn.why);
    const s = drawn.sketch;
    expect(s.ents).toMatchObject([{ kind: 'path', r: [0, 'soft', 'soft', 4] }]);
    const b = bounds(s)!;
    expect(b.maxX - b.minX).toBeCloseTo(90, 2);
    expect(b.maxY - b.minY).toBeCloseTo(70, 2);
    // Soft corners take something off, as the sketch draws it.
    expect(sizeOf(a.plan.outline).area).toBeLessThan(4300);
  });
  it('a flange with its bolt circle as a pattern, the hole at the upper right left out', () => {
    const { s } = drawn(shape({ kind: 'circle', diameter: 350 }), [hole(0, 0, 100), hole(0, 0, 26, { kind: 'circle', count: 8, diameter: 240, start: 0, skip: [1] })]);
    expect(s.pats).toMatchObject([{ kind: 'circle', n: 8, skip: [1] }]);
    expect(s.ents).toHaveLength(3);
    // The first place left out: the next one becomes the template.
    expect(drawn(shape({ kind: 'circle', diameter: 350 }), [hole(0, 0, 26, { kind: 'circle', count: 8, diameter: 240, start: 0, skip: [0, 3] })]).s.pats).toMatchObject([{ skip: [2, 7] }]);
  });

  it('holes anywhere in a round plate are held by helper lines', () => {
    const { s } = drawn(shape({ kind: 'circle', diameter: 200 }), [hole(60, 0, 10), hole(-30, 40, 10), hole(0, 0, 30)]);
    expect(s.ents.filter(isHelp)).toHaveLength(2);
    expect(check(s)).toEqual([]);
  });

  it('rows and grids become patterns, slanted rows single holes', () => {
    expect(drawn(rect(280, 40), [hole(20, 20, 10, { kind: 'row', count: 7, dx: 40 })]).s.pats).toMatchObject([{ kind: 'row', dir: 'x', n: 7, step: 40 }]);
    expect(drawn(rect(40, 280), [hole(20, 260, 10, { kind: 'row', count: 7, dy: -40, skip: [0, 2] })]).s.pats).toMatchObject([{ kind: 'row', dir: 'y', sign: -1, n: 6, skip: [1] }]);
    expect(drawn(rect(230, 140), [shape({ kind: 'rect', x: 25, y: 25, width: 14, height: 14, repeat: { kind: 'grid', columns: 4, rows: 3, dx: 50, dy: 45, skip: [5] } })]).s.pats).toMatchObject([{ kind: 'grid', nx: 4, ny: 3, skip: [5] }]);
    expect(drawn(rect(200, 200), [hole(20, 20, 10, { kind: 'row', count: 4, dx: 40, dy: 40 })]).s.pats).toEqual([]);
    const { s } = drawn(rect(200, 200), [shape({ kind: 'slot', x: 100, y: 100, width: 10, height: 30, repeat: { kind: 'circle', count: 6, diameter: 120, start: 0 } }), hole(100, 100, 40)]);
    expect(check(s)).toEqual([]);
  });

  it('a size changed afterwards carries the rest along', () => {
    const { s } = drawn(rect(100, 60, { corner: 8 }), [hole(20, 30, 10)]);
    const w = s.cons.find((c) => c.kind === 'distance' && Math.abs(c.value - 100) < 1e-6)!;
    (w as { value: number }).value = 140;
    expect(solve(s).ok).toBe(true);
    expect(bounds(s)!.maxX - bounds(s)!.minX).toBeCloseTo(140);
  });
});

describe('answers that cannot be used', () => {
  const read = (o: object) => readAnswer(JSON.stringify(o));
  it('are named, never guessed at', () => {
    expect(readAnswer('Sorry, I cannot do that').kind).toBe('bad');
    expect(read({ outline: { kind: 'star' } })).toMatchObject({ kind: 'bad', why: expect.stringContaining('outline') });
    expect(read({ outline: rect(100, 0) }).kind).toBe('bad');
    expect(read({ outline: rect(100, 50, { corner: 40 }) }).kind).toBe('bad');
    expect(read({ outline: rect(1e9, 50) }).kind).toBe('bad');
    expect(read({ outline: rect(100, 50), cutouts: [hole(10, 10, 5, { kind: 'row', count: 3 })] }).kind).toBe('bad');
    expect(() => build(plan(shape({ kind: 'polygon', points: [{ x: 0, y: 0, r: 0 }, { x: 10, y: 0, r: 0 }, { x: 20, y: 0, r: 0 }] })))).toThrow('area');
  });
  it('a question comes before any drawing, words around the JSON do not matter', () => {
    expect(readAnswer('```json\n{"question":"Wie weit vom Rand?","answers":["20 mm","20 mm",""],"outline":null}\n```')).toEqual({ kind: 'question', question: 'Wie weit vom Rand?', answers: ['20 mm'] });
  });
});
