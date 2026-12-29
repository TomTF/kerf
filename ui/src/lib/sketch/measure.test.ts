import { describe, expect, it } from 'vitest';
import { addCon, addEnt, addPoint, emptySketch, entity, point, removeEnt, repair, type Sketch } from './model';
import { against, choiceOf, cornerName, existing, firstChoice, follows, keptValue, measured, mover, ownGauge, pairGauge, pairOf, putGauge, settle, shown, type Choice, type Gauge } from './measure';
import { freedom } from './solve';

/** A plate 160 × 110, its width and height set, with two holes ⌀ 20 (their diameters set). */
function plate() {
  const s = emptySketch();
  const p = [addPoint(s, 0, 0), addPoint(s, 160, 0), addPoint(s, 160, 110), addPoint(s, 0, 110)] as [number, number, number, number];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! })) as [number, number, number, number];
  l.forEach((e, i) => addCon(s, { kind: i % 2 ? 'vertical' : 'horizontal', e }));
  const w = addCon(s, { kind: 'length', e: l[0], value: 160 });
  const h = addCon(s, { kind: 'length', e: l[1], value: 110 });
  const hole = (x: number, y: number) => {
    const e = addEnt(s, { kind: 'circle', c: addPoint(s, x, y), r: 10 });
    addCon(s, { kind: 'radius', e, value: 10 });
    return e;
  };
  return { s, p, l, w, h, a: hole(40, 30), b: hole(100, 60) };
}
const at = (s: Sketch, e: number) => {
  const x = entity(s, e)!;
  if (x.kind !== 'circle') throw new Error('no circle');
  return point(s, x.c);
};
const set = (s: Sketch, g: Gauge, typed: number, id?: number) => {
  const own = putGauge(s, g, keptValue(s, g, typed), id);
  expect(settle(s, g)).toBe(true);
  return own;
};
const x: Choice = { dir: 'x', rim: false, outer: false };
const y: Choice = { ...x, dir: 'y' };
const d: Choice = { ...x, dir: 'd' };

describe('what is measured', () => {
  it('gives a line its length and a hole its diameter, a corner nothing', () => {
    const { s, l, a, p } = plate();
    expect(shown(s, ownGauge(s, l[0])!)).toBe(160);
    expect(shown(s, ownGauge(s, a)!)).toBe(20);
    expect(ownGauge(s, p[0])).toBeNull();
  });

  it('measures two holes level, upright and straight, to the middle and to the rim', () => {
    const { s, a, b } = plate();
    const q = pairOf(s, a, b)!;
    expect(q).toMatchObject({ kind: 'spots', rims: 2 });
    expect(firstChoice(s, q).dir).toBe('x');
    expect(pairGauge(s, q, x).value).toBe(60);
    expect(pairGauge(s, q, y).value).toBe(30);
    expect(pairGauge(s, q, d)).toMatchObject({ kind: 'distance', value: Math.hypot(60, 30) });
    expect(pairGauge(s, q, { ...x, rim: true }).value).toBe(40);
    expect(pairGauge(s, q, { ...d, rim: true }).value).toBeCloseTo(Math.hypot(60, 30) - 20);
  });

  it('measures corners to holes, lines and each other; not to a line they end', () => {
    const { s, p, l, a } = plate();
    expect(pairGauge(s, pairOf(s, p[0], a)!, x).value).toBe(40);
    expect(pairOf(s, p[0], a)!.rims).toBe(1);
    expect(pairGauge(s, pairOf(s, p[0], l[2])!, d)).toMatchObject({ kind: 'span', value: 110 });
    expect(pairOf(s, p[0], l[0])).toBeNull();
    expect(pairGauge(s, pairOf(s, a, l[3])!, { ...d, rim: true }).value).toBe(30);
  });

  it('starts with the acute angle of two lines, typed as shown', () => {
    const s = emptySketch();
    const [o, q, r] = [addPoint(s, 0, 0), addPoint(s, 100, 0), addPoint(s, -50, 50)];
    const [e, f] = [addEnt(s, { kind: 'line', a: o, b: q }), addEnt(s, { kind: 'line', a: o, b: r })];
    const g = pairGauge(s, pairOf(s, e, f)!, firstChoice(s, pairOf(s, e, f)!));
    expect(shown(s, g)).toBeCloseTo(45);
    expect(keptValue(s, g, 60)).toBe(120);
    set(s, g, 60);
    expect(shown(s, measured(s, g))).toBeCloseTo(60);
  });

  it('has no rim to choose where one hole lies in the other', () => {
    const { s, a } = plate();
    const e = addEnt(s, { kind: 'circle', c: addPoint(s, 41, 30), r: 3 });
    expect(pairOf(s, a, e)!.rims).toBe(0);
  });

  it('names the corners of the part', () => {
    const { s, p } = plate();
    expect(p.map((q) => cornerName(s, q))).toEqual(['leftBottom', 'rightBottom', 'rightTop', 'leftTop']);
  });
});

describe('setting it', () => {
  it('holds level and upright distances for themselves', () => {
    const { s, a, b } = plate();
    const q = pairOf(s, a, b)!;
    set(s, pairGauge(s, q, x), 70);
    set(s, pairGauge(s, q, y), 0);
    expect(at(s, b).x - at(s, a).x).toBeCloseTo(70);
    expect(at(s, b).y).toBeCloseTo(at(s, a).y);
    expect(freedom(s).open).toBe(2);
  });

  it('moves the hole and leaves the edge, whichever was tapped first', () => {
    for (const turn of [false, true]) {
      const { s, a, p, l } = plate();
      const q = turn ? pairOf(s, a, l[3])! : pairOf(s, l[3], a)!;
      const g = pairGauge(s, q, d);
      expect(mover(s, g)).toBe(turn ? 'e' : 'f');
      set(s, g, 25);
      expect(at(s, a)).toMatchObject({ x: expect.closeTo(25), y: expect.closeTo(30) });
      expect(p.map((k) => point(s, k).x)).toEqual([0, 160, 160, 0]);
    }
  });

  it('moves the hole tapped last, unless only the other one is free', () => {
    const { s, a, b, l } = plate();
    const q = pairOf(s, a, b)!;
    expect(mover(s, pairGauge(s, q, x))).toBe('f');
    set(s, pairGauge(s, pairOf(s, l[3], b)!, d), 100);
    expect(mover(s, pairGauge(s, q, x))).toBe('e');
    set(s, pairGauge(s, q, x), 50);
    expect([at(s, a).x, at(s, b).x]).toEqual([expect.closeTo(50), expect.closeTo(100)]);
  });

  it('keeps a size to the rim when the hole gets larger', () => {
    const { s, a, l } = plate();
    set(s, pairGauge(s, pairOf(s, l[3], a)!, { ...d, rim: true }), 30);
    set(s, ownGauge(s, a)!, 40);
    expect(at(s, a).x).toBeCloseTo(50);
    expect(point(s, entity(s, l[3])!.id === l[3] ? (entity(s, l[3]) as { a: number }).a : 0).x).toBeCloseTo(0);
  });

  it('changes a size in its place, also into another variant', () => {
    const { s, a, b, w } = plate();
    const id = set(s, pairGauge(s, pairOf(s, a, b)!, x), 60);
    s.cons.find((c) => c.id === id)!.lay = { out: 40 };
    expect(set(s, pairGauge(s, pairOf(s, a, b)!, { ...x, rim: true }), 45, id)).toBe(id);
    expect(s.cons.find((c) => c.id === id)).toMatchObject({ kind: 'span', rim: true, value: 45, lay: { out: 40 } });
    expect(set(s, ownGauge(s, entity(s, a)!.id)!, 24)).toBe(existing(s, ownGauge(s, a)!)!.id);
    expect(existing(s, { kind: 'length', e: s.ents[0]!.id, value: 0 })!.id).toBe(w);
    expect(choiceOf(s.cons.find((c) => c.id === id) as Gauge)).toMatchObject({ dir: 'x', rim: true });
  });

  it('goes with its corner, and survives being stored', () => {
    const { s, a, p, l } = plate();
    set(s, pairGauge(s, pairOf(s, p[2], a)!, x), 100);
    s.follow = [{ ...pairGauge(s, pairOf(s, p[2], a)!, d), id: s.next++ }];
    const back = repair(JSON.parse(JSON.stringify(s)) as Sketch);
    expect(back).toEqual(s);
    removeEnt(back, l[1]);
    expect(back.cons.some((c) => c.kind === 'span')).toBe(true);
    removeEnt(back, l[2]);
    expect(back.cons.some((c) => c.kind === 'span')).toBe(false);
    expect(back.follow).toBeUndefined();
  });
});

describe('too many sizes', () => {
  it('says which sizes one follows from', () => {
    const { s, l, w, a, b } = plate();
    expect(follows(s, ownGauge(s, l[2])!)).toEqual([w]);
    expect(follows(s, pairGauge(s, pairOf(s, a, b)!, x))).toBeNull();
    const one = set(s, pairGauge(s, pairOf(s, l[3], a)!, d), 40);
    const two = set(s, pairGauge(s, pairOf(s, a, b)!, x), 60);
    // From the right edge: the width less the two.
    expect(follows(s, pairGauge(s, pairOf(s, l[1], b)!, d))!.sort()).toEqual([w, one, two].sort());
    expect(follows(s, pairGauge(s, pairOf(s, l[0], b)!, d))).toBeNull();
  });

  it('names what stands against a value', () => {
    const { s, l, w, h, a } = plate();
    const one = set(s, pairGauge(s, pairOf(s, l[3], a)!, d), 40);
    const g = pairGauge(s, pairOf(s, l[1], a)!, d);
    expect(against(s, g, 100).sort()).toEqual([w, one].sort());
    // Not redundant, only out of reach: straight from corner to corner of the plate shorter than its width.
    const t = emptySketch();
    const p = [addPoint(t, 0, 0), addPoint(t, 100, 0), addPoint(t, 50, 60)] as const;
    const [bottom, right, left] = [addEnt(t, { kind: 'line', a: p[0], b: p[1] }), addEnt(t, { kind: 'line', a: p[1], b: p[2] }), addEnt(t, { kind: 'line', a: p[2], b: p[0] })];
    const ids = [addCon(t, { kind: 'length', e: bottom, value: 100 }), addCon(t, { kind: 'length', e: right, value: 70 })];
    expect(against(t, ownGauge(t, left)!, 10).sort()).toEqual(ids.sort());
    expect(h).toBeGreaterThan(0);
  });

  it('names a condition when no size does it', () => {
    const { s, l } = plate();
    s.cons = s.cons.filter((c) => c.kind !== 'length');
    const g = pairGauge(s, pairOf(s, l[0], l[1])!, { ...d, outer: false });
    const ids = against(s, g, 60);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => ['horizontal', 'vertical'].includes(s.cons.find((c) => c.id === id)!.kind))).toBe(true);
  });
});

describe('a value that would fold the outline', () => {
  it('does not go, and names what stands against it', () => {
    const s = emptySketch();
    const p = [addPoint(s, 0, 0), addPoint(s, 160, 0), addPoint(s, 160, 70), addPoint(s, 140, 90), addPoint(s, 0, 90)];
    const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 5]! }));
    for (const i of [0, 3]) addCon(s, { kind: 'horizontal', e: l[i]! });
    for (const i of [1, 4]) addCon(s, { kind: 'vertical', e: l[i]! });
    addCon(s, { kind: 'length', e: l[0]!, value: 160 });
    const left = addCon(s, { kind: 'length', e: l[4]!, value: 90 });
    const right = addCon(s, { kind: 'length', e: l[1]!, value: 70 });
    const slant = addCon(s, { kind: 'angle', e: l[2]!, value: 45, side: -1 });
    const g = { kind: 'length', e: l[1]!, value: 70 } as const;
    expect(against(s, g, 95, right).sort()).toEqual([left, slant].sort());
    putGauge(s, g, 80, right);
    expect(settle(s, g)).toBe(true);
  });
});

describe('a length that changes', () => {
  it('leaves the left end and the lower end where they are', () => {
    const { s, l } = plate();
    const at = () => s.pts.slice(0, 4).map((p) => [Math.round(p.x * 1000) / 1000 + 0, Math.round(p.y * 1000) / 1000 + 0]);
    putGauge(s, { kind: 'length', e: l[0], value: 200 }, 200);
    expect(settle(s, { kind: 'length', e: l[0], value: 200 })).toBe(true);
    expect(at()).toEqual([[0, 0], [200, 0], [200, 110], [0, 110]]);
  });
});
