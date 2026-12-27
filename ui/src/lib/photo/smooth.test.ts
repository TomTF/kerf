import { describe, expect, it } from 'vitest';
import { build } from '../assist/build';
import { solve } from '../sketch/solve';
import text from './drawings.json?raw';
import { boxOf, planOf, reading, sketchOf, type Edge, type Pair, type Part, type Seg } from './shapes';
import { guided, smooth, smoothed, stepped } from './smooth';

/** What the reader makes of six drawings (crates/kerf-trace/examples/photo.rs, "drawing"). */
const drawn = JSON.parse(text) as Record<'smiley' | 'plate' | 'rounds' | 'triangle' | 'ruled', Part>;
const as = (p: Part) => {
  const s = stepped(smoothed(p), 1, 0.5);
  return { edges: s.shapes.map((x) => x.edge), ...reading(s, 1, 0.5) };
};
const wave = (n: number, at: (t: number) => Pair): Pair[] => Array.from({ length: n }, (_, i) => at(i / n));
const loop = (...v: Pair[]): Edge => ({ kind: 'path', segs: v.map((a, i): Seg => ({ kind: 'line', a, b: v[(i + 1) % v.length]! })) });

describe('a drawing as it was meant', () => {
  it('a smiley: eyes round, the head one even line, the corners of the mouth sharp', () => {
    const { found, edges } = as(drawn.smiley);
    expect(found.map((f) => f.look)).toEqual(['free', 'free', 'circle', 'circle']);
    // As drawn: 85.7 × 71.9, and 47 × 18.7 from corner to corner of the mouth.
    expect(Math.abs(found[0]!.w - 85.5) + Math.abs(found[0]!.h - 71.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(found[1]!.w - 47) + Math.abs(found[1]!.h - 18.5)).toBeLessThanOrEqual(1.5);
    const turns = (e: Edge) => {
      if (e.kind !== 'path') return [];
      const way = (s: Seg, p: Pair) => (s.kind === 'line' ? Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) : Math.atan2(p[1] - s.c[1], p[0] - s.c[0]) + (s.ccw ? 1 : -1) * (Math.PI / 2));
      return e.segs.map((s, i) => {
        const p = e.segs[(i + e.segs.length - 1) % e.segs.length]!;
        const d = way(s, s.a) - way(p, p.b);
        return Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      });
    };
    expect(Math.max(...turns(edges[0]!))).toBeLessThan(0.06);
    expect(turns(edges[1]!).filter((t) => t > 0.6)).toHaveLength(2);
    expect(turns(edges[1]!).filter((t) => t > 0.06)).toHaveLength(2);
  });

  it('crooked sides become a rectangle, a long round a slot, and all of it goes into the sketch', () => {
    const { found } = as(drawn.plate);
    expect(found.map((f) => f.look)).toEqual(['rect', 'slot', 'circle', 'circle', 'circle', 'circle']);
    // Four holes meant alike are alike, in two rows and two columns.
    const holes = found.filter((f) => f.look === 'circle');
    expect([(f: (typeof holes)[0]) => f.w, (f: (typeof holes)[0]) => f.shape.x, (f: (typeof holes)[0]) => f.shape.y].map((v) => new Set(holes.map(v)).size)).toEqual([1, 2, 2]);
    const triangle = as(drawn.triangle);
    expect((triangle.edges[0] as { segs: Seg[] }).segs).toHaveLength(3);
    expect(as(drawn.rounds).found.map((f) => f.look)).toEqual(['circle', 'circle']);
    for (const p of Object.values(drawn)) {
      const r = as(p);
      const plan = planOf(r.found, new Set(), 0.5);
      expect(solve(sketchOf(plan, 'all')).ok).toBe(true);
      expect(build(plan).ents).toHaveLength(plan.cutouts.length + 1);
    }
  });

  it('an egg, a box and a rounded box stay what they are', () => {
    const egg = wave(300, (t) => [40 * Math.cos(t * 2 * Math.PI), 33 * Math.sin(t * 2 * Math.PI)]);
    expect(smooth(egg, { kind: 'path', segs: [] })).toMatchObject({ kind: 'path' });
    const own = boxOf(smooth(egg, { kind: 'path', segs: [] }));
    expect([own.maxX, own.maxY, -own.minX, -own.minY].map((v) => Math.round(v))).toEqual([40, 33, 40, 33]);
    const side = (a: Pair, b: Pair) => wave(120, (t): Pair => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    const box: Pair[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    // A small square is no hole.
    expect(smooth(box.flatMap((a, i) => side(a, box[(i + 1) % 4]!)), loop(...box))).toMatchObject({ segs: [{ kind: 'line' }, { kind: 'line' }, { kind: 'line' }, { kind: 'line' }] });
  });

  it('stretched to whole steps the arcs still meet', () => {
    const p = stepped(smoothed(drawn.smiley), 1.37, 0.5);
    for (const s of p.shapes) {
      if (s.edge.kind === 'circle') continue;
      const b = boxOf(s.edge);
      expect(Math.abs(((b.maxX - b.minX) * 1.37 * 2) % 1 - 0.5)).toBeGreaterThan(0.4);
      for (const x of s.edge.segs) if (x.kind === 'arc') for (const q of [x.a, x.b]) expect(Math.abs(Math.hypot(q[0] - x.c[0], q[1] - x.c[1]) - x.r)).toBeLessThan(0.01);
    }
  });

  it('a line along a ruler or a part is told from one by free hand', () => {
    expect(Object.entries(drawn).filter(([, p]) => guided(p)).map(([n]) => n)).toEqual(['ruled']);
  });
});
