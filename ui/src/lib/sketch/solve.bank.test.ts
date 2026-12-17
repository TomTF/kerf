/**
 * Typical edits an operator makes in one step, often by large jumps. Each must converge and keep
 * the shape: no side flipped, no outline turned inside out, nothing NaN. Contradictions must be
 * reported, without throwing the points far away.
 */
import { describe, expect, it } from 'vitest';
import { addCon, addEnt, addPoint, between, emptySketch, entity, gap, slope, type Con, type Ent, type Sketch } from './model';
import { freedom, solve } from './solve';

type Line = Extract<Ent, { kind: 'line' }>;

/** A closed outline through these corners, one line per side. */
function outline(s: Sketch, xy: [number, number][]): { pts: number[]; lines: number[] } {
  const pts = xy.map(([x, y]) => addPoint(s, x, y));
  const lines = pts.map((a, i) => addEnt(s, { kind: 'line', a, b: pts[(i + 1) % pts.length]! }));
  return { pts, lines };
}

/** Twice the signed area of the outline through these points. */
function area(s: Sketch, ids: number[]): number {
  let a = 0;
  ids.forEach((id, i) => {
    const p = s.pts.find((q) => q.id === id)!;
    const q = s.pts.find((o) => o.id === ids[(i + 1) % ids.length])!;
    a += p.x * q.y - q.x * p.y;
  });
  return a;
}

/** Signs of the turns at each corner (0 where the sides run on straight). */
function turns(s: Sketch, ids: number[]): number[] {
  const P = (k: number) => s.pts.find((q) => q.id === ids[(k + ids.length) % ids.length])!;
  return ids.map((_, k) => {
    const [a, b, c] = [P(k - 1), P(k), P(k + 1)];
    const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const l = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y);
    return Math.abs(cr) <= 1e-6 * l ? 0 : Math.sign(cr);
  });
}

/** Whether a condition's `side` still matches the drawing (skipped where it is not defined). */
function sideKept(s: Sketch, c: Con): boolean {
  const e = entity(s, c.e);
  const f = 'f' in c ? entity(s, c.f) : undefined;
  if (!e) return true;
  const near = (v: number, w: number) => Math.abs(v - w) < 1e-3;
  if (c.kind === 'angle' && e.kind === 'line') return near(c.value, 0) || near(c.value, 90) || slope(s, e).side === c.side;
  if (c.kind === 'between' && e.kind === 'line' && f?.kind === 'line') return near(c.value, 0) || near(c.value, 180) || between(s, e, f).side === c.side;
  if (c.kind === 'distance' && f) {
    const g = gap(s, e, f);
    return !g || g.kind === 'centres' || near(c.value, 0) || g.side === c.side;
  }
  return true;
}

function finite(s: Sketch): boolean {
  return s.pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) && s.ents.every((e) => e.kind !== 'circle' || Number.isFinite(e.r));
}

/** Solves and checks what every edit that can hold must keep; `loops` are outlines by point id. */
function holds(s: Sketch, loops: number[][] = []) {
  const before = loops.map((ids) => ({ ids, sign: Math.sign(area(s, ids)), turns: turns(s, ids) }));
  const r = solve(s, { count: false });
  expect(finite(s)).toBe(true);
  expect(r.ok).toBe(true);
  expect(r.worst).toBeLessThan(1e-6);
  for (const c of s.cons) expect(sideKept(s, c), `side of ${c.kind} ${c.id}`).toBe(true);
  for (const b of before) {
    expect(Math.sign(area(s, b.ids))).toBe(b.sign);
    // No corner folded the other way (a side may run on straight, like a chamfer at 0° or 90°).
    turns(s, b.ids).forEach((t, k) => {
      if (t !== 0) expect(t, `corner ${k}`).toBe(b.turns[k] || t);
    });
  }
  return r;
}

/** Sets a condition's value. */
function set(s: Sketch, id: number, value: number) {
  const c = s.cons.find((k) => k.id === id) as Extract<Con, { value: number }>;
  c.value = value;
}

/** A w × h rectangle held by perpendicular sides and two lengths, free to turn, at (x0, x0). */
function turnable(rot = 0, w = 100, h = 60, x0 = 20) {
  const s = emptySketch();
  const [c, d] = [Math.cos(rot), Math.sin(rot)];
  const at = (u: number, v: number): [number, number] => [x0 + u * c - v * d, x0 + u * d + v * c];
  const { pts, lines } = outline(s, [at(0, 0), at(w, 0), at(w, h), at(0, h)]);
  const [l0, l1, l2, l3] = lines as [number, number, number, number];
  addCon(s, { kind: 'perpendicular', e: l0, f: l1 });
  addCon(s, { kind: 'perpendicular', e: l1, f: l2 });
  addCon(s, { kind: 'perpendicular', e: l2, f: l3 });
  const width = addCon(s, { kind: 'length', e: l0, value: w });
  addCon(s, { kind: 'length', e: l1, value: h });
  return { s, pts, lines, width };
}

/** A plate 120 × 60 held square by horizontal and vertical sides, sized. */
function plate() {
  const s = emptySketch();
  const { pts, lines } = outline(s, [
    [0, 0],
    [120, 0],
    [120, 60],
    [0, 60],
  ]);
  const [bottom, right, top, left] = lines as [number, number, number, number];
  addCon(s, { kind: 'horizontal', e: bottom });
  addCon(s, { kind: 'horizontal', e: top });
  addCon(s, { kind: 'vertical', e: right });
  addCon(s, { kind: 'vertical', e: left });
  const width = addCon(s, { kind: 'length', e: bottom, value: 120 });
  const height = addCon(s, { kind: 'length', e: left, value: 60 });
  return { s, pts, bottom, right, top, left, width, height };
}

/** The plate with a hole placed by its distances from the bottom and the left side: fully defined. */
function holed() {
  const p = plate();
  const hole = addEnt(p.s, { kind: 'circle', c: addPoint(p.s, 40, 25), r: 8 });
  const r = addCon(p.s, { kind: 'radius', e: hole, value: 8 });
  const up = addCon(p.s, { kind: 'distance', e: p.bottom, f: hole, value: 25, side: 1 });
  const side = gap(p.s, entity(p.s, hole)!, entity(p.s, p.left)!)!.side;
  const over = addCon(p.s, { kind: 'distance', e: hole, f: p.left, value: 40, side });
  return { ...p, hole, r, up, over };
}

/** A plate 160 × 90 with its top right corner cut by a chamfer of 20 × 20. */
function chamfered() {
  const s = emptySketch();
  const { pts, lines } = outline(s, [
    [0, 0],
    [160, 0],
    [160, 70],
    [140, 90],
    [0, 90],
  ]);
  const [bottom, right, cut, top, left] = lines as [number, number, number, number, number];
  addCon(s, { kind: 'horizontal', e: bottom });
  addCon(s, { kind: 'vertical', e: right });
  addCon(s, { kind: 'horizontal', e: top });
  addCon(s, { kind: 'vertical', e: left });
  const width = addCon(s, { kind: 'length', e: bottom, value: 160 });
  addCon(s, { kind: 'length', e: left, value: 90 });
  addCon(s, { kind: 'length', e: cut, value: Math.hypot(20, 20) });
  const angle = addCon(s, { kind: 'angle', e: cut, value: 45, side: -1 });
  return { s, pts, cut, width, angle };
}

const angles = Array.from({ length: 19 }, (_, k) => 5 * k);

describe('edits that must hold', () => {
  /** Rectangles from stout to slender, one far from the origin. */
  const shapes = [
    { name: '100 × 60', w: 100, h: 60, x0: 20 },
    { name: '400 × 20', w: 400, h: 20, x0: 20 },
    { name: '400 × 2', w: 400, h: 2, x0: 20 },
    { name: '400 × 2 at 3000', w: 400, h: 2, x0: 3000 },
  ];
  const sides = [
    { name: 'long side', k: 0 },
    { name: 'short side', k: 1 },
  ];
  describe.each(shapes)('angle of a turnable rectangle $name, drawn flat', ({ w, h, x0 }) => {
    describe.each(sides)('$name', ({ k }) => {
      it.each(angles)('%d°', (v) => {
        const { s, pts, lines } = turnable(0, w, h, x0);
        addCon(s, { kind: 'angle', e: lines[k]!, value: v, side: 1 });
        holds(s, [pts]);
      });
    });
  });

  describe.each(shapes)('angle of a turnable rectangle $name, drawn at 20° rising to the left', ({ w, h, x0 }) => {
    it.each(angles)('%d°', (v) => {
      const { s, pts, lines } = turnable(Math.PI - 20 * (Math.PI / 180), w, h, x0);
      const line = entity(s, lines[0]!) as Line;
      expect(slope(s, line)).toMatchObject({ side: -1 });
      addCon(s, { kind: 'angle', e: lines[0]!, value: v, side: -1 });
      holds(s, [pts]);
    });
  });

  describe('a bar 3000 × 5 with a hole, held by its sizes', () => {
    /** The bar from `turnable`, with a hole placed by its distances from the long and the left side. */
    function holedBar() {
      const b = turnable(0, 3000, 5, 10);
      const [l0, , , l3] = b.lines as [number, number, number, number];
      const hole = addEnt(b.s, { kind: 'circle', c: addPoint(b.s, 760, 12.5), r: 1.25 });
      addCon(b.s, { kind: 'radius', e: hole, value: 1.25 });
      addCon(b.s, { kind: 'distance', e: l0, f: hole, value: 2.5, side: gap(b.s, entity(b.s, l0)!, entity(b.s, hole)!)!.side });
      addCon(b.s, { kind: 'distance', e: hole, f: l3, value: 750, side: gap(b.s, entity(b.s, hole)!, entity(b.s, l3)!)!.side });
      return b;
    }
    it.each([30, 60, 85])('long side to %d°', (v) => {
      const { s, pts, lines } = holedBar();
      addCon(s, { kind: 'angle', e: lines[0]!, value: v, side: 1 });
      holds(s, [pts]);
    });
    it.each([5, 30, 60])('short side to %d°', (v) => {
      const { s, pts, lines } = holedBar();
      addCon(s, { kind: 'angle', e: lines[1]!, value: v, side: 1 });
      holds(s, [pts]);
    });
    it.each([10, 0.1])('length ×%d', (k) => {
      const { s, pts, width } = holedBar();
      set(s, width, 3000 * k);
      holds(s, [pts]);
    });
  });

  describe('angle of a chamfer, from 45°', () => {
    it.each(angles)('%d°', (v) => {
      const { s, pts, angle } = chamfered();
      set(s, angle, v);
      holds(s, [pts]);
    });
  });

  describe('length ×5 and ×0.2', () => {
    it.each([5, 0.2])('turnable rectangle ×%d', (k) => {
      const { s, pts, width } = turnable();
      set(s, width, 100 * k);
      holds(s, [pts]);
    });
    it.each([5, 0.2])('slender bar 400 × 2 ×%d', (k) => {
      const { s, pts, width } = turnable(0, 400, 2);
      set(s, width, 400 * k);
      holds(s, [pts]);
    });
    it.each([5, 0.2])('square plate ×%d', (k) => {
      const { s, pts, width, height } = plate();
      set(s, width, 120 * k);
      holds(s, [pts]);
      set(s, height, 60 * k);
      holds(s, [pts]);
    });
    it.each([5, 0.2])('chamfered plate ×%d', (k) => {
      const { s, pts, width } = chamfered();
      set(s, width, 160 * k);
      holds(s, [pts]);
    });
  });

  describe('circle diameter ×10', () => {
    it('a lone circle', () => {
      const s = emptySketch();
      const c = addEnt(s, { kind: 'circle', c: addPoint(s, 10, 10), r: 5 });
      addCon(s, { kind: 'radius', e: c, value: 50 });
      holds(s);
    });
    it('a hole placed by distances', () => {
      const { s, pts, r } = holed();
      set(s, r, 80);
      holds(s, [pts]);
    });
    it('a hole touching two sides stays inside the corner', () => {
      const { s, pts, bottom, left } = plate();
      const hole = addEnt(s, { kind: 'circle', c: addPoint(s, 10, 10), r: 10 });
      addCon(s, { kind: 'tangent', e: bottom, f: hole });
      addCon(s, { kind: 'tangent', e: left, f: hole });
      const r = addCon(s, { kind: 'radius', e: hole, value: 10 });
      holds(s, [pts]);
      set(s, r, 100);
      holds(s, [pts]);
      const h = entity(s, hole)!;
      expect(gap(s, entity(s, bottom)!, h)!.side).toBe(1);
      expect(gap(s, entity(s, left)!, h)!.side).toBe(1);
    });
    it('two touching circles', () => {
      const s = emptySketch();
      const a = addEnt(s, { kind: 'circle', c: addPoint(s, 0, 0), r: 5 });
      const b = addEnt(s, { kind: 'circle', c: addPoint(s, 10, 0), r: 5 });
      addCon(s, { kind: 'tangent', e: a, f: b });
      addCon(s, { kind: 'equal', e: a, f: b });
      addCon(s, { kind: 'radius', e: a, value: 50 });
      holds(s);
    });
  });

  describe('distance by large jumps', () => {
    it.each([10, 0.1])('hole from the bottom ×%d', (k) => {
      const { s, pts, up } = holed();
      set(s, up, 25 * k);
      holds(s, [pts]);
    });
    it.each([10, 0.1])('between parallel sides ×%d', (k) => {
      const { s, pts, bottom, top, left } = plate();
      s.cons = s.cons.filter((c) => !(c.kind === 'length' && c.e === left));
      const d = addCon(s, { kind: 'distance', e: bottom, f: top, value: 60, side: gap(s, entity(s, bottom)!, entity(s, top)!)!.side });
      set(s, d, 60 * k);
      holds(s, [pts]);
    });
    it.each([10, 0.1])('centres of two circles ×%d', (k) => {
      const s = emptySketch();
      const a = addEnt(s, { kind: 'circle', c: addPoint(s, 0, 0), r: 2 });
      const b = addEnt(s, { kind: 'circle', c: addPoint(s, 40, 30), r: 2 });
      addCon(s, { kind: 'distance', e: a, f: b, value: 50 * k, side: 1 });
      holds(s);
    });
  });

  describe('angle between two lines', () => {
    /** Two lines meeting at a corner, the first horizontal, both sized. */
    function corner(deg: number) {
      const s = emptySketch();
      const o = addPoint(s, 0, 0);
      const e = addEnt(s, { kind: 'line', a: o, b: addPoint(s, 50, 0) });
      const f = addEnt(s, { kind: 'line', a: o, b: addPoint(s, 40 * Math.cos(deg * (Math.PI / 180)), 40 * Math.sin(deg * (Math.PI / 180))) });
      addCon(s, { kind: 'horizontal', e });
      addCon(s, { kind: 'length', e, value: 50 });
      addCon(s, { kind: 'length', e: f, value: 40 });
      const side = between(s, entity(s, e) as Line, entity(s, f) as Line).side;
      const b = addCon(s, { kind: 'between', e, f, value: deg, side });
      return { s, b };
    }
    it.each([
      [30, 150],
      [150, 30],
    ])('open corner %d° → %d°', (from, to) => {
      const { s, b } = corner(from);
      holds(s);
      set(s, b, to);
      holds(s);
    });
    it.each([
      [30, 150],
      [150, 30],
    ])('parallelogram %d° → %d°', (from, to) => {
      const s = emptySketch();
      const t = from * (Math.PI / 180);
      const [dx, dy] = [40 * Math.cos(t), 40 * Math.sin(t)];
      const { pts, lines } = outline(s, [
        [0, 0],
        [100, 0],
        [100 + dx, dy],
        [dx, dy],
      ]);
      const [l0, l1, l2, l3] = lines as [number, number, number, number];
      addCon(s, { kind: 'horizontal', e: l0 });
      addCon(s, { kind: 'parallel', e: l0, f: l2 });
      addCon(s, { kind: 'parallel', e: l1, f: l3 });
      addCon(s, { kind: 'length', e: l0, value: 100 });
      addCon(s, { kind: 'length', e: l3, value: 40 });
      const side = between(s, entity(s, l0) as Line, entity(s, l3) as Line).side;
      const b = addCon(s, { kind: 'between', e: l0, f: l3, value: from, side });
      holds(s, [pts]);
      set(s, b, to);
      holds(s, [pts]);
    });
  });

  describe('a fully defined sketch, one value changed', () => {
    it.each([
      ['width', 'width', 200],
      ['height', 'height', 25],
      ['hole up', 'up', 50],
      ['hole over', 'over', 100],
      ['hole radius', 'r', 3],
    ] as const)('%s', (_, key, value) => {
      const p = holed();
      expect(freedom(p.s).open).toBe(0);
      set(p.s, p[key], value);
      holds(p.s, [p.pts]);
      expect(freedom(p.s).open).toBe(0);
    });
  });
});

describe('contradictions are reported, not drawn wild', () => {
  /** Solves what cannot hold: fails, stays finite and near where it was. */
  function fails(s: Sketch) {
    const before = s.pts.map((p) => ({ ...p }));
    const size = Math.max(...before.map((p) => Math.hypot(p.x, p.y)), 1);
    const r = solve(s, { count: false });
    expect(r.ok).toBe(false);
    expect(finite(s)).toBe(true);
    for (const p of s.pts) {
      const q = before.find((o) => o.id === p.id)!;
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(2 * size);
    }
  }

  it('a line both horizontal and vertical', () => {
    const s = emptySketch();
    const l = addEnt(s, { kind: 'line', a: addPoint(s, 0, 0), b: addPoint(s, 30, 5) });
    addCon(s, { kind: 'horizontal', e: l });
    addCon(s, { kind: 'vertical', e: l });
    addCon(s, { kind: 'length', e: l, value: 30 });
    fails(s);
  });

  it('a distance between the sides against the side length', () => {
    const { s, bottom, top } = plate();
    addCon(s, { kind: 'distance', e: bottom, f: top, value: 45, side: 1 });
    fails(s);
  });

  it('opposite sides at different angles', () => {
    const { s, lines } = turnable();
    addCon(s, { kind: 'angle', e: lines[0]!, value: 30, side: 1 });
    addCon(s, { kind: 'angle', e: lines[2]!, value: 40, side: 1 });
    fails(s);
  });

  it('a triangle with two right angles', () => {
    const s = emptySketch();
    const { lines } = outline(s, [
      [0, 0],
      [50, 0],
      [20, 40],
    ]);
    const [a, b, c] = lines as [number, number, number];
    addCon(s, { kind: 'perpendicular', e: a, f: b });
    addCon(s, { kind: 'perpendicular', e: b, f: c });
    addCon(s, { kind: 'length', e: a, value: 50 });
    fails(s);
  });
});

describe('speed', () => {
  /** Ten holed plates side by side: 50 entities. */
  function many(): Sketch {
    const s = emptySketch();
    for (let k = 0; k < 10; k++) {
      const x = (k % 5) * 150;
      const y = Math.floor(k / 5) * 90;
      const { lines } = outline(s, [
        [x, y],
        [x + 120, y],
        [x + 120, y + 60],
        [x, y + 60],
      ]);
      const [bottom, right, top, left] = lines as [number, number, number, number];
      addCon(s, { kind: 'horizontal', e: bottom });
      addCon(s, { kind: 'horizontal', e: top });
      addCon(s, { kind: 'vertical', e: right });
      addCon(s, { kind: 'vertical', e: left });
      addCon(s, { kind: 'length', e: bottom, value: 120 });
      addCon(s, { kind: 'length', e: left, value: 60 });
      const hole = addEnt(s, { kind: 'circle', c: addPoint(s, x + 40, y + 25), r: 8 });
      addCon(s, { kind: 'radius', e: hole, value: 8 });
      addCon(s, { kind: 'distance', e: bottom, f: hole, value: 25, side: 1 });
      addCon(s, { kind: 'distance', e: hole, f: left, value: 40, side: gap(s, entity(s, hole)!, entity(s, left)!)!.side });
    }
    return s;
  }

  it('drags a corner of a 50-entity sketch smoothly', () => {
    const base = many();
    expect(base.ents).toHaveLength(50);
    const corner = base.pts[2]!.id;
    const times: number[] = [];
    for (let k = 0; k < 20; k++) {
      const s = JSON.parse(JSON.stringify(base)) as Sketch;
      const p = s.pts.find((q) => q.id === corner)!;
      p.x += 3 + k;
      p.y += 2;
      const t = performance.now();
      // Held by its sizes: the drag lets the whole plate follow.
      expect(solve(s, { count: false, dragging: true }).ok).toBe(true);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const median = times[times.length >> 1]!;
    console.info(`solve, 50 entities: median ${median.toFixed(2)} ms, worst ${times.at(-1)!.toFixed(2)} ms`);
    expect(median).toBeLessThan(16);
  });
});
