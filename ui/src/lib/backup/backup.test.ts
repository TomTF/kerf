// The backup file in the browser, and what of one is offered: only what is not here.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Shape, Template } from '../cam/types';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.mock('../cam/wasm', () => ({ CamError: class extends Error {}, loadCam: async () => {}, cam: { shape: (_: Template): Shape => ({ outer: { verts: [] }, holes: [] }) } }));

const { BackupError, headOf, packed, readBody, unpacked, wanted } = await import('./file');
const { dated, nothing, offerOf } = await import('./plan');
const { templateOf, HOME_ID } = await import('../profile/profile');

// A day of another year is shown with its year.
beforeAll(() => void vi.useFakeTimers({ now: new Date(2026, 11, 20), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

const at = new Date(2026, 11, 19, 18, 20).getTime();
const saved = new Date(2026, 11, 14).toISOString();
const plateOf = (w: number) => ({ kind: 'rect' as const, w, h: 90, r: 0 });
const item = (uid: string, name: string, w: number) => ({ uid, name, template: plateOf(w), saved });
const past = (id: string, sim = false) =>
  JSON.stringify({ id, key: id, at, ms: 1, sim, name: '', machine: '', cut: null, contours: 1, cutTo: 1, end: 'done', rating: null, runs: 1, shapes: [{ name: 'A', template: plateOf(5) }], parts: [{ s: 0, x: 0, y: 0, rot: 0, done: true }], sheet: null, holes: null, file: null });
const home = templateOf(HOME_ID)!;
const profiles = (cuts: object) => ({ 'kerf.profile': JSON.stringify({ active: HOME_ID, chosen: true, profiles: [] }), 'kerf.cuts': JSON.stringify(cuts) });
const body = (data: Record<string, string>, history: Record<string, string> = {}) => ({ data, history, programs: {} });
const here = (more: object = {}) => ({ items: [], gone: [], jobs: [], goneJobs: [], profiles: [home], keys: [], data: () => null, ...more });
const head = { kerf: 1, at, pc: 'WERKSTATT', parts: 0, jobs: 0 };

describe('the file', () => {
  it('comes back as it was written, with how much is in it', async () => {
    const b = body({ 'kerf.library': JSON.stringify([item('a', 'Fußplatte', 160)]) }, { x: past('x'), y: past('y', true) });
    const h = headOf(at, 'WERKSTATT', b);
    expect(h).toMatchObject({ parts: 1, jobs: 1, pc: 'WERKSTATT' });
    expect(await unpacked(await packed(h, b))).toEqual({ head: h, body: b });
  });

  it('is told apart from any other file, and from one of a newer Kerf', async () => {
    const kind = async (f: Blob) => unpacked(f).then(() => null, (e) => (e instanceof BackupError ? e.kind : e));
    expect(await kind(new Blob(['no backup']))).toBe('broken');
    expect(await kind(await packed({ ...head, kerf: 2 }, body({})))).toBe('newer');
  });

  it('brings nothing in that does not belong there', () => {
    expect(readBody(JSON.stringify(body({ 'kerf.library': '[]', 'kerf.phone': 'x', 'kerf.stop': 'y' }))).data).toEqual({ 'kerf.library': '[]' });
    expect(wanted('kerf.cuts.id@fineCut')).toBe(true);
    expect(wanted('kerf.cutsx')).toBe(false);
    expect(wanted('kerf.onshape')).toBe(false);
  });
});

describe('what comes back', () => {
  const library = JSON.stringify([item('a', 'Fußplatte', 180), item('b', 'Ring', 120), item('c', 'Lasche', 60), item('d', 'Winkel', 70)]);

  it('is what is missing, different or deleted here, and nothing that is the same', () => {
    const o = offerOf(head, body({ 'kerf.library': library }), here({ items: [{ id: 1, ...item('a', 'Fußplatte', 160) }, { id: 2, ...item('d', 'Winkel', 70) }], gone: ['c'] }));
    expect(o.parts.map((p) => [p.why, p.item.name])).toEqual([['other', 'Fußplatte (14. Dez.)'], ['missing', 'Ring'], ['gone', 'Lasche']]);
  });

  it('the different one does not come twice', () => {
    const b = body({ 'kerf.library': library });
    const mine = { id: 1, ...item('a', 'Fußplatte', 160) };
    const other = offerOf(head, b, here({ items: [mine] })).parts.find((p) => p.why === 'other')!;
    const again = offerOf(head, b, here({ items: [mine, { id: 2, ...other.item }] }));
    expect(again.parts.some((p) => p.why === 'other')).toBe(false);
  });

  it('jobs: only real ones that are not here', () => {
    const o = offerOf(head, body({}, { x: past('x'), y: past('y'), z: past('z'), s: past('s', true) }), here({ jobs: [JSON.parse(past('x'))], goneJobs: ['z'] }));
    expect([o.jobs.map((j) => j.id), o.goneJobs.map((j) => j.id)]).toEqual([['y'], ['z']]);
  });

  it('the machine only when it is different, with how many cut values', () => {
    const cuts = { a: { feed: 1 }, b: { feed: 2 } };
    const same = here({ keys: ['kerf.cuts'], data: (k: string) => (k === 'kerf.cuts' ? JSON.stringify(cuts) : null) });
    expect(nothing(offerOf(head, body(profiles(cuts)), same))).toBe(true);
    const o = offerOf(head, body(profiles({ ...cuts, b: { feed: 3 }, c: { feed: 4 } })), same);
    expect(o.machines).toMatchObject([{ known: true, cuts: 2, own: { 'kerf.cuts': expect.any(String) } }]);
    // Brought back before under its own name: it is here.
    const own = { ...home, id: 'x1', name: 'Corgi (19. Dez.)' };
    const data: Record<string, string> = { 'kerf.cuts': JSON.stringify(cuts), 'kerf.cuts.x1': o.machines[0]!.own['kerf.cuts']! };
    expect(offerOf(head, body(profiles({ ...cuts, b: { feed: 3 }, c: { feed: 4 } })), here({ profiles: [home, own], keys: Object.keys(data), data: (k: string) => data[k] ?? null })).machines).toEqual([]);
  });

  it('a long name keeps its day', () => {
    expect(dated('Eine sehr lange Bezeichnung für ein Teil!', at)).toMatch(/^.{1,40}$/);
    expect(dated('Eine sehr lange Bezeichnung für ein Teil!', at)).toMatch(/\(19\. Dez\.\)$/);
  });
});
