import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawing } from '../cam/file.svelte';
import { cam, loadCamSync } from '../cam/wasm';
import { locale } from '../i18n/i18n.svelte';
import { notice } from '../notice.svelte';
import { failureOf, type OnshapeBackend } from './backend';
import { parseLink } from './link';
import { createMockOnshape } from './mock';
import { onceEach } from './names';
import { OnshapeParts, readSaved } from './onshape.svelte';
import { Pictures } from './pictures.svelte';
import { HOLDER } from './sample';
import { axes, corner, normalOf, samePlate, see, STRAIGHT } from '../models/solid-picture';
import { Studio, type Item } from './studio.svelte';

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

it('names come once each', () => expect(onceEach(['A', 'a', 'A 2', 'A'])).toEqual(['A', 'a 2', 'A 2 2', 'A 3']));

const AT = { document: D, at: { kind: 'w' as const, id: W }, tab: E, name: 'Halterung', title: 'Plasmatisch' };
const names = (list: Item[]) => list.map((i) => i.name);

describe('an open Part Studio', () => {
  const open = (sheet = 3) => {
    const s = new Studio();
    s.take(AT, { parts: cam.studio(HOLDER.studio) }, sheet);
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
    s.take(AT, { parts: cam.studio(HOLDER.studio) }, 3);
    expect(s.pieces).toBe(9);
    expect(s.solid[0]!.cuts.map((x) => x.key)).toEqual(two);
    expect(s.lost).toBeNull();
    s.count(c.id, 0);
    expect(s.pieces).toBe(3);
    // Another Part Studio starts anew.
    s.take({ ...AT, tab: D }, { parts: cam.studio(HOLDER.studio) }, 5);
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
    s.take(AT, { parts: cam.studio(after) }, 3);
    expect(s.lost).toEqual({ name: 'Konsole', what: 'cut' });
    expect(names(s.ticked)).toEqual(['Grundplatte', 'Lasche', 'Winkel']);
    expect(s.solid[0]!.cuts[0]!.key).toBe(c.part!.proposed);
    after.bodies.bodies.shift();
    s.take(AT, { parts: cam.studio(after) }, 3);
    expect(s.lost).toEqual({ name: 'Grundplatte', what: 'part' });
  });
  it('sketches stand beside the parts, an open one cannot be ticked', () => {
    const s = open();
    s.take(AT, { sketches: cam.sketches(HOLDER.sketches) }, 3);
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
    expect(o.view).toBe('parts');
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
    o.show();
    expect(o.view).toBe('parts');

    // Only one part, from the library.
    const from = o.studio.from!;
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
    expect(o.studio.from!.name).toBe('Halterung');
    expect(o.studio.pieces).toBe(5);
  });

  it('the only Part Studio opens at once, also an empty one', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    await o.documents('garten');
    expect(o.found!.documents).toHaveLength(1);
    await o.openDocument(o.found!.documents[0]!);
    expect(names(o.studio.items)).toEqual(['Rahmen']);
    o.view = 'choose';
    await o.documents('notizen');
    await o.openDocument(o.found!.documents[0]!);
    expect(o.view).toBe('parts');
    expect(o.studio.items).toEqual([]);
  });

  it('a link leads straight there, or to the choice', async () => {
    const o = new OnshapeParts(backend().spy);
    await o.look();
    const hex = (n: number) => n.toString(16).padStart(24, '0');
    const link = (e: number) => `https://cad.onshape.com/documents/${hex(0x100)}/w/${hex(0x101)}/e/${hex(e)}`;
    await o.search(link(0x112));
    expect(o.studio.from!.name).toBe('Abdeckung');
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
    await vi.waitFor(() => expect(o.studio.from?.title).toBe('Gartentor'), 3000);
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
