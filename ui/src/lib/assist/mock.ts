/**
 * A stand-in for the providers in a browser (`?ai=…`, tests and screenshots): no connection, a few
 * answers by heart. `ready`: switched on with a key accepted; `off`: as after installing; `kept`:
 * off with a key stored. `ready-offline`, `ready-key`, …: every question ends in that failure.
 * `ready-wait`: no answer ever comes. `ready-change`: only changes to a proposal fail.
 */
import type { AssistBackend, Failure, FailureKind, Model, Provider } from './backend';
import { shape, type Assumption, type Shape } from './plan';
import { kept } from '../store/kept';

const MODELS: Record<Provider, Model[]> = {
  anthropic: [{ id: 'claude-opus-5-6', name: 'Claude Opus 5.6' }, { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6' }],
  openai: [{ id: 'gpt-demo', name: 'gpt-demo' }],
  google: [{ id: 'gemini-demo-pro', name: 'Gemini Demo Pro' }],
  xai: [{ id: 'grok-demo', name: 'grok-demo' }],
  other: [{ id: 'demo', name: 'demo' }],
  local: [{ id: 'qwen-demo', name: 'qwen-demo' }],
};

const plan = (name: string, outline: Shape, cutouts: Shape[], assumptions: Assumption[], read: string[] = []) => JSON.stringify({ read, question: '', answers: [], name, outline, cutouts, assumptions, missing: [] });

function flange(hole: number, bolt: Assumption[]) {
  return plan(
    'Flansch 350',
    shape({ kind: 'circle', diameter: 350 }),
    [shape({ kind: 'circle', diameter: 100 }), shape({ kind: 'circle', diameter: hole, repeat: { kind: 'circle', count: 8, diameter: 240, start: 0, skip: [1] } })],
    bolt,
  );
}
const lug = (edge: number) =>
  plan('Lasche', shape({ kind: 'rect', width: 60, height: 120 }), [shape({ kind: 'circle', x: 30, y: edge, diameter: 11, repeat: { kind: 'row', count: 2, dy: 120 - 2 * edge } })], [
    { label: 'Löcher', reason: 'M10 plus 1 mm Luft', shape: 1, field: 'diameter' },
  ]);

/** A free shape, as a model describes one: soft corners but for the tips, hardly a level side. */
const HORSE: [number, number, number][] = [
  [34, 0, 0], [34, 40, -1], [28, 66, -1], [29, 92, -1], [16, 76, -1], [9, 46, -1], [0, 40, 0], [4, 70, -1], [18, 104, -1], [38, 114, -1], [95, 110, -1], [127, 118, -1], [150, 145, -1], [178, 168, 0],
  [182, 152, -1], [200, 118, -1], [190, 106, -1], [177, 125, -1], [164, 112, -1], [150, 68, -1], [142, 38, -1], [142, 0, 0], [133, 0, 0], [134, 35, -1], [120, 64, -1], [53, 64, -1], [42, 38, -1], [44, 0, 0],
];
const horse = () =>
  plan('Pferd', shape({ kind: 'polygon', points: HORSE.map(([x, y, r]) => ({ x, y, r })) }), [shape({ kind: 'circle', x: 100, y: 90, diameter: 8 })], [{ label: 'Aufhängeloch', reason: 'über dem Schwerpunkt', shape: 1, field: 'diameter' }]);

/** An angle with two holes and a long hole, as a drawing gives its sizes; `more`: one read that is not in the drawing. */
const angle = (more: string[], name = 'Winkel') =>
  plan(
    name,
    shape({ kind: 'polygon', points: [[0, 0], [40, 0], [40, 50], [120, 50], [120, 90], [0, 90]].map(([x, y]) => ({ x: x!, y: y!, r: 0 })) }),
    [shape({ kind: 'circle', x: 20, y: 15, diameter: 9, repeat: { kind: 'row', count: 2, dy: 25 } }), shape({ kind: 'slot', x: 87.5, y: 70, width: 35, height: 10 })],
    [],
    ['120', '75', '90', '40', '15', '20', '⌀9', '25', 'R5', '70', ...more],
  );

/** What every other photo shows: a plate with four holes, the last size read wrong until told so. */
function fromPhoto(text: string): string {
  if (/Winkel/.test(text)) return angle(/Winkel\?/.test(text) ? ['6'] : []);
  if (/bracket/i.test(text)) return angle([], 'Bracket');
  const d = /(\d+) (?:statt|instead of) 4x ⌀9/.exec(text)?.[1] ?? '9';
  return plan(
    'Platte',
    shape({ kind: 'rect', width: 200, height: 100, corner: 5 }),
    [shape({ kind: 'circle', x: 15, y: 15, diameter: Number(d), repeat: { kind: 'grid', columns: 2, rows: 2, dx: 170, dy: 70 } })],
    [{ label: 'Alle Ecken gleich', reason: 'R5 steht nur einmal', shape: 0, field: 'corner' }],
    ['200', '100', '15', 'R5', d === '9' ? '4x ⌀9' : `4x ⌀${d}`],
  );
}

function answer(text: string, photo = false): string {
  if (/Pferd|Horse/i.test(text)) return horse();
  if (photo) return fromPhoto(text);
  if (/Lasche|Lug/i.test(text)) {
    const edge = /Answer: (\d+)/.exec(text);
    return edge ? lug(Number(edge[1])) : JSON.stringify({ question: 'Wie weit sind die Löcher vom Rand weg?', answers: ['20 mm', '25 mm'] });
  }
  if (/Change to make/.test(text)) return flange(28, []);
  if (/Flansch 350/i.test(text))
    return flange(26, [
      { label: 'Löcher', reason: 'M24 plus 2 mm Luft', shape: 2, field: 'diameter' },
      { label: '350 ist das Außenmaß', reason: 'nicht die Nennweite', shape: 0, field: 'diameter' },
      { label: 'Erstes Loch', reason: 'ganz oben', shape: 2, field: 'start' },
    ]);
  const box = /(\d+)\s*[x×]\s*(\d+)/.exec(text);
  if (box) return plan('Platte', shape({ kind: 'rect', width: Number(box[1]), height: Number(box[2]) }), [], []);
  return 'Das kann ich nicht.';
}

export function createMockAssist(how: string): AssistBackend {
  const [start, fail] = how.split('-') as [string, FailureKind | 'wait' | 'change' | undefined];
  const keys: Partial<Record<Provider, string>> = start === 'ready' || start === 'kept' ? { anthropic: '7Q4A' } : {};
  if (typeof localStorage !== 'undefined' && !kept.getItem('kerf.ai')) {
    const on = start === 'ready';
    const set = on || start === 'kept';
    kept.setItem('kerf.ai', JSON.stringify({ on, provider: set ? 'anthropic' : null, models: set ? { anthropic: MODELS.anthropic[0] } : {}, accepted: set ? { anthropic: Date.now() } : {}, used: { month: '', n: 0 } }));
  }
  let stop: (() => void) | null = null;
  const refuse = (kind: FailureKind): Failure => ({ kind, detail: '' });
  return {
    keys: async () => ({ ...keys }),
    async models(p, address, key) {
      if (p === 'local' || p === 'other') {
        if (!address) throw refuse('address');
      } else if (!(key ?? keys[p]) || key === 'falsch') throw refuse('key');
      if (key) keys[p] = key.slice(-4);
      return MODELS[p];
    },
    async removeKey(p) {
      delete keys[p];
    },
    ask: (_p, _address, q) =>
      new Promise((done, failed) => {
        const kind = fail === 'change' ? (/Change to make/.test(q.text) ? 'offline' : undefined) : fail;
        const timer = kind === 'wait' ? undefined : setTimeout(() => (kind ? failed(refuse(kind)) : done(answer(q.text, !!q.photo))), 400);
        stop = () => {
          clearTimeout(timer);
          failed(refuse('cancelled'));
        };
      }),
    async cancel() {
      stop?.();
      stop = null;
    },
  };
}
