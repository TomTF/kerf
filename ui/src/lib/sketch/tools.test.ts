import { beforeAll, describe, expect, it } from 'vitest';
import { cam, loadCamSync } from '../cam/wasm';
import { around, furthest, type AroundAs } from './around';
import { fits, likeCorners, setCorner, shaped, sidesAt } from './corners';
import { looseEnds } from './hints';
import { dropMirror, isHalf, makeMirror, mirrorable, span } from './mirror';
import { addCon, addEnt, addPoint, bounds, emptySketch, entity, length, point, radius, repair, type Ent, type Sketch } from './model';
import { check, cutSegments, dissolve, expand, loops, makePattern, markPoints } from './pattern';
import { SCREWS, screwOf, tooSmall } from './screw';
import { SketchStore } from './sketch.svelte';
import { freedom, solve } from './solve';
import { pieceAt, silent, trim } from './trim';

beforeAll(async () => {
  // A variable, so the type checker (no Node types here) lets it pass.
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync(p: URL): Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

/** A rectangle from (x, y), its lines bottom, right, top, left; `held`: with all its sizes. */
function rect(s: Sketch, x: number, y: number, w: number, h: number, held = true): number[] {
  const p = [addPoint(s, x, y), addPoint(s, x + w, y), addPoint(s, x + w, y + h), addPoint(s, x, y + h)];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
  l.forEach((e, i) => addCon(s, { kind: i % 2 ? 'vertical' : 'horizontal', e }));
  if (held) {
    addCon(s, { kind: 'length', e: l[0]!, value: w });
    addCon(s, { kind: 'length', e: l[3]!, value: h });
  }
  return l;
}

function hole(s: Sketch, x: number, y: number, d: number, sides?: number[]): number {
  const c = addEnt(s, { kind: 'circle', c: addPoint(s, x, y), r: d / 2 });
  addCon(s, { kind: 'radius', e: c, value: d / 2 });
  if (sides) {
    const [b, , , l] = sides;
    const at = (e: number, v: number) => addCon(s, { kind: 'distance', e, f: c, value: v, side: 1 });
    at(l!, x - point(s, (entity(s, l!) as Extract<Ent, { kind: 'line' }>).a).x);
    at(b!, y - point(s, (entity(s, b!) as Extract<Ent, { kind: 'line' }>).a).y);
    // `side` as the sketch measures it.
    solve(s);
  }
  return c;
}

/** Area the CAM core cuts out: every part's outline less its holes. */
function area(s: Sketch): number {
  const of = (c: { verts: { x: number; y: number; b: number }[] }) =>
    Math.abs(
      c.verts.reduce((a, p, i) => {
        const q = c.verts[(i + 1) % c.verts.length]!;
        const w = 4 * Math.atan(p.b);
        const r = p.b ? (Math.hypot(q.x - p.x, q.y - p.y) * (1 + p.b * p.b)) / (4 * Math.abs(p.b)) : 0;
        return a + (p.x * q.y - q.x * p.y) / 2 + ((w - Math.sin(w)) * r * r) / 2;
      }, 0),
    );
  return cam.sketch(cutSegments(s)).parts.reduce((a, p) => a + of(p.shape.outer) - p.shape.holes.reduce((b, h) => b + of(h), 0), 0);
}
const size = (s: Sketch) => {
  const b = bounds(expand(s).s)!;
  return [b.maxX - b.minX, b.maxY - b.minY].map((v) => Math.round(v * 100) / 100);
};
const still = (s: Sketch) => {
  const c = structuredClone(s);
  expect(solve(c).ok).toBe(true);
  for (const p of s.pts) expect(Math.hypot(p.x - point(c, p.id).x, p.y - point(c, p.id).y)).toBeLessThan(1e-4);
};

describe('corners', () => {
  it('takes a round corner off when cutting, the sizes still reach to the corner', () => {
    const s = emptySketch();
    const l = rect(s, 0, 0, 100, 60);
    const p = (entity(s, l[0]!) as Extract<Ent, { kind: 'line' }>).b;
    setCorner(s, p, { kind: 'round', v: 10 });
    expect(freedom(s).open).toBe(0);
    expect(area(s)).toBeCloseTo(6000 - 100 + 25 * Math.PI, 3);
    setCorner(s, p, { kind: 'cut', v: 10 });
    expect(area(s)).toBeCloseTo(5950, 3);
    setCorner(s, p, null);
    expect(s.corners).toBeUndefined();
    expect(area(s)).toBeCloseTo(6000, 6);
  });

  it('rounds a hollow and a slanted corner the right way round', () => {
    const s = emptySketch();
    const at = [[0, 0], [80, 0], [80, 40], [40, 40], [30, 90], [0, 90]].map(([x, y]) => addPoint(s, x!, y!));
    at.forEach((a, i) => addEnt(s, { kind: 'line', a, b: at[(i + 1) % at.length]! }));
    const sharp = area(s);
    // A hollow corner gains material, an outer one loses it.
    setCorner(s, at[3]!, { kind: 'round', v: 6 });
    expect(area(s)).toBeGreaterThan(sharp);
    setCorner(s, at[3]!, null);
    setCorner(s, at[4]!, { kind: 'round', v: 6 });
    expect(area(s)).toBeLessThan(sharp);
    expect(likeCorners(s, at[3]!)).toEqual({ all: [at[3]!], outer: false });
    expect(likeCorners(s, at[0]!).all).toHaveLength(5);
  });

  it('gives two corners on a short side what there is room for', () => {
    const s = emptySketch();
    rect(s, 0, 0, 100, 20);
    for (const p of s.pts) setCorner(s, p.id, { kind: 'round', v: 15 });
    for (const f of fits(s).values()) expect(f.k * f.cut.v).toBeCloseTo(10, 6);
    // Two half circles: nothing is left of the short sides.
    expect(area(s)).toBeCloseTo(80 * 20 + Math.PI * 100, 3);
  });

  it('are no corners where three lines meet, on a round, or on a straight run', () => {
    const s = emptySketch();
    const [a, b, c, d] = [addPoint(s, 0, 0), addPoint(s, 10, 0), addPoint(s, 20, 0), addPoint(s, 10, 10)];
    addEnt(s, { kind: 'line', a, b });
    addEnt(s, { kind: 'line', a: b, b: c });
    expect(sidesAt(s, b)).toBeNull();
    addEnt(s, { kind: 'line', a: b, b: d });
    expect(sidesAt(s, b)).toBeNull();
    expect(sidesAt(s, a)).toBeNull();
  });

  it('are kept with the sketch, and nonsense is dropped', () => {
    const s = emptySketch();
    rect(s, 0, 0, 50, 50);
    const p = s.pts[0]!.id;
    s.corners = [{ p, kind: 'round', v: 5 }, { p: 999, kind: 'round', v: 5 }, { p, kind: 'x' as never, v: 5 }, { p, kind: 'cut', v: -1 }];
    expect(repair(s).corners).toEqual([{ p, kind: 'round', v: 5 }]);
  });

  it('go along with the copies of a pattern, and stay when it is dissolved', () => {
    const s = emptySketch();
    rect(s, 0, 0, 200, 60);
    const w = rect(s, 20, 20, 20, 20);
    for (const id of new Set(w.flatMap((e) => [(entity(s, e) as Extract<Ent, { kind: 'line' }>).a]))) setCorner(s, id, { kind: 'round', v: 4 });
    const p = makePattern(s, w, 'row', s.next++);
    s.pats.push(p);
    const n = expand(s).copies.length + 1;
    const one = 400 - 64 + 16 * Math.PI;
    expect(area(s)).toBeCloseTo(12000 - n * one, 2);
    dissolve(s, p.id);
    expect(s.corners).toHaveLength(4 * n);
    expect(area(s)).toBeCloseTo(12000 - n * one, 2);
  });
});

describe('mirror', () => {
  /** The left half of a plate: 80 to the axis, 60 high, a hole in it. */
  function half() {
    const s = emptySketch();
    const p = [addPoint(s, 80, 0), addPoint(s, 0, 0), addPoint(s, 0, 60), addPoint(s, 80, 61)];
    const l = [0, 1, 2].map((i) => addEnt(s, { kind: 'line', a: p[i]!, b: p[i + 1]! }));
    addCon(s, { kind: 'horizontal', e: l[0]! });
    addCon(s, { kind: 'vertical', e: l[1]! });
    addCon(s, { kind: 'horizontal', e: l[2]! });
    addCon(s, { kind: 'length', e: l[0]!, value: 80 });
    addCon(s, { kind: 'length', e: l[1]!, value: 60 });
    const c = hole(s, 20, 30, 10);
    addCon(s, { kind: 'distance', e: l[1]!, f: c, value: 20, side: -1 });
    addCon(s, { kind: 'distance', e: l[0]!, f: c, value: 30, side: -1 });
    return { s, l, c };
  }

  it('closes a half with its counterpart, the holes in it come along', () => {
    const { s, l, c } = half();
    const id = makeMirror(s, [l[0]!])!;
    expect(solve(s).ok).toBe(true);
    const p = s.pats.find((x) => x.id === id)!;
    expect(p.of).toContain(c);
    expect(freedom(s).open).toBe(0);
    expect(isHalf(s, p as never)).toBe(true);
    expect(span(s, p as never)!.value).toBeCloseTo(160, 6);
    expect(size(s)).toEqual([160, 60]);
    expect(area(s)).toBeCloseTo(160 * 60 - 2 * 25 * Math.PI, 3);
    expect(check(s)).toEqual([]);
    // Drawn later on one side, a hole joins the same mirror.
    const d = hole(s, 60, 30, 8);
    expect(makeMirror(s, [d])).toBe(id);
    expect(cam.sketch(cutSegments(s)).parts[0]!.shape.holes).toHaveLength(4);
  });

  it('dissolves into two halves that hold together with all their sizes', () => {
    const { s, l } = half();
    const id = makeMirror(s, [l[0]!])!;
    solve(s);
    dissolve(s, id);
    still(s);
    expect(freedom(s).open).toBe(0);
    expect(looseEnds(s).pts).toEqual([]);
    expect(area(s)).toBeCloseTo(160 * 60 - 2 * 25 * Math.PI, 3);
  });

  it('lets the counterpart go, with the axis made for it', () => {
    const { s, l } = half();
    const n = s.ents.length;
    dropMirror(s, makeMirror(s, [l[0]!])!);
    expect(s.ents).toHaveLength(n);
    expect(s.pats).toEqual([]);
  });

  it('mirrors a hole about the middle of the part, which it follows', () => {
    const s = emptySketch();
    const l = rect(s, 0, 0, 100, 60);
    const c = hole(s, 20, 30, 10, l);
    const id = makeMirror(s, [c])!;
    const at = () => {
      const x = expand(s);
      return x.copies.filter((k) => k.pat === id).flatMap((k) => k.ents.map((e) => point(x.s, (entity(x.s, e) as Extract<Ent, { kind: 'circle' }>).c)));
    };
    expect(at().map((q) => [q.x, q.y])).toEqual([[80, 30]]);
    (s.cons.find((k) => k.kind === 'length' && k.e === l[0]) as { value: number }).value = 140;
    solve(s);
    // As far from the right side as the hole is from the left one, wherever the part lies now.
    const b = bounds(s)!;
    expect(b.maxX - b.minX).toBeCloseTo(140, 5);
    expect(b.maxX - at()[0]!.x).toBeCloseTo(point(s, (entity(s, c) as Extract<Ent, { kind: 'circle' }>).c).x - b.minX, 5);
    expect(mirrorable(s, [c])).toBeNull();
    // One on the axis is its own counterpart.
    const m = hole(s, (b.minX + b.maxX) / 2, 30, 12);
    makeMirror(s, [m]);
    expect(cam.sketch(cutSegments(s)).parts[0]!.shape.holes).toHaveLength(3);
  });

  it('takes the copies of a pattern along', () => {
    const s = emptySketch();
    rect(s, 0, 0, 200, 100);
    const c = hole(s, 20, 20, 8);
    s.pats.push({ id: s.next++, of: [c], skip: [], kind: 'grid', nx: 2, ny: 3, dx: 20, dy: 30, sx: 1, sy: 1, stagger: false });
    const id = makeMirror(s, [c])!;
    expect(cam.sketch(cutSegments(s)).parts[0]!.shape.holes).toHaveLength(12);
    dissolve(s, id);
    expect(cam.sketch(cutSegments(s)).parts[0]!.shape.holes).toHaveLength(12);
  });

  it('turns arcs, free contours and corners over', () => {
    const s = emptySketch();
    rect(s, 0, 0, 200, 100);
    const [c, a, b, t] = [addPoint(s, 30, 40), addPoint(s, 50, 40), addPoint(s, 30, 60), addPoint(s, 30, 40)];
    void t;
    const arc = addEnt(s, { kind: 'arc', c, a, b });
    addEnt(s, { kind: 'line', a: b, b: c });
    addEnt(s, { kind: 'line', a: c, b: a });
    s.pts = s.pts.filter((p) => p.id !== t);
    setCorner(s, c, { kind: 'cut', v: 5 });
    const v = [[60, 70], [80, 70], [70, 90]].map(([x, y]) => addPoint(s, x!, y!));
    const path = addEnt(s, { kind: 'path', v, r: [2, 0, 0], b: [0.2, 0, 0] });
    const before = 20000 - area(s);
    makeMirror(s, [arc]);
    makeMirror(s, [path]);
    expect(20000 - area(s)).toBeCloseTo(2 * before, 2);
  });
});

describe('trim', () => {
  it('cuts a line back to the crossing and joins the ends there', () => {
    // Two rectangles that overlap at a corner become an L-shaped outline.
    const s = emptySketch();
    const a = rect(s, 0, 0, 100, 60, false);
    const b = rect(s, 60, 40, 80, 80, false);
    const cut = (id: number, x: number, y: number) => trim(s, pieceAt(s, id, { x, y })!);
    cut(a[1]!, 100, 50);
    cut(a[2]!, 80, 60);
    cut(b[0]!, 80, 40);
    cut(b[3]!, 60, 50);
    expect(looseEnds(s).pts).toEqual([]);
    expect(area(s)).toBeCloseTo(6000 + 6400 - 800, 4);
    still(s);
  });

  it('takes a piece out of the middle: two lines, still in one line', () => {
    const s = emptySketch();
    const [p, q] = [addPoint(s, 0, 0), addPoint(s, 100, 0)];
    const l = addEnt(s, { kind: 'line', a: p, b: q });
    addCon(s, { kind: 'horizontal', e: l });
    addCon(s, { kind: 'length', e: l, value: 100 });
    hole(s, 50, 0, 20);
    trim(s, pieceAt(s, l, { x: 52, y: 1 })!);
    const lines = s.ents.filter((e) => e.kind === 'line');
    expect(lines.map((e) => length(s, e))).toEqual([40, 40]);
    expect(s.cons.some((c) => c.kind === 'length')).toBe(false);
    expect(s.cons.filter((c) => silent(s, c))).toHaveLength(1);
    still(s);
  });

  it('leaves an arc of a circle, whichever side of zero', () => {
    for (const [x, open] of [[50, 'right'], [-50, 'left']] as const) {
      const s = emptySketch();
      const c = hole(s, 0, 0, 40);
      const [p, q] = [addPoint(s, x / 5, -50), addPoint(s, x / 5, 50)];
      addEnt(s, { kind: 'line', a: p, b: q });
      trim(s, pieceAt(s, c, { x, y: 0 })!);
      const e = entity(s, c)!;
      expect(e.kind, open).toBe('arc');
      expect(radius(s, e)).toBeCloseTo(20, 9);
      const w = 2 * Math.PI - 2 * Math.acos(0.5);
      expect(length(s, e)).toBeCloseTo(20 * w, 6);
      still(s);
    }
  });

  it('removes what nothing crosses, and shows nothing for a free contour', () => {
    const s = emptySketch();
    const c = hole(s, 0, 0, 40);
    trim(s, pieceAt(s, c, { x: 20, y: 0 })!);
    expect(s.ents).toEqual([]);
    const v = [[0, 0], [10, 0], [0, 10]].map(([x, y]) => addPoint(s, x!, y!));
    const e = addEnt(s, { kind: 'path', v, r: [0, 0, 0], b: [0, 0, 0] });
    expect(pieceAt(s, e, { x: 5, y: 0 })).toBeNull();
  });
});

describe('around', () => {
  const draw = (fn: (s: Sketch) => number[], d: number, as: AroundAs) => {
    const s = emptySketch();
    const sel = fn(s);
    const open = freedom(s).open;
    expect(around(s, sel, d, as)).toBeTruthy();
    still(s);
    expect(freedom(s).open).toBeLessThanOrEqual(open);
    return s;
  };

  it('makes a frame as wide all round, and a new part of its own', () => {
    const f = draw((s) => rect(s, 0, 0, 100, 60), -8, 'frame');
    expect(area(f)).toBeCloseTo(6000 - 84 * 44, 4);
    const p = draw((s) => rect(s, 0, 0, 100, 60), 8, 'part');
    expect(size(p)).toEqual([116, 76]);
    expect(p.cons.filter((c) => c.kind === 'length').map((c) => 'value' in c && c.value)).toEqual([116, 76]);
  });

  it('keeps the frame as wide when the outline changes', () => {
    const s = draw((x) => rect(x, 0, 0, 100, 60), 10, 'frame');
    (s.cons.find((c) => c.kind === 'length') as { value: number }).value = 200;
    expect(solve(s).ok).toBe(true);
    expect(size(s)).toEqual([220, 80]);
  });

  it('grows and shrinks round corners; one that vanishes becomes sharp', () => {
    const round = (s: Sketch) => {
      const l = rect(s, 0, 0, 100, 60);
      for (const p of s.pts) setCorner(s, p.id, { kind: 'round', v: 5 });
      return [l[0]!];
    };
    expect(draw(round, 3, 'part').corners!.map((c) => c.v)).toEqual([8, 8, 8, 8]);
    expect(draw(round, -8, 'part').corners).toBeUndefined();
    const f = draw(round, 8, 'frame');
    expect(new Set(f.corners!.map((c) => c.v))).toEqual(new Set([5, 13]));
  });

  it('works on slots, circles and free contours', () => {
    const slot = (s: Sketch) => {
      const p = [[0, 0], [40, 0], [40, 20], [0, 20], [40, 10], [0, 10]].map(([x, y]) => addPoint(s, x!, y!));
      const l1 = addEnt(s, { kind: 'line', a: p[0]!, b: p[1]! });
      const a1 = addEnt(s, { kind: 'arc', c: p[4]!, a: p[1]!, b: p[2]! });
      const l2 = addEnt(s, { kind: 'line', a: p[2]!, b: p[3]! });
      const a2 = addEnt(s, { kind: 'arc', c: p[5]!, a: p[3]!, b: p[0]! });
      addCon(s, { kind: 'horizontal', e: l1 });
      addCon(s, { kind: 'length', e: l1, value: 40 });
      addCon(s, { kind: 'radius', e: a1, value: 10 });
      for (const [e, f] of [[l1, a1], [a1, l2], [l2, a2], [a2, l1]] as const) addCon(s, { kind: 'tangent', e, f });
      return [l1];
    };
    expect(size(draw(slot, 5, 'part'))).toEqual([70, 30]);
    expect(size(draw(slot, 5, 'frame'))).toEqual([70, 30]);
    expect(size(draw((s) => [hole(s, 0, 0, 40)], -5, 'part'))).toEqual([30, 30]);
    expect(area(draw((s) => [hole(s, 0, 0, 40)], 5, 'frame'))).toBeCloseTo(Math.PI * (625 - 400), 3);
    const free = (s: Sketch) => {
      const v = [[0, 0], [50, 0], [50, 50], [0, 50]].map(([x, y]) => addPoint(s, x!, y!));
      return [addEnt(s, { kind: 'path', v, r: [0, 5, 5, 0], b: [0, 0, 0, 0] })];
    };
    expect(size(draw(free, 5, 'part'))).toEqual([60, 60]);
    expect(loops(draw(free, -5, 'frame'))).toHaveLength(2);
  });

  it('replaces a drawn fillet that vanishes by its corner', () => {
    const s = emptySketch();
    const p = [[0, 0], [100, 0], [100, 56], [96, 60], [0, 60], [96, 56]].map(([x, y]) => addPoint(s, x!, y!));
    const l = [addEnt(s, { kind: 'line', a: p[0]!, b: p[1]! }), addEnt(s, { kind: 'line', a: p[1]!, b: p[2]! })];
    const arc = addEnt(s, { kind: 'arc', c: p[5]!, a: p[2]!, b: p[3]! });
    addEnt(s, { kind: 'line', a: p[3]!, b: p[4]! });
    addEnt(s, { kind: 'line', a: p[4]!, b: p[0]! });
    expect(around(s, l, -10, 'part')).toBeTruthy();
    expect(entity(s, arc)).toBeUndefined();
    expect(area(s)).toBeCloseTo(80 * 40, 4);
  });

  it('leaves holes and what was equal outside as they are', () => {
    const s = emptySketch();
    const l = rect(s, 0, 0, 100, 60);
    const [a, b, c] = [hole(s, 20, 30, 10, l), hole(s, 50, 30, 10), hole(s, 80, 30, 10)];
    s.cons = s.cons.filter((k) => !(k.kind === 'radius' && k.e !== a));
    addCon(s, { kind: 'equal', e: a, f: b });
    addCon(s, { kind: 'equal', e: a, f: c });
    expect(around(s, l, -5, 'part')).toBeTruthy();
    still(s);
    expect(point(s, (entity(s, a) as Extract<Ent, { kind: 'circle' }>).c)).toMatchObject({ x: 20, y: 30 });
    // One of three equal holes grows; the others stay equal and sized.
    expect(around(s, [a], 1, 'part')).toBeTruthy();
    still(s);
    expect([a, b, c].map((e) => radius(s, entity(s, e)!))).toEqual([6, 5, 5]);
  });

  it('says how far it can go', () => {
    const s = emptySketch();
    const l = rect(s, 0, 0, 100, 60);
    expect(around(structuredClone(s), l, -30, 'part')).toBeNull();
    const max = furthest(s, l, -1);
    expect(max).toBeGreaterThan(29.8);
    expect(max).toBeLessThan(30);
    expect(furthest(s, l, 1, 500)).toBe(500);
  });

  it('goes round both halves of a mirrored outline', () => {
    const mirrored = (s: Sketch) => {
      const p = [addPoint(s, 50, 0), addPoint(s, 0, 0), addPoint(s, 0, 60), addPoint(s, 50, 60)];
      const l = [0, 1, 2].map((i) => addEnt(s, { kind: 'line', a: p[i]!, b: p[i + 1]! }));
      l.forEach((e, i) => addCon(s, { kind: i === 1 ? 'vertical' : 'horizontal', e }));
      addCon(s, { kind: 'length', e: l[0]!, value: 50 });
      addCon(s, { kind: 'length', e: l[1]!, value: 60 });
      makeMirror(s, l);
      return [l[1]!];
    };
    expect(size(draw(mirrored, 10, 'part'))).toEqual([120, 80]);
    expect(area(draw(mirrored, 10, 'frame'))).toBeCloseTo(120 * 80 - 6000, 3);
  });
});

describe('screws and marks', () => {
  it('knows the holes of the common screws', () => {
    expect(SCREWS.map((x) => x.m)).toEqual([4, 5, 6, 8, 10, 12, 16, 20, 24]);
    expect(screwOf(13.5)).toEqual({ m: 12, use: 'through' });
    expect(screwOf(8.5)).toEqual({ m: 10, use: 'thread' });
    expect(screwOf(12)).toBeNull();
    expect(tooSmall(6.6, 8)).toBe(true);
    expect(tooSmall(9, 8)).toBe(false);
  });

  it('does not cut a hole that is only marked, its copies neither', () => {
    const s = emptySketch();
    rect(s, 0, 0, 200, 60);
    const c = hole(s, 20, 30, 5);
    (entity(s, c) as Extract<Ent, { kind: 'circle' }>).mark = true;
    const p = makePattern(s, [c], 'row', s.next++);
    s.pats.push(p);
    expect(cam.sketch(cutSegments(s)).parts[0]!.shape.holes).toEqual([]);
    expect(markPoints(s)).toHaveLength(expand(s).copies.length + 1);
    expect(repair(structuredClone(s)).ents.filter((e) => e.kind === 'circle' && e.mark)).toHaveLength(1);
  });

  it('shaped leaves a sketch without corners alone', () => {
    const s = new SketchStore().s;
    expect(shaped(s).s).toBe(s);
  });
});
