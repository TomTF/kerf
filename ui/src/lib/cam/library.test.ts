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

  it('bends that cannot be drawn are dropped, the part stays', async () => {
    stored.set('kerf.library', JSON.stringify([{ name: 'U', template: { kind: 'custom', shape, bent: { bends: 'x' } } }]));
    const m = await load();
    expect(m.library.items.map((i) => i.template)).toEqual([{ kind: 'custom', shape }]);
  });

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

  it('keeps the patterns of a sketch, with what was left out, across saving and opening', async () => {
    const m = await load();
    const s = plateSketch();
    const c = addEnt(s, { kind: 'circle', c: addPoint(s, 10, 20), r: 4 });
    s.pats.push({ id: s.next++, of: [c], skip: [2], kind: 'row', dir: 'x', sign: 1, n: 5, spread: 'edges', step: 15, edge: 10 });
    m.library.save('Leiste', { kind: 'custom', shape }, { kind: 'sketch', sketch: s });
    const r = await load();
    const item = r.library.items.find((i) => i.name === 'Leiste')!;
    expect(r.editItem(item)).toBe(true);
    expect(r.sketch.s.pats).toEqual(s.pats);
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

  it('starts empty from a stored null, list or number', async () => {
    for (const raw of ['null', '5', '{"a":1}', '[null, 3]']) {
      stored.set('kerf.library', raw);
      stored.set('kerf.sketch', raw);
      const r = await load();
      expect(r.library.items).toEqual([]);
      expect(r.sketch.s.ents).toEqual([]);
    }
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

  it('keeps where the file of a part lies, and drops only that when it is damaged', async () => {
    const at = { place: 'nas', label: 'NAS', ftp: 'nas', path: '/a/lasche.dxf', modified: 5, size: 9 };
    const part = (name: string, at: unknown) => ({ name, template: { kind: 'custom', shape }, saved: '', source: { kind: 'dxf', file: name, at } });
    stored.set('kerf.library', JSON.stringify([part('Gut', at), part('Kaputt', { path: 3 })]));
    const [good, bad] = (await load()).library.items;
    expect(good!.source).toEqual({ kind: 'dxf', file: 'Gut', at });
    expect(bad!.source).toMatchObject({ kind: 'dxf', file: 'Kaputt' });
    expect((bad!.source as { at?: unknown }).at).toBeUndefined();
  });

  it('drops a damaged source but keeps the part', async () => {
    const bad = [
      { kind: 'sketch', sketch: { pts: 3 } },
      { kind: 'sketch', sketch: { ...plateSketch(), pts: [{ id: 1, x: 'a', y: 0 }] } },
      { kind: 'sketch', sketch: { ...plateSketch(), ents: [{ id: 9, kind: 'spline' }] } },
      { kind: 'text', text: { ...text, height: 'hoch' } },
    ];
    stored.set('kerf.library', JSON.stringify(bad.map((source, i) => ({ name: `X${i}`, template: { kind: 'custom', shape }, saved: '', source }))));
    const r = await load();
    expect(r.library.items).toHaveLength(4);
    expect(r.library.items.map((i) => i.source)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('numbers new names and never removes another entry when overwriting', async () => {
    const m = await load();
    expect(m.library.save('Halter', { kind: 'custom', shape }, { kind: 'sketch', sketch: plateSketch() })).toBe('saved');
    const id = m.library.items[0]!.id;
    expect(m.library.add('Halter', { kind: 'custom', shape })!.name).toBe('Halter 2');
    expect(m.library.add('Halter 2', { kind: 'rect', w: 1, h: 1, r: 0 })!.name).toBe('Halter 3');
    expect(m.library.freeName('Neu')).toBe('Neu');
    // Renaming onto another entry's name is refused.
    expect(m.library.replace(id, 'halter 3', { kind: 'rect', w: 5, h: 5, r: 0 })).toBe('taken');
    expect(m.library.items.map((i) => i.name)).toEqual(['Halter', 'Halter 2', 'Halter 3']);
    expect(m.library.replace(id, 'Halter neu', { kind: 'rect', w: 5, h: 5, r: 0 })).toBe('replaced');
    expect(m.library.get(id)).toMatchObject({ name: 'Halter neu', template: { kind: 'rect', w: 5 } });
    expect(m.library.get(id)!.source).toBeUndefined();
  });

  it('asks before overwriting: the entry it came from, or another one with the name', async () => {
    const { library } = await load();
    const { question, keepParts } = await import('./keep');
    library.save('Halter', { kind: 'custom', shape });
    library.save('Winkel', { kind: 'custom', shape });
    const halter = library.taken('Halter')!;
    const piece = (name: string) => ({ name, template: { kind: 'custom' as const, shape } });
    expect(question([piece('Neu')], null)).toBeNull();
    expect(question([piece('Halter')], halter.id)).toMatchObject({ kind: 'from', item: { id: halter.id } });
    expect(question([piece('winkel')], halter.id)).toMatchObject({ kind: 'taken', item: { name: 'Winkel' } });
    expect(question([piece('Teil 1'), piece('Winkel')], null)).toMatchObject({ kind: 'taken' });
    // Keeping a new one leaves both.
    const q = question([piece('Halter')], halter.id);
    expect(keepParts([piece('Halter')], q, 'new')).toMatchObject({ ok: true, item: { name: 'Halter 2' } });
    expect(keepParts([piece('Halter 1')], q, 'replace')).toMatchObject({ ok: true, item: { id: halter.id, name: 'Halter 1' } });
    expect(library.items.map((i) => i.name)).toEqual(['Halter 1', 'Halter 2', 'Winkel']);
  });

  it('says what was saved in the language shown', async () => {
    const { library } = await load();
    const { keepParts } = await import('./keep');
    const { locale } = await import('../i18n/i18n.svelte'); // the copy keep.ts reads (fresh modules)
    const piece = (name: string) => ({ name, template: { kind: 'custom' as const, shape } });
    expect(keepParts([piece('Halter')], null, 'replace').text).toBe('„Halter“ in der Bibliothek gespeichert.');
    try {
      locale.lang = 'en';
      expect(keepParts([piece('Halter')], null, 'replace').text).toBe('"Halter" overwritten in the library.');
      expect(keepParts([piece('Halter')], null, 'new').text).toBe('"Halter 2" saved as a new part.');
      expect(keepParts([piece('A'), piece('B')], null, 'replace').text).toBe('2 parts saved in the library.');
    } finally {
      locale.lang = 'de';
    }
    expect(library.items.map((i) => i.name)).toEqual(['A', 'B', 'Halter', 'Halter 2']);
  });

  it('says so when storage is full, and changes nothing', async () => {
    const { library } = await load();
    const { keepParts } = await import('./keep');
    library.save('Halter', { kind: 'custom', shape });
    const before = JSON.stringify(library.items);
    const set = localStorage.setItem;
    localStorage.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    try {
      expect(library.save('Neu', { kind: 'custom', shape })).toBe('failed');
      expect(keepParts([{ name: 'Halter', template: { kind: 'rect', w: 1, h: 1, r: 0 } }], null, 'replace')).toEqual({ ok: false, text: 'Nicht gespeichert: Speicher voll.' });
      expect(JSON.stringify(library.items)).toBe(before);
    } finally {
      localStorage.setItem = set;
    }
  });

  it('saving several as new is all or nothing when storage runs full', async () => {
    const { library } = await load();
    const { keepParts } = await import('./keep');
    const piece = (name: string) => ({ name, template: { kind: 'custom' as const, shape } });
    library.save('Halter', { kind: 'custom', shape });
    // Room for one more entry, not two.
    library.save('Platz 1', { kind: 'custom', shape });
    const limit = stored.get('kerf.library')!.length;
    library.remove(library.taken('Platz 1')!.id);
    const set = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => {
      if (v.length > limit) throw new Error('QuotaExceededError');
      stored.set(k, v);
    };
    try {
      // One fits: the first one went in before the second failed.
      expect(library.add('Teil 0', { kind: 'custom', shape })).not.toBeNull();
      library.remove(library.taken('Teil 0')!.id);
      expect(keepParts([piece('Teil 1'), piece('Teil 2')], null, 'new')).toEqual({ ok: false, text: 'Nicht gespeichert: Speicher voll.' });
      expect(library.items.map((i) => i.name)).toEqual(['Halter']);
      expect(stored.get('kerf.library')).not.toContain('Teil 1');
      // Saved by name, a part that got in is said, and a second try overwrites it.
      expect(keepParts([piece('Teil 1'), piece('Teil 2')], null, 'replace')).toEqual({ ok: false, text: 'Speicher voll: nur 1 von 2 Teilen gespeichert.' });
      expect(library.items.map((i) => i.name)).toEqual(['Halter', 'Teil 1']);
    } finally {
      localStorage.setItem = set;
    }
  });

  it('undo after opening a sketch goes back to the sketch, name and entry before', async () => {
    const m = await load();
    m.library.save('Halter', { kind: 'custom', shape }, { kind: 'sketch', sketch: plateSketch() });
    m.sketch.change((s) => void addEnt(s, { kind: 'circle', c: addPoint(s, 0, 0), r: 5 }), true);
    m.sketchOut.name = 'Mein Entwurf';
    expect(m.replacesWork(m.library.items[0]!)).toBe('Aktuelle Skizze ersetzen?');
    m.editItem(m.library.items[0]!);
    expect(m.sketch.s.ents).toHaveLength(4);
    m.sketch.undo();
    expect(m.sketch.s.ents).toHaveLength(1);
    expect(m.origin.sketch).toBeNull();
    expect(m.sketchOut.name).toBe('Mein Entwurf');
    m.sketch.redo();
    expect(m.origin.sketch?.name).toBe('Halter');
    expect(m.sketchOut.name).toBe('Halter');
    // Undone, then drawn on: the opened sketch is gone for good.
    m.sketch.undo();
    m.sketch.change((s) => void addEnt(s, { kind: 'circle', c: addPoint(s, 50, 0), r: 5 }), true);
    m.sketch.undo();
    expect(m.origin.sketch).toBeNull();
  });

  it('opens the sketch that is open already without asking, unless it was changed', async () => {
    const m = await load();
    m.library.save('Halter', { kind: 'custom', shape }, { kind: 'sketch', sketch: plateSketch() });
    m.library.save('Andere', { kind: 'custom', shape }, { kind: 'sketch', sketch: plateSketch() });
    const [halter, andere] = [m.library.items.find((i) => i.name === 'Halter')!, m.library.items.find((i) => i.name === 'Andere')!];
    m.editItem(halter);
    expect(m.replacesWork(halter)).toBeNull();
    // Another entry replaces it, even with the same drawing.
    expect(m.replacesWork(andere)).toBe('Aktuelle Skizze ersetzen?');
    m.sketch.change((s) => void addEnt(s, { kind: 'circle', c: addPoint(s, 20, 20), r: 5 }), true);
    expect(m.replacesWork(halter)).toBe('Aktuelle Skizze ersetzen?');
    // Undone: as loaded again.
    m.sketch.undo();
    expect(m.replacesWork(halter)).toBeNull();
    // Opened again without asking: still the same entry, still unchanged.
    m.editItem(halter);
    expect(m.replacesWork(halter)).toBeNull();
  });

  it('asks before replacing a text that was changed', async () => {
    const m = await load();
    m.library.save('Schild', { kind: 'custom', shape }, { kind: 'text', text });
    const item = m.library.items[0]!;
    expect(m.replacesWork(item)).toBeNull();
    m.lettering.text = 'HALLO';
    expect(m.replacesWork(item)).toBe('Aktuellen Text ersetzen?');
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
