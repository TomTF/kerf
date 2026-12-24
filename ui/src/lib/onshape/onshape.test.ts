import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawing, openDrawing, partNames, rereadDrawing, tickBySheet } from '../cam/file.svelte';
import { dxf, PLATE } from '../cam/drawings';
import { loadCamSync } from '../cam/wasm';
import { locale } from '../i18n/i18n.svelte';
import { failureOf, type OnshapeBackend } from './backend';
import { parseLink } from './link';
import { createMockOnshape } from './mock';
import { OnshapeParts, readSaved } from './onshape.svelte';

const D = 'e60c4803eaf2ac8be492c18e';
const W = 'd2558da712764516cc9fec62';
const E = '6bed6b43463f6a46a37b4a22';

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

const stored = new Map<string, string>();
beforeEach(() => {
  locale.lang = 'de';
  drawing.result = drawing.from = null;
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
});

/** The stand-in, without its pauses, and what was asked of it. */
function backend(how = 'ready') {
  const mock = createMockOnshape(how);
  const asked: string[] = [];
  const spy = new Proxy(mock, {
    get: (o, name: keyof OnshapeBackend) => (...a: unknown[]) => {
      if (name !== 'key') asked.push(name);
      return (o[name] as (...a: unknown[]) => unknown)(...a);
    },
  });
  return { spy, asked };
}

describe('a link', () => {
  it('names document, state and tab', () => {
    expect(parseLink(`https://cad.onshape.com/documents/${D}/w/${W}/e/${E}`)).toEqual({ document: D, at: { kind: 'w', id: W }, tab: E });
    expect(parseLink(` cad.onshape.com/documents/${D}/v/${W}/e/${E}?renderMode=0&uiState=1 `)).toEqual({ document: D, at: { kind: 'v', id: W }, tab: E });
    expect(parseLink(`https://cad.onshape.com/documents/${D}`)).toEqual({ document: D, at: null, tab: null });
  });
  it('anything else is a name', () => {
    for (const x of ['Halter', D, `https://example.com/documents/${D}`, `https://cad.onshape.com/documents/${D.slice(1)}`, 'https://cad.onshape.com/documents?nodeId=1']) expect(parseLink(x)).toBeNull();
  });
});

describe('ticks', () => {
  const t = (...x: (number | null)[]) => x.map((thickness) => ({ thickness }));
  it('are the parts for this sheet, else those most of them are', () => {
    expect(tickBySheet(t(3, 5, 3.02, null), 3)).toEqual([true, false, true, false]);
    expect(tickBySheet(t(4, 5, 5, null), 3)).toEqual([false, true, true, false]);
    expect(tickBySheet(t(null), 3)).toEqual([true]);
    expect(tickBySheet([], 3)).toEqual([]);
  });
  it('names come once each', () => expect(partNames([{ name: 'A' }, { name: 'a' }, { name: 'A 2' }, { name: 'A' }])).toEqual(['A', 'a 2', 'A 2 2', 'A 3']));
});

describe('the way to the parts', () => {
  it('goes from the documents over the tabs, and counts what it took', async () => {
    const { spy, asked } = backend();
    const o = new OnshapeParts(spy);
    await o.look();
    expect(o.hint).toBe('7Q4A');
    await o.documents('');
    expect(o.found).toMatchObject({ more: true });
    await o.more();
    expect(o.found!.documents.map((d) => d.name)).toEqual(['Plasmatisch', 'Gartentor', 'Antrieb X-Achse', 'Werkbank']);
    expect(o.found!.more).toBe(false);
    await o.openDocument(o.found!.documents[0]!);
    expect(o.document!.tabs.map((x) => x.name)).toEqual(['Halterung', 'Abdeckung', 'Welle']);
    o.open = true;
    await o.openTab(o.document!.tabs[0]!);
    expect(o.open).toBe(false);
    expect(asked).toEqual(['documents', 'documents', 'tabs', 'studio']);
    expect(o.used()).toBe(5);

    // The sheet is 3 mm: the rib of 5 mm is not ticked. The bent sheet comes flat, the shaft not at all.
    expect(drawing).toMatchObject({ file: 'Halterung', svg: null, inch: null, on: [true, true, false, true] });
    expect(drawing.result!.parts.map((p) => [p.name, p.thickness, p.bent, p.shape.holes.length])).toEqual([
      ['Grundplatte', 3, false, 5], ['Lasche', 3, false, 3], ['Rippe', 5, false, 0], ['Winkel', 3, true, 2],
    ]);
    expect(drawing.result!.notes).toEqual(['Nicht flach: Welle']);
    locale.lang = 'en';
    rereadDrawing();
    expect(drawing.result!.notes).toEqual(['Not flat: Welle']);

    // Fetched again, ticks and count stay; only one part, from the library.
    drawing.on = [false, true, true, false];
    drawing.count = 4;
    await o.get(drawing.from!);
    expect(drawing).toMatchObject({ on: [false, true, true, false], count: 4 });
    await o.get(drawing.from!, { id: 'JKD', name: 'Lasche' });
    expect(drawing.on).toEqual([false, true, false, false]);
    expect(o.lost).toBeNull();
    // Deleted there meanwhile: nothing else is ticked in its place.
    await o.get(drawing.from!, { id: 'WEG', name: 'Bügel' });
    expect(drawing.on).toEqual([false, false, false, false]);
    expect(o.lost).toBe('Bügel');

    // Kept for the next start.
    const later = new OnshapeParts(spy);
    expect(later.recent).toMatchObject([{ name: 'Halterung', title: 'Plasmatisch' }]);
    expect(later.used()).toBe(11);
    await later.forget();
    expect(later.hint).toBeNull();
    expect(new OnshapeParts(spy).recent).toEqual([]);
    expect(new OnshapeParts(spy).used()).toBe(11);

    openDrawing('platte.dxf', dxf(PLATE));
    expect(drawing.from).toBeNull();
  });

  it('the only Part Studio opens at once, and one with nothing flat says so', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    await o.documents('garten');
    expect(o.found!.documents).toHaveLength(1);
    await o.openDocument(o.found!.documents[0]!);
    expect(drawing).toMatchObject({ file: 'Gartentor', on: [true] });
    await o.documents('antrieb');
    await o.openDocument(o.found!.documents[0]!);
    expect(o.nothing).toEqual({ name: 'Antrieb X-Achse', why: ['Nicht flach: Welle'] });
    expect(o.open).toBe(true);
    expect(drawing.from!.title).toBe('Gartentor');
  });

  it('a link leads straight there, or to the choice', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    const hex = (n: number) => n.toString(16).padStart(24, '0');
    const link = (e: number) => `https://cad.onshape.com/documents/${hex(0x100)}/w/${hex(0x101)}/e/${hex(e)}`;
    await o.search(link(0x112));
    expect(drawing.file).toBe('Abdeckung');
    await o.search(link(0x999));
    expect(o.otherTab).toBe(true);
    expect(o.document!.tabs).toHaveLength(3);
    await o.search(`https://cad.onshape.com/documents/${hex(0x100)}`);
    expect(o.document).toMatchObject({ name: 'Plasmatisch' });
    await o.search(`https://cad.onshape.com/documents/${hex(0x777)}`);
    expect(o.failure!.kind).toBe('gone');
  });

  it('an answer nobody waits for any more changes nothing but the count', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    const late = o.documents('');
    o.stop();
    expect(o.busy).toBeNull();
    await late;
    expect(o.found).toBeNull();
    expect(o.used()).toBe(1);
  });

  it('after a failure the same question can be asked again, also with a new key', async () => {
    const { spy } = backend();
    let broken: string | null = 'store';
    const o = new OnshapeParts(new Proxy(spy, { get: (b, k: keyof OnshapeBackend) => (broken && k !== 'connect' ? async () => Promise.reject({ kind: broken, detail: '' }) : b[k]) }));
    // The credential store does not answer: not the same as no key.
    await o.look();
    expect(o.hint).toBeUndefined();
    expect(o.failure!.kind).toBe('store');
    broken = null;
    await o.retry();
    expect(o.found!.documents).toHaveLength(3);
    broken = 'key';
    await o.openDocument(o.found!.documents[1]!);
    expect(o.refused).toBe('key');
    broken = null;
    expect(await o.connect('neu-5678', 'richtig')).toBe(true);
    expect(o.refused).toBeNull();
    o.goOn();
    await vi.waitFor(() => expect(drawing.file).toBe('Gartentor'), 3000);
  });

  it('without a key nothing is asked for; a wrong one is not taken', async () => {
    const { spy, asked } = backend('none');
    const o = new OnshapeParts(spy);
    o.show();
    await vi.waitFor(() => expect(o.hint).toBeNull());
    expect(asked).toEqual([]);
    expect(await o.connect('zugriff-1234', 'falsch')).toBe(false);
    expect(o.failure!.kind).toBe('key');
    expect(o.hint).toBeNull();
    expect(await o.connect('zugriff-1234', 'richtig')).toBe(true);
    expect(o.hint).toBe('1234');
    expect(o.found!.documents).toHaveLength(3);
  });
});

it('damaged storage and odd failures do no harm', () => {
  for (const x of [null, 'x', '[]', '{"used":{"year":2026,"n":-1},"recent":[{"document":1}]}']) expect(readSaved(x)).toEqual({ used: { year: 0, n: 0 }, recent: [] });
  expect(failureOf({ kind: 'erfunden', detail: 'x' })).toMatchObject({ kind: 'server' });
  expect(failureOf('weg')).toEqual({ kind: 'server', detail: 'weg' });
});
