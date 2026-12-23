/**
 * "Teil beschreiben": from the operator's words to a proposal, and from there to the sketch. The
 * proposal has a sketch of its own; the operator's sketch changes only with "Übernehmen".
 */
import { draw, origin, sketchOut } from '../cam/draw.svelte';
import { locale, m } from '../i18n/i18n.svelte';
import { nav } from '../nav.svelte';
import { notice, undoAction } from '../notice.svelte';
import { sketch, SketchStore } from '../sketch/sketch.svelte';
import type { Sketch } from '../sketch/model';
import { assistBackend, failureOf, type Failure } from './backend';
import { drawPlan } from './check';
import { seek, type Seek } from './find';
import { bytesOf, readPhoto, type Photo } from './photo';
import { fieldOf, readAnswer, SCHEMA, SCHEMA_PHOTO, setField, settle, shapeAt, type Answer, type Plan } from './plan';
import { again, system, words, type Turn } from './prompt';
import { review, type Read, type Ref, type Row } from './said';
import { assist } from './settings.svelte';

/** As much as the field takes. */
export const LONGEST_TEXT = 2000;

/** Words added to those there, once and no more than the field takes. */
export function joinWords(there: string, more: string): string {
  const mine = there.trim();
  return !more || mine.split('\n').includes(more) ? there : [mine, more].filter(Boolean).join('\n').slice(0, LONGEST_TEXT);
}

/** Not answered yet after this (ms): "Dauert länger als sonst". */
const SLOW_MS = 20_000;

/** Failures before the provider took the request: they do not count against the limit. */
const NOT_SENT = new Set<Failure['kind']>(['key', 'credit', 'busy', 'offline', 'address', 'store', 'model', 'photo']);

export interface Item {
  row: Row;
  ticked: boolean;
  /** The operator put in another size: the model's reason no longer holds. */
  own?: boolean;
}

export interface Proposal {
  plan: Plan;
  /** Everything said for it, changes too: what sizes are compared with. */
  text: string;
  /** The photo it was drawn from, to compare with. */
  photo: Photo | null;
  items: Item[];
  /** Read from the photo and drawn, to compare with it. */
  read: Read[];
  said: Ref[];
  follows: Ref[];
  /** Entities of the outline and each cutout, to light one up. */
  ents: number[][];
}

/** What is being asked: a new part, or a change to a proposal. */
interface Request {
  text: string;
  photo?: Photo | null;
  turns: Turn[];
  change?: { plan: Plan; text: string };
}

/**
 * One question to the chosen provider, counted. `tries` 2: an answer that cannot be used goes back
 * once with the reason.
 */
export async function askPlan(request: Request, tries: 1 | 2, still: () => boolean = () => true): Promise<{ answer: Answer; drawn?: { sketch: Sketch; ents: number[][] } }> {
  const p = assist.provider;
  const model = p && assist.model(p);
  // Off: nothing is asked, whoever calls.
  if (!assist.usable) throw { kind: 'cancelled', detail: '' } satisfies Failure;
  if (!assistBackend || !p || !model) throw { kind: 'model', detail: '' } satisfies Failure;
  const said = words(request.text, request.turns, request.change);
  let text = said;
  for (let i = 1; ; i++) {
    assist.count(1);
    let raw: string;
    try {
      const photo = request.photo ? { schema: SCHEMA_PHOTO, photo: bytesOf(request.photo) } : { schema: SCHEMA };
      raw = await assistBackend.ask(p, assist.route(p), { model: model.id, system: system(locale.lang, !!request.photo), text, ...photo });
    } catch (e) {
      const f = failureOf(e);
      if (NOT_SENT.has(f.kind)) assist.count(-1);
      throw f;
    }
    let answer = readAnswer(raw);
    if (answer.kind === 'plan') {
      if (!request.photo) answer.plan.read = [];
      const drawn = drawPlan(answer.plan);
      if (!('why' in drawn)) return { answer, drawn };
      answer = { kind: 'bad', why: drawn.why };
    }
    if (answer.kind === 'question' || i >= tries || !still()) return { answer };
    text = again(said, raw, answer.why);
  }
}

/** Rows that say the same as one the operator has already seen: same sizes, same values. */
function same(a: Row, x: Plan, b: Row, y: Plan): boolean {
  const refs = (r: Row) => (r.kind === 'assumed' || r.kind === 'unsaid' ? r.refs : []);
  const [ra, rb] = [refs(a), refs(b)];
  if (ra.length) return ra.length === rb.length && ra.every((r, i) => r.field === rb[i]!.field && shapeAt(x, r.shape)?.kind === shapeAt(y, rb[i]!.shape)?.kind && Math.abs(fieldOf(shapeAt(x, r.shape)!, r.field) - fieldOf(shapeAt(y, rb[i]!.shape)!, r.field)) < 0.051);
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The rows after a change: what was ticked and is as it was stays ticked, in the words it had. */
export function carry(before: { plan: Plan; items: Item[] }, after: Plan, rows: Row[], change: string): Item[] {
  const fresh = review(after, change).rows;
  const out: Item[] = [];
  for (const row of rows) {
    const old = before.items.find((i) => same(i.row, before.plan, row, after));
    if (old) out.push({ row: row.kind === 'unsaid' && old.row.kind === 'assumed' ? { ...old.row, refs: row.refs } : row, ticked: old.ticked, own: old.own });
    // A number of the old words that a change replaced is no news.
    else if (row.kind !== 'unused' || fresh.some((f) => f.kind === 'unused' && f.raw === row.raw)) out.push({ row, ticked: false });
  }
  // Assumptions the model did not repeat, not ticked yet and still true.
  for (const i of before.items) {
    if (i.ticked || i.row.kind !== 'assumed' || out.some((o) => same(i.row, before.plan, o.row, after))) continue;
    if (i.row.refs.length && same(i.row, before.plan, i.row, after)) out.push(i);
  }
  return out;
}

class Describe {
  /** The panel is open in the sketch. */
  open = $state(false);
  text = $state('');
  photo = $state.raw<Photo | null>(null);
  /** The last file was no picture that can be opened. */
  noPhoto = $state(false);
  /** The photo lies large over the canvas. */
  large = $state(false);
  phase = $state<'write' | 'wait' | 'question' | 'failed' | 'limit'>('write');
  slow = $state(false);
  question = $state<{ question: string; answers: string[] } | null>(null);
  failure = $state<Failure | { kind: 'unclear'; detail: string } | null>(null);
  proposal = $state<Proposal | null>(null);
  /** The proposal is on the canvas; else it waits to be looked at. */
  shown = $state(false);
  /** The last change of a size could not be drawn: which row it was. */
  refused = $state<number | null>(null);
  /** The sketch of the proposal, only to look at. */
  readonly preview = new SketchStore();

  /** The size read from the photo that is looked for on the canvas. */
  seeking = $state.raw<Seek | null>(null);

  /** The words of a change to the proposal, while it is asked for and until it worked. */
  changing = $state<string | null>(null);
  /** The proposal takes the place of the sketch on the canvas; it stays there while a change is asked for. */
  showing = $derived(assist.usable && this.proposal !== null && this.shown && (this.phase === 'write' || this.changing !== null));
  /** DescribePanel is on the screen. */
  watched = $state(false);
  /** The photo to look at, if there is one: that of the proposal, or the one to be sent. */
  picture = $derived(this.showing ? (this.proposal?.photo ?? null) : this.open && this.phase === 'write' && !this.proposal ? this.photo : null);
  left = $derived(this.proposal?.items.filter((i) => !i.ticked).length ?? 0);

  #request: Request | null = null;
  #run = 0;
  #opened = 0;
  #from: Sketch | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.preview.tool = 'select';
  }

  /** A photo chosen, pasted or dropped: it takes the place of the one before. */
  async attach(file: Blob) {
    const mine = ++this.#opened;
    this.noPhoto = false;
    try {
      const photo = await readPhoto(file);
      if (mine === this.#opened) this.photo = photo;
    } catch {
      if (mine === this.#opened) this.noPhoto = true;
    }
  }

  /** A photo or words from the phone. The photo takes the place of the one before, words join those here. */
  accept(photo: Photo | null, text: string) {
    if (photo) {
      this.detach();
      this.photo = photo;
    }
    this.text = joinWords(this.text, text);
  }

  detach() {
    this.#opened++;
    this.photo = null;
    this.noPhoto = false;
    this.large = false;
  }

  /** "Vorschlag zeichnen". */
  start() {
    const text = this.text.trim();
    if (!text && !this.photo) return;
    this.noPhoto = false;
    this.#ask({ text, photo: this.photo, turns: [] });
  }

  /** "Etwas ändern" at the proposal. */
  change(text: string) {
    const p = this.proposal;
    if (!p || !text.trim()) return;
    this.#ask({ text: this.text.trim(), photo: p.photo, turns: [], change: { plan: $state.snapshot(p.plan) as Plan, text: text.trim() } });
  }

  /** The answer to the question asked back. */
  answer(text: string) {
    const r = this.#request;
    const q = this.question;
    if (!r || !q || !text.trim()) return;
    this.#ask({ ...r, turns: [...r.turns, { question: q.question, answer: text.trim() }] });
  }

  /** "Nochmal", and "Trotzdem zeichnen" past the limit. */
  retry() {
    if (this.#request) this.#ask(this.#request, this.phase === 'limit');
  }

  async #ask(request: Request, past = false) {
    this.#request = request;
    this.changing = request.change?.text ?? null;
    this.failure = null;
    this.question = null;
    if (assist.full && !past) {
      this.phase = 'limit';
      return;
    }
    const run = ++this.#run;
    const still = () => run === this.#run && assist.usable;
    this.phase = 'wait';
    this.slow = false;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => (this.slow = true), SLOW_MS);
    this.#from = sketch.s;
    try {
      const { answer, drawn } = await askPlan(request, 2, still);
      if (!still()) {
        // Switched off just as the answer came: not left waiting for when it is on again.
        if (run === this.#run) this.phase = 'write';
        return;
      }
      if (answer.kind === 'question') {
        this.question = { question: answer.question, answers: answer.answers };
        this.#settled('question');
      } else if (answer.kind === 'bad' || !drawn) {
        this.failure = { kind: 'unclear', detail: '' };
        this.#settled('failed');
      } else this.#propose(request, answer.plan, drawn);
    } catch (e) {
      if (run !== this.#run) return;
      this.failure = failureOf(e);
      if (this.failure.kind === 'cancelled') this.phase = 'write';
      else this.#settled('failed');
    } finally {
      if (run === this.#run) clearTimeout(this.#timer);
    }
  }

  /** The operator is where the answer shows, and has not gone on drawing meanwhile. */
  get #here(): boolean {
    return this.watched && sketch.s === this.#from;
  }

  #settled(phase: 'question' | 'failed') {
    this.phase = phase;
    const t = m().assist;
    if (!this.#here) notice.show(phase === 'question' ? t.asks : t.noProposal, { label: t.look, run: () => this.look() });
  }

  #propose(request: Request, plan: Plan, drawn: { sketch: Sketch; ents: number[][] }) {
    const before = request.change && this.proposal;
    const said = [before ? before.text : request.text, request.change?.text ?? '', ...request.turns.map((t) => t.answer)].filter(Boolean).join('\n');
    const r = review(plan, said);
    const change = [request.change?.text ?? '', ...request.turns.map((t) => t.answer)].join('\n');
    this.proposal = {
      plan,
      text: said,
      photo: request.photo ?? null,
      items: before ? carry(before, plan, r.rows, change) : r.rows.map((row) => ({ row, ticked: false })),
      read: r.read,
      said: r.said,
      follows: r.follows,
      ents: drawn.ents,
    };
    this.refused = null;
    this.changing = null;
    this.large = false;
    this.seeking = null;
    this.preview.load(drawn.sketch);
    const here = this.#here;
    this.phase = 'write';
    this.shown = here;
    if (!here) notice.show(m().assist.ready, { label: m().assist.look, run: () => this.look() });
  }

  /** Shows what came back, wherever the operator is. */
  look() {
    this.open = true;
    this.shown = true;
    sketch.pick([]);
    draw.mode = 'sketch';
    nav.sketch = true;
  }

  cancel() {
    this.#run++;
    clearTimeout(this.#timer);
    this.phase = 'write';
    void assistBackend?.cancel().catch(() => {});
  }

  /** Back to the words; a proposal stays as it is. */
  write() {
    this.phase = 'write';
    this.question = null;
    this.failure = null;
  }

  /** "Verwerfen": the words stay, and it can be had back. */
  drop() {
    const p = this.proposal;
    const text = this.text;
    this.discard();
    if (!p) return;
    const back = () => {
      // Something new was asked meanwhile: that counts.
      if (this.phase !== 'write' || this.proposal) return;
      this.proposal = p;
      this.text = text;
      this.photo = p.photo;
      this.look();
    };
    notice.show(m().assist.dropped, undoAction(back));
  }

  discard() {
    this.changing = null;
    this.large = false;
    this.seeking = null;
    this.proposal = null;
    this.shown = false;
    this.refused = null;
  }

  tick(i: number) {
    const it = this.proposal?.items[i];
    if (it) it.ticked = !it.ticked;
    this.refused = null;
  }

  /** A size changed in the list: drawn anew, and by that confirmed. Not taken if it cannot be drawn. */
  set(i: number, value: number) {
    const p = this.proposal;
    const row = p?.items[i]?.row;
    if (!p || !row || (row.kind !== 'assumed' && row.kind !== 'unsaid')) return;
    const plan = $state.snapshot(p.plan) as Plan;
    for (const r of row.refs) {
      const s = shapeAt(plan, r.shape)!;
      setField(s, r.field, value);
      const all = s.repeat.kind === 'grid' ? s.repeat.columns * s.repeat.rows : s.repeat.count;
      s.repeat.skip = s.repeat.skip.filter((k) => k < all);
    }
    settle(plan);
    const drawn = drawPlan(plan);
    if ('why' in drawn) {
      this.refused = i;
      return;
    }
    this.refused = null;
    p.plan = plan;
    p.ents = drawn.ents;
    p.items[i]!.ticked = true;
    p.items[i]!.own = true;
    this.preview.load(drawn.sketch);
  }

  /** Shows where a size read from the photo stands in the drawing; that lies free for it. */
  find(r: Read | null) {
    this.light([]);
    if (!r) return;
    this.large = false;
    this.seeking = seek(r.raw, r.shapes.flatMap((i) => this.proposal?.ents[i] ?? []));
  }

  /** Lights up the shapes a row is about. */
  light(shapes: number[]) {
    this.seeking = null;
    this.preview.sel = shapes.flatMap((i) => this.proposal?.ents[i] ?? []);
  }

  /** "Übernehmen": the proposal becomes the sketch; undo brings the old one back with its name. */
  take() {
    const p = this.proposal;
    if (!p || this.left > 0) return;
    const before = { origin: origin.sketch, name: sketchOut.name, count: sketchOut.count };
    const after = { origin: null, name: p.plan.name, count: 1 };
    const apply = (x: typeof before) => {
      origin.sketch = x.origin;
      sketchOut.name = x.name;
      sketchOut.count = x.count;
    };
    sketch.load($state.snapshot(this.preview.s) as Sketch, { back: () => apply(before), again: () => apply(after) });
    apply(after);
    sketch.tool = 'select';
    this.discard();
    this.open = false;
    this.text = '';
    this.detach();
    notice.show(m().assist.taken, undoAction(() => sketch.undo()));
  }
}

export const describe = new Describe();
