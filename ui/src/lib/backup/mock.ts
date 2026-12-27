/**
 * A stand-in for the backup files in a browser (tests and screenshots): `?backup=ok`, `missing`
 * (the folder is on a stick that is not there), `disk` (only on this computer), `new` (nothing was
 * saved yet). Saves are kept while the page is open; one from another day has parts to bring back.
 */
import type { BackupBackend, Copy } from './backend';
import type { Body } from './file';

const DAY = 86_400_000;

function old(at: number): Body {
  const day = new Date(at - 5 * DAY).toISOString();
  const library = [
    { uid: 'demo-hook', name: 'Wandhaken', template: { kind: 'angle', a: 120, b: 180, t: 40 }, saved: day },
    { uid: 'demo-ring', name: 'Ring', template: { kind: 'ring', d: 120, dIn: 60 }, saved: day },
    { uid: 'demo-plate', name: 'Fußplatte', template: { kind: 'holePlate', w: 180, h: 90, r: 5, holeD: 14, inset: 18, nx: 2, ny: 2 }, saved: day },
    { uid: 'demo-flange', name: 'Flansch DN100', template: { kind: 'flange', d: 220, dIn: 80, n: 6, pcd: 170, holeD: 14 }, saved: day },
  ];
  const cuts = Object.fromEntries([3, 4, 5, 8].map((t) => [`Maschinenbrenner|Baustahl|${t}`, { feed: 3000 - t * 100 }]));
  const job = (i: number) => ({
    id: `demo-${i}`,
    key: `demo-${i}`,
    at: at - i * DAY,
    ms: 90_000,
    sim: false,
    name: '',
    machine: 'Corgi',
    cut: { material: 'Baustahl', thickness: 3, torch: 'Maschinenbrenner', cartridge: 'Standard', feed: 3500 },
    contours: 4,
    cutTo: 4,
    end: 'done',
    rating: 'good',
    runs: 1,
    shapes: [{ name: 'Ring', template: { kind: 'ring', d: 120, dIn: 60 } }],
    parts: [0, 1].map((n) => ({ s: 0, x: 10 + n * 130, y: 10, rot: 0, done: true })),
    sheet: { w: 1000, h: 500 },
  });
  return {
    data: { 'kerf.library': JSON.stringify(library), 'kerf.profile': JSON.stringify({ active: 'corgi-powermax45', chosen: true, profiles: [] }), 'kerf.cuts': JSON.stringify(cuts) },
    history: Object.fromEntries([1, 2, 3].map((i) => [`demo-${i}`, JSON.stringify(job(i))])),
    programs: {},
  };
}

export function createMockBackup(how: string): BackupBackend {
  const now = Date.now();
  const bodies = new Map<string, Body>();
  const copies: Copy[] = [];
  const save = (at: number, pc: string, parts: number, jobs: number) => {
    const path = `mock/${copies.length}.kerf`;
    copies.push({ path, kerf: 1, at, pc, parts, jobs });
    bodies.set(path, old(at));
  };
  if (how !== 'new') {
    save(now - 6 * 60_000, 'WERKSTATT', 42, 118);
    save(now - 111 * 60_000, 'WERKSTATT', 42, 117);
    for (let i = 1; i < 14; i++) save(now - (i * 2 + 6) * DAY, i === 2 ? 'LAPTOP' : 'WERKSTATT', 42 - i, 116 - i * 4);
  }
  const home = 'C:\\Users\\werkstatt\\Documents\\Kerf';
  let dir = how === 'missing' ? 'E:\\Kerf' : home;
  let away = how === 'missing';
  return {
    async state() {
      const cloud = dir === home && how !== 'disk' ? 'OneDrive' : null;
      return { dir, instead: away ? home : null, cloud, same_disk: dir.startsWith('C'), last: copies[0] ?? null, there: away ? (copies[3] ?? null) : (copies[0] ?? null) };
    },
    async make(force) {
      if (!force) return { written: false, shrunk: null };
      save(Date.now(), 'WERKSTATT', 42, 118);
      copies.sort((a, b) => b.at - a.at);
      return { written: true, shrunk: null };
    },
    places: async () => [
      { path: home, cloud: how === 'disk' ? null : 'OneDrive', name: '', stick: false },
      { path: 'D:\\Kerf', cloud: null, name: 'Daten', stick: false },
      ...(how === 'missing' ? [] : [{ path: 'E:\\Kerf', cloud: null, name: 'KINGSTON', stick: true }]),
    ],
    async move(to) {
      if (!/^[A-Z]:\\/i.test(to)) throw new Error('no whole path');
      dir = to;
      away = false;
    },
    list: async () => [...copies],
    read: async (path) => JSON.stringify(bodies.get(path)),
  };
}
