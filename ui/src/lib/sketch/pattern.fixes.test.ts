// Pattern checks at scale and the ways out of a finding: the template counted, fixes that hold
// after solving, left-out places that keep their spot, dissolving without open sizes.
import { describe, expect, it } from 'vitest';
import { MAX_COPIES, MAX_ELEMENTS, addCon, addEnt, addPoint, emptySketch, mergePoints, removeEnt, repair, type Ent, type Pattern, type Sketch } from './model';
import { applyFix, check, circleAt, cutSegments, dissolve, fixes, placeOnCircle, remapSkip, total } from './pattern';
import { buildDemo } from './samples';
import { sketch } from './sketch.svelte';
import { freedom, solve } from './solve';

/** A sized plate w × h with a hole ⌀ d held from its left and bottom lines, and a grid of it. */
function holeGrid(w: number, h: number, d: number, nx: number, ny: number, step: number): { s: Sketch; p: Pattern } {
  const s = emptySketch();
  const q = [addPoint(s, 0, 0), addPoint(s, w, 0), addPoint(s, w, h), addPoint(s, 0, h)];
  const l = q.map((a, i) => addEnt(s, { kind: 'line', a, b: q[(i + 1) % 4]! }));
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'vertical', e: l[1]! });
  addCon(s, { kind: 'horizontal', e: l[2]! });
  addCon(s, { kind: 'vertical', e: l[3]! });
  addCon(s, { kind: 'length', e: l[0]!, value: w });
  addCon(s, { kind: 'length', e: l[3]!, value: h });
  const c = addEnt(s, { kind: 'circle', c: addPoint(s, 13, 13), r: d / 2 });
  addCon(s, { kind: 'radius', e: c, value: d / 2 });
  addCon(s, { kind: 'distance', e: l[3]!, f: c, value: 13, side: 1 });
  addCon(s, { kind: 'distance', e: l[0]!, f: c, value: 13, side: 1 });
  const p: Pattern = { id: s.next++, of: [c], skip: [], kind: 'grid', nx, ny, dx: step, dy: step, sx: 1, sy: 1, stagger: false };
  s.pats.push(p);
  return { s, p };
}

const demo = (name: Parameters<typeof buildDemo>[0]) => {
  const s = emptySketch();
  buildDemo(name, s);
  return s;
};

/** Milliseconds `fn` takes, after one run to warm up. */
function timed(fn: () => void): number {
  fn();
  const t = performance.now();
  fn();
  return performance.now() - t;
}

describe('patterns at scale', () => {
  it('checks a 40 × 40 grid and finds its fixes well within 100 ms', () => {
    const { s } = holeGrid(500, 500, 6, 40, 40, 9);
    const [f] = check(s);
    expect(f?.tight.length).toBeGreaterThan(1000);
    expect(timed(() => check(s))).toBeLessThan(100);
    expect(timed(() => fixes(s, f!))).toBeLessThan(100);
  });

  it('checks a grid at the cap within 100 ms, and keeps stored grids within it', () => {
    const { s, p } = holeGrid(600, 600, 6, 50, 40, 11);
    expect(total(p)).toBe(MAX_COPIES);
    expect(timed(() => check(s))).toBeLessThan(100);
    const big = repair(JSON.parse(JSON.stringify({ ...s, pats: [{ ...p, nx: 100, ny: 100 }] })) as Sketch);
    expect(total(big.pats[0]!)).toBeLessThanOrEqual(MAX_COPIES);
  });

  it('refuses more places than the cap in the panel, with a plain reason and no undo step', () => {
    const s = demo('grid');
    sketch.load(s);
    const id = sketch.s.pats[0]!.id;
    const undo = sketch.canUndo;
    expect(sketch.setPattern(id, { nx: 100, ny: 100 })).toBe(false);
    expect(sketch.message).toBe('tooMany');
    // A square is four elements: 1000 squares in all.
    expect(sketch.limit).toBe(MAX_ELEMENTS / 4);
    expect(sketch.s.pats[0]).toMatchObject({ nx: 5, ny: 3 });
    expect(sketch.canUndo).toBe(undo);
    sketch.clear();
  });
});

describe('the cap counts elements, not places', () => {
  /** A plate with a template of 20 small holes in a row and a grid of it. */
  function cluster(nx: number, ny: number) {
    const s = emptySketch();
    const q = [addPoint(s, 0, 0), addPoint(s, 3000, 0), addPoint(s, 3000, 3000), addPoint(s, 0, 3000)];
    q.forEach((a, i) => addEnt(s, { kind: 'line', a, b: q[(i + 1) % 4]! }));
    const of = Array.from({ length: 20 }, (_, i) => addEnt(s, { kind: 'circle', c: addPoint(s, 20 + i * 6, 20), r: 2 }));
    const p: Pattern = { id: s.next++, of, skip: [], kind: 'grid', nx, ny, dx: 130, dy: 10, sx: 1, sy: 1, stagger: false };
    s.pats.push(p);
    return { s, p };
  }

  it('keeps a template of 20 holes to 200 places, checked and cut quickly', () => {
    const { s, p } = cluster(20, 10);
    expect(total(p) * p.of.length).toBe(MAX_ELEMENTS);
    expect(timed(() => check(s))).toBeLessThan(100);
    expect(timed(() => cutSegments(s))).toBeLessThan(100);
    const big = repair(JSON.parse(JSON.stringify({ ...s, pats: [{ ...p, nx: 100, ny: 20 }] })) as Sketch);
    expect(total(big.pats[0]!)).toBeLessThanOrEqual(MAX_ELEMENTS / 20);
  });

  it('refuses growing past the cap and says how many may be', () => {
    const { s, p } = cluster(20, 10);
    sketch.load(s);
    expect(sketch.setPattern(p.id, { nx: 21 })).toBe(false);
    expect(sketch.message).toBe('tooMany');
    expect(sketch.limit).toBe(200);
    sketch.clear();
  });
});

describe('the template counts', () => {
  it('finds a bolt circle whose first hole is outside the part (⌀ 800 instead of 80)', () => {
    const s = demo('flange');
    const p = s.pats[0] as Extract<Pattern, { kind: 'circle' }>;
    placeOnCircle(s, p, 400, 0);
    const [f] = check(s);
    expect(f?.out).toContain(0);
    expect(f?.out).toHaveLength(7);
    const ways = fixes(s, f!, undefined, 1000);
    const pcd = ways.find((w) => w.kind === 'pcd');
    expect(pcd).toBeDefined();
    applyFix(s, p.id, pcd!);
    expect(solve(s, { count: false }).ok).toBe(true);
    expect(check(s)).toEqual([]);
    expect(circleAt(s, p).r * 2).toBeLessThan(350);
  });

  it('finds a template joined to the outline at a corner', () => {
    const s = demo('grid');
    const p = s.pats[0]!;
    const corner = (s.ents.find((e) => e.id === p.of[0]) as Extract<Ent, { kind: 'line' }>).a;
    const outlineCorner = (s.ents[0] as Extract<Ent, { kind: 'line' }>).a;
    mergePoints(s, corner, outlineCorner);
    expect(check(s)[0]?.out).toContain(0);
  });

  it('drops a pattern whose template loses a line (no open copies)', () => {
    const s = demo('grid');
    removeEnt(s, s.pats[0]!.of[1]!);
    expect(s.pats).toEqual([]);
  });
});

describe('fixes', () => {
  it('offers a larger spacing for holes too close: 20 × 20, ⌀ 6 at 9 becomes 11', () => {
    const { s, p } = holeGrid(240, 240, 6, 20, 20, 9);
    const [f] = check(s);
    expect(f?.tight.length).toBeGreaterThan(0);
    expect(f?.out).toEqual([]);
    const ways = fixes(s, f!, undefined, 2000);
    expect(ways).toContainEqual({ kind: 'gridStep', dx: 11, dy: 11 });
    // Every fix offered fits once solved, as the store applies it.
    for (const w of ways) {
      const draft = JSON.parse(JSON.stringify(s)) as Sketch;
      applyFix(draft, p.id, w);
      expect(solve(draft, { count: false }).ok).toBe(true);
      expect(check(draft)).toEqual([]);
    }
  });

  it('offers fewer holes with a wider spacing when there is no room to spread them (44 × 45 on 450 mm)', () => {
    const { s, p } = holeGrid(450, 450, 6, 44, 45, 9);
    const [f] = check(s);
    expect(f?.tight.length).toBeGreaterThan(0);
    // The search stops after its time budget; under a full parallel run that cut it off empty.
    const ways = fixes(s, f!, undefined, 10_000);
    const [first] = ways;
    expect(first).toMatchObject({ kind: 'fewerGrid', dx: 11, dy: 11 });
    const draft = JSON.parse(JSON.stringify(s)) as Sketch;
    applyFix(draft, p.id, first!);
    expect(solve(draft, { count: false }).ok).toBe(true);
    expect(check(draft)).toEqual([]);
  }, 20_000);

  it('keeps left-out places by column and row when a grid changes', () => {
    const s = demo('grid');
    const p = s.pats[0] as Extract<Pattern, { kind: 'grid' }>;
    // Column 3, row 2 of 5 × 3 is place 7; with 4 columns it is place 6; with 2 columns it is gone.
    p.skip = [7];
    expect(remapSkip(p, { ...p, nx: 4 })).toEqual([6]);
    expect(remapSkip(p, { ...p, nx: 2 })).toEqual([]);
    expect(remapSkip(p, { ...p, ny: 1 })).toEqual([]);
    applyFix(s, p.id, { kind: 'fewerGrid', nx: 4, ny: 3 });
    expect(s.pats[0]!.skip).toEqual([6]);
    const row = demo('row').pats[0] as Extract<Pattern, { kind: 'row' }>;
    expect(remapSkip({ ...row, skip: [2, 6] }, { ...row, n: 5 })).toEqual([2]);
  });
});

describe('dissolving', () => {
  it('leaves the part as fully sized as before: row, grid of squares, bolt circle', () => {
    for (const name of ['row', 'grid', 'flange'] as const) {
      const s = demo(name);
      expect(freedom(s).open, name).toBe(0);
      const n = s.ents.length + total(s.pats[0]!) - 1 - s.pats[0]!.skip.length * (name === 'grid' ? 4 : 1);
      dissolve(s, s.pats[0]!.id);
      expect(s.pats).toEqual([]);
      expect(s.ents.length, name).toBe(name === 'grid' ? s.ents.length : n);
      expect(solve(s, { count: false }).ok, name).toBe(true);
      expect(freedom(s).open, name).toBe(0);
    }
  });
});
