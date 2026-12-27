import { describe, expect, it } from 'vitest';
import { put, scale } from './hand';
import { emptySketch, entity, point, type Sketch } from './model';
import { openSizes } from './sizes';
import { sketch } from './sketch.svelte';
import { freedom, solve } from './solve';
import { readings, type Read, type XY } from './stroke';
import { walk } from './walk.svelte';

/** A repeatable shaky hand: slow waves and a little tremble. */
function hand(seed: number, shake = 1) {
  let k = seed * 7919 + 13;
  const rnd = () => ((k = (k * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 2;
  const [f1, f2, p1, p2] = [0.021 + rnd() * 0.006, 0.047 + rnd() * 0.01, rnd() * 3, rnd() * 3];
  return (pts: XY[]) => {
    let s = 0;
    return pts.map((p, i) => {
      if (i) s += Math.hypot(p.x - pts[i - 1]!.x, p.y - pts[i - 1]!.y);
      return { x: p.x + shake * (2.6 * Math.sin(s * f1 + p1) + 1.2 * Math.sin(s * f2 + p2) + rnd() * 0.7), y: p.y + shake * (2.6 * Math.cos(s * f1 * 1.13 + p2) + 1.2 * Math.sin(s * f2 * 0.9 + p1) + rnd() * 0.7) };
    });
  };
}
const along = (v: XY[], step = 6): XY[] =>
  v.slice(1).flatMap((b, i) => {
    const a = v[i]!;
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / step));
    return Array.from({ length: n + (i === v.length - 2 ? 1 : 0) }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
  });
const curve = (c: XY, r: number, from: number, sweep: number): XY[] => {
  const n = Math.ceil(Math.abs(sweep) * r / 6);
  return Array.from({ length: n + 1 }, (_, k) => ({ x: c.x + r * Math.cos(from + (sweep * k) / n), y: c.y + r * Math.sin(from + (sweep * k) / n) }));
};
const rot = (v: XY[], deg: number) => v.map((p) => ({ x: p.x * Math.cos((deg * Math.PI) / 180) - p.y * Math.sin((deg * Math.PI) / 180), y: p.x * Math.sin((deg * Math.PI) / 180) + p.y * Math.cos((deg * Math.PI) / 180) }));
const rect = (w: number, h: number) => along([{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }, { x: 0, y: 4 }]);
/** A slot of overall length `w`, started in the middle of its lower side. */
const slot = (w: number, h: number) => {
  const l = w / 2 - h / 2;
  return [...along([{ x: 0, y: -h / 2 }, { x: l, y: -h / 2 }]), ...curve({ x: l, y: 0 }, h / 2, -Math.PI / 2, Math.PI), ...along([{ x: l, y: h / 2 }, { x: -l, y: h / 2 }]), ...curve({ x: -l, y: 0 }, h / 2, Math.PI / 2, Math.PI), ...along([{ x: -l, y: -h / 2 }, { x: -6, y: -h / 2 }])];
};
const SEEDS = Array.from({ length: 25 }, (_, i) => i + 1);

/** How many of the shaky strokes are read as `kind`. */
const hits = (pts: XY[], kind: Read['kind'], shake = 1) => SEEDS.filter((n) => readings(hand(n, shake)(pts))[0]?.kind === kind).length;

describe('what a stroke is read as', () => {
  const cases: [string, XY[], Read['kind']][] = [
    ['a level line', along([{ x: 0, y: 0 }, { x: 260, y: 9 }]), 'line'],
    ['a slanted line', along([{ x: 0, y: 0 }, { x: 160, y: 120 }]), 'line'],
    ['a corner', along([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 140 }]), 'chain'],
    ['three sides', along([{ x: 0, y: 160 }, { x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 160 }]), 'chain'],
    ['a zigzag', along([{ x: 0, y: 0 }, { x: 100, y: 120 }, { x: 200, y: 0 }, { x: 300, y: 120 }]), 'chain'],
    ['a half circle', curve({ x: 0, y: 0 }, 90, 0, Math.PI), 'arc'],
    ['a quarter circle, drawn clockwise', curve({ x: 0, y: 0 }, 140, 2, -Math.PI / 2), 'arc'],
    ['a circle', curve({ x: 0, y: 0 }, 80, 1, 2 * Math.PI - 0.1), 'circle'],
    ['a circle drawn past its start', curve({ x: 0, y: 0 }, 60, 1, 2 * Math.PI + 0.5), 'circle'],
    ['a small circle', curve({ x: 0, y: 0 }, 26, 0, 2 * Math.PI), 'circle'],
    ['a circle the size of a hole', curve({ x: 0, y: 0 }, 21, 0, 2 * Math.PI - 0.1), 'circle'],
    ['a small square', rect(64, 60), 'rect'],
    ['a small triangle', along([{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 45, y: 76 }, { x: 3, y: 5 }]), 'poly'],
    ['a small slot', slot(90, 34), 'slot'],
    ['a rectangle', rect(280, 170), 'rect'],
    ['a square', rect(170, 170), 'rect'],
    ['a rectangle slightly askew', rot(rect(280, 170), 6), 'rect'],
    ['a rectangle clearly turned', rot(rect(280, 170), 30), 'rect'],
    ['a slot', slot(220, 70), 'slot'],
    ['an upright slot', rot(slot(220, 70), 90), 'slot'],
    ['a triangle', along([{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 120, y: 190 }, { x: 4, y: 6 }]), 'poly'],
    ['an L', along([{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 80 }, { x: 90, y: 80 }, { x: 90, y: 220 }, { x: 0, y: 220 }, { x: 0, y: 5 }]), 'poly'],
    ['a rectangle with one corner off', along([{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 100 }, { x: 170, y: 170 }, { x: 0, y: 170 }, { x: 0, y: 5 }]), 'poly'],
  ];
  it.each(cases)('%s', (_, pts, kind) => {
    expect(hits(pts, kind)).toBeGreaterThanOrEqual(23);
  });

  it.each(cases)('%s, with a hand twice as shaky', (_, pts, kind) => {
    expect(hits(pts, kind, 2)).toBeGreaterThanOrEqual(20);
  });

  it('something else stays as drawn', () => {
    const blob = Array.from({ length: 90 }, (_, i) => {
      const t = (i / 90) * 2 * Math.PI;
      const r = 90 + 30 * Math.sin(3 * t) + 14 * Math.sin(5 * t + 1);
      return { x: r * Math.cos(t), y: r * Math.sin(t) };
    });
    expect(hits(blob, 'free')).toBeGreaterThanOrEqual(23);
  });

  it('a tap or a tremble is no stroke', () => {
    expect(readings([{ x: 0, y: 0 }])).toEqual([]);
    expect(readings([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 5, y: 2 }])).toEqual([]);
  });

  it('offers the other meanings, each once', () => {
    const all = readings(hand(3)(slot(220, 70))).map((r) => r.kind);
    expect(all).toEqual(['slot', 'round', 'rect', 'circle', 'free']);
    expect(readings(hand(3)(along([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 140 }]))).map((r) => r.kind)).toEqual(expect.arrayContaining(['chain', 'line']));
  });

  it('measures what was drawn', () => {
    const r = readings(hand(5)(rect(280, 170)))[0]!;
    if (r.kind !== 'rect') throw new Error(r.kind);
    expect(Math.abs(r.w - 280)).toBeLessThan(8);
    expect(Math.abs(r.h - 170)).toBeLessThan(8);
    expect(r.angle).toBe(0);
  });
});

/** The best reading of a stroke, put into a sketch. */
function drawn(s: Sketch, pts: XY[], n = 4): number[] {
  const ids = put(s, readings(hand(n)(pts))[0]!, 28);
  expect(solve(s).ok).toBe(true);
  return ids;
}

describe('what goes into the sketch', () => {
  it('a rectangle needs two sizes, a slot two, a circle one', () => {
    for (const [pts, open] of [[rect(280, 170), 2], [rot(rect(280, 170), 30), 2], [slot(220, 70), 2], [rot(slot(220, 70), 90), 2], [curve({ x: 0, y: 0 }, 80, 1, 6.2), 1]] as const) {
      const s = emptySketch();
      drawn(s, [...pts]);
      expect(freedom(s).open).toBe(open);
    }
  });

  it('holes drawn nearly alike are alike, others not', () => {
    const s = emptySketch();
    for (const [x, r] of [[0, 20], [100, 22], [200, 40]] as const) put(s, { kind: 'circle', c: { x, y: 0 }, r }, 5);
    expect(s.cons.map((c) => c.kind)).toEqual(['equal']);
    expect(solve(s).ok).toBe(true);
  });

  it('nearly level sides become level, square corners square', () => {
    const s = emptySketch();
    const ids = drawn(s, along([{ x: 0, y: 0 }, { x: 240, y: 6 }, { x: 246, y: 150 }]));
    expect(ids).toHaveLength(2);
    expect(s.cons.map((c) => c.kind)).toEqual(['horizontal', 'vertical']);
    const t = emptySketch();
    drawn(t, rot(along([{ x: 0, y: 0 }, { x: 240, y: 6 }, { x: 246, y: 150 }]), 35));
    expect(t.cons.map((c) => c.kind)).toEqual(['perpendicular']);
  });

  it('strokes that end near a loose end close the outline', () => {
    const s = emptySketch();
    drawn(s, along([{ x: 0, y: 160 }, { x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 160 }]));
    const [arc] = drawn(s, curve({ x: 120, y: 165 }, 122, 0, Math.PI));
    expect(entity(s, arc!)?.kind).toBe('arc');
    const ends = s.ents.flatMap((e) => (e.kind === 'line' || e.kind === 'arc' ? [e.a, e.b] : []));
    expect(ends.every((p) => ends.filter((q) => q === p).length === 2)).toBe(true);
  });

  it('a rough sketch grows as a whole', () => {
    const s = emptySketch();
    const ids = put(s, { kind: 'round', c: { x: 0, y: 0 }, w: 100, h: 50, angle: 0, r: 9 }, 5);
    scale(s, 2);
    const e = entity(s, ids[0]!)!;
    if (e.kind !== 'line') throw new Error(e.kind);
    expect(point(s, e.b).x - point(s, e.a).x).toBeCloseTo(200);
    expect(s.corners?.map((c) => c.v)).toEqual([18, 18, 18, 18]);
  });
});

describe('sizes one after the other', () => {
  /** A plate with two holes and a slot, as drawn roughly; its size on the screen says nothing. */
  function plate() {
    sketch.clear();
    const at = (r: Read) => sketch.addStroke([r], [], 5);
    at({ kind: 'rect', c: { x: 75, y: 50 }, w: 150, h: 96, angle: 0, r: 0 });
    at({ kind: 'circle', c: { x: 20, y: 78 }, r: 7 });
    at({ kind: 'circle', c: { x: 130, y: 78 }, r: 9 });
    at({ kind: 'slot', c: { x: 75, y: 44 }, w: 54, h: 18, angle: 0, r: 9 });
    return $snapshot();
  }
  const $snapshot = () => JSON.parse(JSON.stringify(sketch.s)) as Sketch;

  it('asks for all that is open, the outline first, then hole by hole with its place, the slot last', () => {
    const s = plate();
    const list = openSizes(s);
    expect(list).toHaveLength(freedom(s).open);
    expect(list.map((z) => z.name)).toEqual(['rectWide', 'rectHigh', 'hole', 'holeLeft', 'holeBottom', 'hole', 'holeLeft', 'holeBottom', 'slotWide', 'slotLong', 'slotLeft', 'slotBottom']);
  });

  it('the first size makes the whole sketch grow, the next ones only change their own', () => {
    plate();
    sketch.tool = 'free';
    walk.start('ask');
    walk.show();
    expect([walk.number, walk.total, walk.at?.name]).toEqual([1, 12, 'rectWide']);
    expect(walk.enter(300)).toBe(true);
    const circle = () => sketch.s.ents.find((e) => e.kind === 'circle')!;
    expect(circle().kind === 'circle' && (circle() as { r: number }).r).toBeCloseTo(14);
    expect(sketch.s.rough).toBeUndefined();
    walk.show();
    expect([walk.number, walk.at?.name, Math.round(walk.at!.value)]).toEqual([2, 'rectHigh', 192]);
    expect(walk.enter(200)).toBe(true);
    expect((circle() as { r: number }).r).toBeCloseTo(14);
    for (const v of [30, 40, 160, 30, 260, 160, 40, 110, 115, 90]) {
      walk.show();
      expect(walk.at && walk.enter(v), walk.at?.name).toBe(true);
    }
    expect(sketch.open).toBe(0);
    expect([walk.at, sketch.tool]).toEqual([null, 'free']);
  });

  it('a slot is asked for from end to end; without its width its length has to wait', () => {
    sketch.clear();
    sketch.addStroke([{ kind: 'slot', c: { x: 75, y: 44 }, w: 54, h: 18, angle: 0, r: 9 }], [], 5);
    walk.start('ask');
    expect([walk.at?.name, walk.at?.value]).toEqual(['slotWide', 18]);
    walk.skip();
    expect(walk.at).toBeNull();
    sketch.s.rough = undefined;
    walk.start('ask');
    walk.show();
    expect(walk.enter(12)).toBe(true);
    walk.show();
    expect(walk.at?.name).toBe('slotLong');
    expect(walk.enter(10)).toBe(false);
    expect(walk.enter(42)).toBe(true);
    const xs = sketch.s.ents.flatMap((e) => (e.kind === 'arc' ? [point(sketch.s, e.c).x] : []));
    expect(Math.abs(xs[0]! - xs[1]!)).toBeCloseTo(30);
  });

  it('a hole goes to its place, the outline stays where it is', () => {
    plate();
    sketch.s.rough = undefined;
    const [line, hole] = [sketch.s.ents.find((e) => e.kind === 'line' && Math.abs(point(sketch.s, e.a).x - point(sketch.s, e.b).x) < 1e-6 && point(sketch.s, e.a).x < 10)!, sketch.s.ents.find((e) => e.kind === 'circle')!];
    const corner = () => (line.kind === 'line' ? { ...point(sketch.s, line.a) } : null);
    const was = corner()!;
    expect(sketch.setDistance(line.id, hole.id, 35)).toBe(true);
    expect(corner()!.x).toBeCloseTo(was.x, 3);
    const c = sketch.s.ents.find((e) => e.id === hole.id);
    expect(c?.kind === 'circle' && point(sketch.s, c.c).x).toBeCloseTo(was.x + 35, 3);
  });

  it('another meaning replaces the stroke, one undo takes it all back', () => {
    sketch.clear();
    const reads = readings(slot(220, 70));
    sketch.addStroke(reads, [], 5);
    expect(sketch.s.ents).toHaveLength(4);
    sketch.readAs(reads.findIndex((r) => r.kind === 'circle'));
    expect(sketch.s.ents.map((e) => e.kind)).toEqual(['circle']);
    expect(sketch.stroke?.reads[sketch.stroke.at]?.kind).toBe('circle');
    sketch.undo();
    expect(sketch.s.ents).toEqual([]);
    expect(sketch.stroke).toBeNull();
  });

  it('an L, a triangle and a half circle can be sized to the end', () => {
    for (const v of [[{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 240, y: 80 }, { x: 90, y: 80 }, { x: 90, y: 220 }, { x: 0, y: 220 }], [{ x: 0, y: 0 }, { x: 240, y: 0 }, { x: 120, y: 190 }]]) {
      const s = emptySketch();
      put(s, { kind: 'poly', v }, 5);
      expect(solve(s).ok).toBe(true);
      expect(openSizes(s)).toHaveLength(freedom(s).open);
    }
    const s = emptySketch();
    put(s, { kind: 'arc', c: { x: 0, y: 0 }, a: { x: 80, y: 0 }, b: { x: -80, y: 0 }, back: false }, 5);
    put(s, { kind: 'line', v: [{ x: -79, y: 1 }, { x: 79, y: -1 }] }, 5);
    expect(solve(s).ok).toBe(true);
    expect(openSizes(s).map((z) => z.name)).toHaveLength(freedom(s).open);
  });
});
