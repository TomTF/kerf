import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addCon, addEnt, addPoint, emptySketch, type Sketch } from '../sketch/model';
import type { Shape } from './types';

/** localStorage for the store, kept across module reloads like the real one. */
const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

async function load() {
  vi.resetModules();
  const lib = await import('./library.svelte');
  const draw = await import('./draw.svelte');
  const { sketch } = await import('../sketch/sketch.svelte');
  return { ...lib, ...draw, sketch };
}

const shape: Shape = { outer: { verts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 0 }, { x: 10, y: 10, b: 0 }] }, holes: [] };

function plateSketch(): Sketch {
  const s = emptySketch();
  const p = [addPoint(s, 0, 0), addPoint(s, 80, 0), addPoint(s, 80, 40), addPoint(s, 0, 40)];
  const l = p.map((a, i) => addEnt(s, { kind: 'line', a, b: p[(i + 1) % 4]! }));
  addCon(s, { kind: 'horizontal', e: l[0]! });
  addCon(s, { kind: 'length', e: l[0]!, value: 80 });
  return s;
}

const text = { text: 'KERF', height: 40, spacing: 2, mode: 'plate' as const, margin: 12, radius: 4, bridge: 3, font: 'arial.ttf', fontName: 'Arial' };

describe('library round trip', () => {
  beforeEach(() => stored.clear());

  it('opens a saved sketch again with its points and sizes', async () => {
    const m = await load();
    const s = plateSketch();
    m.library.save('Halter', { kind: 'custom', shape }, { kind: 'sketch', sketch: s });
    // Read back from storage, as after a restart.
    const r = await load();
    const item = r.library.items.find((i) => i.name === 'Halter')!;
    expect(r.editable(item)).toBe(true);
    expect(r.editItem(item)).toBe(true);
    expect(r.draw.mode).toBe('sketch');
    expect(r.sketchOut.name).toBe('Halter');
    expect(r.origin.sketch).toEqual({ id: item.id, name: 'Halter' });
    expect(r.sketch.s.cons).toEqual(s.cons);
    expect(r.sketch.s.ents).toEqual(s.ents);
    expect(r.sketch.s.pts.map((p) => [p.id, Math.round(p.x), Math.round(p.y)])).toEqual(s.pts.map((p) => [p.id, p.x, p.y]));
    // Undo brings back what was drawn before.
    expect(r.sketch.canUndo).toBe(true);
  });

  it('opens a saved text with its sizes and asks for its font by name', async () => {
    const m = await load();
    m.library.save('Schild', { kind: 'custom', shape }, { kind: 'text', text });
    const r = await load();
    const item = r.library.items[0]!;
    expect(r.editItem(item)).toBe(true);
    expect(r.draw.mode).toBe('text');
    const { font, fontName, ...options } = text;
    expect(r.lettering).toMatchObject({ ...options, name: 'Schild', count: 1, font: null });
    expect(r.fontWanted).toEqual({ font, name: fontName });
    expect(r.origin.text?.id).toBe(item.id);
  });

  it('keeps DXF parts and old entries without their input as they are', async () => {
    stored.set('kerf.library', JSON.stringify([{ name: 'Alt', template: { kind: 'custom', shape }, saved: '2026-01-01' }]));
    const m = await load();
    m.library.save('Flansch', { kind: 'custom', shape }, { kind: 'dxf', file: 'flansch' });
    const r = await load();
    const [alt, dxf] = [r.library.items.find((i) => i.name === 'Alt')!, r.library.items.find((i) => i.name === 'Flansch')!];
    expect(alt.source).toBeUndefined();
    expect(dxf.source).toEqual({ kind: 'dxf', file: 'flansch' });
    expect(r.editable(alt) || r.editable(dxf)).toBe(false);
    expect(r.editItem(alt)).toBe(false);
    expect(JSON.parse(stored.get('kerf.library')!)[0]).not.toHaveProperty('source');
  });

  it('drops a damaged source but keeps the part', async () => {
    stored.set('kerf.library', JSON.stringify([{ name: 'X', template: { kind: 'custom', shape }, saved: '', source: { kind: 'sketch', sketch: { pts: 3 } } }]));
    const r = await load();
    expect(r.library.items).toHaveLength(1);
    expect(r.library.items[0]!.source).toBeUndefined();
  });

  it('overwrites the entry it came from, or saves a new one under a free name', async () => {
    const m = await load();
    m.library.save('Halter', { kind: 'custom', shape }, { kind: 'sketch', sketch: plateSketch() });
    const id = m.library.items[0]!.id;
    const added = m.library.add('Halter', { kind: 'custom', shape }, { kind: 'sketch', sketch: emptySketch() });
    expect(added.name).toBe('Halter 2');
    expect(m.library.add('Halter', { kind: 'rect', w: 1, h: 1, r: 0 }).name).toBe('Halter 3');
    // Overwriting under a new name that another entry has: that one goes.
    m.library.replace(id, 'Halter 3', { kind: 'rect', w: 5, h: 5, r: 0 });
    expect(m.library.items.map((i) => i.name)).toEqual(['Halter 2', 'Halter 3']);
    expect(m.library.get(id)).toMatchObject({ name: 'Halter 3', template: { kind: 'rect', w: 5 } });
    expect(m.library.get(id)!.source).toBeUndefined();
  });
});

describe('findFont', () => {
  const have = [
    { file: 'arial.ttf', name: 'Arial' },
    { file: 'MyFont.otf', name: 'My Font' },
  ];

  it('finds the same file, else the same name, else an opened file among the installed ones', async () => {
    const { findFont } = await import('./fonts');
    expect(findFont({ font: 'arial.ttf', name: 'Arial' }, have)?.file).toBe('arial.ttf');
    expect(findFont({ font: 'arial_neu.ttf', name: 'arial' }, have)?.file).toBe('arial.ttf');
    expect(findFont({ font: 'datei:myfont.otf', name: 'Andere' }, have)?.file).toBe('MyFont.otf');
    expect(findFont({ font: 'datei:fehlt.ttf', name: 'Fehlt' }, have)).toBeNull();
    expect(findFont({ font: null, name: '' }, have)).toBeNull();
  });
});
