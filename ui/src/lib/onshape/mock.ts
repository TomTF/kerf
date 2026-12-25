/**
 * A stand-in for Onshape in a browser (`?onshape=…`, tests and screenshots): no connection.
 * `ready`: with a key; `none`: without; `ready-offline`, `ready-limit`, …: every question ends in
 * that failure. `ready-wait`: no answer ever comes.
 */
import { cam } from '../cam/wasm';
import type { Doc, Failure, FailureKind, OnshapeBackend, Tab } from './backend';
import { CLAMP, COVER, DOOR, EMPTY, FRAME, HOLDER, MOTION, MOTOR, ROOF, ROUND, SHELF, type Sample } from './sample';
import { corner, paint, see } from '../models/solid-picture';

const id = (n: number) => n.toString(16).padStart(24, '0');
const DOCS: Doc[] = [];
const TABS: Record<string, { tab: Tab; holds: Sample }[]> = {};
const PICTURES = new Map<string, Sample>();
function doc(n: number, name: string, modified: string, tabs: [name: string, holds: Sample][], cover = 0) {
  const holds = tabs.map(([name, holds], i) => {
    const picture = `mock:${n + 17 + i}`;
    PICTURES.set(picture, holds);
    return { tab: { id: id(n + 17 + i), name, picture }, holds };
  });
  TABS[id(n)] = holds;
  DOCS.push({ id: id(n), name, workspace: id(n + 1), modified: `${modified}T18:20:00.000+00:00`, picture: holds[cover]?.tab.picture ?? null });
}
doc(0x100, 'Plasmatisch', '2026-12-22', [['Halterung', HOLDER], ['Abdeckung', COVER], ['Welle', ROUND], ['Gestell', FRAME]], 3);
doc(0x200, 'Gartentor', '2026-12-14', [['Part Studio 1', DOOR]]);
doc(0x300, 'Antrieb X-Achse', '2026-11-30', [['Part Studio 1', MOTION]]);
doc(0x400, 'Spannvorrichtung', '2026-11-12', [['Part Studio 1', CLAMP]]);
doc(0x500, 'Carport', '2026-10-03', [['Part Studio 1', ROOF]]);
doc(0x600, 'Regalhalter', '2026-09-21', [['Part Studio 1', SHELF]]);
doc(0x700, 'Motorplatten', '2026-09-02', [['Part Studio 1', MOTOR]]);
doc(0x800, 'Seilwinde', '2026-08-18', [['Part Studio 1', ROUND]]);
doc(0x900, 'Werkbank', '2026-07-05', []);
doc(0xa00, 'Notizen', '2026-06-11', [['Part Studio 1', EMPTY]]);
const AT_ONCE = 8;

/** Drawn here, in the greys of Onshape's own; null without a canvas (tests). */
function draw(address: string): string | null {
  const s = PICTURES.get(address);
  if (!s || typeof document === 'undefined') return null;
  const mesh = cam.studio(s.studio)[s.cover]?.mesh;
  if (!mesh) return null;
  const [w, h] = [600, 340];
  const eye = corner();
  const sheet = document.createElement('canvas');
  [sheet.width, sheet.height] = [w, h];
  sheet.getContext('2d')!.putImageData(new ImageData(paint(see(mesh, eye, w, h, 24), eye, { lit: [214, 217, 222], shade: [92, 97, 105], edge: [20, 22, 25], chosen: [0, 0, 0] }, new Set()), w, h), 0, 0);
  return sheet.toDataURL();
}

export function createMockOnshape(how: string): OnshapeBackend {
  const [start, fail] = how.split('-') as [string, FailureKind | 'wait' | undefined];
  let key: string | null = start === 'ready' ? '7Q4A' : null;
  const refuse = (kind: FailureKind): Failure => ({ kind, detail: '' });
  const answer = <T>(calls: number, value: () => T) =>
    new Promise<{ calls: number; value: T }>((done, failed) => {
      if (fail === 'wait') return;
      setTimeout(() => {
        if (fail) return failed(refuse(fail));
        if (!key) return failed(refuse('key'));
        try {
          done({ calls, value: value() });
        } catch (e) {
          failed(e);
        }
      }, 300);
    });
  const holds = (document: string, tab: string) => {
    const t = TABS[document]?.find((t) => t.tab.id === tab);
    if (!t) throw refuse('gone');
    return t.holds;
  };
  const page = (find: string, from: number) => {
    const all = DOCS.filter((d) => d.name.toLowerCase().includes(find.trim().toLowerCase()));
    return { documents: all.slice(from, from + AT_ONCE), more: all.length > from + AT_ONCE };
  };
  return {
    key: async () => key,
    connect: async (access, secret) => {
      if (secret === 'falsch') throw refuse('key');
      key = access.trim().slice(-4);
      return answer(1, () => page('', 0));
    },
    forget: async () => {
      key = null;
    },
    documents: (find, from) => answer(1, () => page(find, from)),
    tabs: (document, at) =>
      answer(at ? 1 : 2, () => {
        const d = DOCS.find((x) => x.id === document);
        if (!d) throw refuse('gone');
        return { document: at ? null : d.name, at: at ?? { kind: 'w' as const, id: d.workspace }, tabs: TABS[d.id]!.map((t) => t.tab) };
      }),
    studio: (document, _at, tab) => answer(3, () => cam.studio(holds(document, tab).studio)),
    sketches: (document, _at, tab) => answer(1, () => cam.sketches(holds(document, tab).sketches)),
    picture: (address) => answer(1, () => draw(address)),
  };
}
