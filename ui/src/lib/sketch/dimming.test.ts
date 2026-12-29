import { beforeEach, describe, expect, it } from 'vitest';
import { dimming as d } from './dimming.svelte';
import { dimsOf, type Eye } from './dimscene';
import { addCon, addEnt, addPoint, emptySketch, point, type Con, type Sketch } from './model';
import { sketch } from './sketch.svelte';

/** A plate 160 × 90 with its corner cut at 45°, and two holes of which the second has no size yet. */
function plate() {
  const s = emptySketch();
  const p = [addPoint(s, 0, 0), addPoint(s, 160, 0), addPoint(s, 160, 70), addPoint(s, 140, 90), addPoint(s, 0, 90)];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 5]! }));
  for (const i of [0, 3]) addCon(s, { kind: 'horizontal', e: l[i]! });
  for (const i of [1, 4]) addCon(s, { kind: 'vertical', e: l[i]! });
  addCon(s, { kind: 'length', e: l[0]!, value: 160 });
  const left = addCon(s, { kind: 'length', e: l[4]!, value: 90 });
  const right = addCon(s, { kind: 'length', e: l[1]!, value: 70 });
  addCon(s, { kind: 'angle', e: l[2]!, value: 45, side: -1 });
  const [c1, c2] = [addPoint(s, 45, 45), addPoint(s, 110, 30)];
  const a = addEnt(s, { kind: 'circle', c: c1, r: 15 });
  const b = addEnt(s, { kind: 'circle', c: c2, r: 10 });
  addCon(s, { kind: 'radius', e: a, value: 15 });
  return { s, p, l, left, right, a, b, c1, c2 };
}
const type = (text: string) => { for (const k of text) d.key(k as never); };
const con = (id: number) => sketch.s.cons.find((c) => c.id === id);

describe('the tool for sizes', () => {
  let q: ReturnType<typeof plate>;
  beforeEach(() => {
    d.reset();
    q = plate();
    sketch.s = q.s;
  });

  it('a tap gives the own size, a second one the size between, without a number in the way', () => {
    d.tap([q.b]);
    expect(d.gauge).toMatchObject({ kind: 'radius', e: q.b });
    d.tap([q.a]);
    expect(d.gauge).toMatchObject({ kind: 'span' });
    // The larger way first.
    expect(d.choice.dir).toBe('x');
  });

  it('with a number typed the next tap takes it and starts anew', () => {
    d.tap([q.b]);
    type('24');
    d.tap([q.a]);
    expect(sketch.s.cons.some((c) => c.kind === 'radius' && c.e === q.b && c.value === 12)).toBe(true);
    expect(d.targets).toEqual([q.a]);
  });

  it('a number that does not go stays open on the next tap, with what stands against it', () => {
    d.show(con(q.right) as never);
    type('95');
    d.tap([q.a]);
    expect(d.entry.text).toBe('95');
    expect(d.id).toBe(q.right);
    expect(d.failed!.map((c) => c.id)).toContain(q.left);
    expect(con(q.right)).toMatchObject({ value: 70 });
    // The one in the way changed: the number is tried again by itself.
    d.change(con(q.left)!);
    expect(d.waiting).toBe(true);
    type('120');
    expect(d.apply()).toBe(true);
    expect([con(q.left), con(q.right)]).toMatchObject([{ value: 120 }, { value: 95 }]);
  });

  it('what follows already takes no number, until one it follows from is gone', () => {
    d.tap([q.l[3]!]);
    expect(d.derived).toHaveLength(4);
    type('130');
    expect(d.typed).toBe(false);
    d.free(con(q.right)!);
    expect(d.derived).toBeNull();
    type('130');
    expect(d.apply()).toBe(true);
    expect(point(sketch.s, q.p[3]!).x).toBeCloseTo(130, 4);
    expect(point(sketch.s, q.p[0]!).x).toBeCloseTo(0, 4);
  });

  it('a corner has no size of its own and waits; two equally near are asked about', () => {
    d.tap([q.p[1]!]);
    expect(d.gauge).toBeNull();
    d.reset();
    d.tap([q.a, q.l[0]!]);
    expect(d.between).toEqual([q.a, q.l[0]]);
    d.take(q.a);
    expect(d.gauge).toMatchObject({ kind: 'radius' });
  });

  it('a width too small for the slant names the sizes the slant follows from', () => {
    d.tap([q.l[0]!]);
    type('12,');
    expect(d.apply()).toBe(false);
    expect(d.text).toBe('12');
    expect(d.failed!.map((c) => c.id)).toEqual(expect.arrayContaining([q.left, q.right]));
    expect(d.failed!.some((c) => c.kind === 'angle')).toBe(true);
  });

  it('two targets that have their size already open it: the line between two corners, the angle of the slant', () => {
    d.tap([q.p[0]!]);
    d.tap([q.p[1]!]);
    expect(d.gauge).toMatchObject({ kind: 'length', e: q.l[0] });
    expect(d.id).not.toBeNull();
    d.reset();
    d.tap([q.l[3]!]);
    d.tap([q.l[2]!]);
    expect(d.gauge).toMatchObject({ kind: 'angle', e: q.l[2] });
    expect(d.derived).toBeNull();
  });

  it('another tool takes the number, or stays where it does not go; 0 is dropped', () => {
    d.tap([q.b]);
    type('24');
    expect(d.part()).toBe(true);
    expect(sketch.s.cons.some((c) => c.kind === 'radius' && c.e === q.b)).toBe(true);
    d.show(con(q.right) as never);
    type('95');
    expect(d.part()).toBe(false);
    d.wipe();
    expect(d.typed).toBe(false);
    type('0');
    expect(d.part()).toBe(true);
    expect(con(q.right)).toMatchObject({ value: 70 });
  });

  it('two corners at the right top are told apart', () => {
    expect(d.name(q.p[3]!)).not.toBe(d.name(q.p[2]!));
  });

  it('puts down what an undo took away', () => {
    d.tap([q.b]);
    const s = structuredClone(q.s) as Sketch;
    s.ents = s.ents.filter((e) => e.id !== q.b);
    sketch.s = s;
    d.check();
    expect(d.active).toBe(false);
  });
});

describe('sizes on the screen', () => {
  const eye: Eye = { x: (x) => 100 + 2 * x, y: (y) => 400 - 2 * y, k: 2 };
  const scene = (s: Sketch, sizes: Con[] = s.cons) => dimsOf({ s, all: s, eye, sizes, pats: [], n: String, ring: (v) => v });

  it('stands outside: the width below, the left side left, the right side right', () => {
    const q = plate();
    const { dims } = scene(q.s);
    const of = (id: number) => dims.find((x) => x.key === `s:${id}`);
    expect(of(q.left)).toMatchObject({ kind: 'v', side: -1, text: '90' });
    expect(of(q.right)).toMatchObject({ kind: 'v', side: 1, text: '70' });
    expect(dims.find((x) => x.kind === 'h')).toMatchObject({ side: -1, text: '160' });
    expect(dims.find((x) => x.kind === 'r')).toMatchObject({ text: '⌀30', r: 30 });
  });

  it('a condition without a number is not drawn', () => {
    const q = plate();
    expect(scene(q.s, q.s.cons.filter((c) => c.kind === 'horizontal' || c.kind === 'vertical')).dims).toEqual([]);
  });
});

describe('a sketch without any size', () => {
  /** As drawn on the grid: a gusset of 65 × 50 with slants at the top left and the right, and a hole. */
  let l: number[];
  let p: number[];
  let hole: number;
  beforeEach(() => {
    d.reset();
    const s = emptySketch();
    p = [[0, 0], [65, 0], [50, 30], [50, 50], [20, 50], [0, 40]].map(([x, y]) => addPoint(s, x!, y!));
    l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 6]! }));
    hole = addEnt(s, { kind: 'circle', c: addPoint(s, 20, 30), r: 7 });
    for (const i of [0, 3]) addCon(s, { kind: 'horizontal', e: l[i]! });
    for (const i of [2, 5]) addCon(s, { kind: 'vertical', e: l[i]! });
    sketch.s = s;
  });
  const at = (i: number) => { const q = point(sketch.s, p[i]!); return [q.x, q.y].map((v) => Math.round(v * 1000) / 1000 + 0); };
  const round = () => { const e = sketch.s.ents.find((x) => x.id === hole)!; return e.kind === 'circle' ? e.r : 0; };

  it('the first size takes everything with it, holes too', () => {
    d.tap([l[5]!]);
    type('200');
    expect(d.apply()).toBe(true);
    expect(p.map((_, i) => at(i))).toEqual([[0, 0], [325, 0], [250, 150], [250, 250], [100, 250], [0, 200]]);
    expect(round()).toBeCloseTo(35);
    expect(sketch.grew).toBe(true);
    // The second one leaves the first alone.
    d.tap([l[0]!]);
    type('400');
    expect(d.apply()).toBe(true);
    expect(sketch.grew).toBe(false);
    expect(at(1)).toEqual([400, 0]);
    expect(at(5)).toEqual([0, 200]);
  });

  it('a hole gives only itself its size, and keeps it when the part gets its own', () => {
    d.tap([hole]);
    type('18');
    expect(d.apply()).toBe(true);
    expect(at(1)).toEqual([65, 0]);
    d.tap([l[0]!]);
    type('130');
    expect(d.apply()).toBe(true);
    expect(at(3)).toEqual([100, 100]);
    expect(round()).toBeCloseTo(9);
  });

  it('one that would turn a free side round stretches the part instead of being refused', () => {
    d.tap([l[3]!]);
    type('30');
    expect(d.apply()).toBe(true);
    d.tap([l[5]!]);
    type('200');
    expect(d.apply()).toBe(true);
    // The top stays above the left side, the slant keeps its way.
    expect(at(0)).toEqual([0, 0]);
    expect(at(5)).toEqual([0, 200]);
    expect(at(4)[1]).toBeGreaterThan(200);
    expect(at(3)[0]! - at(4)[0]!).toBeCloseTo(30);
  });

  const set = (ids: number[], text: string) => {
    d.reset();
    for (const id of ids) d.tap([id]);
    type(text);
    return d.apply();
  };

  it('the only size changed takes everything along again', () => {
    expect(set([l[5]!], '20')).toBe(true);
    expect(at(1)).toEqual([32.5, 0]);
    expect(set([l[5]!], '200')).toBe(true);
    expect(at(1)).toEqual([325, 0]);
    // With a second one it changes alone.
    expect(set([l[0]!], '400')).toBe(true);
    expect(set([l[5]!], '210')).toBe(true);
    expect(at(1)).toEqual([400, 0]);
  });

  it('the place of a hole counts as a first size, its diameter stays if it has one', () => {
    expect(set([hole], '10')).toBe(true);
    expect(set([l[5]!, hole], '60')).toBe(true);
    expect(at(1)).toEqual([195, 0]);
    expect(round()).toBeCloseTo(5);
  });

  it('a slant goes with any length nothing stands against, without a side turning round', () => {
    const s = sketch.s;
    for (const [first, then] of [
      [[0, '65'], [1, '100']],
      [[0, '65'], [1, '200']],
      [[5, '40'], [4, '200']],
    ] as const) {
      sketch.s = JSON.parse(JSON.stringify(s)) as Sketch;
      expect(set([l[first[0]]!], first[1])).toBe(true);
      expect(set([l[then[0]]!], then[1])).toBe(true);
      expect(at(3)[1]).toBeGreaterThan(at(2)[1]!);
      expect(at(3)[0]).toBeGreaterThan(at(4)[0]!);
    }
  });

  it('three sizes do not stand against a slant whose ends are free', () => {
    for (const [i, v] of [[5, '40'], [2, '100'], [0, '20'], [4, '560']] as const) expect(set([l[i]!], v)).toBe(true);
  });

  it('after a number that did not go a digit starts a new one', () => {
    sketch.s = plate().s;
    d.show(sketch.s.cons.find((c) => 'value' in c && c.value === 70) as never);
    type('95');
    expect(d.apply()).toBe(false);
    type('60');
    expect(d.entry.text).toBe('60');
  });

  it('a number replaced by another one for the same size is not tried again', () => {
    sketch.s = plate().s;
    const right = sketch.s.cons.find((c) => 'value' in c && c.value === 70)!;
    d.show(right as never);
    type('95');
    expect(d.apply()).toBe(false);
    d.key('del');
    d.key('del');
    expect(d.waiting).toBe(false);
    type('60');
    expect(d.apply()).toBe(true);
    expect(con(right.id)).toMatchObject({ value: 60 });
  });
});
