import { describe, expect, it } from 'vitest';
import { dragged, extent, layout, type Dim, type Drawn, type Env, type LineDim } from './dims';
import { overlaps, type Rect } from './labels';

/** A plate 400 × 200 px in a picture 800 × 600. */
const part = { x0: 200, y0: 200, x1: 600, y1: 400 };
const env: Env = {
  part,
  view: { x0: 0, y0: 0, x1: 800, y1: 600 },
  k: 2,
  small: false,
  shape: [
    { kind: 'seg', a: { x: 200, y: 200 }, b: { x: 600, y: 200 } },
    { kind: 'seg', a: { x: 200, y: 400 }, b: { x: 600, y: 400 } },
    { kind: 'seg', a: { x: 200, y: 200 }, b: { x: 200, y: 400 } },
    { kind: 'seg', a: { x: 600, y: 200 }, b: { x: 600, y: 400 } },
    { kind: 'ring', c: { x: 300, y: 300 }, r: 30 },
  ],
};
const h = (key: string, x0: number, x1: number, y: number, more: Partial<LineDim> = {}): LineDim => ({ key, kind: 'h', a: { x: x0, y }, b: { x: x1, y }, text: key, ...more });
const v = (key: string, y0: number, y1: number, x: number, more: Partial<LineDim> = {}): LineDim => ({ key, kind: 'v', a: { x, y: y0 }, b: { x, y: y1 }, text: key, ...more });
const box = (d: Drawn): Rect => ({ x0: d.x - d.w / 2, y0: d.y - d.h / 2, x1: d.x + d.w / 2, y1: d.y + d.h / 2 });
const by = (list: Drawn[]) => Object.fromEntries(list.map((d) => [d.key, d])) as Record<string, Drawn>;

describe('dimension lines', () => {
  it('stand outside, the shorter one nearer, side by side where they have room', () => {
    const o = by(layout([h('160', 200, 600, 400), h('40', 200, 300, 300), h('75', 300, 480, 300)], env));
    expect(o['40']!.at).toBe(436);
    expect(o['75']!.at).toBe(436);
    expect(o['160']!.at).toBe(484);
  });

  it('take the nearer side: left or right, and the top for what lies at the top', () => {
    const o = by(layout([v('90', 200, 400, 200), v('30', 400, 300, 520), h('140', 200, 560, 200)], env));
    expect(o['90']!.at).toBeLessThan(200);
    expect(o['30']!.at).toBeGreaterThan(600);
    expect(o['140']!.at).toBeLessThan(200);
  });

  it('put the arrows outside and the number beside where there is no room for it', () => {
    const o = by(layout([h('12,5', 300, 320, 300)], env))['12,5']!;
    expect(Math.abs(o.x - 310)).toBeGreaterThan(10 + o.w / 2);
    // The line runs on to the number.
    expect(o.line).toMatch(/^M/);
    expect(o.segs[0]![0].x).toBe(280);
  });

  it('never lay numbers on each other or on a hole', () => {
    const dims: Dim[] = [
      h('160', 200, 600, 400),
      h('40', 200, 300, 300),
      h('75,5', 300, 480, 300),
      h('8', 480, 496, 300),
      v('90', 200, 400, 200),
      v('45', 300, 400, 300),
      v('6', 388, 400, 200),
      { key: 'd1', kind: 'r', c: { x: 300, y: 300 }, r: 30, text: '⌀30' },
      { key: 'd2', kind: 'r', c: { x: 480, y: 300 }, r: 12, text: '⌀12' },
      { key: 'a', kind: 'a', p: { x: 600, y: 200 }, u: Math.PI, v: 1.25 * Math.PI, r: 30, text: '45°' },
      { key: 's', kind: 'd', a: { x: 300, y: 300 }, b: { x: 480, y: 300 }, text: '88' },
    ];
    const all = layout(dims, env);
    expect(all).toHaveLength(dims.length);
    all.forEach((p, i) => all.slice(i + 1).forEach((q) => expect(overlaps(box(p), box(q)), `${p.key} on ${q.key}`).toBe(false)));
    const ring = { x0: 270, y0: 270, x1: 330, y1: 330 };
    for (const d of all.filter((x) => x.key !== 's')) expect(overlaps(box(d), ring), d.key).toBe(false);
  });

  it('beside a shape in the part, unless something is in the way there', () => {
    const home = { x0: 420, y0: 260, x1: 540, y1: 300 };
    const free = by(layout([h('60', 420, 540, 300, { home, side: -1 })], env))['60']!;
    expect(free.at).toBe(324);
    const full = by(layout([h('60', 420, 540, 300, { home, side: -1 })], { ...env, shape: [...env.shape, { kind: 'ring', c: { x: 480, y: 330 }, r: 14 }] }))['60']!;
    expect(full.at).toBe(436);
  });

  it('end at a middle with a dash-dotted line, at a rim with a plain one', () => {
    const o = by(layout([h('40', 200, 300, 300, { cb: true })], env))['40']!;
    expect(o.mid).toContain('M300');
    expect(o.ext).toContain('M200');
  });
});

describe('moving a size', () => {
  it('goes to the other side and into a lane of its own', () => {
    const d = h('40', 200, 300, 300);
    const lay = dragged(d, { x: 250, y: 150 }, env, []);
    expect(lay).toEqual({ side: 1, out: 50 });
    const o = by(layout([{ ...d, lay }, h('160', 200, 600, 200)], env));
    expect(o['40']!.at).toBe(150);
    expect(Math.abs(o['160']!.at - 150)).toBeGreaterThanOrEqual(40);
  });

  it('snaps to the height of a neighbour, and can lie over the part', () => {
    const d = h('40', 200, 300, 300);
    const other = layout([h('160', 200, 600, 400)], env);
    expect(dragged(d, { x: 250, y: 441 }, env, other)).toEqual({ side: -1, out: 36 });
    const lay = dragged(d, { x: 250, y: 360 }, env, []);
    expect(lay).toEqual({ mm: -30 });
    expect(layout([{ ...d, lay }], env)[0]!.at).toBe(360);
  });

  it('keeps the number where it was put along the line', () => {
    const d = h('160', 200, 600, 400);
    const lay = dragged(d, { x: 300, y: 440 }, env, []);
    expect(lay.t).toBe(0.25);
    expect(layout([{ ...d, lay }], env)[0]!.x).toBe(300);
  });

  it('turns the arrow of a diameter', () => {
    const d: Dim = { key: 'd', kind: 'r', c: { x: 300, y: 300 }, r: 30, text: '⌀30' };
    const lay = dragged(d, { x: 300, y: 380 }, env, []);
    expect(lay.turn).toBe(-90);
    expect(layout([{ ...d, lay }], env)[0]!.y).toBeGreaterThan(330);
  });

  it('knows how much room all of it takes', () => {
    const r = extent(layout([h('160', 200, 600, 400), v('90', 200, 400, 200)], env))!;
    expect(r.y1).toBe(451);
    expect(r.x0).toBeLessThan(160);
  });
});
