// The entries of the history, the lists made of them, and how long they are kept.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shape, Template } from '../cam/types';
import type { PastJob, PastShape } from './entry';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });

const square = { verts: [{ x: 0, y: 0, b: 0 }, { x: 10, y: 0, b: 0 }, { x: 10, y: 10, b: 0 }] };
vi.mock('../cam/wasm', () => ({
  CamError: class extends Error {},
  loadCam: async () => {},
  cam: { shape: (t: Template): Shape => ({ outer: square, holes: t.kind === 'custom' ? t.shape.holes : [] }) },
}));

const entry = await import('./entry');
const list = await import('./list');
const flange: PastShape = { name: 'Flansch DN100', template: { kind: 'flange', d: 220, dIn: 80, n: 8, pcd: 170, holeD: 16 } };
const own = (holes: number): PastShape => ({ name: 'Halter', template: { kind: 'custom', shape: { outer: square, holes: Array.from({ length: holes }, () => square) } } });
let n = 0;
const job = (shapes: PastShape[], more: Partial<PastJob> = {}): PastJob => ({
  id: `j${++n}`, key: `k${n}`, at: new Date(2026, 11, 19, 10, 0).getTime() - n * 1000, ms: 1000, sim: false, name: '', machine: 'Corgi',
  cut: { material: 'Baustahl', thickness: 3, torch: 'M', cartridge: 'Standard', feed: 3500 },
  contours: 4, cutTo: 4, end: 'done', rating: null, runs: 1, shapes, parts: shapes.map((_, s) => ({ s, x: 0, y: 0, rot: 0, done: true })), sheet: { w: 1000, h: 500 }, holes: null, file: null, ...more,
});

describe('entry', () => {
  it('counts a part as done only with its outline', () => {
    const o = [{ part: 0, outer: false }, { part: 0, outer: true }, { part: 1, outer: false }, { part: 1, outer: true }];
    expect([...entry.finished(o, 1)]).toEqual([]);
    expect([...entry.finished(o, 3)]).toEqual([0]);
    expect([...entry.finished(o, 4)]).toEqual([0, 1]);
  });

  it('comes back from its file as it was, and a damaged one is none', () => {
    const j = job([flange, own(2)], { end: 'stopped', parts: [{ s: 0, x: 1, y: 2, rot: 90, done: true }, { s: 1, x: 5, y: 5, rot: 0, done: false, begun: true }] });
    expect(entry.readJob(JSON.stringify(j))).toEqual(JSON.parse(JSON.stringify(j)));
    for (const raw of ['', '{', 'null', '[]', '{"id":"a"}', JSON.stringify({ ...j, shapes: [{ name: 'x', template: { kind: 'custom', shape: 5 } }] }), JSON.stringify({ ...j, parts: [] })]) expect(entry.readJob(raw)).toBeNull();
    expect(entry.readJob(JSON.stringify({ ...j, end: 'who knows' }))?.end).toBe('unseen');
  });
});

describe('list', () => {
  it('finds by name and by size, every word of it', () => {
    expect(list.matches('flansch', 'Flansch DN100', [220])).toBe(true);
    expect(list.matches('220', 'Flansch DN100', [220])).toBe(true);
    expect(list.matches('flansch 220', 'Flansch DN100', [220])).toBe(true);
    expect(list.matches('160 x 90', 'Fußplatte', [160, 90])).toBe(true);
    expect(list.matches('22', 'Platte', [220])).toBe(false);
    expect(list.matches('ring 220', 'Flansch', [220])).toBe(false);
  });

  it('has one row per part and sheet, and names what tells two of the same name apart', () => {
    const thick = { material: 'Baustahl', thickness: 8, torch: 'M', cartridge: 'Standard', feed: 1400 };
    const rows = list.partRows([job([own(3)]), job([own(3)]), job([own(2)]), job([own(3)], { cut: thick }), job([flange])], 'halter');
    expect(rows.map((r) => [r.cut?.thickness, r.jobs.length, r.differs])).toEqual([[3, 2, null], [3, 1, '2 Löcher'], [8, 1, '3 Löcher']]);
  });

  it('keeps the days apart', () => {
    const day = 86_400_000;
    const [a, b] = [job([flange]), job([flange])];
    expect(list.byDay([a, b, { ...a, at: a.at - day }]).map((d) => d.jobs.length)).toEqual([2, 1]);
  });
});

describe('history', () => {
  beforeEach(() => stored.clear());
  const load = async () => {
    vi.resetModules();
    const { history } = await import('./history.svelte');
    const { shelves } = await import('../store/shelf');
    return { history, shelves };
  };

  it('keeps 20 runs of the simulator, however many real jobs there are', async () => {
    const { history, shelves } = await load();
    await history.load();
    for (let i = 0; i < 25; i++) history.put(job([flange], { sim: true }));
    for (let i = 0; i < 25; i++) history.put(job([flange]));
    await history.settled();
    expect(history.jobs.filter((j) => j.sim)).toHaveLength(20);
    expect(history.jobs.filter((j) => !j.sim)).toHaveLength(25);
    expect(Object.keys(await shelves.history.all())).toHaveLength(45);
  });

  it('takes an entry away with its file, and gives both back', async () => {
    const { history } = await load();
    await history.load();
    const j = job([], { file: { w: 1, h: 1, d: null, kept: false } });
    history.put(j);
    history.keepText(j.id, 'G0 X1');
    await history.settled();
    const undo = await history.remove(j.id);
    await history.settled();
    expect(history.jobs).toEqual([]);
    expect(await history.textOf(j.id)).toBeNull();
    expect(history.gone()).toEqual([j.id]);
    undo();
    await history.settled();
    expect(await history.textOf(j.id)).toBe('G0 X1');
    expect(history.gone()).toEqual([]);
  });

  it('a job Kerf was closed in has an end nobody saw', async () => {
    const { history, shelves } = await load();
    const j = job([flange], { end: 'running' });
    await shelves.history.write(j.id, JSON.stringify(j));
    await history.load();
    expect(history.jobs[0]?.end).toBe('unseen');
  });
});
