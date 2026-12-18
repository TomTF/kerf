/**
 * The sketch being drawn, with undo and redo. Every change goes through `change()`: it is
 * applied to a copy, solved, and kept only if all conditions can still hold.
 */
import { addCon, between, emptySketch, entity, gap, slope, mergePoints, point, possible, radius, removeEnt, repair, type ConKind, type New, type Con, type Sketch } from './model';
import { freedom, solve } from './solve';

export type Tool = 'select' | 'line' | 'rect' | 'circle' | 'arc';

/** A size field of the side panel; a size tapped on the canvas opens it for these entities. */
export type SizeField = 'length' | 'slope' | 'diameter' | 'radius' | 'sweep' | 'between' | 'distance';
export interface SizeTap {
  ids: number[];
  field: SizeField;
}

const KEY = 'kerf.sketch';

function load(): Sketch {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Sketch | null;
    if (s && Array.isArray(s.pts) && Array.isArray(s.ents) && Array.isArray(s.cons) && Number.isFinite(s.next)) return repair(s);
  } catch {
    // Unreadable: start empty.
  }
  return emptySketch();
}

const clone = (s: Sketch): Sketch => JSON.parse(JSON.stringify(s)) as Sketch;

class SketchStore {
  s = $state<Sketch>(load());
  tool = $state<Tool>('line');
  /** Selected entities (at most two). */
  sel = $state<number[]>([]);
  /** Values still open (position of the whole sketch not counted). */
  open = $state(0);
  /** Entities not fully defined yet, in drawing order (drawn dashed). */
  free = $state<number[]>([]);
  /** Last refusal, for the operator: 'conflict' when a change would break a size or condition. */
  message = $state<'conflict' | null>(null);
  canUndo = $state(false);
  canRedo = $state(false);
  /** Counts jumps of the whole sketch (undo, redo, clearing): a tool in progress starts over. */
  jumps = $state(0);

  #undo: Sketch[] = [];
  #redo: Sketch[] = [];
  /** State before a drag started (one undo step per drag). */
  #dragStart: Sketch | null = null;

  constructor() {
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
    try {
      localStorage.setItem(KEY, JSON.stringify(this.s));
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
   * cannot hold; else a contradiction is refused with a reason.
   */
  change(fn: (s: Sketch) => void, force = false): boolean {
    this.dragEnd();
    const before = this.#snapshot();
    const draft = clone(before);
    fn(draft);
    const r = solve(draft, { count: false });
    if (!r.ok && !force) {
      this.message = 'conflict';
      return false;
    }
    this.message = null;
    this.#push(before);
    this.s = draft;
    this.sel = this.sel.filter((id) => entity(draft, id));
    this.#count(draft);
    this.#store();
    return true;
  }

  /** Moves a point to (x, y) while dragging; the rest follows its conditions. */
  drag(id: number, x: number, y: number) {
    this.#dragStart ??= this.#snapshot();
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
    if (merge && merge.from !== merge.onto) {
      const draft = this.#snapshot();
      mergePoints(draft, merge.from, merge.onto);
      if (solve(draft, { count: false }).ok) this.s = draft;
    }
    this.#push(start);
    this.#count(this.#snapshot());
    this.#store();
  }

  undo() {
    this.dragEnd();
    const prev = this.#undo.pop();
    if (!prev) return;
    this.#redo.push(this.#snapshot());
    this.s = prev;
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
    this.s = next;
    const m = this.#mark;
    if (m?.out && this.#undo.length >= m.depth) {
      m.out = false;
      m.again();
    }
    this.#after();
  }

  #after() {
    this.canUndo = this.#undo.length > 0;
    this.canRedo = this.#redo.length > 0;
    this.sel = this.sel.filter((id) => entity(this.s, id));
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
  load(next: Sketch, jump?: { back: () => void; again: () => void }) {
    const copy = repair(clone(next));
    this.change((s) => Object.assign(s, copy), true);
    this.#mark = jump ? { depth: this.#undo.length, out: false, ...jump } : null;
    this.#loaded = JSON.stringify(this.#snapshot());
    this.sel = [];
    this.jumps++;
  }

  /** Whether the sketch is what the last `load` put there, or the same as `saved` (as it was stored). */
  unchanged(saved?: Sketch): boolean {
    const now = JSON.stringify(this.#snapshot());
    return now === this.#loaded || (saved !== undefined && now === JSON.stringify(repair(clone(saved))));
  }

  /** Selects exactly these entities. */
  pick(ids: number[]) {
    this.sel = ids.filter((id) => entity(this.s, id)).slice(-2);
    this.message = null;
  }

  select(id: number | null) {
    if (id === null) {
      this.sel = [];
      return;
    }
    if (this.sel.includes(id)) this.sel = this.sel.filter((x) => x !== id);
    else this.sel = [...this.sel, id].slice(-2);
    this.message = null;
  }

  removeSelected() {
    const ids = [...this.sel];
    this.change((s) => ids.forEach((id) => removeEnt(s, id)), true);
    this.sel = [];
    this.jumps++;
  }

  clear() {
    this.change((s) => Object.assign(s, emptySketch()), true);
    this.sel = [];
    this.jumps++;
  }

  /** Sets a line's length or a round's radius (replacing an earlier one). */
  setSize(e: number, kind: 'length' | 'radius', value: number): boolean {
    return this.change((s) => {
      s.cons = s.cons.filter((c) => !(c.kind === kind && c.e === e));
      addCon(s, { kind, e, value });
    });
  }

  /**
   * Angle in degrees: of a line against the horizontal or the opening of an arc (`f` undefined),
   * or between two lines. Straight values become the plain conditions (waagrecht, parallel …).
   */
  setAngle(e: number, f: number | undefined, value: number): boolean {
    return this.change((s) => {
      const E = entity(s, e);
      const F = f === undefined ? undefined : entity(s, f);
      if (E?.kind === 'line' && F?.kind === 'line' && f !== undefined) {
        const pair = (c: Con) => 'f' in c && ((c.e === e && c.f === f) || (c.e === f && c.f === e));
        s.cons = s.cons.filter((c) => !(pair(c) && (c.kind === 'parallel' || c.kind === 'perpendicular' || c.kind === 'between')));
        if (value === 0 || value === 180) addCon(s, { kind: 'parallel', e, f });
        else if (value === 90) addCon(s, { kind: 'perpendicular', e, f });
        else addCon(s, { kind: 'between', e, f, value, side: between(s, E, F).side });
      } else if (E?.kind === 'line' && F === undefined) {
        s.cons = s.cons.filter((c) => !(c.e === e && (c.kind === 'horizontal' || c.kind === 'vertical' || c.kind === 'angle')));
        if (value === 0) addCon(s, { kind: 'horizontal', e });
        else if (value === 90) addCon(s, { kind: 'vertical', e });
        else addCon(s, { kind: 'angle', e, value, side: slope(s, E).side });
      } else if (E?.kind === 'arc' && F === undefined) {
        s.cons = s.cons.filter((c) => !(c.e === e && c.kind === 'angle'));
        addCon(s, { kind: 'angle', e, value, side: 1 });
      }
    });
  }

  /** Distance between two elements (see `gap`), replacing an earlier one between them. */
  setDistance(e: number, f: number, value: number): boolean {
    return this.change((s) => {
      const E = entity(s, e);
      const F = entity(s, f);
      const g = E && F ? gap(s, E, F) : null;
      if (!g) return;
      s.cons = s.cons.filter((c) => !(c.kind === 'distance' && ((c.e === e && c.f === f) || (c.e === f && c.f === e))));
      addCon(s, { kind: 'distance', e, f, value, side: g.side });
    });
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
  if (!a || !b || a.kind === 'line' || b.kind === 'line') return false;
  const pa = point(s, a.c);
  const pb = point(s, b.c);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y) < Math.max(radius(s, a), radius(s, b));
}

export const sketch = new SketchStore();
