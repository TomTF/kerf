/**
 * Stand-in places in a browser (`?places=…`, tests and screenshots). `ready`: OneDrive, Google Drive
 * and a server are there; `none`: this computer only. `ready-offline`, `ready-login`, …: the server
 * answers with that failure, `ready-wait`: never. A server is tried by its address: `offen` does not
 * encrypt, `nas` made its own certificate, `weg` is not there; the password `falsch` is wrong.
 */
import { arc, circle, dxf, line } from '../cam/drawings';
import type { At, Failure, FailureKind, Item, Listing, PlacesBackend, Spot } from './backend';
import { below, folderOf, join, nameIn } from './path';

const DAY = 86_400_000;
const at = (days: number, h = 9, min = 12) => new Date(Date.now() - days * DAY).setHours(h, min, 0, 0);

const box = (w: number, h: number) => [line(0, 0, w, 0), line(w, 0, w, h), line(w, h, 0, h), line(0, h, 0, 0)];
const slot = (x: number, y: number, l: number, r: number) => [line(x, y - r, x + l, y - r), arc(x + l, y, r, 270, 90), line(x + l, y + r, x, y + r), arc(x, y, r, 90, 270)];
const round = (w: number, h: number, r: number) => [
  line(r, 0, w - r, 0), arc(w - r, r, r, 270, 0), line(w, r, w, h - r), arc(w - r, h - r, r, 0, 90),
  line(w - r, h, r, h), arc(r, h - r, r, 90, 180), line(0, h - r, 0, r), arc(r, r, r, 180, 270),
];
const four = (w: number, h: number, e: number, r: number) => [circle(e, e, r), circle(w - e, e, r), circle(e, h - e, r), circle(w - e, h - e, r)];
const chain = (p: [number, number][]) => p.map(([x, y], i) => line(x, y, ...p[(i + 1) % p.length]!));

const COVER = dxf([...round(200, 120, 20), ...slot(55, 60, 90, 15), ...four(200, 120, 20, 4.5)]);
const FLANGE = dxf([circle(0, 0, 92.5), circle(0, 0, 38), ...Array.from({ length: 4 }, (_, i) => circle(72.5 * Math.cos((i + 0.5) * Math.PI / 2), 72.5 * Math.sin((i + 0.5) * Math.PI / 2), 9))]);
const STRIP = dxf([...round(240, 36, 6), ...[20, 60, 100, 140, 180, 220].map((x) => circle(x, 18, 5.5))]);
const BASE = dxf([...round(220, 140, 12), ...four(220, 140, 20, 4.5), circle(110, 70, 30)]);
const LUG = dxf([...chain([[0, 0], [90, 0], [90, 30], [55, 80], [35, 80], [0, 30]]), circle(45, 60, 6), circle(20, 15, 3.5), circle(70, 15, 3.5)]);
const GUSSET = '<svg xmlns="http://www.w3.org/2000/svg" width="120mm" height="120mm" viewBox="0 0 120 120"><path d="M0 0H20L120 100V120H0Z"/><circle cx="22" cy="98" r="5.5"/><circle cx="90" cy="106" r="4.5"/><circle cx="14" cy="30" r="4.5"/></svg>';
const MODEL = () => import('../../../../crates/kerf-step/tests/files/several.step?raw').then((m) => m.default);

type Content = string | (() => Promise<string>);
interface File extends Item {
  holds: Content;
}
const kb = 1024;
const file = (name: string, days: number, size: number, holds: Content, cloud = false): File => ({ name, modified: at(days), size, holds, cloud });

const ONE = 'C:\\Users\\Werkstatt\\OneDrive';
const GOOGLE = 'G:\\Meine Ablage';
const HOME = 'C:\\Users\\Werkstatt';
const NAS = '/zeichnungen';
const files: Record<string, File[]> = {
  [`${ONE}\\Werkstatt\\Zeichnungen`]: [
    file('Abdeckung Lüfter.dxf', 0, 48 * kb, COVER),
    file('Flansch DN65.dxf', 2, 31 * kb, FLANGE),
    file('Halter Schleppkette.step', 9, 1.2 * kb * kb, MODEL),
    file('Lochleiste 6x11.dxf', 16, 12 * kb, STRIP),
    file('Knotenblech.svg', 28, 9 * kb, GUSSET),
    file('Grundplatte.dxf', 30, 22 * kb, BASE),
    file('Lasche.dxf', 30, 14 * kb, LUG, true),
    file('Gehäuse kpl.step', 48, 38 * kb * kb, MODEL),
  ],
  [`${ONE}\\Werkstatt\\Zeichnungen\\Carport`]: [file('Halterung Pfette.dxf', 61, 12 * kb, LUG)],
  [`${GOOGLE}\\Zaun Huber`]: [file('Zierblech.svg', 14, 9 * kb, GUSSET)],
  [`${HOME}\\Downloads`]: [file('Flansch DN65.dxf', 1, 31 * kb, FLANGE), file('Motorhalter.sldprt.step', 5, 640 * kb, MODEL)],
  'E:\\Teile': [file('Grundplatte.dxf', 18, 22 * kb, BASE)],
  [NAS]: [
    file('grundplatte.dxf', 18, 22 * kb, BASE),
    file('lochleiste.dxf', 9, 12 * kb, STRIP),
    file('halterung_schleppkette_links_v3.step', 27, 640 * kb, MODEL),
    file('halterung_schleppkette_rechts_v3.step', 27, 640 * kb, MODEL),
  ],
};
const folders = [
  `${ONE}\\Bilder`, `${ONE}\\Werkstatt\\Bestellungen`, `${ONE}\\Werkstatt\\Zeichnungen\\Kunden`, `${ONE}\\Werkstatt\\Zeichnungen\\Plasmatisch`,
  `${HOME}\\Desktop`, `${HOME}\\Documents`, 'D:\\Sicherung', ...['halter', 'zaun'].map((n) => `${NAS}/${n}`), ...Array.from({ length: 30 }, (_, i) => `${NAS}/archiv/${1997 + i}`),
];
const others: Record<string, Record<string, number>> = { [`${ONE}\\Werkstatt\\Zeichnungen`]: { SLDPRT: 3, PDF: 2 }, [`${ONE}\\Werkstatt\\Bestellungen`]: { PDF: 5, XLSX: 3 } };
const all = [...Object.keys(files), ...folders];

const fail = (kind: FailureKind, detail = ''): Failure => ({ kind, detail });

function look(path: string): Listing {
  const inside = [...new Set(all.flatMap((p) => below(path, p)?.slice(0, 1) ?? []))];
  if (!inside.length && !all.includes(path)) throw fail('gone');
  return { path, folders: inside, files: (files[path] ?? []).map(({ holds: _, ...i }) => i), others: others[path] ?? {} };
}
function open(path: string): File {
  const f = files[folderOf(path)]?.find((f) => f.name === nameIn(path));
  if (!f) throw fail('gone');
  return f;
}

export function createMockPlaces(how: string): PlacesBackend {
  const [start, wrong] = how.split('-') as [string, FailureKind | 'wait' | undefined];
  const ready = start === 'ready';
  const pictures = new Map<string, string>();
  const stopped = new Set<string>();
  const answer = <T>(value: () => T | Promise<T>, ms = 60) => new Promise<T>((done, failed) => setTimeout(() => void (async () => done(await value()))().catch(failed), ms));
  /** Only the server goes wrong. */
  const through = (a: At) => {
    if (a.ftp && wrong && wrong !== 'wait') throw fail(wrong);
  };
  const never = (a: At) => (a.ftp && wrong === 'wait' ? new Promise<never>(() => {}) : null);
  const recent = (label: string, place: string, dir: string, name: string, opened: number) => {
    const f = open(join(dir, name));
    return { ftp: place === 'nas' ? 'nas' : null, place, label, path: join(dir, name), modified: f.modified, size: f.size, opened };
  };
  const one = `${ONE}\\Werkstatt\\Zeichnungen`;
  const seed = {
    servers: [{ id: 'nas', name: 'Werkstatt-NAS', address: '192.168.1.20', user: 'werkstatt', plain: true, cert: null }],
    last: { pc: `${HOME}\\Downloads`, 'onedrive:OneDrive': one, google: `${GOOGLE}\\Zaun Huber`, nas: NAS },
    home: { nas: NAS },
    recent: [
      recent('OneDrive', 'onedrive:OneDrive', one, 'Abdeckung Lüfter.dxf', at(0, 0, 1)),
      recent('OneDrive', 'onedrive:OneDrive', one, 'Flansch DN65.dxf', at(2)),
      recent('Werkstatt-NAS', 'nas', NAS, 'lochleiste.dxf', at(9)),
      recent('Google Drive', 'google', `${GOOGLE}\\Zaun Huber`, 'Zierblech.svg', at(14)),
      recent('Werkstatt-NAS', 'nas', NAS, 'grundplatte.dxf', at(18)),
      recent('KINGSTON', 'pc', 'E:\\Teile', 'Grundplatte.dxf', at(18)),
      recent('Dieser PC', 'pc', `${HOME}\\Downloads`, 'Flansch DN65.dxf', at(28)),
    ],
  };
  const spots: Spot[] = [
    { kind: 'downloads', path: `${HOME}\\Downloads`, name: 'Downloads' },
    { kind: 'desktop', path: `${HOME}\\Desktop`, name: 'Desktop' },
    { kind: 'documents', path: `${HOME}\\Documents`, name: 'Documents' },
    ...(ready ? [{ kind: 'onedrive' as const, path: ONE, name: 'OneDrive' }] : []),
  ];
  return {
    ...(ready ? { seed: JSON.stringify(seed) } : {}),
    spots: () => answer(() => spots, 0),
    drives: () =>
      answer(() => [
        { kind: 'stick', path: 'E:\\', name: 'KINGSTON' },
        { kind: 'drive', path: 'D:\\', name: 'Daten' },
        ...(ready ? [{ kind: 'google' as const, path: GOOGLE, name: 'Google Drive' }] : []),
      ], 200),
    list: (a) => never(a) ?? answer(() => (through(a), look(a.path || NAS))),
    find: (path, words) =>
      answer(() => {
        const wanted = words.toLowerCase().split(/\s+/);
        return Object.entries(files).flatMap(([folder, list]) => (below(path, folder) ? list.filter((f) => wanted.every((w) => f.name.toLowerCase().includes(w))).map(({ holds: _, ...i }) => ({ ...i, folder })) : []));
      }, 200),
    read: (a, task, _keep, on) =>
      never(a) ??
      answer(async () => {
        through(a);
        const f = open(a.path);
        const large = f.size > 10 * kb * kb;
        for (let part = 1; large && part < 40; part++) {
          await new Promise((next) => setTimeout(next, 150));
          if (stopped.has(task)) throw fail('stopped');
          on((f.size * part) / 40);
        }
        return new TextEncoder().encode(typeof f.holds === 'string' ? f.holds : await f.holds()).buffer;
      }),
    stop: (task) => void stopped.add(task),
    kept: (a) => answer(async () => {
      const { holds } = open(a.path);
      return new TextEncoder().encode(typeof holds === 'string' ? holds : await holds()).buffer;
    }),
    picture: async (a, state, picture) => {
      const key = `${a.path}|${state}`;
      if (picture) pictures.set(key, picture);
      return pictures.get(key) ?? null;
    },
    connect: (_id, s) =>
      answer(() => {
        if (/^sftp:/i.test(s.address)) throw fail('sftp');
        if (/\s|^$/.test(s.address.trim())) throw fail('address');
        if (s.address.includes('weg')) throw fail('offline');
        if (s.address.includes('offen') && !s.plain) throw fail('plain');
        if (s.address.includes('nas') && !s.cert) throw fail('cert', Array.from({ length: 32 }, (_, i) => ((i * 37 + 11) % 256).toString(16).toUpperCase().padStart(2, '0')).join(':'));
        if (s.password === 'falsch') throw fail('login');
        return !s.plain;
      }, 300),
    forget: async () => {},
  };
}
