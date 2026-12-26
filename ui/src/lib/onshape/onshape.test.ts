import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawing } from '../cam/file.svelte';
import { loadCamSync } from '../cam/wasm';
import { locale } from '../i18n/i18n.svelte';
import { notice } from '../notice.svelte';
import { failureOf, type OnshapeBackend } from './backend';
import { parseLink } from './link';
import { createMockOnshape } from './mock';
import { OnshapeParts, readSaved } from './onshape.svelte';
import { Pictures } from './pictures.svelte';
import type { Item } from '../models/parts.svelte';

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
  drawing.result = null;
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

const names = (list: Item[]) => list.map((i) => i.name);

describe('pictures of documents', () => {
  it('come once each, three at a time, and stop when Onshape does', async () => {
    let calls = 0;
    let running = 0;
    let most = 0;
    let broken = false;
    const p = new Pictures(
      async (a) => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, 2));
        running--;
        if (a === 'weg') throw { kind: 'gone', detail: '' };
        if (broken) throw { kind: 'limit', detail: '' };
        return { calls: 1, value: `data:${a}` };
      },
      (n) => (calls += n),
    );
    for (const a of ['a', 'b', 'a', 'weg', 'c', 'd', null]) p.want(a);
    await vi.waitFor(() => expect(p.url('d')).toBe('data:d'));
    expect([calls, most, p.url('weg')]).toEqual([4, 3, null]);
    p.want('a');
    broken = true;
    p.want('e');
    await new Promise((r) => setTimeout(r, 10));
    broken = false;
    p.want('f');
    await new Promise((r) => setTimeout(r, 10));
    expect([calls, p.url('f')]).toEqual([4, null]);
    p.resume();
    p.want('f');
    await vi.waitFor(() => expect(p.url('f')).toBe('data:f'));
  });
});

describe('the way to the parts', () => {
  it('goes from the documents over the tabs, and counts what it took', async () => {
    const { spy, asked } = backend();
    const o = new OnshapeParts(spy);
    await o.look();
    expect(o.hint).toBe('7Q4A');
    await o.documents('');
    expect(o.found!.more).toBe(true);
    await o.more();
    expect(o.found!.documents.map((d) => d.name)).toEqual(['Plasmatisch', 'Gartentor', 'Antrieb X-Achse', 'Spannvorrichtung', 'Carport', 'Regalhalter', 'Motorplatten', 'Seilwinde', 'Werkbank', 'Notizen']);
    expect(o.found!.more).toBe(false);
    await o.openDocument(o.found!.documents[0]!);
    expect(o.document!.tabs.map((x) => x.name)).toEqual(['Halterung', 'Abdeckung', 'Welle', 'Gestell']);
    o.open = true;
    await o.openTab(o.document!.tabs[0]!);
    expect(o.studio.open).toBe(true);
    expect(asked).toEqual(['documents', 'documents', 'tabs', 'studio']);
    expect(o.used()).toBe(6);

    // Sketches are asked for when they are looked at, and only once.
    await o.turn('sketches');
    await o.turn('parts');
    await o.turn('sketches');
    expect(asked.slice(4)).toEqual(['sketches']);
    expect(o.studio.pieces).toBe(3);
    await o.refresh();
    expect(asked.slice(5)).toEqual(['sketches', 'studio']);
    expect(o.studio.page).toBe('sketches');
    expect(o.studio.pieces).toBe(3);

    // An open one goes on as a drawing with gaps.
    o.repair(o.studio.drawn[2]!);
    expect(o.open).toBe(false);
    expect(drawing.file).toBe('Schablone');
    expect(o.studio.open).toBe(false);
    o.show();
    expect(o.studio.open).toBe(true);

    // Only one part, from the library.
    const from = o.origin!;
    const lash = o.studio.flat[1]!;
    await o.getAgain(from, { id: lash.id, cut: 'flat', name: 'Lasche' });
    expect(names(o.studio.ticked)).toEqual(['Lasche']);
    expect(o.studio.lost).toBeNull();
    await o.getAgain(from, { id: 'sketch:SB', cut: 'sketch:0', name: 'Langloch-Lasche' });
    expect(names(o.studio.ticked)).toEqual(['Langloch-Lasche']);
    expect(o.studio.shown!.name).toBe('Langloch-Lasche');
    // Deleted there meanwhile: nothing else is ticked in its place.
    await o.getAgain(from, { id: 'WEG', cut: 'flat', name: 'Bügel' });
    expect(o.studio.ticked).toEqual([]);
    expect(o.studio.lost).toEqual({ name: 'Bügel', what: 'part' });

    // Kept for the next start.
    const used = o.used();
    const later = new OnshapeParts(spy);
    expect(later.recent).toMatchObject([{ name: 'Halterung', title: 'Plasmatisch', picture: 'mock:273' }]);
    expect(later.used()).toBe(used);
    await later.forget();
    expect(later.hint).toBeNull();
    expect(new OnshapeParts(spy).recent).toEqual([]);
    expect(new OnshapeParts(spy).used()).toBe(used);
  });

  it('ticks left behind in another Part Studio can come back', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    await o.documents('');
    await o.openDocument(o.found!.documents[0]!);
    await o.openTab(o.document!.tabs[0]!);
    notice.dismiss();
    await o.openTab(o.document!.tabs[1]!);
    // Nothing but Kerf's own ticks: nothing to say.
    expect(notice.current).toBeNull();
    await o.openTab(o.document!.tabs[0]!);
    o.studio.count(o.studio.solid[0]!.id, 2);
    await o.openTab(o.document!.tabs[1]!);
    expect(notice.current!.text).toBe('5 Stück aus „Halterung“ nicht mehr angehakt.');
    notice.act();
    expect(o.origin!.name).toBe('Halterung');
    expect(o.studio.pieces).toBe(5);
  });

  it('the only Part Studio opens at once, also an empty one', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    await o.documents('garten');
    expect(o.found!.documents).toHaveLength(1);
    await o.openDocument(o.found!.documents[0]!);
    expect(names(o.studio.items)).toEqual(['Rahmen']);
    o.choose();
    await o.documents('notizen');
    await o.openDocument(o.found!.documents[0]!);
    expect(o.studio.open).toBe(true);
    expect(o.studio.items).toEqual([]);
  });

  it('a link leads straight there, or to the choice', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    const hex = (n: number) => n.toString(16).padStart(24, '0');
    const link = (e: number) => `https://cad.onshape.com/documents/${hex(0x100)}/w/${hex(0x101)}/e/${hex(e)}`;
    await o.search(link(0x112));
    expect(o.origin!.name).toBe('Abdeckung');
    await o.search(link(0x999));
    expect(o.otherTab).toBe(true);
    expect(o.document!.tabs).toHaveLength(4);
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
    expect(o.found!.documents).toHaveLength(8);
    broken = 'key';
    await o.openDocument(o.found!.documents[1]!);
    expect(o.refused).toBe('key');
    broken = null;
    expect(await o.connect('neu-5678', 'richtig')).toBe(true);
    expect(o.refused).toBeNull();
    o.goOn();
    await vi.waitFor(() => expect(o.origin?.title).toBe('Gartentor'), 3000);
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
    expect(o.found!.documents).toHaveLength(8);
  });
});

it('damaged storage and odd failures do no harm', () => {
  for (const x of [null, 'x', '[]', '{"used":{"year":2026,"n":-1},"recent":[{"document":1}]}']) expect(readSaved(x)).toEqual({ used: { year: 0, n: 0 }, recent: [], pictures: true });
  expect(failureOf({ kind: 'erfunden', detail: 'x' })).toMatchObject({ kind: 'server' });
  expect(failureOf('weg')).toEqual({ kind: 'server', detail: 'weg' });
});
