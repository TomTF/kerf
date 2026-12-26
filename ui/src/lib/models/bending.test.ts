import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { contourBox } from '../cam/layout';
import { plate } from '../cam/plate.svelte';
import type { BentInfo, StudioPart } from '../cam/types';
import { cam, loadCamSync } from '../cam/wasm';
import { bendPoints } from '../job/start-holes';
import { bending, measuredK, possible, stripLength, stripTemplate, templateOf } from './bending.svelte';
import { groups, ranges, validBent } from './bent-info';
import { ModelFile } from './file.svelte';
import { isUnfold, laid, ModelParts } from './parts.svelte';

let open: (name: string) => Promise<StudioPart>;
beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
  open = async (name) => {
    const parts = new ModelParts();
    const text = new TextDecoder().decode(readFileSync(new URL(`../../../../crates/kerf-step/tests/files/${name}.step`, import.meta.url)));
    await new ModelFile(parts, async (f, name) => cam.step(await f.text(), name)).open(new File([text], `${name}.step`));
    return parts.items[0]!.part!;
  };
});
beforeEach(() => bending.setMark('notches'));

describe('K from a strip bent to 90°', () => {
  it('is what the sides are longer than the strip was', () => {
    expect(measuredK({ long: 100, a: 53, b: 52.5 }, 3, 3)).toBe(0.38);
    expect(measuredK({ long: 100, a: 53, b: null }, 3, 3)).toBeNull();
    // Bent without any stretch along the inner side: K 0.
    const saved = 2 * 6 - (Math.PI / 2) * 3;
    expect(measuredK({ long: 100, a: 50 + saved, b: 50 }, 3, 3)).toBe(0);
    expect(possible(measuredK({ long: 100, a: 53, b: 57 }, 3, 3)!)).toBe(false);
  });
  it('the strip is long enough for thick sheet, notched in its middle', () => {
    expect([stripLength(3, 3), stripLength(10, 10)]).toEqual([100, 160]);
    const t = stripTemplate(160);
    if (t.kind !== 'custom') throw new Error();
    expect(t.shape.outer.verts.filter((v) => v.x === 80).map((v) => v.y)).toEqual([2, 28]);
  });
});

describe('a bent sheet', () => {
  const width = (part: StudioPart) => {
    const x = laid(part, part.cuts.find(isUnfold)!)!.shape.outer.verts.map((v) => v.x);
    return Math.max(...x) - Math.min(...x);
  };
  it('is laid flat with the K that is known for its material', async () => {
    const part = await open('u_profile');
    expect(width(part)).toBeCloseTo(148.535, 2);
    const [t, r] = [part.bent!.thickness, part.bent!.radii[0]!];
    expect(bending.factor(t, r)).toEqual({ k: 0.33, from: 'estimated' });
    const will = bending.wouldBe(part.bent!, r.r, 0.38)!;
    bending.setFactor(t, r.r, 0.38, 'measured');
    // Two bends of 90°, each 0.05 × 3 mm further out.
    expect(width(part)).toBeCloseTo(148.535 + 2 * (Math.PI / 2) * 0.15, 2);
    expect(will.w).toBeCloseTo(width(part), 6);
    expect(laid(part, part.cuts.find(isUnfold)!)!.bent!.k).toEqual([{ r: r.r, k: 0.38, from: 'measured' }]);
    const was = plate.material;
    plate.material = 'Edelstahl';
    expect(bending.factor(t, r).from).toBe('estimated');
    plate.material = was;
  });
  it('is marked as chosen, and keeps its bends as a part', async () => {
    const part = await open('u_profile');
    const cut = () => laid(part, part.cuts.find(isUnfold)!)!;
    const corners = cut().shape.outer.verts.length;
    expect(cut().bent!.bends.every((b) => b.marked)).toBe(true);
    bending.setMark('none');
    expect(cut().shape.outer.verts.length).toBeLessThan(corners);
    const kept = templateOf(cut());
    expect(kept.kind === 'custom' && validBent(kept.bent)).toBe(true);
    expect(cut().bent!.across.legs.map((l) => Math.round(l * 100) / 100)).toEqual([40, 80, 40]);
  });
  it('turned on the sheet its dots turn along and stand in the program', async () => {
    const part = await open('u_profile');
    bending.setMark('dots');
    const cut = laid(part, part.cuts.find(isUnfold)!)!;
    expect(cut.bent!.dots.length).toBe(4);
    expect(plate.add(templateOf(cut), 'U', 1)).toBe(0);
    const p = plate.parts[plate.parts.length - 1]!;
    p.rot = 90;
    const b = contourBox(cam.placed({ shape: cut.shape, x: p.x, y: p.y, rot: 90, name: '' }).outer);
    plate.ready = true;
    const at = plate.bendPoints;
    // The bend lines lie flat now: a dot 5 mm from the left and from the right on each.
    expect(at.map(([x]) => Math.round(Math.min(x - b.minX, b.maxX - x) * 100) / 100)).toEqual([5, 5, 5, 5]);
    expect(new Set(at.map(([, y]) => y.toFixed(2))).size).toBe(2);
    const plan = plate.planned;
    if (!plan || 'error' in plan) throw new Error('no plan');
    const listed = bendPoints(plan.gcode.split('\n'));
    expect(listed.length).toBe(4);
    listed.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(at[i]![0], 1);
      expect(y).toBeCloseTo(at[i]![1], 1);
    });
    plate.parts = [];
    plate.ready = false;
  });
  it('that cannot be laid flat says why', async () => {
    for (const [file, note] of [['bent_tube', 'bentClosed'], ['bent_uneven', 'bentUneven'], ['bent_laps', 'bentOverlap'], ['bent_lips', 'bentRelief']] as const) {
      const part = await open(file);
      expect([part.cuts.some(isUnfold), part.notes]).toEqual([false, expect.arrayContaining([note])]);
    }
  });
});

describe('the bends in words', () => {
  const line = (angle: number, up: boolean, radius = 3) => ({ parts: [[[0, 0], [1, 0]]], width: 1, angle, radius, up, marked: true }) as BentInfo['bends'][number];
  it('equal ones in one row', () => {
    const g = groups({ bends: [line(90, true), line(45, false), line(90.01, true), line(90, true, 5)] });
    expect(g.map((x) => [x.numbers, x.up])).toEqual([[[1, 3], true], [[2], false], [[4], true]]);
    expect([ranges([1, 2]), ranges([1, 2, 5, 6, 7, 8]), ranges([4])]).toEqual(['1, 2', '1, 2, 5–8', '4']);
  });
  it('broken ones are not kept', () => {
    const good: BentInfo = { bends: [line(90, true)], dots: [], across: { at: [], legs: [] }, up: { at: [0, 1], legs: [1] }, mark: 'none', k: [{ r: 3, k: 0.3, from: 'typed' }] };
    expect(validBent(good)).toBe(true);
    for (const bad of [null, 1, {}, { ...good, bends: [{}] }, { ...good, dots: [[1]] }, { ...good, mark: 'x' }, { ...good, k: [{ r: 3 }] }]) expect(validBent(bad)).toBe(false);
  });
});
