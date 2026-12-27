import { describe, expect, it } from 'vitest';
import { freedom, solve } from '../sketch/solve';
import { bounds, repair, type Sketch } from '../sketch/model';
import { boxOf, FINE, HALF, cluster, cornersOf, groups, planOf, reading, sketchOf, type Edge, type Pair, type Part, type Seg } from './shapes';

/** A little off, always the same way, as a photo gives it. */
let seed = 1;
const off = (most: number) => {
  seed = (seed * 16807) % 2147483647;
  return (seed / 2147483647 - 0.5) * 2 * most;
};
/** An outline from its corners with radii, every edge a little off. */
function rounded(v: [number, number, number][], noise = 0.15): Edge {
  const n = v.length;
  const segs: Seg[] = [];
  const ends = v.map(([x, y, r], i) => {
    const [ax, ay] = v[(i + n - 1) % n]!;
    const [zx, zy] = v[(i + 1) % n]!;
    const u = [(x - ax) / Math.hypot(x - ax, y - ay), (y - ay) / Math.hypot(x - ax, y - ay)] as const;
    const w = [(zx - x) / Math.hypot(zx - x, zy - y), (zy - y) / Math.hypot(zx - x, zy - y)] as const;
    const turn = Math.atan2(u[0] * w[1] - u[1] * w[0], u[0] * w[0] + u[1] * w[1]);
    const t = r * Math.tan(Math.abs(turn) / 2);
    const s = Math.sign(turn);
    const a: Pair = [x - u[0] * t, y - u[1] * t];
    return { a, b: [x + w[0] * t, y + w[1] * t] as Pair, c: [a[0] - u[1] * r * s, a[1] + u[0] * r * s] as Pair, r, ccw: s > 0 };
  });
  const near = (p: Pair): Pair => [p[0] + off(noise), p[1] + off(noise)];
  ends.forEach((e, i) => {
    if (e.r) segs.push({ kind: 'arc', a: e.a, b: e.b, c: e.c, r: e.r + off(noise), ccw: e.ccw });
    segs.push({ kind: 'line', a: near(e.b), b: near(ends[(i + 1) % n]!.a) });
  });
  return { kind: 'path', segs };
}
const hole = (x: number, y: number, d: number): Edge => ({ kind: 'circle', c: [x + off(0.12), y + off(0.12)], r: d / 2 + off(0.05) });
const part = (...edges: Edge[]): Part => ({ shapes: edges.map((edge, i) => ({ hole: i > 0, edge })), spots: [], guessed: 0, lo: [-50, -50], hi: [250, 160] });

const PLATE = rounded([[0, 0, 10], [160, 0, 10], [160, 110, 10], [92, 110, 0], [92, 92, 0], [68, 92, 0], [68, 110, 0], [0, 110, 10]]);
const SLOT: Edge = {
  kind: 'path',
  segs: [
    { kind: 'line', a: [65.1, 49.05], b: [95, 48.95] },
    { kind: 'arc', a: [95, 48.95], b: [94.9, 61.05], c: [95, 55], r: 6.05, ccw: true },
    { kind: 'line', a: [94.9, 61.05], b: [65, 60.9] },
    { kind: 'arc', a: [65, 60.9], b: [65.1, 49.05], c: [65, 55], r: 5.95, ccw: true },
  ],
};
const HOLES = [[20, 20], [140, 20], [20, 90], [140, 90]].map(([x, y]) => hole(x!, y!, 14));
const none = new Set<number>();
const settled = (s: Sketch) => {
  const k = JSON.parse(JSON.stringify(s)) as Sketch;
  expect(solve(k).ok).toBe(true);
  expect(freedom(k).open).toBe(0);
  return k;
};
const photoSizes = (s: Sketch) => s.cons.filter((c) => c.from).length + s.pats.reduce((n, p) => n + (p.from?.length ?? 0), 0);

describe('a part from a photo', () => {
  it('comes out in the sizes it was made to', () => {
    const r = reading(part(PLATE, SLOT, ...HOLES), 1, HALF);
    expect(r.found[0]).toMatchObject({ look: 'free', w: 160, h: 110 });
    expect(groups(r.found)).toEqual([
      { look: 'circle', w: 14, h: 14, of: [2, 3, 4, 5] },
      { look: 'slot', w: 42, h: 12, of: [1] },
    ]);
    const plan = planOf(r.found, none, HALF);
    expect(plan.outline.points.map((p) => p.r).sort()).toEqual([0, 0, 0, 0, 10, 10, 10, 10]);
    expect(plan.cutouts[1]).toMatchObject({ kind: 'circle', x: 20, y: 20, diameter: 14, repeat: { kind: 'grid', columns: 2, rows: 2, dx: 120, dy: 70 } });
    const s = settled(sketchOf(plan));
    expect(bounds(s)).toMatchObject({ minX: 0, minY: 0, maxX: 160, maxY: 110 });
    // One radius for the four corners, and every size marked.
    expect(s.cons.filter((c) => c.kind === 'radius' && c.value === 10)).toHaveLength(1);
    expect(s.cons.every((c) => !('value' in c) || c.from === 'photo')).toBe(true);
    expect(s.pats[0]!.from).toEqual(['dx', 'dy']);
    // The notch by its own width and depth, both sides of it held equally deep.
    const has = (v: number) => s.cons.filter((c) => c.kind === 'length' && c.value === v).length;
    expect([has(24), has(18)]).toEqual([1, 1]);
    expect(photoSizes(s)).toBeLessThan(16);
  });

  it('is the same whichever way round the edge came', () => {
    const e = PLATE as Extract<Edge, { kind: 'path' }>;
    const back: Seg[] = [...e.segs].reverse().map((s) => (s.kind === 'line' ? { ...s, a: s.b, b: s.a } : { ...s, a: s.b, b: s.a, ccw: !s.ccw }));
    const sort = (v: { x: number; y: number }[]) => v.map((p) => `${p.x} ${p.y}`).sort();
    expect(sort(cornersOf(back))).toEqual(sort(cornersOf(e.segs)));
  });

  it('leaves out what is unticked, and a size measured on the part is firm', () => {
    const r = reading(part(PLATE, SLOT, ...HOLES), 1, HALF);
    const plan = planOf(r.found, new Set([1, 5]), HALF);
    expect(plan.cutouts).toHaveLength(3);
    const s = settled(sketchOf(plan, 'w'));
    expect(s.cons.filter((c) => c.kind === 'radius' && c.value === 7)).toHaveLength(1);
    expect(s.cons.filter((c) => c.kind === 'equal')).toHaveLength(2 + 3 + 1);
    const firm = s.cons.filter((c) => 'value' in c && !c.from);
    expect(firm).toHaveLength(1);
    expect(firm[0]).toMatchObject({ value: 160 });
  });

  it('a size that is another corrects all of them', () => {
    const r = reading(part(PLATE, SLOT, ...HOLES), 162 / 160, HALF);
    expect(r.found[0]).toMatchObject({ w: 162, h: 111.5 });
    expect(reading(part(PLATE), 1, FINE).found[0]!.w).toBeCloseTo(160, 0);
  });

  it('a flange: hub and bolt circle around its middle', () => {
    const bolts = Array.from({ length: 6 }, (_, i) => hole(100 + 70 * Math.sin((i * Math.PI) / 3), 100 + 70 * Math.cos((i * Math.PI) / 3), 11));
    const r = reading(part({ kind: 'circle', c: [100, 100], r: 90.1 }, hole(100, 100, 60), ...bolts), 1, HALF);
    expect(r.shift).toEqual({ x: -100, y: -100 });
    const plan = planOf(r.found, none, HALF);
    expect(plan.outline).toMatchObject({ kind: 'circle', diameter: 180 });
    expect(plan.cutouts[1]).toMatchObject({ x: 0, y: 0, diameter: 11, repeat: { kind: 'circle', count: 6, diameter: 140, start: 0 } });
    const s = settled(sketchOf(plan, 'w'));
    expect(s.cons.find((c) => c.kind === 'radius' && c.value === 90)?.from).toBeUndefined();
  });

  it('a side that is an arc keeps its radius; many of them are a free contour', () => {
    // A plate with a bowed upper side: 100 wide, 40 high at the sides, 10 more in the middle.
    const r = (50 ** 2 + 10 ** 2) / 20;
    const bow: Seg[] = [
      { kind: 'line', a: [0, 0.1], b: [100, 0] },
      { kind: 'line', a: [100, 0], b: [100.1, 40] },
      { kind: 'arc', a: [100.1, 40], b: [0, 40.1], c: [50, 50 - r], r, ccw: true },
      { kind: 'line', a: [0, 40.1], b: [0.1, 0.1] },
    ];
    const plan = planOf(reading(part({ kind: 'path', segs: bow }), 1, HALF).found, none, HALF);
    const s = settled(sketchOf(plan));
    expect(s.ents.map((e) => e.kind).sort()).toEqual(['arc', 'line', 'line', 'line']);
    const arc = s.cons.find((c) => c.kind === 'radius');
    expect(arc && 'value' in arc && arc.value).toBeCloseTo(r, 0);
    const wave: Seg[] = Array.from({ length: 16 }, (_, i) => {
      const at = (k: number): Pair => [80 + 60 * Math.cos((k * Math.PI) / 8), 80 + 60 * Math.sin((k * Math.PI) / 8)];
      const [a, b] = [at(i), at(i + 1)];
      const m: Pair = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      return { kind: 'arc', a, b, c: m, r: Math.hypot(a[0] - b[0], a[1] - b[1]) / 2, ccw: true };
    });
    const read = reading(part({ kind: 'path', segs: wave }), 1, HALF).found;
    // As large as its line, not as its corners: the bows stand out.
    const real = boxOf({ kind: 'path', segs: wave });
    expect(Math.abs(read[0]!.w - (real.maxX - real.minX))).toBeLessThan(0.6);
    expect(read[0]!.w).toBeGreaterThan(130);
    const w = sketchOf(planOf(read, none, HALF));
    expect(w.ents.map((e) => e.kind)).toEqual(['path']);
  });

  it('a slot that lies askew is one, its middle where it was', () => {
    const t = Math.PI / 6;
    const lean = (SLOT as Extract<Edge, { kind: 'path' }>).segs.map((s): Seg => {
      const p = ([x, y]: Pair): Pair => [80 + (x - 80) * Math.cos(t) - (y - 55) * Math.sin(t), 55 + (x - 80) * Math.sin(t) + (y - 55) * Math.cos(t)];
      return s.kind === 'line' ? { ...s, a: p(s.a), b: p(s.b) } : { ...s, a: p(s.a), b: p(s.b), c: p(s.c) };
    });
    const g = groups(reading(part(PLATE, { kind: 'path', segs: lean }), 1, HALF).found)[0]!;
    expect(g.look).toBe('slot');
    expect(g).toMatchObject({ w: 42, h: 12 });
    settled(sketchOf(planOf(reading(part(PLATE, { kind: 'path', segs: lean }), 1, HALF).found, none, HALF)));
  });

  it('values close together become one, and none joins a sharp corner', () => {
    expect(cluster([10, 5, 10.2, 0, 0.3], 0.4)).toEqual([10.1, 5, 10.1, 0, 0.3]);
  });
});

/** A face drawn by hand, in the pixels of its photo. */
const P = (x: number, y: number): Pair => [(x - 310) / 4.39, (614 - y) / 4.39];
/** Arc through three points. */
function arc(a: Pair, m: Pair, b: Pair): Seg {
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  const s = (p: Pair) => p[0] ** 2 + p[1] ** 2;
  const c: Pair = [(s(a) * (m[1] - b[1]) + s(m) * (b[1] - a[1]) + s(b) * (a[1] - m[1])) / d, (s(a) * (b[0] - m[0]) + s(m) * (a[0] - b[0]) + s(b) * (m[0] - a[0])) / d];
  return { kind: 'arc', a, b, c, r: Math.hypot(a[0] - c[0], a[1] - c[1]), ccw: d > 0 };
}
const ring = (...p: Pair[]): Edge => ({ kind: 'path', segs: Array.from({ length: p.length / 2 }, (_, i) => arc(p[2 * i]!, p[2 * i + 1]!, p[(2 * i + 2) % p.length]!)) });
const HEAD = ring(P(400, 360), P(335, 420), P(314, 490), P(345, 570), P(450, 605), P(560, 600), P(645, 545), P(683, 440), P(640, 335), P(540, 302));
const EYE = ring(P(463, 400), P(445, 381), P(424, 402), P(445, 422));
const MOUTH = ring(P(398, 488), P(425, 548), P(490, 570), P(540, 562), P(573, 538), P(585, 518), P(600, 495), P(500, 505));
/** The same a little off, some of its sides straight. */
const shaken = (e: Edge, most: number): Edge => {
  if (e.kind === 'circle') return e;
  const pts = e.segs.map((s): Pair => [s.a[0] + off(most), s.a[1] + off(most)]);
  return {
    kind: 'path',
    segs: e.segs.map((s, i) => {
      const [a, b] = [pts[i]!, pts[(i + 1) % pts.length]!];
      if (s.kind === 'line' || off(1) > 0.4) return { kind: 'line', a, b };
      const [from, to] = [s.a, s.b].map((p) => Math.atan2(p[1] - s.c[1], p[0] - s.c[0])) as Pair;
      const turn = (((s.ccw ? to - from : from - to) + 4 * Math.PI) % (2 * Math.PI)) * (s.ccw ? 1 : -1);
      const r = s.r + off(most);
      return arc(a, [s.c[0] + r * Math.cos(from + turn / 2), s.c[1] + r * Math.sin(from + turn / 2)], b);
    }),
  };
};

describe('a free shape from a photo', () => {
  it('may be two arcs', () => {
    const lens = ring(P(463, 400), P(445, 381), P(424, 402), P(445, 422));
    const s = sketchOf(planOf(reading(part(HEAD, lens), 1, HALF).found, none, HALF));
    const e = s.ents[1]!;
    const b = boxOf(lens);
    if (e.kind !== 'path') throw new Error(e.kind);
    expect(e.v).toHaveLength(4);
    const box = bounds({ ...s, ents: [e], pats: [] })!;
    for (const side of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(Math.abs(box[side] - b[side])).toBeLessThan(0.15);
  });

  it('goes into the sketch as it was seen, whatever its corners', () => {
    for (let i = 0; i < 100; i++) {
      const s = sketchOf(planOf(reading(part(shaken(HEAD, 0.6), hole(60.6, 49.2, 7.5), shaken(MOUTH, 0.6), shaken(EYE, 0.3)), 1, HALF).found, none, HALF));
      const k = settled(s);
      expect(JSON.stringify(repair(JSON.parse(JSON.stringify(s)) as Sketch))).toBe(JSON.stringify(s));
      k.pts.forEach((p, j) => expect(Math.hypot(p.x - s.pts[j]!.x, p.y - s.pts[j]!.y)).toBeLessThan(0.01));
    }
  });
});
