/**
 * The sketch being drawn, with undo and redo. Every change goes through `change()`: it is
 * applied to a copy, solved, and kept only if all conditions can still hold.
 */
import { addCon, alike, overCap, roomFor, addEnt, addPoint, between, emptySketch, entity, gap, length, slope, mergePoints, point, possible, radius, removeEnt, repair, type ConKind, type New, type Con, type Lay, type Pattern, type PatternSize, type CornerCut, type PatternKind as AnyKind, type Path, type RowDir, type Sketch } from './model';
import { applyFix, circleAt, dissolve, keepFirst, makePattern, placeAtEdge, placeOnCircle, remapSkip, repeatable, reach, rowAxis, total, type Fix } from './pattern';
import { fits, likeCorners, setCorner, sidesAt } from './corners';
import { dropMirror, makeMirror, mirrorable, type Axis } from './mirror';
import { leads, putGauge, same, settle as settleGauge, type Gauge } from './measure';
import { settle, typed } from './sizes';
import { freedom, solve } from './solve';
import { refOf } from './holes';
import type { Round } from './contour';
import { put, scale } from './hand';
import type { Read } from './stroke';
import { draftOf, mark, type Trial } from './trial';
import { trim, type Piece } from './trim';
import { addCorner, contourAt, makeFree, placeAt, removeCorner, resize, soften } from './free';
import { kept } from '../store/kept';

/** `path`: a free contour, corner by corner. `dim`: "Bemaßen", a size of one element or between two (dim.ts). `trim`: "Kürzen" (trim.ts). `free`: "Freihand" (stroke.ts). */
export type Tool = 'select' | 'line' | 'rect' | 'circle' | 'arc' | 'path' | 'dim' | 'trim' | 'free';

/** What "Wiederholen" makes; a mirror is none of them. */
type PatternKind = Exclude<AnyKind, 'mirror'>;

/** A size field of the side panel; a size tapped on the canvas opens it for these entities. */
export type SizeField = 'length' | 'slope' | 'diameter' | 'radius' | 'sweep' | 'between' | 'distance' | 'left' | 'bottom' | 'width' | 'height' | 'cut';
export interface SizeTap {
  ids: number[];
  field: SizeField;
  /** A corner of a free contour, or one between two lines (`cut`): the size is its own. */
  corner?: number;
}

/** A photo behind the sketch, true to size: its lower left, width and height (mm). */
export interface Behind {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const KEY = 'kerf.sketch';

/** Most entities chosen at once with "Mehrere wählen". */
const MANY = 50;

/** The listed keys of `o` that are set. */
function pickKeys<T extends object, K extends keyof T>(o: T, keys: K[]): Partial<Pick<T, K>> {
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as Partial<Pick<T, K>>;
}

function load(): Sketch {
  try {
    const s = JSON.parse(kept.getItem(KEY) ?? 'null') as Sketch | null;
    if (s && Array.isArray(s.pts) && Array.isArray(s.ents) && Array.isArray(s.cons) && Number.isFinite(s.next)) return repair(s);
  } catch {
    // Unreadable: start empty.
  }
  return emptySketch();
}

const clone = <T>(s: T): T => JSON.parse(JSON.stringify(s)) as T;

export class SketchStore {
  s = $state<Sketch>(emptySketch());
  tool = $state<Tool>('line');
  /** Selected entities: one, or more with "Mehrere wählen" (`multi`). */
  sel = $state<number[]>([]);
  /** "Mehrere wählen": a tap adds to the selection instead of replacing it. */
  multi = $state(false);
  /** A tapped copy of a pattern (Z3d); copies are not entities, so they are not in `sel`. */
  copy = $state<{ pat: number; index: number } | null>(null);
  /** The pattern whose settings are open in the side panel (Z3). */
  panel = $state<number | null>(null);
  /** A row waiting for the line it runs along ("Linie", then the line tapped). */
  lineFor = $state<number | null>(null);
  /** The reference point waits for a tap on an element ("Bezug ändern"). */
  refFor = $state(false);
  /** In a free contour: the corner chosen, or the spot on a side where one can be added. */
  #corner = $state<number | null>(null);
  #spot = $state<{ x: number; y: number } | null>(null);
  /** The chosen corner between two lines, to be cut round or slanted. */
  #joint = $state<number | null>(null);
  /** A change shown before it is made ("Rundum größer oder kleiner", "Loch für Schraube"). */
  trial = $state<Trial | null>(null);
  draft = $derived(this.trial ? draftOf(this.s, this.trial) : null);
  /** The last stroke of "Freihand": what it may be, what it was taken for, its elements and the line of the finger (mm). */
  stroke = $state.raw<{ reads: Read[]; at: number; reach: number; ids: number[]; ink: { x: number; y: number }[] } | null>(null);
  /** The sizes used last: of a corner, and all round. */
  #cut = { round: 10, cut: 10 };
  #around = { dir: -1 as 1 | -1, d: 10, as: 'frame' as 'frame' | 'part' };
  /** Values still open (position of the whole sketch not counted). */
  open = $state(0);
  /** Entities not fully defined yet, in drawing order (drawn dashed). */
  free = $state<number[]>([]);
  /**
   * Last refusal, for the operator: 'conflict' when a change would break a size or condition,
   * 'tooMany' when a pattern would get more than `MAX_COPIES` places.
   */
  message = $state<'conflict' | 'tooMany' | null>(null);
  /** With 'tooMany': how many places that pattern may have beside the others. */
  limit = $state(0);
  /** A point is being dragged: the checks of patterns wait for the end of it. */
  dragging = $state(false);
  /** Counts changes that call for fitting the view again (a sketch opened, a pattern made or grown). */
  refits = $state(0);
  /** The photo the sketch was taken from; not kept when Kerf is closed. */
  behind = $state.raw<Behind | null>(null);
  /** "Foto dahinter". */
  shows = $state(true);
  canUndo = $state(false);
  canRedo = $state(false);
  /** Counts jumps of the whole sketch (undo, redo, clearing): a tool in progress starts over. */
  jumps = $state(0);

  #undo: Sketch[] = [];
  #redo: Sketch[] = [];
  /** State before a drag started (one undo step per drag). */
  #dragStart: Sketch | null = null;

  readonly #keeps: boolean;

  /** `keeps`: the sketch of the app, stored on this device; else one only to look at (a proposal). */
  constructor(keeps = false) {
    this.#keeps = keeps;
    if (keeps) this.s = load();
    const s = clone(this.s);
    solve(s, { count: false });
    this.#count(s);
  }

  /** Counts what is still open in `s` (the sketch as solved); not while dragging, it is the slow part. */
  #count(s: Sketch) {
    const f = freedom(s);
    this.open = f.open;
    this.free = f.free;
  }

  #store() {
    if (!this.#keeps) return;
    try {
      kept.setItem(KEY, JSON.stringify(this.s));
    } catch {
      // Not kept: fine.
    }
  }

  #snapshot(): Sketch {
    return clone($state.snapshot(this.s) as Sketch);
  }

  #push(before: Sketch) {
    // Undone past a sketch opened from the library and then changed: it cannot come back.
    if (this.#mark?.out) this.#mark = null;
    this.#undo.push(before);
    if (this.#undo.length > 100) {
      this.#undo.shift();
      if (this.#mark) this.#mark.depth--;
    }
    this.#redo = [];
    this.canUndo = true;
    this.canRedo = false;
  }

  /**
   * Applies `fn` to a copy and solves it. With `force` the result is kept even if a condition
   * cannot hold; else a contradiction is refused with a reason. `settled` solves it its own way.
   */
  change(fn: (s: Sketch) => void, force = false, settled?: (s: Sketch) => boolean): boolean {
    this.dragEnd();
    this.grew = false;
    const before = this.#snapshot();
    const draft = clone(before);
    fn(draft);
    // Too many copies in all: refused before solving, with how many may be.
    const over = overCap(draft);
    if (over) {
      this.limit = roomFor(draft, over);
      this.message = 'tooMany';
      return false;
    }
    if (!(settled ? settled(draft) : solve(draft, { count: false }).ok) && !force) {
      this.message = 'conflict';
      return false;
    }
    this.message = null;
    this.trial = null;
    this.stroke = null;
    this.#push(before);
    this.s = draft;
    this.sel = this.sel.filter((id) => entity(draft, id));
    this.#tidy();
    this.#count(draft);
    this.#store();
    return true;
  }

  /** Moves a point to (x, y) while dragging; the rest follows its conditions. */
  drag(id: number, x: number, y: number) {
    this.#dragStart ??= this.#snapshot();
    this.dragging = true;
    const draft = this.#snapshot();
    const p = draft.pts.find((q) => q.id === id);
    if (!p) return;
    p.x = x;
    p.y = y;
    if (solve(draft, { fixed: new Set([id]), count: false, dragging: true }).ok) {
      this.s = draft;
      return;
    }
    // The point cannot go there (a size holds it): let it follow as close as it can.
    const loose = this.#snapshot();
    const q = loose.pts.find((o) => o.id === id)!;
    q.x = x;
    q.y = y;
    if (solve(loose, { count: false, dragging: true }).ok) this.s = loose;
  }

  /** Ends a drag; with `onto` the dragged point `from` becomes that point (closing a shape). */
  dragEnd(merge?: { from: number; onto: number }) {
    if (!this.#dragStart) return;
    const start = this.#dragStart;
    this.#dragStart = null;
    this.dragging = false;
    if (merge && merge.from !== merge.onto) {
      const draft = this.#snapshot();
      mergePoints(draft, merge.from, merge.onto);
      if (solve(draft, { count: false }).ok) this.s = draft;
    }
    this.#push(start);
    this.#count(this.#snapshot());
    this.#store();
  }

  /** Another state of the sketch; much larger or smaller than this one (a first size taken back) it is fitted anew. */
  #swap(to: Sketch) {
    const wide = (s: Sketch) => {
      const [x, y] = [s.pts.map((p) => p.x), s.pts.map((p) => p.y)];
      return s.pts.length < 2 ? 0 : Math.hypot(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y));
    };
    const [a, b] = [wide(this.s), wide(to)];
    this.s = to;
    if (a > 0 && b > 0 && Math.max(a / b, b / a) > 1.5) this.refits++;
  }

  undo() {
    this.dragEnd();
    const prev = this.#undo.pop();
    if (!prev) return;
    this.#redo.push(this.#snapshot());
    this.#swap(prev);
    const m = this.#mark;
    if (m && !m.out && this.#undo.length < m.depth) {
      m.out = true;
      m.back();
    }
    this.#after();
  }

  redo() {
    this.dragEnd();
    const next = this.#redo.pop();
    if (!next) return;
    this.#undo.push(this.#snapshot());
    this.#swap(next);
    const m = this.#mark;
    if (m?.out && this.#undo.length >= m.depth) {
      m.out = false;
      m.again();
    }
    this.#after();
  }

  /** Forgets a tapped copy or an open pattern that is gone. */
  #tidy() {
    const pat = (id: number | null | undefined) => this.s.pats.find((p) => p.id === id);
    const c = this.copy;
    const p = pat(c?.pat);
    if (c && (!p || c.index >= total(p))) this.copy = null;
    if (!pat(this.panel)) this.panel = null;
    if (!pat(this.lineFor)) this.lineFor = null;
  }

  #after() {
    this.canUndo = this.#undo.length > 0;
    this.canRedo = this.#redo.length > 0;
    this.sel = this.sel.filter((id) => entity(this.s, id));
    this.trial = null;
    this.stroke = null;
    this.#tidy();
    this.message = null;
    this.jumps++;
    this.#count(this.#snapshot());
    this.#store();
  }

  /**
   * A sketch opened from outside (the library), with what goes with it (name, entry): `back`
   * when undo goes past it, `again` when redo brings it back.
   */
  #mark: { depth: number; out: boolean; back: () => void; again: () => void } | null = null;

  /** The sketch right after the last `load`, to tell whether it was changed since. */
  #loaded: string | null = null;

  /** Replaces the whole sketch (opened from the library); undo brings the old one back. */
  load(next: Sketch, jump?: { back: () => void; again: () => void }, behind: Behind | null = null) {
    const copy = repair(clone(next));
    const was = this.behind;
    this.change((s) => {
      // What only the old sketch had ("Nur Löcher", a reference point) goes with it.
      delete s.holes;
      delete s.ref;
      delete s.discs;
      delete s.corners;
      delete s.rough;
      delete s.follow;
      Object.assign(s, copy);
    }, true);
    this.refits++;
    const put = (b: Behind | null, then?: () => void) => () => {
      this.behind = b;
      then?.();
    };
    this.#mark = jump || was || behind ? { depth: this.#undo.length, out: false, back: put(was, jump?.back), again: put(behind, jump?.again) } : null;
    this.behind = behind;
    this.shows = true;
    this.#loaded = JSON.stringify(this.#snapshot());
    this.sel = [];
    this.jumps++;
  }

  /** Whether the sketch is what the last `load` put there, or the same as `saved` (as it was stored). */
  unchanged(saved?: Sketch): boolean {
    const now = JSON.stringify(this.#snapshot());
    return now === this.#loaded || (saved !== undefined && now === JSON.stringify(repair(clone(saved))));
  }

  /** Selects exactly these entities (a size tapped, "Zeigen"). */
  pick(ids: number[]) {
    this.trial = null;
    this.stroke = null;
    this.#joint = null;
    this.#corner = null;
    this.#spot = null;
    this.sel = ids.filter((id) => entity(this.s, id)).slice(this.multi ? -MANY : -2);
    this.copy = null;
    this.panel = null;
    this.message = null;
  }

  /** The chosen corner between two lines, while nothing else is. */
  get joint(): number | null {
    return this.#joint !== null && !this.sel.length && !this.copy && this.panel === null && sidesAt(this.s, this.#joint) ? this.#joint : null;
  }

  /** A tap on a corner between two lines. */
  pickJoint(p: number) {
    this.pick([]);
    this.#joint = p;
  }

  /** "Scharf · Rund · Schräg" and the size of the chosen corner; a kind chosen anew starts with the size used last, as far as there is room. */
  setJoint(kind: CornerCut['kind'] | null, v?: number): boolean {
    const p = this.joint;
    if (p === null) return false;
    if (kind && v !== undefined) this.#cut[kind] = v;
    let to = v ?? (kind ? this.#cut[kind] : 0);
    if (kind && v === undefined) {
      // The next corner may take part of the same side: smaller until both have room.
      const s = this.#snapshot();
      for (let i = 0; i < 20; i++) {
        setCorner(s, p, { kind, v: to });
        const k = fits(s).get(p)?.k ?? 1;
        if (k > 1 - 1e-6 || to <= 0.5) break;
        to = Math.max(0.5, Math.min(to - 0.5, Math.floor(to * k)));
      }
    }
    return this.change((s) => setCorner(s, p, kind ? { kind, v: to } : null), true);
  }

  /** "Alle äußeren Ecken so". */
  sameJoints(): boolean {
    const p = this.joint;
    if (p === null) return false;
    return this.change((s) => {
      const c = s.corners?.find((x) => x.p === p);
      for (const q of likeCorners(s, p).all) setCorner(s, q, c ? { kind: c.kind, v: c.v } : null);
    }, true);
  }

  /** "Spiegeln": the chosen shapes (or `of`) with their counterpart, its settings open. */
  mirror(of: number[] = this.sel): boolean {
    const own = $state.snapshot(of);
    if (!mirrorable(this.s, own)) return false;
    let id: number | null = null;
    // An axis nearly upright is held upright, unless the sizes say otherwise.
    const ok = this.change((s) => void (id = makeMirror(s, own))) || this.change((s) => void (id = makeMirror(s, own, false)));
    if (ok && id !== null) {
      this.tool = 'select';
      this.openPattern(id);
      this.refits++;
    }
    return ok;
  }

  /** "Achse": upright, level, or a line of the sketch. A side of the mirrored shape itself opens it there: the two become one. */
  setAxis(id: number, axis: Axis): boolean {
    const ok = this.change((s) => {
      const p = s.pats.find((x) => x.id === id);
      if (p?.kind !== 'mirror') return;
      p.axis = axis;
      const e = typeof axis === 'number' ? entity(s, axis) : undefined;
      if (e?.kind !== 'line' || !p.of.includes(e.id)) return;
      e.help = true;
      p.of = p.of.filter((x) => x !== e.id);
    });
    if (ok) this.refits++;
    return ok;
  }

  /** "Spiegelung entfernen": the counterpart goes. */
  dropMirror(id: number) {
    this.change((s) => dropMirror(s, id), true);
    this.panel = null;
  }

  /**
   * A stroke of "Freihand" goes in as `reads[at]`; `reach`: how near a loose end is joined (mm).
   * On an empty sketch it has no size yet: see `rough`.
   */
  addStroke(reads: Read[], ink: { x: number; y: number }[], reach: number, at = 0) {
    const r = reads[at];
    if (!r) return;
    let ids: number[] = [];
    const go = (auto: boolean) => (s: Sketch) => {
      if (!s.ents.length) s.rough = true;
      ids = put(s, r, reach, auto);
    };
    if (!this.change(go(true))) this.change(go(false), true);
    this.sel = [];
    this.stroke = { reads, at, reach, ids, ink };
  }

  /** "Doch anders": the same stroke taken for something else, still one step to undo. */
  readAs(at: number) {
    const k = this.stroke;
    if (!k || at === k.at) return;
    this.undo();
    this.addStroke(k.reads, k.ink, k.reach, at);
  }

  /** The last size set was the first one: everything went with it. */
  grew = $state(false);

  /** The first size typed in a sketch (see `leads`): everything grows with it, so the shape stays. Returns whether it did. */
  #grow(s: Sketch, g: Gauge, value: number, id?: number): boolean {
    const [rough, all] = [!!s.rough, leads(s, g, id)];
    const now = g.value;
    delete s.rough;
    if (!all || !(now > 0) || !(value > 0) || Math.abs(value - now) < 1e-9) return false;
    if (rough) {
      scale(s, value / now);
      return true;
    }
    // Holes and corners that have their number keep it.
    const holes = s.cons.flatMap((c) => (c.kind === 'radius' ? [{ c, r: c.value, all: alike(s, c.e) }] : []));
    const rounds = s.corners?.map((c) => c.v);
    scale(s, value / now);
    for (const h of holes) {
      h.c.value = h.r;
      for (const id of h.all) {
        const x = entity(s, id);
        if (x?.kind === 'circle') x.r = h.r;
      }
    }
    s.corners?.forEach((c, i) => (c.v = rounds![i]!));
    return true;
  }

  /** "Kürzen": the piece goes, with the sizes that were its own. */
  trim(p: Piece) {
    this.change((s) => trim(s, p), true);
  }

  /** "Rundum größer oder kleiner" on the chosen outline. */
  tryAround(of: number[]) {
    this.trial = { kind: 'around', of, ...this.#around };
  }

  /** "Für Schraube" on a circle. */
  tryScrew(id: number, to: { use: 'through' | 'thread'; m: number | null }) {
    const e = entity(this.s, id);
    this.trial = { kind: 'screw', id, ...to, mark: e?.kind === 'circle' && !!e.mark };
  }

  /** "Übernehmen". */
  takeTrial(): boolean {
    const [t, d] = [this.trial, this.draft];
    if (!t || !d) return false;
    const next = $state.snapshot(d.s) as Sketch;
    if (t.kind === 'around') this.#around = { dir: t.dir, d: t.d, as: t.as };
    const ents = [...d.ents];
    const ok = this.change((s) => {
      delete s.corners;
      delete s.rough;
      delete s.follow;
      Object.assign(s, next);
    });
    if (ok && t.kind === 'around') {
      this.sel = [];
      if (t.dir > 0) this.refits++;
    } else if (ok) this.sel = ents.slice(0, 1);
    return ok;
  }

  /** "Nur anzeichnen" on a circle, with those held equal to it. */
  setMark(id: number, on: boolean) {
    this.change((s) => mark(s, alike(s, id), on), true);
  }

  /** The free contour chosen, when it alone is. */
  get contour(): Path | null {
    const e = this.sel.length === 1 ? entity(this.s, this.sel[0]!) : undefined;
    return e?.kind === 'path' ? e : null;
  }

  /** The chosen corner of the chosen contour. */
  get corner(): number | null {
    return this.#corner !== null && this.contour?.v.includes(this.#corner) ? this.#corner : null;
  }

  /** Where the chosen contour was tapped, for "Ecke hier einfügen". */
  get spot(): { x: number; y: number } | null {
    return this.contour && this.corner === null ? this.#spot : null;
  }

  /** A tap on a corner of a free contour, or on its line at `at`. A tap that gives something else (a reference, one more element) goes to `select`. */
  pickContour(id: number, to: { corner: number } | { x: number; y: number }) {
    const corner = 'corner' in to ? to.corner : null;
    if (this.refFor && corner !== null) {
      this.refFor = false;
      this.change((s) => void (s.ref = corner));
      return;
    }
    if (this.refFor || this.lineFor !== null || this.multi) return this.select(id);
    this.sel = [id];
    this.copy = null;
    this.panel = null;
    this.message = null;
    this.#corner = corner;
    this.#spot = 'corner' in to ? null : { x: to.x, y: to.y };
  }

  /** "In freie Kontur umwandeln": the closed outline these elements belong to, held by its corners from now on. */
  makeContour(of: number[] = this.sel): boolean {
    let id: number | null = null;
    const ok = this.change((s) => void (id = makeFree(s, of)), true);
    this.tool = 'select';
    if (id !== null) this.pick([id]);
    return ok;
  }

  /** A free contour drawn corner by corner. */
  addContour(at: { x: number; y: number }[]) {
    let id = 0;
    this.change((s) => {
      const v = at.map((p) => addPoint(s, p.x, p.y));
      id = addEnt(s, { kind: 'path', v, r: v.map(() => 0), b: v.map(() => 0) });
    }, true);
    this.tool = 'select';
    this.pick([id]);
  }

  /** "Ecke hier einfügen", and chosen, so it can be moved. */
  splitSide() {
    const [e, at] = [this.contour, this.spot];
    if (!e || !at) return;
    let p: number | null = null;
    this.change((s) => void (p = addCorner(s, e.id, at.x, at.y)), true);
    this.#corner = p;
    this.#spot = null;
  }

  /** Rounding or place of the chosen corner (mm, in the drawing). */
  setCorner(to: { r?: Round; x?: number; y?: number }) {
    const pt = this.corner;
    if (pt === null) return;
    this.change((s) => {
      const e = contourAt(s, pt)!;
      if (to.r !== undefined) e.r[e.v.indexOf(pt)] = to.r;
      const p = point(s, pt);
      if (to.x !== undefined) p.x = to.x;
      if (to.y !== undefined) p.y = to.y;
    }, true);
  }

  /** "Ecken weich runden" on the chosen contour. */
  soften() {
    const e = this.contour;
    if (e) this.change((s) => soften(s, e.id), true);
  }

  /** Overall width or height of the chosen contour. */
  setExtent(to: { w?: number; h?: number }) {
    const e = this.contour;
    if (!e) return;
    this.change((s) => {
      resize(s, e.id, to);
      settle(s, `e${e.id}`);
    }, true);
  }

  /** The place of a shape in a free contour, its middle from the left and the bottom. */
  setPlace(id: number, to: { x?: number; y?: number }): boolean {
    return this.change((s) => placeAt(s, id, to));
  }

  /**
   * A tap on an entity: it replaces the selection, or with "Mehrere wählen" joins it; a second
   * tap lets it go. While a row waits for its line, a tapped line becomes its direction; while the
   * reference waits for its point, a tapped element gives it (refOf).
   */
  select(id: number | null) {
    this.message = null;
    if (this.refFor) {
      this.refFor = false;
      const e = id === null ? undefined : entity(this.s, id);
      if (e) this.change((s) => void (s.ref = refOf(s, e)));
      return;
    }
    if (this.lineFor !== null) {
      const p = this.lineFor;
      this.lineFor = null;
      if (id !== null && entity(this.s, id)?.kind === 'line') {
        if (this.s.pats.find((x) => x.id === p)?.kind === 'mirror') this.setAxis(p, id);
        else this.setDir(p, id);
        return;
      }
    }
    this.copy = null;
    this.panel = null;
    this.#corner = null;
    this.#spot = null;
    this.#joint = null;
    if (id === null) this.sel = [];
    else if (this.sel.includes(id)) this.sel = this.sel.filter((x) => x !== id);
    else this.sel = this.multi ? [...this.sel, id].slice(-MANY) : [id];
  }

  /** "Mehrere wählen" on or off; off keeps only the last one chosen. */
  setMulti(on: boolean) {
    this.multi = on;
    if (!on) this.sel = this.sel.slice(-1);
  }

  /** A copy tapped on the canvas (Z3d). */
  pickCopy(pat: number, index: number) {
    this.sel = [];
    this.panel = null;
    this.lineFor = null;
    this.copy = { pat, index };
    this.message = null;
  }

  /** Opens a pattern's settings with its template chosen ("7×", "Bearbeiten ›", "Muster prüfen ›"). */
  openPattern(id: number) {
    const p = this.s.pats.find((x) => x.id === id);
    if (!p) return;
    // A mirrored half shows as it is drawn: the axis says what follows what.
    this.sel = p.kind === 'mirror' ? [] : [...p.of];
    this.copy = null;
    this.trial = null;
    this.panel = id;
    this.message = null;
  }

  /** "Zum ersten Loch ›": from a copy to the template. */
  toTemplate() {
    const p = this.s.pats.find((x) => x.id === this.copy?.pat);
    this.copy = null;
    if (p) this.sel = [...p.of];
  }

  /** "Wiederholen": a pattern of `kind` from the selection, its settings open. */
  repeat(kind: PatternKind): boolean {
    const of = repeatable(this.s, this.sel);
    if (!of) return false;
    let id = 0;
    const ok = this.change((s) => {
      id = s.next++;
      s.pats.push(makePattern(s, of, kind, id));
    });
    if (ok) {
      this.openPattern(id);
      this.refits++;
    }
    return ok;
  }

  /**
   * Changes a pattern; copies left out keep their place (a grid by column and row), those that no
   * longer exist are forgotten. More places than the caps allow are refused with 'tooMany'.
   */
  #edit(id: number, fn: (p: Pattern, s: Sketch) => void): boolean {
    const now = this.s.pats.find((x) => x.id === id);
    if (!now) return false;
    const before = clone(now);
    const ok = this.change((s) => {
      const p = s.pats.find((x) => x.id === id);
      if (!p) return;
      fn(p, s);
      p.skip = remapSkip(before, p);
    });
    const after = this.s.pats.find((x) => x.id === id);
    if (ok && after && total(after) > total(before)) this.refits++;
    return ok;
  }

  /** Another kind (Reihe, Raster, Lochkreis): new settings that fit, nothing left out. */
  setKind(id: number, kind: PatternKind): boolean {
    return this.change((s) => {
      const i = s.pats.findIndex((x) => x.id === id);
      const p = s.pats[i];
      if (p && p.kind !== 'mirror' && p.kind !== kind) s.pats[i] = makePattern(s, p.of, kind, id);
    }) && ++this.refits > 0;
  }

  /** Plain numbers of a pattern (counts, steps, the range of a bolt circle …). */
  setPattern(id: number, values: Partial<{ n: number; step: number; nx: number; ny: number; dx: number; dy: number; stagger: boolean; whole: boolean; span: number }>): boolean {
    return this.#edit(id, (p) => {
      typed(p, (['step', 'dx', 'dy'] as const).filter((k) => values[k] !== undefined));
      if (p.kind === 'row') Object.assign(p, pickKeys(values, ['n', 'step']));
      else if (p.kind === 'grid') Object.assign(p, pickKeys(values, ['nx', 'ny', 'dx', 'dy', 'stagger']));
      else if (p.kind === 'circle') Object.assign(p, pickKeys(values, ['n', 'whole', 'span']));
    });
  }

  /** Row direction: X, Y or along a line (its id), towards the side of the outline with more room. */
  setDir(id: number, dir: RowDir): boolean {
    return this.#edit(id, (p, s) => {
      if (p.kind !== 'row') return;
      p.dir = dir;
      p.sign = 1;
      let r = reach(s, p.of, rowAxis(s, p));
      if (r && r.far - r.at < r.at - r.near) {
        p.sign = -1;
        r = reach(s, p.of, rowAxis(s, p));
      }
      if (r && p.spread === 'edges') p.edge = Math.round((r.at - r.near) * 10) / 10;
    });
  }

  /** "Abstand" or "Rand zu Rand"; edge to edge starts from where the template is now. */
  setSpread(id: number, spread: 'step' | 'edges'): boolean {
    return this.#edit(id, (p, s) => {
      if (p.kind !== 'row' || p.spread === spread) return;
      const r = reach(s, p.of, rowAxis(s, p));
      if (spread === 'edges' && !r) return;
      if (r && spread === 'edges') p.edge = Math.round((r.at - r.near) * 10) / 10;
      if (r && spread === 'step' && p.n > 1) p.step = Math.round(((r.far - p.edge - r.at) / (p.n - 1)) * 10) / 10;
      p.spread = spread;
      typed(p, ['step']);
    });
  }

  /** "Rand": the template moves to it, the last copy keeps it from the far side. */
  setEdge(id: number, edge: number): boolean {
    return this.#edit(id, (p, s) => {
      if (p.kind !== 'row') return;
      p.edge = edge;
      placeAtEdge(s, p, edge);
    });
  }

  /** "Teilkreis" (diameter) and "Erstes Loch" (degrees, clockwise from the top): the template moves there. */
  setCircle(id: number, at: { d?: number; start?: number }): boolean {
    return this.#edit(id, (p, s) => {
      if (p.kind !== 'circle') return;
      if (at.d !== undefined) typed(p, ['d']);
      const now = circleAt(s, p);
      placeOnCircle(s, p, (at.d ?? now.r * 2) / 2, at.start ?? now.start);
    });
  }

  /** "Dieses Loch auslassen" or back again, for the tapped copy. */
  toggleSkip(): boolean {
    const c = this.copy;
    if (!c) return false;
    return this.#edit(c.pat, (p) => {
      p.skip = p.skip.includes(c.index) ? p.skip.filter((k) => k !== c.index) : [...p.skip, c.index].sort((a, b) => a - b);
    });
  }

  /** "Zurückholen": every copy left out comes back. */
  restore(id: number): boolean {
    return this.#edit(id, (p) => {
      p.skip = [];
    });
  }

  /** "Muster auflösen" (copies become elements) or "Nur erstes Loch" (copies go); undo brings it back. */
  endPattern(id: number, how: 'dissolve' | 'first'): boolean {
    const ok = this.change((s) => (how === 'dissolve' ? dissolve(s, id) : keepFirst(s, id)));
    if (ok) {
      this.panel = null;
      this.copy = null;
    }
    return ok;
  }

  /** One of the computed ways out of a pattern finding. */
  fix(id: number, fix: Fix): boolean {
    return this.change((s) => {
      applyFix(s, id, fix);
      const p = s.pats.find((x) => x.id === id);
      if (p) typed(p, ['step', 'dx', 'dy', 'd']);
    });
  }

  /** Closes an open outline with a line between its two loose ends. */
  closeGap(a: number, b: number): boolean {
    return this.change((s) => void addEnt(s, { kind: 'line', a, b }));
  }

  /** "Schneidet: Teil mit Umriss · Nur Löcher" (6b); one undo step. */
  setHoles(on: boolean) {
    if (!!this.s.holes === on) return;
    this.change((s) => {
      if (on) s.holes = true;
      else delete s.holes;
    }, true);
    this.refFor = false;
  }

  /** "Als Hilfslinie" on a line, or back to a cut line. */
  toggleHelp(id: number): boolean {
    return this.change((s) => {
      const e = entity(s, id);
      if (e?.kind !== 'line') return;
      if (e.help) delete e.help;
      else e.help = true;
    }, true);
  }

  /** "Als Hilfslinien" for an outline drawn around the holes: its lines carry sizes, nothing is cut. */
  asHelp(ids: number[]): boolean {
    return this.change((s) => {
      for (const id of ids) {
        const e = entity(s, id);
        if (e?.kind === 'line') e.help = true;
      }
    }, true);
  }

  /** "Ändern" at the reference: the next tap on an element gives it; again: no longer. */
  pickRef() {
    this.refFor = !this.refFor;
    this.sel = [];
    this.copy = null;
    this.panel = null;
  }

  /** "Scheiben sind richtig": separate shapes are meant as discs. */
  keepDiscs() {
    this.change((s) => void (s.discs = true), true);
  }

  /** Removes what is chosen: a corner of a free contour (while more than three are left), else the elements. */
  removeSelected() {
    const pt = this.corner;
    if (pt !== null) {
      if (this.contour!.v.length > 3) this.change((s) => void removeCorner(s, pt), true);
      return;
    }
    const ids = [...this.sel];
    this.change((s) => ids.forEach((id) => removeEnt(s, id)), true);
    this.sel = [];
    this.panel = null;
    this.jumps++;
  }

  /** Everything goes; what the sketch cuts ("Nur Löcher") stays. */
  clear() {
    this.change((s) => {
      const holes = s.holes;
      delete s.ref;
      delete s.discs;
      delete s.corners;
      delete s.rough;
      delete s.follow;
      Object.assign(s, emptySketch(), holes ? { holes } : {});
    }, true);
    this.refFor = false;
    this.sel = [];
    this.copy = null;
    this.panel = null;
    this.jumps++;
  }

  /** Sets a line's length or a round's radius (replacing an earlier one, also one it has through an element held equal). */
  setSize(e: number, kind: 'length' | 'radius', value: number): boolean {
    const own = entity(this.s, e);
    if (!own) return false;
    const g: Gauge = { kind, e, value: kind === 'length' ? length(this.s, own) : radius(this.s, own) };
    return this.setGauge(g, value) || this.setGauge(g, value, undefined, true);
  }

  /** "14 stimmt": a size from the photo is right as it is. */
  confirm(key: string): boolean {
    return this.change((s) => settle(s, key));
  }

  /**
   * Angle in degrees: of a line against the horizontal or the opening of an arc (`f` undefined),
   * or between two lines. Straight values become the plain conditions (waagrecht, parallel …).
   */
  setAngle(e: number, f: number | undefined, value: number): boolean {
    return this.change((s) => {
      const E = entity(s, e);
      const F = f === undefined ? undefined : entity(s, f);
      if (E?.kind === 'line' && F?.kind === 'line' && f !== undefined) putGauge(s, { kind: 'between', e, f, value, side: between(s, E, F).side }, value);
      else if (F === undefined && (E?.kind === 'line' || E?.kind === 'arc')) putGauge(s, { kind: 'angle', e, value, side: E.kind === 'line' ? slope(s, E).side : 1 }, value);
    });
  }

  /** Distance between two elements (see `gap`), replacing an earlier one between them. */
  setDistance(e: number, f: number, value: number): boolean {
    const [E, F] = [entity(this.s, e), entity(this.s, f)];
    const g = E && F ? gap(this.s, E, F) : null;
    return !g || this.setGauge({ kind: 'distance', e, f, value: g.value, side: g.side }, value);
  }

  /** Gives a size of "Bemaßen" the value `v`, in place of the size `id` if there is one; `loose`: see `settle`. */
  setGauge(g: Gauge, value: number, id?: number, loose = false): boolean {
    let grown = false;
    const go = (s: Sketch) => {
      grown = this.#grow(s, g, value, id);
      putGauge(s, g, value, id);
    };
    const ok = this.change(go, false, (s) => settleGauge(s, g, loose));
    this.grew = ok && grown;
    if (this.grew) this.refits++;
    return ok;
  }

  /** "In Klammern anzeigen": a size that follows from the others, shown only; or gone again. */
  setFollow(g: Gauge, on: boolean) {
    this.change((s) => {
      s.follow = (s.follow ?? []).filter((c) => !('value' in c) || !same(c, g));
      if (on) s.follow.push({ ...g, id: s.next++ } as Con);
      if (!s.follow.length) delete s.follow;
    }, true);
  }

  /** Where a size stands (22a): moved by hand, or back to its own place (null). `pat`: a size of a pattern. */
  setLay(id: number, lay: Lay | null, pat?: PatternSize | 'n') {
    this.change((s) => {
      const p = pat === undefined ? undefined : s.pats.find((x) => x.id === id);
      if (pat !== undefined) {
        if (!p) return;
        const { [pat]: _, ...rest } = p.lay ?? {};
        const next = lay ? { ...rest, [pat]: lay } : rest;
        if (Object.keys(next).length) p.lay = next;
        else delete p.lay;
        return;
      }
      const c = [...s.cons, ...(s.follow ?? [])].find((x) => x.id === id);
      if (!c) return;
      if (lay) c.lay = lay;
      else delete c.lay;
    }, true, () => true);
  }

  /** The condition of this kind between exactly the selected elements (either order), if any. */
  find(kind: ConKind): Con | undefined {
    const [e, f] = this.sel;
    return this.s.cons.find(
      (c) => c.kind === kind && ('f' in c ? (c.e === e && c.f === f) || (c.e === f && c.f === e) : c.e === e && f === undefined),
    );
  }

  /** Adds a condition to the selection, or removes it if it is there. */
  toggle(kind: ConKind): boolean {
    const [e, f] = this.sel;
    if (e === undefined || !possible(this.s, this.sel).includes(kind)) return false;
    const has = this.find(kind);
    if (has) return this.removeCon(has.id);
    return this.change((s) => {
      if (kind === 'horizontal' || kind === 'vertical') {
        // A line is either: the other one goes.
        s.cons = s.cons.filter((c) => !((c.kind === 'horizontal' || c.kind === 'vertical' || c.kind === 'angle') && c.e === e));
        addCon(s, { kind, e });
      } else if (f !== undefined) {
        // A set angle between the two lines would fight parallel or perpendicular.
        if (kind === 'parallel' || kind === 'perpendicular')
          s.cons = s.cons.filter((c) => !(c.kind === 'between' && ((c.e === e && c.f === f) || (c.e === f && c.f === e))));
        addCon(s, kind === 'tangent' ? { kind, e, f, inside: insideTangent(s, e, f) } : ({ kind, e, f } as New<Con>));
      }
    });
  }

  removeCon(id: number): boolean {
    return this.change((s) => {
      s.cons = s.cons.filter((c) => c.id !== id);
    }, true);
  }
}

/** Two rounds touch from inside when one centre lies within the other. */
function insideTangent(s: Sketch, e: number, f: number): boolean {
  const a = entity(s, e);
  const b = entity(s, f);
  if (!a || !b || a.kind === 'line' || b.kind === 'line' || a.kind === 'path' || b.kind === 'path') return false;
  const pa = point(s, a.c);
  const pb = point(s, b.c);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y) < Math.max(radius(s, a), radius(s, b));
}

export const sketch = new SketchStore(true);
