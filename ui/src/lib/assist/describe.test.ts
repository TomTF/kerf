/** The way from words to the sketch, with a provider that answers as told. */
import { beforeAll, beforeEach, describe as group, expect, it, vi } from 'vitest';
import type { AssistBackend, Failure } from './backend';

const { asked, sent, will, fake } = vi.hoisted(() => {
  const asked: string[] = [];
  /** All that went along with the words. */
  const sent: { system: string; schema: unknown; photo?: string }[] = [];
  /** What the provider answers next, and how often it was called. */
  const will: { answers: (string | Failure | 'wait')[]; calls: number; stop: (() => void) | null } = { answers: [], calls: 0, stop: null };
  const fake: AssistBackend = {
    keys: async () => (will.calls++, { anthropic: '7Q4A' }),
    models: async (_p, _a, key) => {
      will.calls++;
      if (key === 'wrong') throw { kind: 'key', detail: '' };
      return [{ id: 'claude-haiku-5-5', name: 'Haiku' }, { id: 'claude-opus-5-6', name: 'Opus' }];
    },
    removeKey: async () => void will.calls++,
    ask: (_p, _a, q) => {
      will.calls++;
      asked.push(q.text);
      sent.push(q);
      const a = will.answers.shift() ?? 'wait';
      return new Promise((done, failed) => {
        if (a === 'wait') will.stop = () => failed({ kind: 'cancelled', detail: '' });
        else if (typeof a === 'string') done(a);
        else failed(a);
      });
    },
    cancel: async () => will.stop?.(),
  };
  return { asked, sent, will, fake };
});
vi.mock('./backend', async (real) => ({ ...(await real<typeof import('./backend')>()), assistBackend: fake }));

import { notice } from '../notice.svelte';
import { sketchOut } from '../cam/draw.svelte';
import { loadCamSync } from '../cam/wasm';
import { sketch } from '../sketch/sketch.svelte';
import { describe } from './describe.svelte';
import { build } from './build';
import { drawPlan } from './check';
import { readAnswer, shape, type Assumption, type Plan, type Shape } from './plan';
import { probe } from './probe.svelte';
import { passes, SAMPLES } from './samples';
import { assist, monthOf, pickModel, reachOf, readSaved } from './settings.svelte';

const say = (outline: Shape, cutouts: Shape[] = [], assumptions: Assumption[] = []) => JSON.stringify({ question: '', answers: [], name: 'Teil', outline, cutouts, assumptions, missing: [] });
const plate = (w: number, h: number) => shape({ kind: 'rect', width: w, height: h });
const settled = () => vi.waitFor(() => expect(describe.phase).not.toBe('wait'));
const tickAll = () => describe.proposal!.items.forEach((x, i) => !x.ticked && describe.tick(i));

beforeAll(async () => {
  const fs = 'node:fs';
  const { readFileSync } = (await import(/* @vite-ignore */ fs)) as { readFileSync: (u: URL) => Uint8Array<ArrayBuffer> };
  loadCamSync(readFileSync(new URL('../wasm/pkg/kerf_wasm_bg.wasm', import.meta.url)));
});

beforeEach(async () => {
  will.answers = [];
  asked.length = 0;
  sent.length = 0;
  assist.choose('anthropic');
  assist.setOn(true);
  assist.setLimit(100);
  await assist.check('anthropic');
  describe.cancel();
  describe.discard();
  describe.watched = true;
  describe.text = '';
  describe.detach();
  will.calls = 0;
});

async function propose(text: string, ...with_: typeof will.answers) {
  will.answers = with_;
  describe.text = text;
  describe.start();
  await settled();
}

group('settings', () => {
  it('reads what was saved, and leaves out what is not right', () => {
    expect(readSaved(null).on).toBe(false);
    expect(readSaved('{kaputt').on).toBe(false);
    const s = readSaved(JSON.stringify({ on: 'ja', provider: 'nobody', limit: 0, models: { openai: { id: 'a' }, xai: 3 }, accepted: { openai: 'x', xai: 5 }, used: { month: '2026-12', n: -1 } }));
    expect(s).toMatchObject({ on: false, provider: null, limit: 100, models: { openai: { id: 'a', name: 'a' } }, accepted: { xai: 5 }, used: { month: '', n: 0 } });
  });
  it('counts by month', () => {
    const now = new Date(2030, 0, 31);
    assist.count(1, now);
    expect(assist.used(now)).toBe(1);
    expect(assist.used(new Date(2030, 1, 1))).toBe(0);
    expect(monthOf(now)).toBe('2030-01');
  });
  it('starts with the strongest model, and with any if none is known', () => {
    expect(assist.model('anthropic')?.id).toBe('claude-opus-5-6');
    expect(pickModel('openai', ['gpt-9-mini', 'gpt-9', 'o9'].map((id) => ({ id, name: id })))?.id).toBe('gpt-9');
    expect(pickModel('local', [{ id: 'x', name: 'x' }])?.id).toBe('x');
    expect(pickModel('local', [])).toBeNull();
  });
  it('tells this computer, the own network and the internet apart', () => {
    expect(['localhost:11434', 'http://127.0.0.1:1', 'http://[::1]:1'].map(reachOf)).toEqual(['here', 'here', 'here']);
    expect(['192.168.1.5', 'http://werkstatt:11434', 'nas.local', '172.20.0.1'].map(reachOf)).toEqual(['network', 'network', 'network', 'network']);
    expect(['https://api.example.com/v1', '172.32.0.1', 'http://'].map(reachOf)).toEqual(['internet', 'internet', 'internet']);
  });
  it('keeps the old key when a new one is refused, and drops one that no longer holds', async () => {
    expect(await assist.check('anthropic', { key: 'wrong' })).toBe(false);
    expect(assist.failure?.kind).toBe('key');
    expect(assist.usable).toBe(true);
    assist.refuse('anthropic');
    expect(assist.usable).toBe(false);
  });
});

group('switched off', () => {
  it('asks nobody, calls off a question in progress and hides a proposal', async () => {
    await propose('Platte 200 x 100', say(plate(200, 100)));
    expect(describe.showing).toBe(true);
    describe.write();
    describe.text = 'Platte 10 x 10';
    describe.start();
    expect(describe.phase).toBe('wait');
    assist.setOn(false);
    await settled();
    expect(describe.showing).toBe(false);
    const before = will.calls;
    describe.start();
    await settled();
    await probe.start();
    expect(assist.usable).toBe(false);
    expect(will.calls).toBe(before);
  });
});

group('describe', () => {
  it('takes a proposal only when every row is ticked, and undo brings the old sketch back', async () => {
    sketch.load(build(plan(plate(30, 30))).sketch);
    sketchOut.name = 'Alt';
    const old = JSON.stringify(sketch.s);
    await propose('Platte 200 x 100, Loch in der Mitte', say(plate(200, 100), [shape({ kind: 'circle', x: 100, y: 50, diameter: 12 })]));
    expect(describe.showing).toBe(true);
    expect(JSON.stringify(sketch.s)).toBe(old);
    expect(describe.left).toBeGreaterThan(0);
    describe.take();
    expect(JSON.stringify(sketch.s)).toBe(old);
    tickAll();
    describe.take();
    expect(sketchOut.name).toBe('Teil');
    expect(sketch.s.ents.some((e) => e.kind === 'circle')).toBe(true);
    expect(sketch.open).toBe(0);
    sketch.undo();
    expect(JSON.stringify(sketch.s)).toBe(old);
    expect(sketchOut.name).toBe('Alt');
  });

  it('draws a changed size anew and ticks it, refuses one that cannot be', async () => {
    await propose('Platte 200 x 100, Loch in der Mitte', say(plate(200, 100), [shape({ kind: 'circle', x: 100, y: 50, diameter: 12 })]));
    const i = describe.proposal!.items.findIndex((x) => x.row.kind === 'unsaid' && x.row.refs[0]?.field === 'diameter');
    expect(i).toBeGreaterThanOrEqual(0);
    describe.set(i, 150);
    expect(describe.refused).toBe(i);
    expect(describe.proposal!.plan.cutouts[0]!.diameter).toBe(12);
    expect(describe.proposal!.items[i]!.ticked).toBe(false);
    describe.set(i, 40);
    expect(describe.refused).toBeNull();
    expect(describe.proposal!.plan.cutouts[0]!.diameter).toBe(40);
    expect(describe.proposal!.items[i]!.ticked).toBe(true);
  });

  it('gives an answer that cannot be drawn back once, with the reason', async () => {
    const outside = say(plate(200, 100), [shape({ kind: 'circle', x: 400, y: 50, diameter: 12 })]);
    const used = assist.used();
    await propose('Platte 200 x 100', outside, say(plate(200, 100)));
    expect(describe.showing).toBe(true);
    expect(asked[1]).toContain('Some cutouts lie outside the outline.');
    expect(assist.used()).toBe(used + 2);
    describe.discard();
    await propose('Platte 200 x 100', outside, 'nichts');
    expect(describe.failure?.kind).toBe('unclear');
    expect(describe.text).toBe('Platte 200 x 100');
  });

  it('sends the answer to a question along', async () => {
    await propose('Lasche', JSON.stringify({ question: 'Wie breit?', answers: ['60', '80'] }));
    expect(describe.question).toEqual({ question: 'Wie breit?', answers: ['60', '80'] });
    will.answers = [say(plate(60, 120))];
    describe.answer('60 breit, 120 lang');
    await settled();
    expect(asked[1]).toContain('Wie breit?');
    expect(asked[1]).toContain('60 breit, 120 lang');
    // Said in the answer: nothing to ask about.
    expect(describe.proposal!.items.filter((x) => x.row.kind === 'unsaid')).toEqual([]);
  });

  it('counts only what a provider took, and stops at the limit until told otherwise', async () => {
    const used = assist.used();
    await propose('Platte 200 x 100', { kind: 'offline', detail: '' });
    expect(describe.failure?.kind).toBe('offline');
    expect(assist.used()).toBe(used);
    assist.count(1);
    assist.setLimit(1);
    describe.start();
    await settled();
    expect(describe.phase).toBe('limit');
    will.answers = [say(plate(200, 100))];
    describe.retry();
    await settled();
    expect(describe.showing).toBe(true);
  });

  it('leaves the proposal where it is while a change is asked for, and when it fails', async () => {
    await propose('Platte 200 x 100', say(plate(200, 100)));
    will.answers = [{ kind: 'offline', detail: '' }];
    describe.change('220 statt 200');
    expect(describe.phase).toBe('wait');
    expect(describe.showing).toBe(true);
    await settled();
    expect(describe.failure?.kind).toBe('offline');
    expect(describe.showing).toBe(true);
    describe.write();
    expect(describe.changing).toBe('220 statt 200');
    expect(describe.proposal!.plan.outline.width).toBe(200);
  });

  it('a discarded proposal can be had back', async () => {
    await propose('Platte 200 x 100', say(plate(200, 100)));
    describe.drop();
    expect(describe.showing).toBe(false);
    notice.current!.action!.run();
    expect(describe.showing).toBe(true);
  });

  it('waits to be looked at when the operator is elsewhere or drew on', async () => {
    describe.watched = false;
    await propose('Platte 200 x 100', say(plate(200, 100)));
    expect(describe.showing).toBe(false);
    describe.look();
    expect(describe.showing).toBe(true);
  });

  it('is called off without a trace', async () => {
    describe.text = 'Platte 200 x 100';
    describe.start();
    describe.cancel();
    await Promise.resolve();
    expect(describe.phase).toBe('write');
    expect(describe.failure).toBeNull();
    expect(describe.text).toBe('Platte 200 x 100');
  });

  it('keeps ticks over a change that leaves the size alone', async () => {
    const hole = (d: number) => shape({ kind: 'circle', x: 100, y: 50, diameter: d });
    await propose('Platte 200 x 100, Loch in der Mitte', say(plate(200, 100), [hole(12)]));
    tickAll();
    will.answers = [say(plate(220, 100), [{ ...hole(12), x: 110 }])];
    describe.change('220 statt 200');
    await settled();
    const of = (f: string) => describe.proposal!.items.find((x) => x.row.kind === 'unsaid' && x.row.refs[0]?.field === f);
    expect(of('diameter')?.ticked).toBe(true);
    expect(asked[1]).toContain('220 statt 200');
  });
});

function plan(outline: Shape, cutouts: Shape[] = []): Plan {
  const a = readAnswer(say(outline, cutouts));
  if (a.kind !== 'plan') throw new Error(JSON.stringify(a));
  return a.plan;
}

group('sample parts', () => {
  const at = (de: string) => SAMPLES.find((s) => s.text.de.startsWith(de))!;
  it('take the right drawing and no other', () => {
    const corner = shape({ kind: 'circle', x: 15, y: 15, diameter: 9, repeat: { kind: 'grid', columns: 2, rows: 2, dx: 170, dy: 70 } });
    const s = at('Platte 200 x 100, 4');
    expect(passes(s, { kind: 'plan', plan: plan(plate(200, 100), [corner]) })).toBe(true);
    expect(passes(s, { kind: 'plan', plan: plan(plate(100, 200), []) })).toBe(false);
    expect(passes(s, { kind: 'question', question: '?', answers: [] })).toBe(false);
    expect(passes(at('Eine rechteckige'), { kind: 'question', question: '?', answers: [] })).toBe(true);
  });
  it('know the area of shapes a box does not tell apart', () => {
    const poly = (...ps: [number, number, number?][]) => plan(shape({ kind: 'polygon', points: ps.map(([x, y, r]) => ({ x, y, r: r ?? 0 })) }));
    expect(passes(at('Winkel in L'), { kind: 'plan', plan: poly([0, 0], [100, 0], [100, 30], [30, 30], [30, 80], [0, 80]) })).toBe(true);
    expect(passes(at('Winkel in L'), { kind: 'plan', plan: plan(plate(100, 80)) })).toBe(false);
    expect(passes(at('Knotenblech'), { kind: 'plan', plan: poly([0, 0], [150, 0], [0, 100]) })).toBe(true);
    const r = 50 / Math.sqrt(3);
    const hex = plan(shape({ kind: 'polygon', points: [0, 60, 120, 180, 240, 300].map((a) => ({ x: r * Math.cos((a * Math.PI) / 180), y: r * Math.sin((a * Math.PI) / 180), r: 0 })) }), [shape({ kind: 'circle', x: 0, y: 0, diameter: 20 })]);
    expect(passes(at('Sechskant'), { kind: 'plan', plan: hex })).toBe(true);
  });
});

group('drawn or not', () => {
  const why = (p: Plan) => {
    const d = drawPlan(p);
    return 'why' in d ? d.why : null;
  };
  const hole = (x: number, y: number, diameter: number) => shape({ kind: 'circle', x, y, diameter });
  it('refuses cutouts over the edge, over each other and an outline that crosses itself', () => {
    expect(why(plan(plate(200, 100), [hole(100, 50, 90)]))).toBeNull();
    for (const d of [100, 110, 150]) expect(why(plan(plate(200, 100), [hole(100, 50, d)])), `hole ${d}`).not.toBeNull();
    expect(why(plan(plate(200, 100), [hole(100, 50, 250)]))).not.toBeNull();
    expect(why(plan(plate(200, 100), [hole(50, 50, 40), hole(80, 50, 40)]))).not.toBeNull();
    expect(why(plan(plate(200, 100), [hole(50, 50, 40), hole(50, 50, 20)]))).not.toBeNull();
    const bow = [[0, 0], [100, 80], [100, 0], [0, 80]].map(([x, y]) => ({ x: x!, y: y!, r: 0 }));
    expect(why(plan(shape({ kind: 'polygon', points: bow })))).not.toBeNull();
  });
  it('takes 100 points without a long wait', () => {
    const points = Array.from({ length: 100 }, (_, i) => {
      const a = (i / 100) * 2 * Math.PI;
      const r = i % 2 ? 180 : 200;
      return { x: Math.round(r * Math.cos(a) * 10) / 10, y: Math.round(r * Math.sin(a) * 10) / 10, r: 0 };
    });
    const p = plan(shape({ kind: 'polygon', points }));
    const t = performance.now();
    expect(why(p)).toBeNull();
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

group('the sketch', () => {
  it('opened anew keeps nothing of the one before', () => {
    sketch.load({ ...build(plan(plate(30, 30))).sketch, holes: true });
    expect(sketch.s.holes).toBe(true);
    sketch.load(build(plan(plate(40, 40))).sketch);
    expect(sketch.s.holes).toBeUndefined();
    sketch.undo();
    expect(sketch.s.holes).toBe(true);
  });
});

group('a photo', () => {
  const photo = { url: 'data:image/jpeg;base64,/9j/AA', width: 4, height: 3 };
  const seen = (read: string[], w = 200) => JSON.stringify({ ...(JSON.parse(say(plate(w, 100))) as object), read });

  it('goes along, alone or with words, again with every change, and is there to compare with', async () => {
    describe.photo = photo;
    await propose('', seen(['200', '100']));
    expect(sent[0]).toMatchObject({ photo: '/9j/AA', schema: { required: expect.arrayContaining(['read']) as string[] } });
    expect(sent[0]!.system).toContain('"read"');
    expect(asked[0]).toBe('Description: none, see the photo');
    expect(describe.proposal!.photo).toBe(photo);
    expect(describe.proposal!.items).toEqual([]);
    expect(describe.proposal!.read.map((r) => r.raw)).toEqual(['200', '100']);
    will.answers = [seen(['280', '100', '35'], 280)];
    describe.change('Auf dem Foto steht 280 statt 200');
    await settled();
    expect(sent[1]!.photo).toBe('/9j/AA');
    // The one put right was said by the operator; one the drawing does not show has to be ticked.
    expect(describe.proposal!.read.map((r) => r.raw)).toEqual(['100']);
    expect(describe.proposal!.items).toMatchObject([{ row: { kind: 'read', raw: '35' }, ticked: false }]);
    describe.tick(0);
    describe.take();
    expect(describe.photo).toBeNull();
  });

  it('is not spoken of without one, and sizes "read" from none do not count', async () => {
    await propose('Platte 200 x 100', seen(['55']));
    expect(sent[0]!.photo).toBeUndefined();
    expect(sent[0]!.system).not.toContain('"read"');
    expect(describe.proposal!.items).toEqual([]);
  });

  it('a model that takes none: not counted, words and photo stay', async () => {
    const before = assist.used();
    describe.photo = photo;
    await propose('Platte', { kind: 'photo', detail: '' });
    expect(describe.failure?.kind).toBe('photo');
    expect(assist.used()).toBe(before);
    expect(describe.photo).toBe(photo);
  });

  it('comes back with a proposal had back', async () => {
    describe.photo = photo;
    await propose('', seen(['200', '100']));
    describe.drop();
    describe.detach();
    notice.current?.action?.run();
    expect(describe.photo).toBe(photo);
  });
});
