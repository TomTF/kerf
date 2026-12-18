import { describe, expect, it } from 'vitest';
import { overlaps, place, ringHits, segHits, type Label, type Obstacle } from './labels';

const view = { x0: 0, y0: 0, x1: 800, y1: 600 };
const rect = (p: { x: number; y: number }, l: Label) => ({ x0: p.x - l.w / 2, y0: p.y - l.h / 2, x1: p.x + l.w / 2, y1: p.y + l.h / 2 });

describe('label placer', () => {
  it('tells what a label would cover', () => {
    const r = { x0: 10, y0: 10, x1: 50, y1: 30 };
    expect(segHits(r, { x: 0, y: 20 }, { x: 100, y: 20 })).toBe(true);
    expect(segHits(r, { x: 0, y: 0 }, { x: 100, y: 5 })).toBe(false);
    expect(segHits(r, { x: 0, y: 0 }, { x: 60, y: 40 })).toBe(true);
    expect(ringHits(r, { x: 30, y: 20 }, 100)).toBe(false);
    expect(ringHits(r, { x: 30, y: 20 }, 15)).toBe(true);
  });

  it('moves a size off the drawing and off another label, out along its direction', () => {
    // A plate edge along y = 300; two sizes that want the same spot below it.
    const edge: Obstacle = { kind: 'seg', a: { x: 100, y: 300 }, b: { x: 700, y: 300 } };
    const a: Label = { key: 'a', x: 400, y: 300, w: 60, h: 22, dir: { x: 0, y: 1 } };
    const b: Label = { key: 'b', x: 400, y: 300, w: 80, h: 22, dir: { x: 0, y: 1 } };
    const out = place([a, b], [edge], view);
    const pa = out.get('a')!;
    const pb = out.get('b')!;
    expect(pa.y).toBeGreaterThan(300 + 11);
    expect(pb.y).toBeGreaterThan(300 + 11);
    expect(overlaps(rect(pa, a), rect(pb, b))).toBe(false);
    expect(pa.moved).toBe(true);
  });

  it('slides a size along its own line, which it may sit on', () => {
    const line: Obstacle & { key: string } = { key: 'd', kind: 'seg', a: { x: 100, y: 400 }, b: { x: 500, y: 400 } };
    const tag: Label = { key: 'tag', x: 300, y: 400, w: 90, h: 26 };
    const size: Label = { key: 'size', x: 300, y: 400, w: 100, h: 22, along: { x: 1, y: 0 }, own: ['d'] };
    const out = place([tag, size], [line], view);
    expect(out.get('size')!.y).toBe(400);
    expect(overlaps(rect(out.get('tag')!, tag), rect(out.get('size')!, size))).toBe(false);
  });

  it('puts the value of a line too short for it beside the line', () => {
    // A 20 px distance between two short ticks, a frame around it: the value does not fit between the ticks.
    const edges: Obstacle[] = [
      { kind: 'seg', a: { x: 300, y: 297 }, b: { x: 300, y: 303 } },
      { kind: 'seg', a: { x: 320, y: 297 }, b: { x: 320, y: 303 } },
      { kind: 'seg', a: { x: 250, y: 200 }, b: { x: 250, y: 400 } },
      { kind: 'seg', a: { x: 370, y: 200 }, b: { x: 370, y: 400 } },
    ];
    const line: Obstacle & { key: string } = { key: 'd', kind: 'seg', a: { x: 300, y: 300 }, b: { x: 320, y: 300 } };
    const size: Label = { key: 'size', x: 310, y: 300, w: 30, h: 22, along: { x: 1, y: 0 }, span: 20, own: ['d'] };
    const p = place([size], [...edges, line], view).get('size')!;
    expect(p.x).toBe(310);
    expect(Math.abs(p.y - 300)).toBeGreaterThan(11);
  });

  it('stays inside the view', () => {
    const l: Label = { key: 'x', x: 790, y: 590, w: 60, h: 22, dir: { x: 1, y: 1 } };
    const p = place([l], [], view).get('x')!;
    expect(p.x + 30).toBeLessThanOrEqual(800);
    expect(p.y + 11).toBeLessThanOrEqual(600);
  });

  it('leaves out an optional label with no free spot, and never puts text on text', () => {
    // A narrow view: room for one label only.
    const small = { x0: 0, y0: 0, x1: 120, y1: 40 };
    const size: Label = { key: 'size', x: 60, y: 20, w: 100, h: 22 };
    const note: Label = { key: 'note', x: 60, y: 20, w: 100, h: 18, optional: true };
    const out = place([size, note], [], small);
    expect(out.has('size')).toBe(true);
    expect(out.has('note')).toBe(false);
    // Not optional: it would rather cross a line than cover the other label.
    const line: Obstacle = { kind: 'seg', a: { x: 0, y: 70 }, b: { x: 400, y: 70 } };
    const wide = { x0: 0, y0: 0, x1: 400, y1: 90 };
    const a: Label = { key: 'a', x: 200, y: 20, w: 380, h: 30 };
    const b: Label = { key: 'b', x: 200, y: 20, w: 380, h: 30, dir: { x: 0, y: 1 } };
    const both = place([a, b], [line], wide);
    expect(overlaps(rect(both.get('a')!, a), rect(both.get('b')!, b))).toBe(false);
  });
});
