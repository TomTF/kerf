import { describe, expect, it } from 'vitest';
import { addCon, addEnt, addPoint, emptySketch, point, removeEnt, repair, type Ent, type Pattern, type Sketch } from './model';
import { applyFix, check, circleAt, cutSegments, dissolve, expand, fixes, keepFirst, makePattern, middleOf, placeAtEdge, placeOnCircle, repeatable, rowStep, total } from './pattern';
import { solve } from './solve';

/** A plate w × h from (0, 0) and its four lines (bottom, right, top, left). */
function plate(s: Sketch, w: number, h: number): number[] {
  const p = [addPoint(s, 0, 0), addPoint(s, w, 0), addPoint(s, w, h), addPoint(s, 0, h)];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'vertical', e: l[1]! });
  addCon(s, { kind: 'horizontal', e: l[2]! });
  addCon(s, { kind: 'vertical', e: l[3]! });
  addCon(s, { kind: 'length', e: l[0]!, value: w });
  addCon(s, { kind: 'length', e: l[3]!, value: h });
  return l;
}

/** A hole ⌀ d at (x, y), held by its distances to the left and the bottom line. */
function hole(s: Sketch, x: number, y: number, d: number, sides?: number[]): number {
  const c = addEnt(s, { kind: 'circle', c: addPoint(s, x, y), r: d / 2 });
  addCon(s, { kind: 'radius', e: c, value: d / 2 });
  if (sides) {
    addCon(s, { kind: 'distance', e: sides[3]!, f: c, value: x, side: 1 });
    addCon(s, { kind: 'distance', e: sides[0]!, f: c, value: y, side: 1 });
  }
  return c;
}

/** A square w × w hole with its lower left corner at (x, y). */
function square(s: Sketch, x: number, y: number, w: number): number[] {
  const p = [addPoint(s, x, y), addPoint(s, x + w, y), addPoint(s, x + w, y + w), addPoint(s, x, y + w)];
  return p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
}

/** Centres of the circles of the expanded sketch, rounded, template first. */
function centres(s: Sketch, keepSkipped = true): [number, number][] {
  const x = expand(s, keepSkipped).s;
  return x.ents.filter((e): e is Extract<Ent, { kind: 'circle' }> => e.kind === 'circle').map((e) => [Math.round(point(x, e.c).x * 10) / 10 + 0, Math.round(point(x, e.c).y * 10) / 10 + 0]);
}

function strip(): { s: Sketch; c: number; sides: number[] } {
  const s = emptySketch();
  const sides = plate(s, 280, 40);
  const c = hole(s, 20, 20, 10, sides);
  return { s, c, sides };
}

function row(s: Sketch, of: number[], p: Partial<Extract<Pattern, { kind: 'row' }>>): Extract<Pattern, { kind: 'row' }> {
  const pat: Pattern = { id: s.next++, of, skip: [], kind: 'row', dir: 'x', sign: 1, n: 7, spread: 'step', step: 40, edge: 20, ...p };
  s.pats.push(pat);
  return pat;
}

describe('patterns: rows', () => {
  it('spreads a row edge to edge: the last copy lies the edge from the far side', () => {
    const { s, c } = strip();
    const p = row(s, [c], { spread: 'edges', edge: 20 });
    expect(rowStep(s, p)).toBeCloseTo(40);
    expect(centres(s).map(([x]) => x)).toEqual([20, 60, 100, 140, 180, 220, 260]);
  });

  it('follows a longer plate when spread edge to edge', () => {
    const { s, c, sides } = strip();
    row(s, [c], { spread: 'edges', edge: 20 });
    s.cons = s.cons.map((k) => (k.kind === 'length' && k.e === sides[0] ? { ...k, value: 340 } : k));
    expect(solve(s, { count: false }).ok).toBe(true);
    const left = point(s, (s.ents.find((e) => e.id === sides[3]) as Extract<Ent, { kind: 'line' }>).a).x;
    expect(centres(s).map(([x]) => Math.round(x - left))).toEqual([20, 70, 120, 170, 220, 270, 320]);
  });

  it('keeps the step when set by "Abstand", along Y or along a line', () => {
    const { s, c, sides } = strip();
    const p = row(s, [c], { n: 3, step: 25 });
    expect(centres(s)).toEqual([
      [20, 20],
      [45, 20],
      [70, 20],
    ]);
    p.dir = 'y';
    expect(centres(s).map(([, y]) => y)).toEqual([20, 45, 70]);
    // The left line runs from top to bottom: along it, the copies go down.
    p.dir = sides[3]!;
    expect(centres(s).map(([, y]) => y)).toEqual([20, -5, -30]);
  });

  it('puts the first hole at the edge set in "Rand"', () => {
    const { s, c } = strip();
    const p = row(s, [c], { spread: 'edges', edge: 20 });
    placeAtEdge(s, p, 30);
    p.edge = 30;
    expect(solve(s, { count: false }).ok).toBe(true);
    expect(centres(s).map(([x]) => x)).toEqual([30, 66.7, 103.3, 140, 176.7, 213.3, 250]);
  });
});

describe('patterns: grid and bolt circle', () => {
  it('makes a grid, every second row shifted when staggered', () => {
    const s = emptySketch();
    const c = hole(s, 0, 0, 5);
    s.pats.push({ id: s.next++, of: [c], skip: [], kind: 'grid', nx: 3, ny: 2, dx: 10, dy: 8, sx: 1, sy: -1, stagger: false });
    expect(centres(s)).toEqual([
      [0, 0],
      [10, 0],
      [20, 0],
      [0, -8],
      [10, -8],
      [20, -8],
    ]);
    const g = s.pats[0]!;
    if (g.kind === 'grid') g.stagger = true;
    expect(centres(s).slice(3)).toEqual([
      [5, -8],
      [15, -8],
      [25, -8],
    ]);
  });

  it('goes round a bolt circle clockwise from the template, with a start angle', () => {
    const s = emptySketch();
    const bore = hole(s, 0, 0, 40);
    const c = hole(s, 0, 50, 10);
    const p: Pattern = { id: s.next++, of: [c], skip: [], kind: 'circle', about: point(s, (s.ents.find((e) => e.id === bore) as Extract<Ent, { kind: 'circle' }>).c).id, n: 4, whole: true, span: 180 };
    s.pats.push(p);
    expect(centres(s).slice(1)).toEqual([
      [0, 50],
      [50, 0],
      [0, -50],
      [-50, 0],
    ]);
    placeOnCircle(s, p, 50, 45);
    const r = 50 / Math.SQRT2;
    const at = centres(s).slice(1);
    expect(at[0]![0]).toBeCloseTo(r, 1);
    expect(at[0]![1]).toBeCloseTo(r, 1);
    expect(circleAt(s, p).start).toBeCloseTo(45);
    // A range: 3 holes over 90°.
    p.whole = false;
    p.span = 90;
    p.n = 3;
    placeOnCircle(s, p, 50, 0);
    expect(centres(s).slice(1)).toEqual([
      [0, 50],
      [35.4, 35.4],
      [50, 0],
    ]);
  });
});

describe('patterns: template, skip, dissolve', () => {
  it('offers a round or a closed hole as template, not an outline with holes or an open line', () => {
    const { s, c, sides } = strip();
    const sq = square(s, 100, 10, 14);
    expect(repeatable(s, [c])).toEqual([c]);
    // One line of the square: the whole square repeats.
    expect(repeatable(s, [sq[1]!])).toEqual(sq);
    expect(repeatable(s, [c, sq[0]!])).toEqual([c, ...sq]);
    expect(repeatable(s, [sides[0]!])).toBeNull();
    const open = addEnt(s, { kind: 'line', a: addPoint(s, 300, 0), b: addPoint(s, 320, 0) });
    expect(repeatable(s, [open])).toBeNull();
    row(s, [c], {});
    expect(repeatable(s, [c])).toBeNull();
  });

  it('leaves a copy out and brings it back; the CAM gets only what is cut', () => {
    const { s, c } = strip();
    const p = row(s, [c], { spread: 'edges' });
    p.skip = [3];
    expect(expand(s).copies.find((k) => k.index === 3)?.skipped).toBe(true);
    expect(centres(s, false).map(([x]) => x)).toEqual([20, 60, 100, 180, 220, 260]);
    // Two half arcs per hole, four lines for the plate.
    expect(cutSegments(s)).toHaveLength(4 + 6 * 2);
    p.skip = [];
    expect(cutSegments(s)).toHaveLength(4 + 7 * 2);
  });

  it('dissolves into plain elements without the left-out copies, or keeps only the first', () => {
    const { s, c } = strip();
    const p = row(s, [c], { spread: 'edges', skip: [6] });
    const a = structuredClone(s);
    dissolve(a, p.id);
    expect(a.pats).toEqual([]);
    expect(a.ents.filter((e) => e.kind === 'circle')).toHaveLength(6);
    expect(solve(a, { count: false }).ok).toBe(true);
    const b = structuredClone(s);
    keepFirst(b, p.id);
    expect(b.pats).toEqual([]);
    expect(b.ents.filter((e) => e.kind === 'circle').map((e) => e.id)).toEqual([c]);
  });

  it('drops the pattern with its template, and survives saving', () => {
    const { s, c } = strip();
    row(s, [c], { spread: 'edges', skip: [2] });
    const back = repair(JSON.parse(JSON.stringify(s)) as Sketch);
    expect(back.pats).toEqual(s.pats);
    expect(centres(back)).toEqual(centres(s));
    // Older saves have no patterns; broken ones are dropped.
    const old = JSON.parse(JSON.stringify({ ...s, pats: undefined })) as Sketch;
    expect(repair(old).pats).toEqual([]);
    const bad = JSON.parse(JSON.stringify({ ...s, pats: [{ ...s.pats[0], n: -3 }, { ...s.pats[0], of: [999] }] })) as Sketch;
    expect(repair(bad).pats).toEqual([]);
    removeEnt(s, c);
    expect(s.pats).toEqual([]);
  });

  it('makes a pattern that fits from the start', () => {
    const { s, c } = strip();
    const p = makePattern(s, [c], 'row', s.next++);
    s.pats.push(p);
    expect(p).toMatchObject({ kind: 'row', dir: 'x', sign: 1, spread: 'edges', edge: 20 });
    expect(total(p)).toBeGreaterThan(2);
    expect(check(s)).toEqual([]);
    s.pats = [makePattern(s, [c], 'grid', s.next++)];
    expect(check(s)).toEqual([]);
  });
});

describe('patterns: check and fixes', () => {
  it('marks copies over the edge, and fixes them with fewer holes or a smaller step, both centred', () => {
    const s = emptySketch();
    const sides = plate(s, 230, 140);
    const sq = square(s, 18, 108, 14);
    const g: Pattern = { id: s.next++, of: sq, skip: [], kind: 'grid', nx: 5, ny: 3, dx: 50, dy: 45, sx: 1, sy: -1, stagger: false };
    s.pats.push(g);
    expect(sides).toHaveLength(4);
    const [f] = check(s);
    expect(f?.out).toEqual([4, 9, 14]);
    const ways = fixes(s, f!);
    expect(ways[0]).toEqual({ kind: 'fewerGrid', nx: 4, ny: 3 });
    expect(ways[1]?.kind).toBe('gridStep');
    for (const w of ways) {
      const d = structuredClone(s);
      applyFix(d, g.id, w);
      expect(check(d)).toEqual([]);
    }
    // "4 × 3, mittig": the same edge left and right.
    const d = structuredClone(s);
    applyFix(d, g.id, ways[0]!);
    const x = middleOf(d, sq).x;
    expect(x - 0).toBeCloseTo(230 - (x + 150), 6);
  });

  it('marks copies too close together and to other holes, skipped ones not', () => {
    const { s, c } = strip();
    const p = row(s, [c], { n: 4, step: 12 });
    expect(check(s)[0]?.tight).toEqual([1, 2, 3]);
    p.step = 20;
    expect(check(s)).toEqual([]);
    hole(s, 80, 20, 10);
    expect(check(s)[0]?.tight).toEqual([3]);
    p.skip = [3];
    expect(check(s)).toEqual([]);
  });

  it('fixes a bolt circle over the edge with a smaller circle', () => {
    const s = emptySketch();
    const outer = hole(s, 0, 0, 200);
    const c = hole(s, 0, 95, 10);
    const o = s.ents.find((e) => e.id === outer) as Extract<Ent, { kind: 'circle' }>;
    const p: Pattern = { id: s.next++, of: [c], skip: [], kind: 'circle', about: o.c, n: 6, whole: true, span: 180 };
    s.pats.push(p);
    const [f] = check(s);
    expect(f?.out.length).toBe(6);
    const ways = fixes(s, f!);
    expect(ways).toEqual([{ kind: 'pcd', d: 180 }]);
    applyFix(s, p.id, ways[0]!);
    expect(check(s)).toEqual([]);
    expect(circleAt(s, p).r).toBeCloseTo(90);
  });

  it('fixes a row over the far edge with fewer holes or a smaller step', () => {
    const { s, c } = strip();
    const p = row(s, [c], { n: 8, step: 40 });
    const [f] = check(s);
    expect(f?.out).toEqual([7]);
    const ways = fixes(s, f!);
    expect(ways[0]).toEqual({ kind: 'fewer', n: 7 });
    expect(ways[1]?.kind).toBe('step');
    applyFix(s, p.id, ways[1]!);
    expect(check(s)).toEqual([]);
    expect(solve(s, { count: false }).ok).toBe(true);
  });
});
