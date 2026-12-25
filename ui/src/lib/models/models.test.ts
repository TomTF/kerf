import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cam, loadCamSync } from '../cam/wasm';
import { locale } from '../i18n/i18n.svelte';
import { notice } from '../notice.svelte';
import { HOLDER } from '../onshape/sample';
import { isStep, ModelFile, refuse, type Read } from './file.svelte';
import { nameOf, sourceOf, type From } from './from';
import { onceEach } from './names';
import { ModelParts, type Item } from './parts.svelte';
import { axes, corner, normalOf, samePlate, see, STRAIGHT } from './solid-picture';

let step: (name: string) => string;
beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
  step = (name) => new TextDecoder().decode(readFileSync(new URL(`../../../../crates/kerf-step/tests/files/${name}.step`, import.meta.url)));
});
beforeEach(() => {
  locale.lang = 'de';
  notice.dismiss();
});

it('names come once each', () => expect(onceEach(['A', 'a', 'A 2', 'A'])).toEqual(['A', 'a 2', 'A 2 2', 'A 3']));

const AT = { document: 'd', at: { kind: 'w' as const, id: 'w' }, tab: 'e', name: 'Halterung', title: 'Plasmatisch' };
const FROM: From = { kind: 'onshape', origin: AT };
const names = (list: Item[]) => list.map((i) => i.name);

describe('an open model', () => {
  const open = (sheet = 3) => {
    const s = new ModelParts();
    s.take(FROM, { parts: cam.studio(HOLDER.studio) }, sheet);
    return s;
  };
  it('shows every part, and ticks the flat ones for this sheet', () => {
    const s = open();
    expect(names(s.flat)).toEqual(['Grundplatte', 'Lasche', 'Winkel', 'Rippe']);
    expect(names(s.solid)).toEqual(['Konsole', 'Lagerbock', 'Rohr 60 × 60', 'Welle']);
    expect(names(s.ticked)).toEqual(['Grundplatte', 'Lasche', 'Winkel']);
    expect(s.pieces).toBe(3);
    expect(names(open(5).ticked)).toEqual(['Rippe']);
    expect(open(8).ticked).toEqual([]);
    // Of the shaft no face shows much, so its outline is proposed.
    expect(s.solid.map((i) => i.cuts.map((c) => c.key.split(':')[0]))).toEqual([['face'], ['face'], ['face'], ['view']]);
    expect(s.solid[0]!.cuts[0]).toMatchObject({ thickness: 10 });
    expect(s.shown!.name).toBe('Grundplatte');
  });
  it('several faces of one part are several pieces', () => {
    const s = open();
    const c = s.solid[0]!;
    const two = c.part!.cuts.slice(0, 2).map((x) => x.key);
    s.choose(c.id, two);
    s.count(c.id, 3);
    expect(s.pieces).toBe(9);
    // Fetched again all of it stays.
    s.take(FROM, { parts: cam.studio(HOLDER.studio) }, 3);
    expect(s.pieces).toBe(9);
    expect(s.solid[0]!.cuts.map((x) => x.key)).toEqual(two);
    expect(s.lost).toBeNull();
    s.count(c.id, 0);
    expect(s.pieces).toBe(3);
    // Another Part Studio starts anew.
    s.take({ kind: 'onshape', origin: { ...AT, tab: 'x' } }, { parts: cam.studio(HOLDER.studio) }, 5);
    expect(s.pieces).toBe(1);
  });
  it('what is not there any more is said and not ticked', () => {
    const s = open();
    const c = s.solid[0]!;
    s.choose(c.id, [c.part!.cuts[1]!.key]);
    s.count(c.id, 1);
    const after = structuredClone(HOLDER.studio) as { bodies: { bodies: { id: string; faces: { id: string }[] }[] }; mesh: { id: string; faces: { id: string }[] }[] };
    const gone = c.part!.cuts[1]!.key.slice(5);
    for (const b of [...after.bodies.bodies, ...after.mesh]) if (b.id === c.id) for (const f of b.faces) if (f.id === gone) f.id = 'NEU';
    s.take(FROM, { parts: cam.studio(after) }, 3);
    expect(s.lost).toEqual({ name: 'Konsole', what: 'cut' });
    expect(names(s.ticked)).toEqual(['Grundplatte', 'Lasche', 'Winkel']);
    expect(s.solid[0]!.cuts[0]!.key).toBe(c.part!.proposed);
    after.bodies.bodies.shift();
    s.take(FROM, { parts: cam.studio(after) }, 3);
    expect(s.lost).toEqual({ name: 'Grundplatte', what: 'part' });
  });
  it('sketches stand beside the parts, an open one cannot be ticked', () => {
    const s = open();
    s.take(FROM, { sketches: cam.sketches(HOLDER.sketches) }, 3);
    expect(names(s.drawn)).toEqual(['Dichtung', 'Langloch-Lasche', 'Schablone']);
    expect(s.drawn.map((i) => i.cuts.length)).toEqual([1, 1, 0]);
    expect(s.drawn[2]!.sketch!.dxf).toContain('LWPOLYLINE');
    expect(s.pieces).toBe(3);
    s.count(s.drawn[0]!.id, 2);
    expect(s.pieces).toBe(5);
  });
});

describe('the picture of a part', () => {
  const part = (name: string) => cam.studio(HOLDER.studio).find((p) => p.name === name)!;
  it('shows the face looked at, and where an outline lies', () => {
    const p = part('Lagerbock');
    const mesh = p.mesh!;
    const face = p.cuts.find((c) => c.side === 'bottom')!.key.slice(5);
    const n = normalOf(mesh, face)!;
    expect(n[2]).toBeCloseTo(-1);
    const eye = corner(n);
    expect(axes(eye).n[2]).toBeLessThan(0);
    const s = see(mesh, eye, 120, 90, 4);
    expect(s.face[45 * 120 + 40]).toBe(mesh.faces.indexOf(face));
    expect(s.face[0]).toBe(-1);
    // From above the plate is as large as the outline, corner on corner.
    const top = p.cuts.find((c) => c.key === 'view:top')!;
    const w = Math.max(...top.shape.outer.verts.map((v) => v.x));
    const t = see(mesh, STRAIGHT['view:top']!, 158, 98, 4);
    expect(t.scale).toBeCloseTo(1);
    expect([t.left, t.bottom]).toEqual([expect.closeTo(4), expect.closeTo(94)]);
    expect(w).toBeCloseTo(150);
  });
  it('knows the two sides of one plate', () => {
    const face = (p: ReturnType<typeof part>, side: string) => p.cuts.find((c) => c.side === side)!;
    const same = (p: ReturnType<typeof part>, a: string, b: string) => samePlate(p.mesh!, face(p, a).key.slice(5), face(p, b).key.slice(5), face(p, a).thickness);
    const c = part('Konsole');
    expect([same(c, 'top', 'bottom'), same(c, 'back', 'front'), same(c, 'top', 'back'), same(c, 'top', 'top')]).toEqual([true, true, false, false]);
    // Opposite walls of a tube are two plates.
    expect(same(part('Rohr 60 × 60'), 'top', 'bottom')).toBe(false);
  });
  it('turns every face of the sample outwards', () => {
    for (const { name, mesh, cuts } of cam.studio(HOLDER.studio)) {
      for (const c of cuts.filter((c) => c.side && c.key.startsWith('face:'))) {
        const n = normalOf(mesh!, c.key.slice(5))!;
        const to = { top: n[2], bottom: -n[2], right: n[0], left: -n[0], back: n[1], front: -n[1], slanted: 1 }[c.side!];
        expect(to, `${name} ${c.side}`).toBeCloseTo(1);
      }
    }
  });
});

describe('a model from a file', () => {
  /** What the worker does, here. */
  const here: Read = async (file, name) => cam.step(await file.text(), name);
  const file = (name: string, text: string) => new File([text], name);

  it('is known by its name or its first line; other formats are told what to do', async () => {
    expect(await isStep(file('Halter.STP', ''))).toBe(true);
    expect(await isStep(file('halter.txt', ' ISO-10303-21;\nHEADER;'))).toBe(true);
    expect(await isStep(file('halter.dxf', '0\nSECTION'))).toBe(false);
    expect(() => refuse('halter.sldprt')).toThrow('„halter.sldprt“ kann Kerf nicht lesen. Speichere das Modell im CAD-Programm als STEP.');
    expect(() => refuse('halter.dwg')).toThrow('als DXF');
    expect(() => refuse('halter.STL')).toThrow('nur Dreiecke');
    expect(() => refuse('halter.dxf')).not.toThrow();
  });
  it('shows its parts like one from Onshape', async () => {
    const parts = new ModelParts();
    const f = new ModelFile(parts, here);
    expect(await f.open(file('Gestell.step', step('several')))).toBe(true);
    expect(f.reading).toBeNull();
    expect(parts.open).toBe(true);
    expect(nameOf(parts.from!)).toBe('Gestell');
    expect([parts.flat.length, parts.solid.length, parts.sketches]).toEqual([3, 1, null]);
    const [flat, solid] = [parts.flat[0]!, parts.solid[0]!];
    expect(sourceOf(parts.from!, flat.id, flat.cuts[0]!)).toEqual({ kind: 'dxf', file: 'Gestell.step', thickness: 4 });
    const view = solid.part!.cuts.find((c) => c.key === 'view:top')!;
    expect(sourceOf(parts.from!, solid.id, view)).toEqual({ kind: 'dxf', file: 'Gestell.step' });
  });
  it('parts without a name go by that of the file', async () => {
    const parts = new ModelParts();
    const text = step('several').replace(/PRODUCT\('[^']*','[^']*'/g, "PRODUCT('',''");
    await new ModelFile(parts, here).open(file('Gestell.step', text));
    expect(names(parts.items)).toEqual(['Gestell', 'Gestell 2', 'Gestell 3', 'Gestell 4']);
  });
  it('read again it starts anew, and what was ticked can come back', async () => {
    const parts = new ModelParts();
    const f = new ModelFile(parts, here);
    const open = () => f.open(file('Gestell.step', step('several')));
    await open();
    const n = parts.pieces;
    parts.count(parts.flat[0]!.id, 7);
    const ticked = parts.pieces;
    await open();
    expect(parts.pieces).toBe(n);
    expect(notice.current!.text).toContain('„Gestell“');
    notice.act();
    expect(parts.pieces).toBe(ticked);
    parts.leave();
    expect([parts.open, parts.from]).toEqual([false, null]);
  });
  it('what cannot be read or is called off leaves the open one', async () => {
    const parts = new ModelParts();
    const f = new ModelFile(parts, here);
    await f.open(file('gut.step', step('u_profile')));
    await expect(f.open(file('schlecht.step', 'nichts'))).rejects.toThrow('Das ist keine STEP-Datei');
    await expect(f.open(file('leer.step', "ISO-10303-21;HEADER;ENDSEC;DATA;#1=PLANE('',$);ENDSEC;END-ISO-10303-21;"))).rejects.toThrow('kein 3D-Teil');
    expect(nameOf(parts.from!)).toBe('gut');
    let go = () => {};
    const slow = new ModelFile(parts, async () => new Promise((done) => (go = () => done([]))));
    const late = slow.open(file('spaet.step', ''));
    expect(slow.reading).toBe('spaet');
    slow.stop();
    go();
    expect(await late).toBe(false);
    expect([slow.reading, nameOf(parts.from!)]).toEqual([null, 'gut']);
  });
});
