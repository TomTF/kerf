import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawing } from '../cam/file.svelte';
import { loadCamSync } from '../cam/wasm';
import { locale } from '../i18n/i18n.svelte';
import { modelFile } from '../models/file.svelte';
import { model } from '../models/parts.svelte';
import type { PlacesBackend } from './backend';
import { createMockPlaces } from './mock';
import { below, folderOf, join, nameIn, shortened, trail } from './path';
import { hostOf, Places, readPlaces, troubleText } from './places.svelte';
import { others, size } from './words';

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});
const stored = new Map<string, string>();
beforeEach(() => {
  locale.lang = 'de';
  drawing.result = null;
  drawing.from = null;
  model.leave();
  modelFile.trouble = null;
  stored.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
});

/** The stand-in and what was asked of it. */
function backend(how = 'ready', instead: Partial<PlacesBackend> = {}) {
  const asked: string[] = [];
  const mock = { ...createMockPlaces(how), ...instead };
  const core = new Proxy(mock, {
    get: (o, name: keyof PlacesBackend) => {
      const f = o[name];
      return typeof f !== 'function' ? f : (...a: unknown[]) => (asked.push(name), (f as (...a: unknown[]) => unknown)(...a));
    },
  });
  return { core, asked };
}
async function ready(how = 'ready', instead: Partial<PlacesBackend> = {}) {
  const b = backend(how, instead);
  const p = new Places(b.core);
  await p.look();
  await vi.waitFor(() => expect(p.drives).not.toBeNull());
  return { p, asked: b.asked, place: (id: string) => p.all.find((x) => x.kind === id)! };
}
const names = (p: Places) => p.crumbs.map((c) => c.name);

describe('paths', () => {
  it('of Windows and of a server are taken apart the same way', () => {
    expect(join('C:\\', 'a.dxf')).toBe('C:\\a.dxf');
    expect(join('/x', 'a.dxf')).toBe('/x/a.dxf');
    expect(join('/', 'x')).toBe('/x');
    expect([folderOf('C:\\a.dxf'), folderOf('/a.dxf'), folderOf('/x/a.dxf')]).toEqual(['C:\\', '/', '/x']);
    expect(nameIn('/x/a\\b.dxf')).toBe('a\\b.dxf');
  });
  it('a folder with the same beginning is not below', () => {
    expect(below('C:\\One', 'C:\\OneDrive')).toBeNull();
    expect(below('C:\\One', 'c:\\one\\Two')).toEqual(['Two']);
    expect(below('/a', '/A/b')).toBeNull();
    expect(below('/', '/a/b')).toEqual(['a', 'b']);
  });
  it('a long one leaves out its middle, and the gap leads to the last folder left out', () => {
    const all = trail({ name: 'NAS', path: '/' }, '/a/b/c/d');
    expect(all.map((c) => c.path)).toEqual(['/', '/a', '/a/b', '/a/b/c', '/a/b/c/d']);
    expect(shortened([{ name: 'Orte', path: '' }, ...all]).map((c) => (c.gap ? `(${c.name})` : c.name))).toEqual(['Orte', 'NAS', '(b)', 'c', 'd']);
    expect(shortened(all).some((c) => c.gap)).toBe(false);
  });
});

describe('words', () => {
  it('sizes and other files', () => {
    expect([size(10), size(48 * 1024), size(1.2 * 1024 * 1024), size(38 * 1024 * 1024)]).toEqual(['1 kB', '48 kB', '1,2 MB', '38 MB']);
    expect(others({ PDF: 2, SLDPRT: 3 })).toEqual({ n: 5, kinds: 'SLDPRT, PDF', models: true });
    expect(others({ '': 1 })).toEqual({ n: 1, kinds: '', models: false });
  });
  it('the host in an address', () => {
    expect([hostOf('ftp://me@nas.local:21/x'), hostOf(' 192.168.1.20 ')]).toEqual(['nas.local', '192.168.1.20']);
  });
});

describe('what was saved', () => {
  it('damaged parts are left out, the rest stays', () => {
    for (const raw of [null, '{', '[]', 'null', '5']) expect(readPlaces(raw)).toMatchObject({ servers: [], recent: [], sort: 'new' });
    const good = { place: 'pc', label: 'Dieser PC', ftp: null, path: 'C:\\a.dxf', modified: null, size: 1, opened: 2 };
    const s = readPlaces(JSON.stringify({ servers: [{ id: 'a' }, { id: 'b', name: 'B', address: 'b', user: 'u' }], recent: [good, { ...good, size: 'x' }, 3], last: { a: 1, b: '/x' }, sort: 'z' }));
    expect(s.servers).toEqual([{ id: 'b', name: 'B', address: 'b', user: 'u', plain: false, cert: null }]);
    expect(s.recent).toEqual([good]);
    expect(s.last).toEqual({ b: '/x' });
  });
  it('holds no password', async () => {
    const { p } = await ready();
    expect(await p.connect({ name: '', address: '192.168.1.30', user: 'u', password: 'geheim99', plain: false, cert: null })).toBeNull();
    expect(p.servers.at(-1)).toMatchObject({ name: '192.168.1.30', user: 'u' });
    expect([...stored.values()].join()).not.toContain('geheim99');
  });
});

describe('browsing', () => {
  it('all places are there, a cloud can be left out', async () => {
    const { p, place } = await ready();
    expect(p.all.map((x) => x.name)).toEqual(['Dieser PC', 'OneDrive', 'Google Drive', 'Werkstatt-NAS']);
    p.hide(place('google').id, true);
    expect(p.all.map((x) => x.name)).not.toContain('Google Drive');
    expect(p.clouds).toHaveLength(2);
  });
  it('begins where it was left and goes up one folder at a time, to the places', async () => {
    const { p, place } = await ready();
    await p.enter(place('onedrive'));
    expect(names(p)).toEqual(['OneDrive', 'Werkstatt', 'Zeichnungen']);
    p.back();
    await vi.waitFor(() => expect(p.listing?.path).toMatch(/Werkstatt$/));
    p.back();
    await vi.waitFor(() => expect(names(p)).toEqual(['OneDrive']));
    p.back();
    expect(p.view).toBe('start');
  });
  it('a folder on this computer is named after the nearest one it begins with', async () => {
    const { p, place } = await ready();
    await p.enter(place('pc'));
    expect(names(p)).toEqual(['Dieser PC', 'Downloads']);
    await p.go('E:\\Teile');
    expect(names(p)).toEqual(['Dieser PC', 'KINGSTON', 'Teile']);
  });
  it('a folder that is gone leads to the top of its place', async () => {
    const { p, place } = await ready();
    const one = place('onedrive');
    stored.set('kerf.places', JSON.stringify({ last: { [one.id]: `${one.root}\\Weg` } }));
    const q = new Places(backend().core);
    await q.look();
    await q.enter(one);
    expect([q.path, q.trouble]).toEqual([one.root, null]);
    expect(p.trouble).toBeNull();
  });
  it('the answer to a folder left before does not show', async () => {
    const { p, place } = await ready();
    const slow = p.enter(place('onedrive'));
    p.start();
    await slow;
    expect([p.view, p.listing, p.busy]).toEqual(['start', null, false]);
  });
  it('searches everywhere below the place, and the first step back empties the search', async () => {
    const { p, place } = await ready();
    await p.enter(place('onedrive'));
    p.find = 'halter';
    await p.everywhereSearch();
    expect(p.everywhere?.hits.map((h) => h.name)).toEqual(['Halter Schleppkette.step', 'Halterung Pfette.dxf']);
    p.back();
    expect([p.find, p.everywhere, names(p).length]).toEqual(['', null, 3]);
  });
});

describe('opening', () => {
  it('a drawing knows where it is from and comes first in the list', async () => {
    const { p, place } = await ready();
    await p.enter(place('ftp'));
    await p.openItem(p.path!, p.listing!.files.find((f) => f.name === 'grundplatte.dxf')!);
    expect(p.view).toBeNull();
    expect(drawing.from?.at).toMatchObject({ label: 'Werkstatt-NAS', path: '/zeichnungen/grundplatte.dxf' });
    expect(p.recent[0]).toMatchObject({ path: '/zeichnungen/grundplatte.dxf' });
    expect(p.recent.filter((r) => r.path === '/zeichnungen/grundplatte.dxf')).toHaveLength(1);
    await p.folderOf(drawing.from!.at);
    expect([p.view, p.path]).toEqual(['folder', '/zeichnungen']);
  });
  it('with its server away the copy opens and says so; fetching anew tells the failure instead', async () => {
    const { p } = await ready('ready-offline');
    const r = p.recent.find((x) => x.ftp)!;
    await p.openAgain(r);
    expect(drawing.from?.old).toBe('Werkstatt-NAS antwortet nicht.');
    expect(p.trouble).toMatchObject({ kind: 'offline', file: { path: r.path } });
    drawing.result = null;
    await p.openAgain(r, true);
    expect(drawing.result).toBeNull();
    expect(p.trouble).toMatchObject({ kind: 'offline', what: 'file', file: { path: r.path } });
  });
  it('a file that is gone is not opened from the copy by itself', async () => {
    const { p } = await ready();
    const r = { ...p.recent[0]!, path: `${folderOf(p.recent[0]!.path)}\\Weg.dxf` };
    await p.openAgain(r);
    expect(drawing.result).toBeNull();
    expect(troubleText(p.trouble!)).toBe('Diese Datei gibt es dort nicht mehr.');
  });
  it('a file of a server that is not set up says so without asking', async () => {
    const { p, asked } = await ready();
    asked.length = 0;
    await p.openAgain({ place: 'x', label: 'Altes NAS', ftp: 'x', path: '/a.dxf', modified: 1, size: 1 });
    expect(asked).toEqual([]);
    expect(troubleText(p.trouble!)).toBe('Altes NAS ist in Kerf nicht eingerichtet.');
  });
  it('called off, nothing opens and nothing is told', async () => {
    const { p, place, asked } = await ready();
    await p.enter(place('onedrive'));
    const way = p.openItem(p.path!, p.listing!.files.find((f) => f.name.startsWith('Gehäuse'))!);
    await vi.waitFor(() => expect(p.fetching?.got).toBeGreaterThan(0));
    p.stop();
    await way;
    expect([p.trouble, p.fetching, model.parts, p.view]).toEqual([null, null, null, 'folder']);
    expect(asked).toContain('stop');
  });
});

describe('servers', () => {
  it('nothing is kept of one that does not let Kerf in', async () => {
    const { p } = await ready('none');
    const s = { name: 'N', address: 'offen.local', user: 'u', password: 'x', plain: false, cert: null };
    expect((await p.connect(s))?.kind).toBe('plain');
    expect((await p.connect({ ...s, address: 'nas.local' }))?.kind).toBe('cert');
    expect((await p.connect({ ...s, plain: true, password: 'falsch' }))?.kind).toBe('login');
    expect(p.servers).toEqual([]);
    expect(await p.connect({ ...s, plain: true })).toBeNull();
    expect(p.servers).toHaveLength(1);
  });
  it('a new name shows at its files too; another address forgets the folders', async () => {
    const { p } = await ready();
    const old = p.servers[0]!;
    await p.connect({ ...old, name: 'Halle', password: 'x' }, old.id);
    expect(p.recent.filter((r) => r.ftp).every((r) => r.label === 'Halle')).toBe(true);
    expect(p.lastFolder(p.all.find((x) => x.ftp)!)).toBeNull();
    expect(p.all.find((x) => x.ftp)!.root).toBe('/zeichnungen');
    await p.connect({ ...old, address: '10.0.0.9', password: 'x' }, old.id);
    expect(p.all.find((x) => x.ftp)!.root).toBe('');
  });
  it('a new name needs no password; a refused one is remembered until it lets Kerf in', async () => {
    const { p, asked, place } = await ready('ready-login');
    await p.enter(place('ftp'));
    expect(p.refused).toEqual(['nas']);
    asked.length = 0;
    p.rename('nas', ' Halle ');
    expect([p.servers[0]!.name, p.recent.find((r) => r.ftp)!.label, asked]).toEqual(['Halle', 'Halle', []]);
    await p.connect({ ...p.servers[0]!, password: 'x' }, 'nas');
    expect(p.refused).toEqual([]);
  });
  it('the way back from a file is called as in the path', async () => {
    const { p } = await ready();
    const at = (path: string, place = 'pc', ftp: string | null = null) => ({ place, label: 'L', ftp, path, modified: 1, size: 1 });
    await p.enter(p.all.find((x) => x.ftp)!);
    expect(p.folderName(at('/zeichnungen/a.dxf', 'nas', 'nas'))).toBe('Werkstatt-NAS');
    expect(p.folderName(at('/zeichnungen/zaun/a.dxf', 'nas', 'nas'))).toBe('zaun');
    expect(p.folderName(at('C:\\Users\\Werkstatt\\Desktop\\a.dxf'))).toBe('Schreibtisch');
  });
  it('removed, its files leave the list, others stay', async () => {
    const { p } = await ready();
    await p.forget('nas');
    expect(p.servers).toEqual([]);
    expect(p.recent.some((r) => r.ftp)).toBe(false);
    expect(p.recent.length).toBeGreaterThan(0);
  });
});
