/**
 * The tool "Bemaßen" (Design-Konzept 22): what was tapped, which size that gives, the number as
 * it is typed, and what stands in its way. The side column shows it (DimSide.svelte), the canvas
 * lights it up. A number tapped with "Auswählen" opens here as well.
 */
import { notice, undoAction } from '../notice.svelte';
import { entryValue, press, type Entry, type Key } from '../keypad';
import { decimalSign, num } from '../i18n/format';
import { m } from '../i18n/i18n.svelte';
import { against, anyBetween, choiceOf, existing, firstChoice, follows, isPoint, keptValue, mayBeZero, measured, mover, ownGauge, pairGauge, pairOf, same, shown, type Choice, type Gauge, type Pair, type SizeCon } from './measure';
import { alike, entity, isHelp, type Con, type Sketch } from './model';
import { cornerName, cornerWhich, known, leads, lineName, nameOf } from './measure';
import { sketch } from './sketch.svelte';
import type { Asked } from './dimscene';

const FRESH: Entry = { text: '', fresh: true };

/** A number that did not go, kept while something in its way is changed. */
interface Waiting {
  g: Gauge;
  id: number | null;
  typed: number;
}

export class Dimming {
  /** One target, or two to measure between: elements, or corners by their point. */
  targets = $state.raw<number[]>([]);
  /** Between two targets: which way, and to where. */
  choice = $state.raw<Choice>({ dir: 'x', rim: false, outer: false });
  /** The size that is changed; null for a new one. */
  id = $state<number | null>(null);
  /** A size without a pair of targets of its own (an angle to the horizontal, an opening). */
  #single = $state.raw<Gauge | null>(null);
  entry = $state.raw<Entry>(FRESH);
  /** Taken over, or opened by its number: the next tap starts a new size. */
  done = $state(false);
  /** Opened by its number, nothing done to it yet. */
  opened = $state(false);
  /** The two tapped last have no size between them. */
  none = $state(false);
  /** Two targets equally near to the finger: which one. */
  between = $state.raw<number[]>([]);
  /** What stands against the number typed; empty when nothing was found. */
  #failed = $state.raw<number[] | null>(null);
  #waiting = $state.raw<Waiting | null>(null);
  /** Moved by hand last: the hint offers the way back. */
  moved = $state.raw<{ id: number; pat?: 'step' | 'dx' | 'dy' | 'd' | 'n' } | null>(null);

  #s = $derived($state.snapshot(sketch.s) as Sketch);

  pair = $derived<Pair | null>(this.targets.length === 2 && this.targets.every((t) => entity(sketch.s, t) || isPoint(sketch.s, t)) ? pairOf(sketch.s, this.targets[0]!, this.targets[1]!) : null);

  /** The size meant, as large as it is now. */
  gauge = $derived.by<Gauge | null>(() => {
    const s = sketch.s;
    if (this.#single) return entity(s, this.#single.e) ? measured(s, this.#single) : null;
    if (this.pair) return pairGauge(s, this.pair, this.choice);
    return this.targets.length === 1 ? ownGauge(s, this.targets[0]!) : null;
  });

  /** Anything is open: the side column belongs to it. */
  active = $derived(this.targets.length > 0 || this.between.length > 0);

  /** The sizes a new one follows from already, null when it can be set. */
  derived = $derived.by<number[] | null>(() => (this.gauge && this.id === null && !this.#s.rough ? follows(this.#s, this.gauge) : null));
  /** It stands in brackets in the drawing. */
  bracket = $derived(!!this.gauge && !!sketch.s.follow?.some((c) => 'value' in c && same(c, this.gauge!)));

  value = $derived(entryValue(this.entry.text));
  /** Degrees instead of mm. */
  degrees = $derived(this.gauge?.kind === 'between' || this.gauge?.kind === 'angle');
  /** What the size is now, as typed. */
  now = $derived(this.gauge ? shown(sketch.s, this.gauge) : 0);
  /** The number typed can be a size. */
  good = $derived.by(() => {
    const [g, v] = [this.gauge, this.value];
    if (!g || !Number.isFinite(v)) return false;
    if (this.degrees) return v >= 0 && v <= (g.kind === 'between' ? 180 : g.kind === 'angle' && entity(sketch.s, g.e)?.kind === 'line' ? 90 : 360);
    return keptValue(sketch.s, g, v) > (mayBeZero(g) ? -1e-9 : 0.04) && v <= 5000;
  });
  typed = $derived(!this.entry.fresh && this.entry.text !== '');
  /** The number as typed, without a comma nothing follows. */
  text = $derived(this.entry.text.replace(/[,.]$/, ''));
  /** Holes that lie over each other have no rim to measure to. */
  overlap = $derived(!!this.gauge && this.gauge.kind === 'span' && !!this.gauge.rim && this.gauge.value < 0.05);

  /** Which of the two moves when the number changes. */
  mover = $derived.by<number | null>(() => {
    const g = this.gauge;
    if (!g || !('f' in g) || this.derived || this.overlap) return null;
    const w = mover(this.#s, g, this.id ?? undefined);
    return w && g[w];
  });

  /** What stands against the number, as conditions of the sketch. */
  failed = $derived<Con[] | null>(this.#failed && this.#failed.flatMap((id) => sketch.s.cons.find((c) => c.id === id) ?? []));
  /** The only size so far: the whole sketch changes with it. */
  leads = $derived(!!this.gauge && !this.derived && leads(this.#s, this.gauge, this.id ?? undefined));
  /** It went only with a side turned round. */
  #turned = $state(false);
  /** A number is remembered while something in its way is changed. */
  waiting = $derived(this.#waiting !== null && this.#failed === null);

  /** The size as the canvas draws it. */
  open = $derived.by<{ asked: Asked; id: number | null } | null>(() => {
    const g = this.gauge;
    if (!g) return null;
    const deg = this.degrees ? '°' : '';
    const sign = g.kind === 'radius' ? (entity(sketch.s, g.e)?.kind === 'circle' ? '⌀' : 'R') : '';
    if (this.derived) return { asked: { g, text: `(${sign}${num(this.now, 1)}${deg})`, look: 'follows' }, id: null };
    if (this.overlap) return null;
    const text = this.typed ? `${sign}${this.text}${deg}` : this.id !== null ? `${sign}${num(this.now, 1)}${deg}` : `${sign}? ${deg || 'mm'}`;
    return { asked: { g, text, look: this.typed || this.id !== null ? 'chosen' : 'ask' }, id: this.id };
  });

  /** Everything put down. */
  reset() {
    this.targets = [];
    this.between = [];
    this.#single = null;
    this.id = null;
    this.entry = FRESH;
    this.done = false;
    this.opened = false;
    this.none = false;
    this.#failed = null;
    this.#waiting = null;
    this.moved = null;
  }

  /** The number typed is taken where it goes; a value it does not go with stays open. True when there is none left. */
  #leave(): boolean {
    if (!this.typed) return true;
    if (!this.good) return !this.entry.text;
    const g = this.gauge!;
    const t = m().draw.sketch.dim;
    const text = this.open!.asked.text;
    if (!this.apply()) return false;
    const what = g.kind === 'radius' ? text : `${text}${this.degrees ? '' : ' mm'}`;
    notice.show(this.#turned ? t.takenTurned(what) : sketch.grew ? t.takenAll(what) : t.taken(what), undoAction(() => sketch.undo()));
    return true;
  }

  /** Puts the size away, taking over what was typed; false when that does not go: it stays open. */
  close(): boolean {
    if (!this.active) return true;
    if (!this.#leave()) return false;
    this.reset();
    return true;
  }

  /** Another tool: a number typed is taken; false when it does not go. One that cannot be a size is dropped. */
  part(): boolean {
    if (this.typed && !this.good) this.wipe();
    return this.close();
  }

  /** A target by its name: "Ecke rechts oben", "Loch", "Linie links". */
  name(id: number): string {
    const t = m().draw.sketch.dim;
    const e = entity(sketch.s, id);
    if (!e) return t.cornerWhich(t.corner[cornerName(sketch.s, id) ?? 'corner'], cornerWhich(sketch.s, id));
    if (e.kind === 'line') return isHelp(e) ? t.helpLine : t.line[lineName(sketch.s, id)];
    return e.kind === 'circle' ? t.hole : t.arc;
  }

  /** A size by its name; `full` says which way it goes, where the side column does not show it. */
  called(g: Gauge | SizeCon, full = false): string {
    const t = m().draw.sketch.dim;
    const lines = 'f' in g && g.kind !== 'between' ? [g.e, g.f].filter((id) => entity(sketch.s, id)?.kind === 'line') : [];
    return `${t.name[nameOf(sketch.s, g)]}${lines.length === 1 ? t.at[lineName(sketch.s, lines[0]!)] : ''}${full && g.kind === 'span' ? t.along[g.dir] : ''}`;
  }

  /** The line above the drawing: what the tool waits for. */
  say(): string {
    const t = m().draw.sketch.dim;
    if (this.none) return t.none;
    if (this.between.length) return t.which;
    if (!this.active) return t.start;
    if (this.failed) return this.failed.length ? t.against(this.text) : t.notAtAll(this.text);
    if (this.waiting) return t.again(num(this.#waiting!.typed, 2));
    if (this.derived) return t.fixed;
    if (this.overlap) return t.overlaps;
    if (!this.gauge) return t.second(this.name(this.targets[0]!));
    if (this.typed) return this.good ? t.typed : this.value > 1 ? t.tooMuch : t.tooLittle;
    if (this.opened) return t.edit;
    if (this.done && this.id !== null) return this.#turned ? t.turned : sketch.grew ? t.grew : t.next;
    if (this.leads) return this.targets.length === 1 && !this.done ? t.firstOwn : t.first;
    const w = this.mover;
    const g = this.gauge;
    if (w === null || !('f' in g)) return this.targets.length === 1 ? t.own : t.enter;
    const kind = (id: number) => { const e = entity(sketch.s, id); return !e ? ('corner' as const) : e.kind === 'line' ? ('line' as const) : ('hole' as const); };
    const [k, other] = [kind(w), kind(w === g.e ? g.f : g.e)];
    return `${t.enter} ${k === other ? (w === g.e ? t.moves.first[k] : t.moves.second[k]) : t.moves.one[k]}`;
  }

  /** A tap: on one target, on two equally near (`ids`), or on nothing. */
  tap(ids: number[]) {
    if (!this.#leave()) return;
    this.moved = null;
    if (!ids.length) return this.reset();
    if (ids.length > 1) {
      if (this.done) this.reset();
      this.between = ids;
      return;
    }
    this.take(ids[0]!);
  }

  /** The target meant. */
  take(id: number) {
    this.between = [];
    this.moved = null;
    const first = this.targets.length === 1 && !this.done && !this.#single ? this.targets[0]! : null;
    if (first === id) return;
    const pair = first === null ? null : pairOf(sketch.s, first, id);
    this.reset();
    this.none = first !== null && !pair;
    if (!pair) {
      this.targets = [id];
      const g = ownGauge(sketch.s, id);
      this.id = (g && existing(sketch.s, g)?.id) ?? null;
      return;
    }
    this.targets = [pair.e, pair.f];
    const there = anyBetween(sketch.s, pair);
    this.choice = there ? choiceOf(there) : firstChoice(sketch.s, pair);
    const other = there ? null : known(sketch.s, pair, pairGauge(sketch.s, pair, this.choice));
    if (other) return this.show(other);
    // Measured the other way round it is the same size.
    this.id = there?.id ?? null;
  }

  /** A number tapped: that size opens. */
  show(c: SizeCon) {
    if (!this.#leave()) return;
    this.reset();
    this.#show(c);
    this.opened = true;
  }
  #show(c: Gauge | SizeCon) {
    this.targets = 'f' in c ? [c.e, c.f] : [c.e];
    this.#single = c.kind === 'angle' ? c : null;
    this.choice = choiceOf(c);
    this.id = 'id' in c && sketch.s.cons.some((x) => x.id === c.id) ? (c.id as number) : null;
    this.entry = FRESH;
    this.done = true;
    this.none = false;
    this.#failed = null;
  }

  /** "Waagrecht · Senkrecht · Direkt": the same two, another way; a size that is there already opens. */
  setDir(dir: Choice['dir']) {
    this.#turn({ ...this.choice, dir }, false);
  }
  /** "Mitte zu Mitte · Rand zu Rand": the size that is open is measured the other way from now on. */
  setRim(rim: boolean) {
    this.#turn({ ...this.choice, rim }, true);
  }
  setOuter(outer: boolean) {
    this.#turn({ ...this.choice, outer }, true);
  }
  #turn(to: Choice, keep: boolean) {
    this.choice = to;
    this.#failed = null;
    const there = this.pair && existing(sketch.s, pairGauge(sketch.s, this.pair, to));
    if (there) this.id = there.id;
    else if (!keep) this.id = null;
    this.entry = FRESH;
  }

  /** What one of the ways measures now (as typed), for its button; null where rims overlap. */
  value4(to: Partial<Choice>): number | null {
    if (!this.pair) return null;
    const g = pairGauge(sketch.s, this.pair, { ...this.choice, ...to });
    return g.kind === 'span' && g.rim && g.value < 0.05 ? null : shown(sketch.s, g);
  }

  /** The number typed is wiped, the size stays open: what undo takes back first. */
  wipe() {
    this.entry = FRESH;
    this.#failed = null;
    this.#waiting = null;
  }

  key(k: Key) {
    if (this.derived || this.overlap || !this.gauge) return;
    // After a number that did not go a digit starts a new one, ⌫ still takes back one at a time.
    if (this.#failed && k !== 'del') this.entry = FRESH;
    this.#failed = null;
    // Another number for the same size: the one that did not go is given up.
    if (this.#waiting && same(this.#waiting.g, this.gauge)) this.#waiting = null;
    this.moved = null;
    sketch.message = null;
    this.entry = press(this.entry, k, { int: false, signed: false, sep: decimalSign() });
  }

  /** "Übernehmen". False when the number does not go: then `failed` says what stands against it. */
  apply(): boolean {
    const g = this.gauge;
    if (!g || !this.good) return false;
    notice.dismiss();
    const typed = this.value;
    this.#turned = false;
    if (!this.#put(g, typed, this.id)) return false;
    this.entry = FRESH;
    this.done = true;
    this.opened = false;
    this.none = false;
    this.id = existing(sketch.s, g)?.id ?? null;
    this.#retry();
    return true;
  }

  #put(g: Gauge, typed: number, id: number | null): boolean {
    const v = keptValue(sketch.s, g, typed);
    if (sketch.setGauge(g, v, id ?? undefined)) {
      this.#failed = null;
      return true;
    }
    if (sketch.message === 'conflict') {
      sketch.message = null;
      const by = against(this.#s, g, v, id ?? undefined);
      // Nothing stands against it: then it goes, even if a side turns round.
      if (!by.length && sketch.setGauge(g, v, id ?? undefined, true)) {
        this.#turned = true;
        this.#failed = null;
        return true;
      }
      sketch.message = null;
      this.#failed = by;
      this.#waiting = { g, id, typed };
    }
    return false;
  }

  /** The number that did not go before is tried again. */
  #retry() {
    const w = this.#waiting;
    if (!w) return;
    const g = measured(sketch.s, w.g);
    const id = w.id !== null && sketch.s.cons.some((c) => c.id === w.id) ? w.id : null;
    this.#waiting = null;
    this.#show({ ...g, ...(id === null ? {} : { id }) } as Gauge | SizeCon);
    if (this.#put(g, w.typed, id)) {
      this.id = existing(sketch.s, g)?.id ?? null;
      notice.show(m().draw.sketch.dim.nowGoes(this.open ? this.open.asked.text : num(w.typed, 1)), undoAction(() => sketch.undo()));
    } else this.entry = { text: num(w.typed, 2).replace(/\s/g, ''), fresh: false };
  }

  /** "ändern ›" at a size in the way, "lösen ›" at a condition. */
  change(c: Con) {
    if (!('value' in c)) {
      sketch.removeCon(c.id);
      return this.#retry();
    }
    this.#show(c);
  }

  /** "löschen ›" at a size this one follows from: then it can be typed. */
  free(c: Con) {
    const g = this.gauge;
    if (g && this.bracket) sketch.setFollow(g, false);
    sketch.removeCon(c.id);
    this.done = false;
  }

  /** "In Klammern anzeigen", or no longer. */
  setBracket(on: boolean) {
    if (this.gauge) sketch.setFollow(this.gauge, on);
    if (on) this.reset();
  }

  /** "Maß löschen". */
  remove() {
    const id = this.id;
    if (id === null) return;
    const text = this.open?.asked.text ?? '';
    this.reset();
    sketch.removeCon(id);
    notice.show(m().draw.sketch.dim.removed(text), undoAction(() => sketch.undo()));
  }

  /** The sketch changed elsewhere (undo, an element removed): what is gone is put down. */
  check() {
    const there = (t: number) => entity(sketch.s, t) || isPoint(sketch.s, t);
    if (!this.targets.every(there)) return this.reset();
    if (this.id !== null && !sketch.s.cons.some((c) => c.id === this.id)) this.id = null;
    if (this.id === null && this.gauge && !this.#failed) this.id = existing(sketch.s, this.gauge)?.id ?? null;
  }

  /** Elements lit up: the targets, of a round those held equal as well. */
  lit = $derived.by<number[]>(() => {
    if (this.between.length) return this.between.filter((t) => entity(sketch.s, t));
    const own = this.targets.filter((t) => entity(sketch.s, t));
    return own.length === 1 && this.targets.length === 1 && this.gauge?.kind === 'radius' ? alike(sketch.s, own[0]!) : own;
  });
}

export const dimming = new Dimming();
