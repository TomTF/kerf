/**
 * A stand-in for Onshape in a browser (`?onshape=…`, tests and screenshots): no connection.
 * `ready`: with a key; `none`: without; `ready-offline`, `ready-limit`, …: every question ends in
 * that failure. `ready-wait`: no answer ever comes.
 */
import type { Doc, Failure, FailureKind, OnshapeBackend, Tab } from './backend';
import { COVER, HOLDER, SHAFT } from './sample';

const id = (n: number) => n.toString(16).padStart(24, '0');
const doc = (n: number, name: string, modified: string): Doc => ({ id: id(n), name, workspace: id(n + 1), modified });
const DOCS = [
  doc(0x100, 'Plasmatisch', '2026-12-22T18:20:00.000+00:00'),
  doc(0x200, 'Gartentor', '2026-12-14T09:05:00.000+00:00'),
  doc(0x300, 'Antrieb X-Achse', '2026-11-30T20:41:00.000+00:00'),
  doc(0x400, 'Werkbank', '2026-10-03T07:12:00.000+00:00'),
];
const TABS: Record<string, [Tab, unknown][]> = {
  [id(0x100)]: [[{ id: id(0x111), name: 'Halterung' }, HOLDER], [{ id: id(0x112), name: 'Abdeckung' }, COVER], [{ id: id(0x113), name: 'Welle' }, SHAFT]],
  [id(0x200)]: [[{ id: id(0x211), name: 'Part Studio 1' }, COVER]],
  [id(0x300)]: [[{ id: id(0x311), name: 'Part Studio 1' }, SHAFT]],
  [id(0x400)]: [],
};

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
  const page = (find: string, from: number) => {
    const all = DOCS.filter((d) => d.name.toLowerCase().includes(find.trim().toLowerCase()));
    return { documents: all.slice(from, from + 3), more: all.length > from + 3 };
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
        return { document: at ? null : d.name, at: at ?? { kind: 'w' as const, id: d.workspace }, tabs: TABS[d.id]!.map(([t]) => t) };
      }),
    studio: (document, _at, tab) =>
      answer(2, () => {
        const t = TABS[document]?.find(([t]) => t.id === tab);
        if (!t) throw refuse('gone');
        return t[1];
      }),
  };
}
