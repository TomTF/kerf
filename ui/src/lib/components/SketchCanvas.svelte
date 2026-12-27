<script lang="ts">
  import { dimTap } from '../sketch/dim';
  import { shapePath } from '../cam/layout';
  import type { ImportedPart } from '../cam/types';
  import { DEG, addCon, addEnt, addPoint, alike, bounds, distance, gap, gapEnds, isHelp, legs, length as lengthOf, middle, point, type Con, type Ent, type Pattern, type Pt, type Sketch } from '../sketch/model';
  import { contourSegs, legsOf, roundings, segPoints, segReach } from '../sketch/contour';
  import { boxAround, contourAt, placeIn } from '../sketch/free';
  import { quiet, shownSizes } from '../sketch/quiet';
  import { edgeOf, reference } from '../sketch/holes';
  import { fits, opening, sidesAt } from '../sketch/corners';
  import { axisLines, axisSpan, sideOf, span } from '../sketch/mirror';
  import { expand, loops, patternDims, total, whole, type Finding, type XY } from '../sketch/pattern';
  import { slotMore } from '../sketch/sizes';
  import { mapped, readings } from '../sketch/stroke';
  import { pieceAt, pieceTrace, silent, type Piece } from '../sketch/trim';
  import { place, type Obstacle, type Rect } from '../sketch/labels';
  import type { Seek } from '../assist/find';
  import { sketch, type SketchStore, type SizeTap } from '../sketch/sketch.svelte';
  import { fitView, LABEL_ROOM, PATTERN_ROOM } from '../sketch/view';
  import { untrack } from 'svelte';
  import Button from './Button.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { num } from '../i18n/format';

  /**
   * `onsize`: a size label was tapped (select the entities, open their field). `findings`: copies
   * of patterns that do not fit (drawn amber). `ask`: the element, or the two, whose open size shows as
   * "? mm". `onpattern`: the "7×" mark of a pattern was tapped.
   * `store`: the sketch shown, by default the one being drawn. `readonly`: only to look at (a proposal): it moves and zooms, nothing in it can be tapped.
   */
  let {
    store = sketch,
    readonly = false,
    parts = [],
    findings = [],
    ask = null,
    walking = false,
    asked = null,
    seek = null,
    onsize,
    onpattern,
    hint = $bindable(''),
  }: {
    store?: SketchStore;
    readonly?: boolean;
    parts?: ImportedPart[];
    findings?: Finding[];
    ask?: number[] | null;
    /** Sizes are gone through one by one: nothing beside the one asked for, and all it holds for lit. */
    walking?: boolean;
    /** The size being asked for (key of sizes.ts), lit. */
    asked?: string | null;
    /** A size looked for: only what carries it is lit, whatever is chosen. */
    seek?: Seek | null;
    onsize?: (t: SizeTap) => void;
    onpattern?: (id: number) => void;
    /** Out: what the tool expects next and the grid, for the status row above the canvas. */
    hint?: string;
  } = $props();

  /** The sketch with the copies of its patterns as plain entities (they are drawn and tapped, never dragged). */
  const ex = $derived(expand(store.s));
  const exPts = $derived(new Map(ex.s.pts.map((p) => [p.id, p])));

  /** The sketch's own elements as drawn, with what stands at its corners. */
  const drawn = $derived(ex.s.ents.filter((e) => !ex.byEnt.has(e.id)));
  const axes = $derived(axisLines(store.s));
  /** Corners cut round or slanted: no line reaches them. */
  const cut = $derived(new Set(ex.byCorner.values()));
  /** Only to look at, or a change is being tried: it moves and zooms, nothing in it can be tapped. */
  const still = $derived(readonly || store.trial !== null);

  let el: SVGSVGElement | undefined = $state();
  // 0 until the canvas is measured; fitting waits for the real size.
  let w = $state(0);
  let h = $state(0);
  /** View: centre (mm) and scale (px per mm). */
  let view = $state({ cx: 60, cy: 40, k: 3 });

  $effect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      w = e.contentRect.width;
      h = e.contentRect.height;
    });
    ro.observe(el);
    return () => ro.disconnect();
  });

  /** Fits the drawing into the view (or a 200 mm area when empty), with room for the pattern lanes. */
  export function fit() {
    // Rows and grids put their sizes in a lane outside the part; a bolt circle keeps them inside.
    const lanes = store.s.pats.some((p) => p.kind === 'row' || p.kind === 'grid');
    // "Nur Löcher" names its helper lines and the reference outside the drawing: room as for lanes.
    view = fitView(bounds(ex.s) ?? { minX: 0, minY: 0, maxX: 200, maxY: 120 }, w, h, lanes || store.s.holes || overall.length ? PATTERN_ROOM : LABEL_ROOM);
    untouched = true;
  }
  /** No pan or zoom by hand since the last fit: a new canvas size fits again. */
  let untouched = true;
  $effect(() => {
    // The canvas resized (or measured for the first time) while not moved by hand.
    if (w > 0 && h > 0 && untouched) untrack(fit);
  });
  $effect(() => {
    // A sketch opened, a pattern made or grown.
    void store.refits;
    untrack(() => w > 0 && h > 0 && fit());
  });

  const sx = (x: number) => w / 2 + (x - view.cx) * view.k;
  const sy = (y: number) => h / 2 - (y - view.cy) * view.k;
  function world(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = el!.getBoundingClientRect();
    return { x: view.cx + (e.clientX - r.left - w / 2) / view.k, y: view.cy - (e.clientY - r.top - h / 2) / view.k };
  }

  /** Grid step (mm): the smallest of 1, 2, 5 … that is at least 20 px. */
  const grid = $derived([1, 2, 5, 10, 20, 50, 100, 200, 500].find((g) => g * view.k >= 20) ?? 1000);
  const gridLines = $derived.by(() => {
    const x0 = view.cx - w / 2 / view.k;
    const x1 = view.cx + w / 2 / view.k;
    const y0 = view.cy - h / 2 / view.k;
    const y1 = view.cy + h / 2 / view.k;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = Math.ceil(x0 / grid) * grid; x <= x1 && xs.length < 200; x += grid) xs.push(x);
    for (let y = Math.ceil(y0 / grid) * grid; y <= y1 && ys.length < 200; y += grid) ys.push(y);
    return { xs, ys };
  });

  /** Many sizes: only the overall one is drawn, and those of what is chosen. */
  const calm = $derived(quiet(store.s));
  const corners = $derived(new Set(store.s.ents.flatMap((e) => (e.kind === 'path' ? e.v : []))));
  /** The points drawn, and so the ones a finger can take: with many sizes not the centres of arcs, unless theirs is chosen. */
  const dots = $derived.by(() => {
    if (!calm) return store.s.pts;
    const hidden = new Set(store.s.ents.flatMap((e) => (e.kind === 'arc' && !store.sel.includes(e.id) ? [e.c] : [])));
    for (const e of store.s.ents) if (e.kind === 'line' || e.kind === 'circle') for (const p of e.kind === 'line' ? [e.a, e.b] : [e.c]) hidden.delete(p);
    return store.s.pts.filter((p) => !hidden.has(p.id));
  });

  type Snap = { x: number; y: number; pt?: number };
  /**
   * Nearest point within 24 px (other than `skip`), else the grid. Corners of free contours are
   * no points to join: they lie close together, and one dragged there would swallow the next.
   */
  function snap(p: { x: number; y: number }, skip?: number): Snap {
    // A corner of a contour goes in tenths of the grid: such a shape is moved by small steps.
    if (skip !== undefined && corners.has(skip)) {
      const fine = grid / 10;
      return { x: Math.round(p.x / fine) * fine, y: Math.round(p.y / fine) * fine };
    }
    // A contour being drawn closes on its first corner.
    const [first] = pending;
    if (store.tool === 'path' && first && Math.hypot(first.x - p.x, first.y - p.y) * view.k < 24) return { ...first, pt: -1 };
    let best: Snap | null = null;
    let d = 24 / view.k;
    for (const q of dots) {
      if (q.id === skip || corners.has(q.id)) continue;
      const dq = Math.hypot(q.x - p.x, q.y - p.y);
      if (dq < d) {
        d = dq;
        best = { x: q.x, y: q.y, pt: q.id };
      }
    }
    return best ?? { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid };
  }

  /** Taps of the tool so far, and where the finger is now. */
  let pending = $state<Snap[]>([]);
  let hover = $state<Snap | null>(null);
  /** "Bemaßen": the element waiting for a second tap, the one under the pressed finger, and whether the last pair had no size. */
  let dimFirst = $state<number | null>(null);
  let press = $state<number | null>(null);
  let dimNone = $state(false);
  $effect(() => {
    // A new tool, or the sketch jumped (undo, clearing): start over.
    void store.tool;
    void store.jumps;
    pending = [];
    dimFirst = null;
    dimNone = false;
    piece = null;
    ink = [];
  });
  /** "Freihand": the line of the finger so far (screen). */
  let ink = $state<XY[]>([]);
  function inkAt(e: PointerEvent): XY {
    const r = el!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  /** The stroke is done: what it was meant to be goes into the sketch. */
  function strokeDone() {
    const own = ink;
    ink = [];
    const at = (p: XY): XY => ({ x: view.cx + (p.x - w / 2) / view.k, y: view.cy + (p.y + h / 2) / view.k });
    const up = own.map((p) => ({ x: p.x, y: -p.y }));
    const reads = readings(up).map((r) => mapped(r, at, 1 / view.k));
    if (reads.length) store.addStroke(reads, up.map(at), 28 / view.k);
  }
  /** "Kürzen": the piece under the pressed finger. */
  let piece = $state<Piece | null>(null);
  function trimHit(at: XY): Piece | null {
    const id = hitEnt(at);
    const e = id === null ? undefined : store.s.ents.find((x) => x.id === id);
    return e && !isHelp(e) ? pieceAt(store.s, e.id, at) : null;
  }
  /** An element of the sketch itself under the finger (a pattern copy carries no sizes of its own). */
  const dimHit = (at: { x: number; y: number }) => {
    const id = hitEnt(at);
    return id !== null && !ex.byEnt.has(id) && !ex.byCorner.has(id) ? id : null;
  };

  /** Ends a line chain (Fertig / Escape). */
  export function finish() {
    pending = [];
    dimFirst = null;
    dimNone = false;
  }

  /** The tapped point if it still exists, else a new one there. */
  const resolve = (s: Sketch, p: Snap) => (p.pt !== undefined && s.pts.some((q) => q.id === p.pt) ? p.pt : addPoint(s, p.x, p.y));

  /** Applies a new shape with its automatic conditions; without them if they cannot hold. */
  function draw(fn: (s: Sketch, auto: boolean) => void) {
    if (!store.change((s) => fn(s, true))) store.change((s) => fn(s, false), true);
  }
  const SNAP_ANGLE = Math.tan((3 * Math.PI) / 180);

  function tap(p: Snap) {
    const t = store.tool;
    if (t === 'select' || t === 'trim' || t === 'free') return;
    if (t === 'path') {
      if (p.pt === -1) {
        if (pending.length >= 3) closeContour();
        return;
      }
      const last = pending[pending.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1e-6) pending = [...pending, { x: p.x, y: p.y }];
      return;
    }
    const all = [...pending, p];
    if (t === 'line' && all.length === 2) {
      const [a, b] = all as [Snap, Snap];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) return;
      let end = -1;
      draw((s, auto) => {
        const ia = resolve(s, a);
        end = resolve(s, b);
        const l = addEnt(s, { kind: 'line', a: ia, b: end });
        const dx = Math.abs(b.x - a.x);
        const dy = Math.abs(b.y - a.y);
        if (!auto) return;
        if (dy <= dx * SNAP_ANGLE) addCon(s, { kind: 'horizontal', e: l });
        else if (dx <= dy * SNAP_ANGLE) addCon(s, { kind: 'vertical', e: l });
      });
      // Keep drawing from the end, unless the chain just closed on an old point.
      const q = store.s.pts.find((x) => x.id === end);
      pending = b.pt !== undefined || !q ? [] : [{ x: q.x, y: q.y, pt: q.id }];
      return;
    }
    if (t === 'rect' && all.length === 2) {
      const [a, c] = all as [Snap, Snap];
      if (Math.abs(c.x - a.x) < 1e-6 || Math.abs(c.y - a.y) < 1e-6) return;
      draw((s, auto) => {
        const p = [resolve(s, a), addPoint(s, c.x, a.y), resolve(s, c), addPoint(s, a.x, c.y)];
        const l = p.map((id, i) => addEnt(s, { kind: 'line', a: id, b: p[(i + 1) % 4]! }));
        if (!auto) return;
        addCon(s, { kind: 'horizontal', e: l[0]! });
        addCon(s, { kind: 'horizontal', e: l[2]! });
        addCon(s, { kind: 'vertical', e: l[1]! });
        addCon(s, { kind: 'vertical', e: l[3]! });
      });
      pending = [];
      return;
    }
    if (t === 'circle' && all.length === 2) {
      const [c, r] = all as [Snap, Snap];
      const rr = Math.hypot(r.x - c.x, r.y - c.y);
      if (rr < 1e-6) return;
      store.change((s) => void addEnt(s, { kind: 'circle', c: resolve(s, c), r: rr }), true);
      pending = [];
      return;
    }
    if (t === 'arc' && all.length === 3) {
      const [a, b, mid] = all as [Snap, Snap, Snap];
      const c = centre(a, b, mid);
      pending = [];
      if (!c) return;
      // Counter-clockwise from start to end, unless the middle tap lies the other way round.
      const ang = (p: Snap) => Math.atan2(p.y - c.y, p.x - c.x);
      const ccw = (from: number, to: number) => (to - from + 4 * Math.PI) % (2 * Math.PI);
      const through = ccw(ang(a), ang(mid)) < ccw(ang(a), ang(b));
      store.change((s) => {
        const ia = resolve(s, a);
        const ib = resolve(s, b);
        const ic = addPoint(s, c.x, c.y);
        addEnt(s, through ? { kind: 'arc', c: ic, a: ia, b: ib } : { kind: 'arc', c: ic, a: ib, b: ia });
      }, true);
      return;
    }
    pending = all;
  }

  /** The corners tapped so far become a contour (back at the first one, or by the button). */
  function closeContour() {
    const at = pending.map((p) => ({ x: p.x, y: p.y }));
    pending = [];
    if (at.length >= 3) store.addContour(at);
  }

  /** Centre of the circle through three points, or null if they lie on a line. */
  function centre(a: Snap, b: Snap, c: Snap): { x: number; y: number } | null {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-9) return null;
    const a2 = a.x * a.x + a.y * a.y;
    const b2 = b.x * b.x + b.y * b.y;
    const c2 = c.x * c.x + c.y * c.y;
    return { x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d };
  }

  // Pointers: one finger taps, drags a point or pans; two fingers zoom.
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: {
    /** `label`: on a size label; a tap opens it, moving pans. `badge`: on the "7×" of a pattern. */
    kind: 'pan' | 'point' | 'pinch' | 'label' | 'badge' | 'dim' | 'trim' | 'stroke';
    tap?: SizeTap;
    pat?: number;
    id?: number;
    x0: number;
    y0: number;
    view0: typeof view;
    moved: boolean;
    d0?: number;
    /** Point the dragged one sits on now (merged on release). */
    onto?: number;
  } | null = null;
  /** Latest drag target, applied once per frame. */
  let dragTo: { id: number; x: number; y: number } | null = null;
  let frame = 0;
  function dragFrame() {
    frame = 0;
    if (dragTo) store.drag(dragTo.id, dragTo.x, dragTo.y);
    dragTo = null;
  }
  function stopDrag(onto?: number, from?: number) {
    if (frame) cancelAnimationFrame(frame);
    dragFrame();
    store.dragEnd(onto !== undefined && from !== undefined ? { from, onto } : undefined);
  }

  function hitPoint(p: { x: number; y: number }): number | null {
    let best: number | null = null;
    let d = 24 / view.k;
    for (const q of dots) {
      const dq = Math.hypot(q.x - p.x, q.y - p.y);
      if (dq < d) {
        d = dq;
        best = q.id;
      }
    }
    return best;
  }

  /** The entity within 18 px (a copy too), and how far (px). */
  function nearEnt(p: { x: number; y: number }): { id: number; px: number } | null {
    let best: { id: number; px: number } | null = null;
    for (const e of ex.s.ents) {
      const px = distance(ex.s, e, p.x, p.y) * view.k;
      if (px < (best?.px ?? 18)) best = { id: e.id, px };
    }
    return best;
  }
  const hitEnt = (p: { x: number; y: number }) => nearEnt(p)?.id ?? null;

  /** A tap with "Auswählen": a copy opens its panel (Z3d), anything else is selected. */
  function tapEnt(at: { x: number; y: number }) {
    const id = hitEnt(at);
    const c = id === null ? undefined : ex.byEnt.get(id);
    const corner = id === null ? undefined : ex.byCorner.get(id);
    const free = store.lineFor === null && !store.refFor;
    // The other half, or the axis: what they follow is said in the panel of the mirror.
    const mirror = free ? store.s.pats.find((p) => p.kind === 'mirror' && (p.id === c?.pat || (id !== null && axes.has(id) && p.axis === id))) : undefined;
    if (mirror) onpattern?.(mirror.id);
    else if (corner !== undefined) {
      if (free && !store.multi) store.pickJoint(corner);
    } else if (c && store.lineFor === null) store.pickCopy(c.pat, c.index);
    else if (id !== null && !c && store.s.ents.find((e) => e.id === id)?.kind === 'path') store.pickContour(id, at);
    else store.select(c ? null : id);
  }

  /** A tap on a point: a contour's corner is chosen itself, unless another element is closer to the finger. */
  function tapPoint(pt: number, at: { x: number; y: number }) {
    const e = contourAt(store.s, pt);
    const near = nearEnt(at);
    const p = point(store.s, pt);
    // Right on a corner between two lines: that corner is meant, not one of its lines.
    if (!e && !store.multi && !store.refFor && store.lineFor === null && Math.hypot(p.x - at.x, p.y - at.y) * view.k < 18 && sidesAt(store.s, pt)) return store.pickJoint(pt);
    if (e && (!near || near.id === e.id || near.px > Math.hypot(p.x - at.x, p.y - at.y) * view.k)) store.pickContour(e.id, { corner: pt });
    else tapEnt(at);
  }

  function down(e: PointerEvent) {
    el?.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      if (gesture?.kind === 'point') stopDrag();
      press = null;
      piece = null;
      ink = [];
      const [p, q] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture = { kind: 'pinch', x0: (p.x + q.x) / 2, y0: (p.y + q.y) / 2, view0: { ...view }, moved: true, d0: Math.hypot(p.x - q.x, p.y - q.y) };
      return;
    }
    if (still) {
      gesture = { kind: 'pan', x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
      return;
    }
    if (store.tool === 'free') {
      ink = [inkAt(e)];
      gesture = { kind: 'stroke', x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
      return;
    }
    const at = world(e);
    // "Bemaßen": what is under the finger lights up; sliding the finger moves it; letting go takes it.
    if (store.tool === 'dim') {
      press = dimHit(at);
      gesture = { kind: 'dim', x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
      return;
    }
    // "Kürzen" goes the same way: off the element nothing happens.
    if (store.tool === 'trim') {
      piece = trimHit(at);
      gesture = { kind: piece ? 'trim' : 'pan', x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
      return;
    }
    let pt = store.tool === 'select' ? hitPoint(at) : null;
    // Sizes are tapped with "Auswählen" only; the drawing tools put points there.
    const label = store.tool === 'select' ? (e.target as Element | null)?.closest?.('[data-tap]') : null;
    const hit = label ? taps[Number(label.getAttribute('data-tap'))] : undefined;
    let tap = hit?.tap;
    if (hit && tap) {
      const r = el!.getBoundingClientRect();
      const toLabel = Math.hypot(e.clientX - r.left - (hit.x + hit.w / 2), e.clientY - r.top - (hit.y + 24));
      const near = nearEnt(at);
      // Closer to a line than to the label's text: the line is meant.
      if (near && near.px < toLabel) tap = undefined;
      // A label wins over a point, unless the finger is right on the point.
      if (tap && pt !== null) {
        const p = point(store.s, pt);
        if (Math.hypot(p.x - at.x, p.y - at.y) * view.k > 12) pt = null;
      }
    }
    const badge = store.tool === 'select' ? (e.target as Element | null)?.closest?.('[data-pat]') : null;
    if (badge && pt === null) {
      gesture = { kind: 'badge', pat: Number(badge.getAttribute('data-pat')), x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
      return;
    }
    const kind = pt !== null ? 'point' : tap ? 'label' : 'pan';
    gesture = { kind, id: pt ?? undefined, tap: kind === 'label' ? tap : undefined, x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
  }

  function move(e: PointerEvent) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const at = world(e);
    if (store.tool !== 'select' && store.tool !== 'dim' && store.tool !== 'trim' && store.tool !== 'free') hover = snap(at);
    if (!gesture) return;
    if (gesture.kind === 'stroke') {
      // Every place the finger was, not only the one per frame.
      const all = e.getCoalescedEvents?.() ?? [];
      ink = [...ink, ...(all.length ? all : [e]).map(inkAt)];
      return;
    }
    if (gesture.kind === 'trim') {
      piece = trimHit(at);
      return;
    }
    if (gesture.kind === 'dim') {
      press = dimHit(at);
      return;
    }
    if (gesture.kind === 'pinch' && pointers.size === 2) {
      const [p, q] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const v0 = gesture.view0;
      const k = Math.min(200, Math.max(0.05, v0.k * (Math.hypot(p.x - q.x, p.y - q.y) / gesture.d0!)));
      // The drawing point under the fingers at the start stays under them.
      const r = el!.getBoundingClientRect();
      const wx = v0.cx + (gesture.x0 - r.left - w / 2) / v0.k;
      const wy = v0.cy - (gesture.y0 - r.top - h / 2) / v0.k;
      const mx = (p.x + q.x) / 2 - r.left - w / 2;
      const my = (p.y + q.y) / 2 - r.top - h / 2;
      view = { k, cx: wx - mx / k, cy: wy + my / k };
      untouched = false;
      return;
    }
    const dx = e.clientX - gesture.x0;
    const dy = e.clientY - gesture.y0;
    if (!gesture.moved && Math.hypot(dx, dy) < 8) return;
    // A corner taken along is the one chosen: its place shows while it moves.
    const taken = !gesture.moved && gesture.kind === 'point' && gesture.id !== undefined ? contourAt(store.s, gesture.id) : undefined;
    if (taken && !store.multi && !store.refFor && store.lineFor === null) store.pickContour(taken.id, { corner: gesture.id! });
    gesture.moved = true;
    if (gesture.kind === 'point' && gesture.id !== undefined) {
      const s = snap(at, gesture.id);
      gesture.onto = s.pt;
      dragTo = { id: gesture.id, x: s.x, y: s.y };
      frame ||= requestAnimationFrame(dragFrame);
    } else if (gesture.kind === 'pan' || gesture.kind === 'label' || gesture.kind === 'badge') {
      view = { ...view, cx: gesture.view0.cx - dx / view.k, cy: gesture.view0.cy + dy / view.k };
      untouched = false;
    }
  }

  function up(e: PointerEvent) {
    pointers.delete(e.pointerId);
    const g = gesture;
    if (pointers.size > 0) return;
    gesture = null;
    if (!g) return;
    if (g.kind === 'dim') {
      const step = dimTap(store.s, dimFirst, press);
      press = null;
      dimFirst = step.first;
      dimNone = step.none;
      store.pick(step.select);
      if (step.open) onsize?.(step.open);
      return;
    }
    if (g.kind === 'stroke') return strokeDone();
    if (g.kind === 'trim') {
      const p = piece;
      piece = null;
      if (p) store.trim(p);
      return;
    }
    if (g.kind === 'point') {
      if (g.moved) stopDrag(g.onto, g.id);
      else if (g.id !== undefined) tapPoint(g.id, world(e));
      return;
    }
    if (g.moved || g.kind === 'pinch' || still) return;
    if (g.kind === 'label' && g.tap) {
      sizeTapped(g.tap);
      return;
    }
    if (g.kind === 'badge' && g.pat !== undefined) {
      onpattern?.(g.pat);
      return;
    }
    const at = world(e);
    if (store.tool === 'select') tapEnt(at);
    else tap(snap(at));
  }

  /**
   * A size of one element is tapped like the element: with another one chosen, both are chosen
   * (for an angle or distance between them). Its keypad opens when it alone is chosen.
   */
  function sizeTapped(t: SizeTap) {
    const [id] = t.ids;
    if (t.ids.length !== 1 || id === undefined) return onsize?.(t);
    if (!(store.sel.length === 1 && store.sel[0] === id)) store.select(id);
    if (store.sel.length === 1 && store.sel[0] === id) onsize?.(t);
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    const at = world(e);
    const k = Math.min(200, Math.max(0.05, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    // Zoom around the pointer.
    view = { k, cx: at.x - (at.x - view.cx) * (view.k / k), cy: at.y - (at.y - view.cy) * (view.k / k) };
    untouched = false;
  }

  /** A size on the canvas, one decimal at most, in the UI language. */
  const n = (v: number) => num(v, 1);
  /** From a photo and not checked yet. */
  const near = (from: unknown, text: string) => (from ? `≈ ${text}` : text);

  /** SVG path of an entity (of the sketch or a copy) in screen coordinates. */
  function entPath(e: Ent, P: (id: number) => XY = (id) => exPts.get(id) ?? point(store.s, id)): string {
    if (e.kind === 'line') {
      const a = P(e.a);
      const b = P(e.b);
      return `M${sx(a.x)} ${sy(a.y)}L${sx(b.x)} ${sy(b.y)}`;
    }
    if (e.kind === 'path') {
      const segs = contourSegs(P, e);
      const to = segs.map((g) => {
        const end = `${sx(g.z[0])} ${sy(g.z[1])}`;
        if (!g.b) return `L${end}`;
        const r = ((Math.hypot(g.z[0] - g.a[0], g.z[1] - g.a[1]) * (1 + g.b * g.b)) / (4 * Math.abs(g.b))) * view.k;
        // Mirrored screen: see the arc below.
        return `A${r} ${r} 0 ${Math.abs(g.b) > 1 ? 1 : 0} ${g.b > 0 ? 0 : 1} ${end}`;
      });
      return segs[0] ? `M${sx(segs[0].a[0])} ${sy(segs[0].a[1])}${to.join('')}Z` : '';
    }
    const c = P(e.c);
    if (e.kind === 'circle') {
      const r = e.r * view.k;
      return `M${sx(c.x) - r} ${sy(c.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    }
    const a = P(e.a);
    const b = P(e.b);
    const r = Math.hypot(a.x - c.x, a.y - c.y) * view.k;
    let sw = Math.atan2(b.y - c.y, b.x - c.x) - Math.atan2(a.y - c.y, a.x - c.x);
    while (sw <= 1e-9) sw += 2 * Math.PI;
    // Sweep flag 0: the screen is mirrored (Y down), so the drawing's counter-clockwise arc is drawn this way.
    return `M${sx(a.x)} ${sy(a.y)}A${r} ${r} 0 ${sw > Math.PI ? 1 : 0} 0 ${sx(b.x)} ${sy(b.y)}`;
  }

  /** Box around entities of the expanded sketch, on the screen. */
  function screenBox(ids: number[]): { x0: number; y0: number; x1: number; y1: number } {
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const add = (q: XY, r = 0) => {
      b.x0 = Math.min(b.x0, sx(q.x - r));
      b.x1 = Math.max(b.x1, sx(q.x + r));
      b.y0 = Math.min(b.y0, sy(q.y + r));
      b.y1 = Math.max(b.y1, sy(q.y - r));
    };
    for (const id of ids) {
      const e = ex.s.ents.find((x) => x.id === id);
      if (!e) continue;
      if (e.kind === 'line') [e.a, e.b].forEach((p) => add(exPts.get(p)!));
      else if (e.kind === 'circle') add(exPts.get(e.c)!, e.r);
      else if (e.kind === 'path') contourSegs((p) => exPts.get(p)!, e).flatMap(segReach).forEach((q) => add(q));
      else {
        const c = exPts.get(e.c)!;
        const a = exPts.get(e.a)!;
        add(c, Math.hypot(a.x - c.x, a.y - c.y));
      }
    }
    return b;
  }

  /** Patterns shown with their sizes: the one open in the panel, the one a copy of is tapped, the one whose template is chosen. */
  const active = $derived(new Set(store.s.pats.filter((p) => p.id === store.panel || p.id === store.copy?.pat || (p.kind !== 'mirror' && p.of.some((id) => store.sel.includes(id)))).map((p) => p.id)));

  /** How each copy is drawn: left out (dashed), not fitting (amber), tapped (dashed blue). */
  function copyLook(pat: number, index: number, skipped: boolean): string {
    if (skipped) return 'skipped';
    if (store.copy?.pat === pat && store.copy.index === index) return 'picked';
    // In a proposal a row is about all of them.
    if (readonly && store.s.pats.find((p) => p.id === pat)?.of.some((id) => lit.includes(id))) return 'lit';
    const f = findings.find((x) => x.pat === pat);
    return f && (f.out.includes(index) || f.tight.includes(index)) ? 'bad' : '';
  }

  type Tone = 'accent' | 'warn' | 'muted';
  /**
   * A label of the canvas before it is placed: what it says, where it wants to be and how it may
   * move (`dir`: out, `along`: on its own line `own`). A tag moved off its `anchor` gets a leader.
   */
  type Item = {
    key: string;
    x: number;
    y: number;
    text: string;
    kind: 'size' | 'mark' | 'tag' | 'sub' | 'ask' | 'help' | 'ref';
    tone?: Tone;
    on?: boolean;
    tap?: SizeTap;
    pat?: number;
    anchor?: XY;
    dir?: XY;
    along?: XY;
    span?: number;
    own?: string[];
    optional?: boolean;
  };
  /** A drawn helper line: a dimension line (in the way of other labels), an angle arc, a dashed reference. */
  type Stroke = { key: string; d: string; kind: 'dim' | 'angle' | 'ref'; on?: boolean; seg?: [XY, XY] };

  /** Size of a label's pill (px), by its kind and text. */
  function boxOf(i: Pick<Item, 'kind' | 'text'>): { w: number; h: number } {
    if (i.kind === 'tag') return { w: i.text.length * 7.6 + 22, h: 26 };
    if (i.kind === 'ask') return { w: 68, h: 30 };
    if (i.kind === 'mark') return { w: i.text.length * 9 + 8, h: 22 };
    if (i.kind === 'sub') return { w: i.text.length * 7 + 8, h: 18 };
    if (i.kind === 'help') return { w: i.text.length * 7.2 + 8, h: 18 };
    if (i.kind === 'ref') return { w: i.text.length * 8 + 8, h: 18 };
    return { w: i.text.length * 8.4 + 14, h: 22 };
  }

  /** Unit vector from a to b on the screen. */
  const unit = (a: XY, b: XY): XY => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };

  /** Marks of the patterns: "Vorlage" or "7×", their sizes in a lane outside the part, the bolt circle, and what is left out or does not fit. */
  function patternScene(items: Item[], strokes: Stroke[], rings: { key: string; cx: number; cy: number; r: number }[], bands: Rect[]) {
    const t = say.pattern;
    for (const p of store.s.pats) {
      if (p.kind === 'mirror') continue;
      const own = ex.copies.filter((c) => c.pat === p.id);
      const tb = screenBox(p.of);
      // To look at, a pattern shows its sizes at once: the operator cannot open it.
      const on = readonly || active.has(p.id);
      const top = { x: (tb.x0 + tb.x1) / 2, y: tb.y0 };
      if (on && !readonly) items.push({ key: `t:v${p.id}`, x: top.x, y: tb.y0 - 20, text: t.template, kind: 'tag', tone: 'accent', anchor: top });
      else {
        const text = t.times(total(p) - p.skip.length);
        const w = boxOf({ kind: 'tag', text }).w;
        items.push({ key: `t:n${p.id}`, x: tb.x1 + 4 + w / 2, y: tb.y0 - 10, text, kind: 'tag', tone: 'accent', pat: p.id, anchor: { x: tb.x1, y: tb.y0 } });
      }
      const f = findings.find((x) => x.pat === p.id);
      const bad = f ? [...new Set([...f.out, ...f.tight])] : [];
      const first = bad.includes(0) ? { ents: p.of } : own.find((c) => bad.includes(c.index));
      if (f && first) {
        const b = screenBox(first.ents);
        const text = f.out.length ? t.outside(f.out.length) : t.tooClose(f.tight.length);
        const w = boxOf({ kind: 'tag', text }).w;
        items.push({ key: `t:f${p.id}`, x: b.x1 + 10 + w / 2, y: (b.y0 + b.y1) / 2, text, kind: 'tag', tone: 'warn', anchor: { x: b.x1, y: (b.y0 + b.y1) / 2 } });
      }
      if (!on) continue;
      const left = own.find((c) => c.skipped);
      if (left) {
        const b = screenBox(left.ents);
        items.push({ key: `t:s${p.id}`, x: (b.x0 + b.x1) / 2, y: b.y1 + 18, text: t.skippedTag, kind: 'tag', tone: 'muted', anchor: { x: (b.x0 + b.x1) / 2, y: b.y1 } });
      }
      const picked = own.find((c) => store.copy?.pat === p.id && store.copy.index === c.index);
      if (picked) {
        const b = screenBox(picked.ents);
        items.push({ key: `t:c${p.id}`, x: (b.x0 + b.x1) / 2, y: b.y1 + 22, text: t.copyTagAt(picked.index + 1), kind: 'tag', tone: 'accent', anchor: { x: (b.x0 + b.x1) / 2, y: b.y1 } });
      }
      const d = patternDims(store.s, p, LANE / view.k);
      d.lines.forEach((l, i) => {
        const a = { x: sx(l.from.x), y: sy(l.from.y) };
        const z = { x: sx(l.to.x), y: sy(l.to.y) };
        const u = unit(a, z);
        // Short ticks across the line at both ends.
        const [nx, ny] = [-u.y * 6, u.x * 6];
        const key = `m:${p.id}-${i}`;
        strokes.push({ key, kind: 'dim', d: `M${a.x} ${a.y}L${z.x} ${z.y}M${a.x - nx} ${a.y - ny}l${2 * nx} ${2 * ny}M${z.x - nx} ${z.y - ny}l${2 * nx} ${2 * ny}`, seg: [a, z] });
        const which = p.kind === 'row' ? 'step' : l.n.x ? 'dy' : 'dx';
        const text = near(l.kind === 'span' && p.from?.includes(which), l.kind === 'edge' || l.count === 1 ? n(l.step) : `${l.count} × ${n(l.step)} = ${n(l.count * l.step)}`);
        const mid = { x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 };
        items.push({ key: `m:${key}`, ...mid, text, kind: 'size', on: asked === `p${p.id}:${which}`, along: u, span: Math.hypot(z.x - a.x, z.y - a.y), own: [key, 'lane'] });
        // Out of the part on the screen: the lane's side.
        const out = { x: l.n.x, y: -l.n.y };
        if (l.kind === 'span' && p.kind === 'row' && p.spread === 'edges') items.push({ key: `u:${key}`, x: mid.x + out.x * 22, y: mid.y + out.y * 22, text: t.follows, kind: 'sub', dir: out, own: ['lane'], optional: true });
        // The lane between the part and this line is kept for pattern sizes: overall sizes go further out.
        const xs = [a.x, z.x, a.x - out.x * LANE, z.x - out.x * LANE];
        const ys = [a.y, z.y, a.y - out.y * LANE, z.y - out.y * LANE];
        bands.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
      });
      if (d.circle) {
        const c = d.circle;
        const cx = sx(c.c.x);
        const cy = sy(c.c.y);
        const r = c.r * view.k;
        rings.push({ key: `r${p.id}`, cx, cy, r });
        const hole = Math.max(tb.x1 - tb.x0, tb.y1 - tb.y0) / 2;
        items.push({ key: `t:p${p.id}`, x: cx, y: cy + r + hole + 20, text: near(p.from?.includes('d'), t.pcdTag(n(c.r * 2))), kind: 'tag', tone: 'accent', anchor: { x: cx, y: cy + r } });
        // The step between the template and the next copy, inside the circle.
        const ang = (c.start + c.step / 2) * DEG;
        const rr = Math.max(r - hole - 22, r * 0.5);
        items.push({ key: `g:a${p.id}`, x: cx + rr * Math.sin(ang), y: cy - rr * Math.cos(ang), text: `${n(c.step)}°`, kind: 'size' });
      }
    }
  }

  /** The open size the note points at, as a dashed "? mm" at its element; a tap opens its field. */
  function askScene(items: Item[], strokes: Stroke[]) {
    const [e, f] = (ask ?? []).map((id) => store.s.ents.find((x) => x.id === id));
    if (!e) return;
    if (f) {
      if (e.kind === 'path' || f.kind === 'path') return;
      const corner = e.kind === 'line' && f.kind === 'line' && !gap(store.s, e, f) ? [e.a, e.b].find((p) => p === f.a || p === f.b) : undefined;
      if (corner !== undefined) {
        const q = point(store.s, corner);
        items.push({ key: 'a:ask', x: sx(q.x), y: sy(q.y) + 26, text: '? °', kind: 'ask', dir: { x: 0, y: 1 } });
        return;
      }
      const { from, to } = gapEnds(store.s, e, f);
      const [a, z] = [from, to].map((q) => ({ x: sx(q.x), y: sy(q.y) })) as [XY, XY];
      strokes.push({ key: 'a:ask', kind: 'dim', on: true, d: `M${a.x} ${a.y}L${z.x} ${z.y}`, seg: [a, z] });
      items.push({ key: 'a:ask', x: (a.x + z.x) / 2, y: (a.y + z.y) / 2, text: say.unknownSize, kind: 'ask', along: unit(a, z), span: Math.hypot(z.x - a.x, z.y - a.y), own: ['a:ask'] });
      return;
    }
    let mid = middle(store.s, e);
    let dir: XY = { x: 0, y: -1 };
    if (e.kind === 'line') {
      const nn = away(store.s, e, hub);
      dir = nn;
    } else if (e.kind === 'circle') mid = { x: point(store.s, e.c).x, y: point(store.s, e.c).y + e.r };
    const field = e.kind === 'line' ? 'length' : e.kind === 'circle' ? 'diameter' : 'radius';
    items.push({ key: 'a:ask', x: sx(mid.x) + dir.x * 26, y: sy(mid.y) + dir.y * 24, text: say.unknownSize, kind: 'ask', dir, tap: { ids: [e.id], field } as SizeTap });
  }

  /** With a mirrored half the middle of both: sizes go out from there. */
  const hub = $derived.by(() => {
    const b = store.s.pats.some((p) => p.kind === 'mirror') ? bounds(ex.s) : null;
    return b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : undefined;
  });

  /** Unit normal of a line on the screen, pointing away from `from` (model; the middle of the drawing). */
  function away(s: Sketch, e: Extract<Ent, { kind: 'line' }>, from?: XY): XY {
    const b = bounds(s);
    const mx = from?.x ?? (b ? (b.minX + b.maxX) / 2 : 0);
    const my = from?.y ?? (b ? (b.minY + b.maxY) / 2 : 0);
    const a = point(s, e.a);
    const z = point(s, e.b);
    const l = Math.hypot(z.x - a.x, z.y - a.y) || 1;
    let nx = -(z.y - a.y) / l;
    let ny = (z.x - a.x) / l;
    if (nx * ((a.x + z.x) / 2 - mx) + ny * ((a.y + z.y) / 2 - my) < 0) {
      nx = -nx;
      ny = -ny;
    }
    return { x: nx, y: -ny };
  }

  /** Sizes (outside the drawing, moving out past the pattern lanes) and, on the chosen elements, their conditions. */
  function sizeScene(items: Item[]) {
    const s = store.s;
    const marks = new Map<number, string[]>();
    const mark = (e: number, t: string) => marks.set(e, [...(marks.get(e) ?? []), t]);
    // Lines of a pattern's template: their sizes stay beside the template, not out at the part's edge.
    const home = new Map<number, XY>();
    for (const p of s.pats) {
      if (p.kind === 'mirror') continue;
      const pts = p.of.flatMap((id) => {
        const e = s.ents.find((x) => x.id === id);
        return e ? [middle(s, e)] : [];
      });
      const c = { x: pts.reduce((a, q) => a + q.x, 0) / (pts.length || 1), y: pts.reduce((a, q) => a + q.y, 0) / (pts.length || 1) };
      for (const id of p.of) home.set(id, c);
    }
    // Signs only for the one chosen element: on a whole template they would crowd it.
    const one = store.sel.length === 1 && !walking && !store.trial ? store.sel[0] : undefined;
    // The hole gets a new size: the old one beside it would only confuse.
    const trial = store.trial?.kind === 'screw' && store.trial.m !== null ? alike(s, store.trial.id) : [];
    for (const c of sizes) {
      const e = s.ents.find((x) => x.id === c.e);
      if (!e) continue;
      if (c.kind === 'angle' || c.kind === 'between' || c.kind === 'distance') continue;
      if (c.kind === 'radius' && trial.includes(c.e)) continue;
      if (c.kind === 'length' && !readonly && slotMore(s, [c.e])) continue;
      if (c.kind === 'length' || c.kind === 'radius') {
        // Lines: beside the middle, outwards; arcs and circles: above the top.
        let mid = middle(s, e);
        if (e.kind === 'circle') mid = { x: point(s, e.c).x, y: point(s, e.c).y + e.r };
        const own = home.get(e.id);
        const dir = e.kind === 'line' ? away(s, e, own ?? hub) : { x: 0, y: -1 };
        const text = near(c.from, c.kind === 'length' ? n(c.value) : e.kind === 'circle' ? `Ø${n(c.value * 2)}` : `R${n(c.value)}`);
        const field = c.kind === 'length' ? 'length' : e.kind === 'circle' ? 'diameter' : 'radius';
        // A template's size looks for room around the template (no direction out).
        items.push({ key: `s:${c.id}`, x: sx(mid.x) + dir.x * 18, y: sy(mid.y) + dir.y * 16, text, kind: 'size', on: asked === `c${c.id}`, dir: own ? undefined : dir, tap: { ids: [e.id], field } });
      } else {
        // Signs on the chosen elements only: ↔ horizontal, ↕ vertical, = equal, ∥ parallel, ⊥ perpendicular, ⌒ tangent.
        // U+FE0E: draw the arrows as text, not as coloured emoji.
        const sym = { horizontal: '↔\uFE0E', vertical: '↕\uFE0E', equal: '=', parallel: '∥', perpendicular: '⊥', tangent: '⌒' }[c.kind];
        if (c.e === one) mark(c.e, sym);
        if ('f' in c && c.f === one) mark(c.f, sym);
      }
    }
    for (const [id, syms] of marks) {
      const e = s.ents.find((x) => x.id === id);
      if (!e) continue;
      const mid = middle(s, e);
      const dir = e.kind === 'line' ? away(s, e, hub) : { x: 0, y: 1 };
      // Inside the drawing, beside the line.
      items.push({ key: `k:${id}`, x: sx(mid.x) - dir.x * 16, y: sy(mid.y) - dir.y * 16, text: syms.join(' '), kind: 'mark', dir: { x: -dir.x, y: -dir.y }, optional: true });
    }
  }

  /**
   * Set angles: an arc between the two legs and the value beside it. A line against the
   * horizontal gets a short dashed reference from its left end.
   */
  function angleScene(items: Item[], strokes: Stroke[]) {
    const s = store.s;
    const big = w > 1100 ? 50 : 34;
    let on = false;
    let from: string | undefined;
    let tap: SizeTap = { ids: [], field: 'slope' };
    /** Arc of `r` px at screen point (px, py) from model direction u to model direction v. */
    const arc = (key: number, px: number, py: number, u: number, v: number, r: number, value: number, ref = '') => {
      const th = Math.atan2(Math.sin(v - u), Math.cos(v - u));
      const at = (t: number, k: number) => [px + k * Math.cos(t), py - k * Math.sin(t)] as const;
      const [x0, y0] = at(u, r);
      const [x1, y1] = at(v, r);
      const [lx, ly] = at(u + th / 2, r + 24);
      // Model counter-clockwise is sweep flag 0 on the mirrored screen.
      strokes.push({ key: `g:${key}`, kind: 'angle', on, d: `M${x0} ${y0}A${r} ${r} 0 0 ${th > 0 ? 0 : 1} ${x1} ${y1}` });
      if (ref) strokes.push({ key: `r:${key}`, kind: 'ref', on, d: ref });
      items.push({ key: `g:${key}`, x: lx, y: ly, text: near(from, `${n(value)}°`), kind: 'size', on, tap });
    };
    for (const c of sizes) {
      const e = s.ents.find((x) => x.id === c.e);
      on = store.sel.includes(c.e) || ('f' in c && store.sel.includes(c.f));
      from = c.from;
      tap = c.kind === 'between' ? { ids: [c.e, c.f], field: 'between' } : { ids: [c.e], field: e?.kind === 'arc' ? 'sweep' : 'slope' };
      if (c.kind === 'angle' && e?.kind === 'arc') {
        const mid = middle(s, e);
        const o = point(s, e.c);
        const l = Math.hypot(mid.x - o.x, mid.y - o.y) || 1;
        items.push({ key: `g:${c.id}`, x: sx(mid.x) - ((mid.x - o.x) / l) * 18, y: sy(mid.y) + ((mid.y - o.y) / l) * 18, text: near(from, `${n(c.value)}°`), kind: 'size', on, tap });
      } else if (c.kind === 'angle' && e?.kind === 'line') {
        let a = point(s, e.a);
        let b = point(s, e.b);
        if (b.x < a.x) [a, b] = [b, a];
        const len = Math.hypot(b.x - a.x, b.y - a.y) * view.k;
        const r = Math.max(18, Math.min(big, len * 0.4));
        arc(c.id, sx(a.x), sy(a.y), 0, Math.atan2(b.y - a.y, b.x - a.x), r, c.value, `M${sx(a.x)} ${sy(a.y)}h${r + 14}`);
      } else if (c.kind === 'between') {
        const f = s.ents.find((x) => x.id === c.f);
        if (e?.kind !== 'line' || f?.kind !== 'line') continue;
        const ids = legs(e, f);
        const [p, q, r0, t] = ids.map((id) => point(s, id)) as [Pt, Pt, Pt, Pt];
        const u = Math.atan2(q.y - p.y, q.x - p.x);
        const v = Math.atan2(t.y - r0.y, t.x - r0.x);
        if (ids[0] === ids[2]) {
          const short = Math.min(Math.hypot(q.x - p.x, q.y - p.y), Math.hypot(t.x - p.x, t.y - p.y)) * view.k;
          arc(c.id, sx(p.x), sy(p.y), u, v, Math.max(18, Math.min(big, short * 0.4)), c.value);
        } else {
          // Lines apart: only the value, between their middles.
          const a = middle(s, e);
          const b = middle(s, f);
          items.push({ key: `g:${c.id}`, x: sx((a.x + b.x) / 2), y: sy((a.y + b.y) / 2), text: near(from, `∠ ${n(c.value)}°`), kind: 'size', on, tap });
        }
      }
    }
  }

  /**
   * Distances: a thin line from the centre (or the middle of the other line) square onto the
   * line, or centre to centre, with the value on it. Where the foot lies beyond the line's ends,
   * a dashed extension of the line leads to it.
   */
  function distanceScene(items: Item[], strokes: Stroke[]) {
    const s = store.s;
    for (const c of sizes) {
      // A proposal keeps the numbers as they were read: from middle to middle, if the drawing says so.
      if (!readonly && (c.kind === 'length' || c.kind === 'distance') && slotScene(items, strokes, c)) continue;
      if (c.kind !== 'distance' || silent(s, c)) continue;
      const e = s.ents.find((x) => x.id === c.e);
      const f = s.ents.find((x) => x.id === c.f);
      if (!e || !f || e.kind === 'path' || f.kind === 'path') continue;
      // Half the bolt circle, whose diameter stands there already.
      if (readonly && s.pats.some((p) => p.kind === 'circle' && p.of.includes(c.f)) && e.kind !== 'line') continue;
      const on = store.sel.includes(c.e) && store.sel.includes(c.f);
      const across = e.kind === 'line' && f.kind === 'line' ? sideToSide(e, f, c.value, !!c.from) : null;
      if (across) {
        dimension(items, strokes, `d:${c.id}`, ...across, c.value, on, { ids: [c.e, c.f], field: 'distance' }, !!c.from);
        continue;
      }
      const { from, to, foot } = gapEnds(s, e, f);
      if (foot) {
        const dx = foot.b.x - foot.a.x;
        const dy = foot.b.y - foot.a.y;
        const t = ((to.x - foot.a.x) * dx + (to.y - foot.a.y) * dy) / (dx * dx + dy * dy || 1);
        const end = t < 0 ? foot.a : t > 1 ? foot.b : null;
        if (end) strokes.push({ key: `x:${c.id}`, kind: 'ref', on, d: `M${sx(end.x)} ${sy(end.y)}L${sx(to.x)} ${sy(to.y)}` });
      }
      const a = { x: sx(from.x), y: sy(from.y) };
      const z = { x: sx(to.x), y: sy(to.y) };
      const key = `d:${c.id}`;
      strokes.push({ key, kind: 'dim', on, d: `M${a.x} ${a.y}L${z.x} ${z.y}`, seg: [a, z] });
      items.push({ key, x: (a.x + z.x) / 2, y: (a.y + z.y) / 2, text: near(c.from, n(c.value)), kind: 'size', on, along: unit(a, z), span: Math.hypot(z.x - a.x, z.y - a.y), own: [key], tap: { ids: [c.e, c.f], field: 'distance' } });
    }
  }

  /** The length of a slot, from end to end under it. */
  function slotScene(items: Item[], strokes: Stroke[], c: Extract<Con, { kind: 'length' | 'radius' | 'distance' }>): boolean {
    const s = store.s;
    const ids = c.kind === 'distance' ? [c.e, c.f] : [c.e];
    const more = slotMore(s, ids);
    const [e, f] = ids.map((id) => s.ents.find((x) => x.id === id));
    if (!more || !e || e.kind === 'path') return false;
    const [a, z] = e.kind === 'line' ? [point(s, e.a), point(s, e.b)] : f && f.kind !== 'path' ? [gapEnds(s, e, f).from, gapEnds(s, e, f).to] : [];
    if (!a || !z) return false;
    const [p, q] = [a, z].map((v) => ({ x: sx(v.x), y: sy(v.y) })) as [XY, XY];
    const u = unit(p, q);
    // Off the slot, downwards (or to the right of an upright one).
    const out = u.x > 1e-6 || (Math.abs(u.x) <= 1e-6 && u.y < 0) ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
    const r = (more / 2) * view.k;
    let off = r + 16;
    if (e.kind === 'line') {
      // From the side it is on past the other one, if that is the lower.
      const all = whole(s).find((l) => l.ents.some((x) => x.id === e.id))!.ents;
      const other = all.find((x) => x.kind === 'line' && x.id !== e.id);
      const m = other && middle(s, other);
      off = m && (sx(m.x) - p.x) * out.x + (sy(m.y) - p.y) * out.y > 1 ? 2 * r + 16 : 16;
    }
    const at = (v: XY, k: number) => ({ x: v.x + out.x * off + u.x * k, y: v.y + out.y * off + u.y * k });
    dimension(items, strokes, `d:${c.id}`, at(p, -r), at(q, r), c.value + more, asked === `c${c.id}` || ids.every((id) => store.sel.includes(id)), { ids, field: c.kind === 'distance' ? 'distance' : 'length' }, !!c.from);
    return true;
  }

  /** How far left of the part its height goes, so the label sits on its line and off the part. */
  const sideRoom = (text: string) => boxOf({ kind: 'size', text }).w / 2 + 6;

  /** From one side of the drawing to the other: drawn outside, under it or left of it, not across what lies between. */
  function sideToSide(e: Extract<Ent, { kind: 'line' }>, f: Extract<Ent, { kind: 'line' }>, v: number, from: boolean): [XY, XY] | null {
    const s = store.s;
    const b = bounds({ ...s, ents: s.ents.filter((x) => !isHelp(x)) });
    if (!b) return null;
    const at = (l: typeof e) => [point(s, l.a), point(s, l.b)] as const;
    const lane = s.pats.some((p) => p.kind === 'row' || p.kind === 'grid') ? LANE * 2 : LANE;
    const [[a, z], [c, d]] = [at(e), at(f)];
    const same = (p: number, q: number) => Math.abs(p - q) < 1e-3;
    if (same(a.x, z.x) && same(c.x, d.x) && same(v, b.maxX - b.minX)) {
      const y = sy(b.minY) + lane;
      return [{ x: sx(b.minX), y }, { x: sx(b.maxX), y }];
    }
    if (same(a.y, z.y) && same(c.y, d.y) && same(v, b.maxY - b.minY)) {
      const room = sideRoom(near(from, n(v)));
      // Not so far out that its label would leave the view.
      const x = Math.min(sx(b.minX) - LANE, Math.max(sx(b.minX) - Math.max(lane, room), room));
      return [{ x, y: sy(b.maxY) }, { x, y: sy(b.minY) }];
    }
    return null;
  }

  /** The conditions whose sizes are drawn. */
  const sizes = $derived(shownSizes(store.s, seek ? seek.ents : store.sel));

  /**
   * What gets its overall width and height drawn: the whole sketch when it shows no single sizes,
   * a free contour around everything (it has no others), and a chosen one.
   */
  const overall = $derived.by(() => {
    const s = store.s;
    const all = calm || s.ents.some((e) => e.kind === 'path') ? bounds({ ...s, ents: s.ents.filter((e) => !isHelp(e)) }) : null;
    if (!all) return [];
    const same = (b: typeof all) => (['minX', 'minY', 'maxX', 'maxY'] as const).every((k) => Math.abs(b[k] - all[k]) < 1e-6);
    const boxes = s.ents.flatMap((e) => (e.kind === 'path' ? [{ id: e.id as number | null, box: boxAround(s, e) }] : []));
    const out = boxes.filter((b) => same(b.box) || b.id === store.contour?.id);
    if (calm && !out.some((b) => same(b.box))) out.push({ id: null, box: all });
    return out;
  });

  /** A measured line between two screen points with ticks at its ends and its value on it. */
  function dimension(items: Item[], strokes: Stroke[], key: string, a: XY, z: XY, value: number, on: boolean, tap?: SizeTap, from = false) {
    const u = unit(a, z);
    const [nx, ny] = [-u.y * 6, u.x * 6];
    strokes.push({ key, kind: 'dim', on, d: `M${a.x} ${a.y}L${z.x} ${z.y}M${a.x - nx} ${a.y - ny}l${2 * nx} ${2 * ny}M${z.x - nx} ${z.y - ny}l${2 * nx} ${2 * ny}`, seg: [a, z] });
    items.push({ key, x: (a.x + z.x) / 2, y: (a.y + z.y) / 2, text: near(from, n(value)), kind: 'size', on, along: u, span: Math.hypot(z.x - a.x, z.y - a.y), own: [key], tap });
  }

  /** Overall width under and height left of the drawing; outside the lanes of patterns. */
  function overallScene(items: Item[], strokes: Stroke[]) {
    const lane = store.s.pats.some((p) => p.kind === 'row' || p.kind === 'grid') ? LANE * 2 : LANE;
    for (const { id, box: b } of overall) {
      const [x0, x1, y0, y1] = [sx(b.minX), sx(b.maxX), sy(b.minY) + lane, sx(b.minX) - lane];
      const on = id !== null && store.contour?.id === id && store.corner === null;
      const tap = (field: 'width' | 'height'): SizeTap | undefined => (id === null ? undefined : { ids: [id], field });
      // A free contour has its own size from the photo; the overall one of a quiet sketch is that of its outline.
      const e = id === null ? undefined : store.s.ents.find((x) => x.id === id);
      const from = (v: number) => (e?.kind === 'path' ? !!e.from : store.s.cons.some((c) => c.from && 'value' in c && Math.abs(c.value - v) < 0.05));
      dimension(items, strokes, `o:w${id}`, { x: x0, y: y0 }, { x: x1, y: y0 }, b.maxX - b.minX, on, tap('width'), from(b.maxX - b.minX));
      dimension(items, strokes, `o:h${id}`, { x: y1, y: sy(b.maxY) }, { x: y1, y: sy(b.minY) }, b.maxY - b.minY, on, tap('height'), from(b.maxY - b.minY));
    }
  }

  /** The chosen corner of a free contour: the sides it rounds, its radius, and where it is. The same place for a shape inside one. */
  const chosenCorner = $derived.by(() => {
    const [e, pt] = [store.contour, store.corner];
    if (!e || pt === null) return null;
    const at = (id: number) => point(store.s, id);
    const i = e.v.indexOf(pt);
    const w = roundings(at, e)[i]!;
    const p = at(pt);
    return { p: { x: sx(p.x), y: sy(p.y) }, legs: legsOf(at, e, i, w).map((q) => ({ x: sx(q.x), y: sy(q.y) })), r: w.r };
  });
  function placeScene(items: Item[], strokes: Stroke[]) {
    const [e, pt] = [store.contour, store.corner];
    /** From the left and the bottom edge of the contour to the point. */
    const to = (p: XY, box: { minX: number; minY: number }, tap: (field: 'left' | 'bottom') => SizeTap) => {
      const q = { x: sx(p.x), y: sy(p.y) };
      const [l, b] = [p.x - box.minX, p.y - box.minY];
      if (Math.abs(l) * view.k > 12) dimension(items, strokes, 'p:x', { x: sx(box.minX), y: q.y }, q, l, true, tap('left'));
      if (Math.abs(b) * view.k > 12) dimension(items, strokes, 'p:y', { x: q.x, y: sy(box.minY) }, q, b, true, tap('bottom'));
    };
    if (e && pt !== null && chosenCorner) {
      const tap = (field: SizeTap['field']): SizeTap => ({ ids: [], field, corner: pt });
      to(point(store.s, pt), boxAround(store.s, e), tap);
      const r = e.r[e.v.indexOf(pt)]!;
      // The radius of a soft corner follows from its sides: nothing to type.
      if (r) items.push({ key: 'p:r', x: chosenCorner.p.x, y: chosenCorner.p.y - 22, text: `R${n(chosenCorner.r)}`, kind: 'size', on: true, tap: r === 'soft' ? undefined : tap('radius') });
      return;
    }
    if (readonly || store.sel.length !== 1) return;
    const id = store.sel[0]!;
    const p = placeIn(store.s, id);
    if (p) to({ x: p.box.minX + p.x, y: p.box.minY + p.y }, p.box, (field) => ({ ids: [id], field }));
  }

  /** Sizes at corners: one label for all that are alike in one outline, at the chosen one if it is among them. */
  function cornerScene(items: Item[]) {
    const s = store.s;
    if (!s.corners?.length) return;
    const all = fits(s);
    const groups = new Map<string, number[]>();
    for (const [p, c] of all) {
      const key = `${c.cut.kind}${n(c.cut.v)}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    for (const [key, ps] of groups) {
      const p = ps.includes(store.joint ?? -1) ? store.joint! : ps[ps.length - 1]!;
      const { sides, cut } = all.get(p)!;
      const at = point(s, p);
      // Out of the corner, between its two sides.
      const [u, v] = sides.map((e) => point(s, e.a === p ? e.b : e.a)).map((q) => unit(at, q)) as [XY, XY];
      const dir = unit({ x: u.x + v.x, y: -(u.y + v.y) }, { x: 0, y: 0 });
      const text = `${ps.length > 1 ? `${ps.length}× ` : ''}${cut.kind === 'round' ? 'R' : ''}${n(cut.v)}`;
      items.push({ key: `c:${key}`, x: sx(at.x) + dir.x * 26, y: sy(at.y) + dir.y * 20, text, kind: 'size', on: p === store.joint, dir, tap: { ids: [], field: 'cut', corner: p } });
    }
  }

  /** The chosen corner between two lines: what is taken off there. */
  const chosenJoint = $derived.by(() => {
    const p = store.joint;
    if (p === null) return null;
    const at = point(store.s, p);
    const c = fits(store.s).get(p);
    const legs = !c
      ? []
      : c.sides.map((e) => {
          const q = point(store.s, e.a === p ? e.b : e.a);
          const u = unit(at, q);
          const t = (c.cut.kind === 'cut' ? c.cut.v : c.cut.v / Math.tan(opening(store.s, p, ...c.sides) / 2)) * c.k;
          return { x: sx(at.x + u.x * t), y: sy(at.y + u.y * t) };
        });
    return { p: { x: sx(at.x), y: sy(at.y) }, legs };
  });

  /** The axes of mirrors, a little longer than what they mirror. */
  const axisPaths = $derived(
    store.s.pats.flatMap((p) => {
      if (p.kind !== 'mirror') return [];
      const [a, b] = axisSpan(store.s, p, 34 / view.k);
      return [{ id: p.id, d: `M${sx(a.x)} ${sy(a.y)}L${sx(b.x)} ${sy(b.y)}` }];
    }),
  );
  /** "gesamt 160" under a half and its counterpart: it follows, there is nothing to type. */
  function mirrorScene(items: Item[]) {
    const b = store.s.pats.some((p) => p.kind === 'mirror') ? bounds(ex.s) : null;
    if (!b) return;
    for (const p of store.s.pats) {
      if (p.kind !== 'mirror') continue;
      const g = span(store.s, p);
      const side = sideOf(store.s, p);
      if (!g || !side) continue;
      const text = say.mirror.total(n(g.value));
      const upright = side === 'left' || side === 'right';
      const far = { x: g.to.x * 0.75 + g.from.x * 0.25, y: g.to.y * 0.75 + g.from.y * 0.25 };
      items.push(
        upright
          ? { key: `n:${p.id}`, x: sx(far.x), y: sy(b.minY) + 24, text, kind: 'help', dir: { x: 0, y: 1 } }
          : { key: `n:${p.id}`, x: sx(b.minX) - boxOf({ kind: 'help', text }).w / 2 - 12, y: sy(far.y), text, kind: 'help', dir: { x: -1, y: 0 } },
      );
    }
  }

  /** What a change being tried would give, drawn in blue over the sketch as it is. */
  const ghost = $derived.by(() => {
    const [t, d] = [store.trial, store.draft];
    if (!t || !d) return null;
    const x = expand(d.s, false);
    const own = new Set(d.ents);
    const P = new Map(x.s.pts.map((p) => [p.id, p]));
    const at = (id: number) => P.get(id)!;
    // Of an outline all of it, its corners and its mirrored half too; of a hole every copy.
    const ls = loops({ ...x.s, ents: x.s.ents.filter((e) => !isHelp(e)) }).filter((l) => l.ents.some((e) => own.has(e.id)));
    const copies = t.kind === 'screw' ? x.copies.filter((c) => d.s.pats.some((p) => p.id === c.pat && p.of.some((id) => own.has(id)))).flatMap((c) => c.ents) : [];
    const ents = [...ls.flatMap((l) => l.ents), ...x.s.ents.filter((e) => copies.includes(e.id) && e.kind === 'circle')];
    const box = bounds({ ...x.s, ents: ls[0]?.ents ?? [] });
    return { paths: ents.map((e) => entPath(e, at)), box, d };
  });
  function trialScene(items: Item[]) {
    const [t, g] = [store.trial, ghost];
    if (!t || !g?.box) return;
    const b = g.box;
    if (t.kind === 'around') {
      // Between the old line and the new one, on the right half of the top edge.
      const y = b.maxY - (t.dir * t.d) / 2;
      items.push({ key: 't:by', x: sx(b.minX * 0.25 + b.maxX * 0.75), y: sy(y) + (t.d * view.k < 30 ? (t.dir < 0 ? 24 : -24) : 0), text: n(t.d), kind: 'size', on: true, dir: { x: 0, y: t.dir < 0 ? 1 : -1 } });
    } else if (t.m !== null) items.push({ key: 't:d', x: sx((b.minX + b.maxX) / 2), y: sy(b.minY) + 22, text: `Ø${n(b.maxX - b.minX)}`, kind: 'size', on: true, dir: { x: 0, y: 1 } });
  }

  /** Room between the part and the lane of pattern sizes (px). */
  const LANE = 30;

  /** Everything drawn over the sketch, its labels placed so none covers the drawing or another label. */
  const scene = $derived.by(() => {
    const items: Item[] = [];
    const strokes: Stroke[] = [];
    const rings: { key: string; cx: number; cy: number; r: number }[] = [];
    const bands: Rect[] = [];
    // In order of who gets the best spot: pattern sizes on their lane, distances on their line,
    // overall sizes, the open size, angles, tags; last what may be left out (the note under a
    // pattern size, the signs of the chosen element).
    const pat: Item[] = [];
    patternScene(pat, strokes, rings, bands);
    items.push(...pat.filter((i) => i.kind === 'size'));
    trialScene(items);
    placeScene(items, strokes);
    distanceScene(items, strokes);
    overallScene(items, strokes);
    sizeScene(items);
    cornerScene(items);
    askScene(items, strokes);
    angleScene(items, strokes);
    helpScene(items);
    mirrorScene(items);
    items.push(...pat.filter((i) => i.kind === 'tag'), ...pat.filter((i) => i.kind === 'sub'));
    items.sort((a, b) => (a.optional ? 1 : 0) - (b.optional ? 1 : 0));
    const obstacles: (Obstacle & { key?: string })[] = [];
    for (const e of ex.s.ents) {
      const P = (id: number) => exPts.get(id)!;
      const S = (q: XY): XY => ({ x: sx(q.x), y: sy(q.y) });
      if (e.kind === 'line') obstacles.push({ kind: 'seg', a: S(P(e.a)), b: S(P(e.b)) });
      else if (e.kind === 'circle') obstacles.push({ kind: 'ring', c: S(P(e.c)), r: e.r * view.k });
      else if (e.kind === 'path') {
        for (const g of contourSegs(P, e)) {
          const q = segPoints(g, 1 / view.k).map(S);
          for (let k = 1; k < q.length; k++) obstacles.push({ kind: 'seg', a: q[k - 1]!, b: q[k]! });
        }
      }
      else {
        const c = P(e.c);
        const a = P(e.a);
        const r = Math.hypot(a.x - c.x, a.y - c.y);
        const a0 = Math.atan2(a.y - c.y, a.x - c.x);
        let sw = Math.atan2(P(e.b).y - c.y, P(e.b).x - c.x) - a0;
        while (sw <= 1e-9) sw += 2 * Math.PI;
        const at = (k: number) => S({ x: c.x + r * Math.cos(a0 + (sw * k) / 12), y: c.y + r * Math.sin(a0 + (sw * k) / 12) });
        for (let k = 0; k < 12; k++) obstacles.push({ kind: 'seg', a: at(k), b: at(k + 1) });
      }
    }
    for (const st of strokes) if (st.seg) obstacles.push({ kind: 'seg', a: st.seg[0], b: st.seg[1], key: st.key });
    for (const r of rings) obstacles.push({ kind: 'ring', c: { x: r.cx, y: r.cy }, r: r.r });
    // The reference cross: no size goes on it.
    if (refMark) obstacles.push({ kind: 'box', box: { x0: refMark.x - 18, y0: refMark.y - 18, x1: refMark.x + 18, y1: refMark.y + 18 } });
    // The lanes of pattern sizes keep out everything but the pattern sizes themselves.
    for (const box of bands) obstacles.push({ kind: 'box', box, key: 'lane' });
    const placed = place(
      items.map((i) => ({ key: i.key, x: i.x, y: i.y, ...boxOf(i), dir: i.dir, along: i.along, span: i.span, own: i.own, optional: i.optional })),
      obstacles,
      { x0: 0, y0: 0, x1: w, y1: h },
    );
    const shown = items.flatMap((i) => {
      const p = placed.get(i.key);
      // Left out: no room for it.
      if (!p) return [];
      const b = boxOf(i);
      // A tag moved off what it names points back at it.
      let leader = '';
      if (i.anchor && p.moved) {
        const qx = Math.max(p.x - b.w / 2, Math.min(i.anchor.x, p.x + b.w / 2));
        const qy = Math.max(p.y - b.h / 2, Math.min(i.anchor.y, p.y + b.h / 2));
        if (Math.hypot(qx - i.anchor.x, qy - i.anchor.y) > 6) leader = `M${i.anchor.x} ${i.anchor.y}L${qx} ${qy}`;
      }
      return [{ ...i, x: p.x, y: p.y, w: b.w, h: b.h, leader }];
    });
    return { items: shown, strokes, rings };
  });

  /** The labels that carry the size looked for, and the lines these stand on. */
  const said = $derived.by(() => {
    const all = scene.items.filter((i) => i.kind === 'size');
    const texts = seek?.labels(all.map((i) => i.text)) ?? new Set<string>();
    const items = all.filter((i) => texts.has(i.text));
    return new Set([...items.map((i) => i.key), ...items.flatMap((i) => i.own ?? [])]);
  });
  const isOn = (x: { key: string; on?: boolean }) => (seek ? said.has(x.key) : x.on);
  /** Elements lit up: the chosen ones, or the sides as long as the size looked for; without any trace of it all it may belong to. */
  const lit = $derived.by(() => {
    if (store.trial?.kind === 'around') return [];
    if (store.stroke) return store.stroke.ids;
    if (walking && store.sel.length === 1) return alike(store.s, store.sel[0]!);
    if (!seek) return store.sel;
    const sides = store.s.ents.filter((e) => e.kind === 'line' && !isHelp(e) && seek.side(lengthOf(store.s, e))).map((e) => e.id);
    return sides.length || said.size ? sides : seek.ents;
  });

  /** Tappable sizes, each with a hit box of at least 48 × 48 px around its text. */
  const taps = $derived(
    scene.items.flatMap((l) => {
      if (!l.tap) return [];
      const bw = Math.max(48, l.w + 4);
      return [{ key: l.key, x: l.x - bw / 2, y: l.y - 24, w: bw, tap: l.tap }];
    }),
  );

  /** Templates outside the part (or joined to its outline): drawn amber like their copies. */
  const outside = $derived(new Set(findings.filter((f) => f.out.includes(0)).flatMap((f) => store.s.pats.find((p) => p.id === f.pat)?.of ?? [])));

  /** Entities not fully defined yet: drawn dashed. */
  const free = $derived(new Set(store.free));

  /** "Nur Löcher": the reference point, a magenta cross like the laser crosshair it is found with. */
  const ref = $derived(store.s.holes ? reference(store.s) : null);
  const refMark = $derived(ref ? { x: sx(ref.x), y: sy(ref.y) } : null);

  /**
   * The name of each helper line ("Hilfslinie · Kante vorne") at its far end, away from the part,
   * and "Bezug" beside the cross: placed like the sizes, so neither covers the other nor leaves the view.
   */
  function helpScene(items: Item[]) {
    const s = store.s;
    const t = say.holes;
    for (const e of s.ents) {
      if (e.kind !== 'line' || !isHelp(e) || axes.has(e.id)) continue;
      const edge = edgeOf(s, e, ref);
      const text = edge ? `${t.help} · ${t.edge[edge]}` : t.help;
      const a = point(s, e.a);
      const b = point(s, e.b);
      const w = boxOf({ kind: 'help', text }).w;
      if (edge === 'left') {
        // Over its upper end, starting at the line: a long text left of it would leave the view.
        const top = a.y > b.y ? a : b;
        items.push({ key: `h:${e.id}`, x: sx(top.x) + w / 2 - 4, y: sy(top.y) - 16, text, kind: 'help', dir: { x: 0, y: -1 } });
      } else {
        // Under the line, its text ending at the right end.
        const right = a.x > b.x ? a : b;
        items.push({ key: `h:${e.id}`, x: sx(right.x) - w / 2, y: sy(right.y) + 16, text, kind: 'help', dir: { x: 0, y: 1 } });
      }
    }
    if (refMark) items.push({ key: 'ref', x: refMark.x - 30, y: refMark.y + 30, text: t.refTag, kind: 'ref', dir: { x: -0.7, y: 0.7 } });
  }

  /** What the current tool would draw with the finger where it is. */
  const preview = $derived.by(() => {
    const p = hover;
    const t = store.tool;
    if (!p || t === 'select' || t === 'dim' || t === 'trim' || t === 'free') return '';
    const [a, b] = pending;
    if (!a) return '';
    if (t === 'path') return `M${[...pending, p].map((q) => `${sx(q.x)} ${sy(q.y)}`).join('L')}`;
    if (t === 'line') return `M${sx(a.x)} ${sy(a.y)}L${sx(p.x)} ${sy(p.y)}`;
    if (t === 'rect') return `M${sx(a.x)} ${sy(a.y)}H${sx(p.x)}V${sy(p.y)}H${sx(a.x)}Z`;
    if (t === 'circle') {
      const r = Math.hypot(p.x - a.x, p.y - a.y) * view.k;
      return `M${sx(a.x) - r} ${sy(a.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    }
    if (t === 'arc') return b ? `M${sx(a.x)} ${sy(a.y)}L${sx(p.x)} ${sy(p.y)}L${sx(b.x)} ${sy(b.y)}` : `M${sx(a.x)} ${sy(a.y)}L${sx(p.x)} ${sy(p.y)}`;
    return '';
  });

  const say = $derived(m().draw.sketch);
  const next = $derived.by(() => {
    const h = say.hint;
    const next = pending.length > 0;
    if (store.trial) return store.trial.kind === 'around' ? (ghost?.paths.length ? say.around.say : '') : say.screw.say;
    if (store.lineFor !== null) return store.s.pats.find((p) => p.id === store.lineFor)?.kind === 'mirror' ? say.mirror.pickLine : h.pickLine;
    if (store.refFor) return say.holes.pickRef;
    const shown = store.s.pats.find((p: Pattern) => active.has(p.id));
    if (store.tool === 'select' && store.joint !== null) return say.joint.say;
    if (store.tool === 'select' && shown?.kind === 'mirror') return say.mirror.say(sideOf(store.s, shown));
    if (store.tool === 'select' && shown) return shown.kind === 'row' && shown.spread === 'edges' ? say.pattern.followEdges : say.pattern.followHint;
    if (store.tool === 'select' && !store.multi) {
      if (store.contour) return h.contour;
      if (calm && !store.sel.length) return h.quiet;
    }
    return {
      select: store.multi ? h.selectMulti : h.select,
      path: pending.length >= 3 ? h.pathClose : next ? h.pathNext : h.pathStart,
      line: next ? h.lineNext : h.lineStart,
      rect: next ? h.rectEnd : h.rectStart,
      circle: next ? h.circleEdge : h.circleCentre,
      arc: pending.length === 0 ? h.arcStart : pending.length === 1 ? h.arcEnd : h.arcThrough,
      trim: h.trim,
      free: h.free,
      dim: dimNone ? h.dimNone : dimFirst === null ? h.dimFirst : h.dimSecond,
    }[store.tool];
  });
  $effect(() => {
    // The grid matters while points are put down or moved.
    const plain = store.trial || store.tool === 'trim' || store.tool === 'free' || (store.tool === 'select' && (store.joint !== null || store.s.pats.some((p) => p.kind === 'mirror' && p.id === store.panel)));
    hint = plain ? next : `${next} · ${say.grid(n(grid))}`;
  });
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && finish()} />

<div class="wrap">
  <svg
    bind:this={el}
    class="canvas"
    role="application"
    aria-label={say.canvas(store.s.ents.length)}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={(e) => {
      pointers.delete(e.pointerId);
      if (gesture?.kind === 'point') stopDrag();
      gesture = null;
      piece = null;
      press = null;
      ink = [];
    }}
    onpointerleave={() => (hover = null)}
    onwheel={wheel}
  >
    {#if store.behind && store.shows}
      {@const b = store.behind}
      <!-- The photo the sketch was taken from, pale and true to size under everything. -->
      <image class="behind" href={b.url} x={sx(b.x)} y={sy(b.y + b.h)} width={b.w * view.k} height={b.h * view.k} preserveAspectRatio="none" />
    {/if}
    <g class="grid">
      {#each gridLines.xs as x (x)}<line x1={sx(x)} x2={sx(x)} y1="0" y2={h} class:major={Math.round(x / grid) % 5 === 0} />{/each}
      {#each gridLines.ys as y (y)}<line y1={sy(y)} y2={sy(y)} x1="0" x2={w} class:major={Math.round(y / grid) % 5 === 0} />{/each}
    </g>
    <g class="axes">
      <line x1={sx(0)} x2={sx(0)} y1="0" y2={h} />
      <line y1={sy(0)} y2={sy(0)} x1="0" x2={w} />
    </g>
    <g transform="matrix({view.k} 0 0 {-view.k} {w / 2 - view.cx * view.k} {h / 2 + view.cy * view.k})">
      {#each parts as p, i (i)}
        <path class="part" d={shapePath(p.shape)} transform="translate({p.x} {p.y})" />
      {/each}
    </g>
    {#each ex.copies as c (`${c.pat}:${c.index}`)}
      {@const look = copyLook(c.pat, c.index, c.skipped)}
      {#each c.ents as id (id)}
        {@const e = ex.s.ents.find((x) => x.id === id)}
        {#if e}<path class="copy {look}" class:mark={e.kind === 'circle' && e.mark} d={entPath(e)} />{/if}
      {/each}
    {/each}
    {#each drawn as e (e.id)}
      {@const corner = ex.byCorner.get(e.id)}
      {#if !axes.has(e.id)}
      <path class="ent" class:help={isHelp(e)} class:mark={e.kind === 'circle' && e.mark && !store.s.holes} class:sel={corner === undefined ? lit.includes(e.id) : corner === store.joint || sidesAt(store.s, corner)?.every((x) => lit.includes(x.id))} class:old={store.trial?.kind === 'around' && store.trial.as === 'part' && !!ghost && store.trial.of.includes(e.id)} class:press={press === e.id} class:free={free.has(e.id)} class:bad={outside.has(e.id)} d={entPath(e)} />
      {/if}
    {/each}
    <!-- Holes that are only marked: a cross where the drill goes in. -->
    {#if !store.s.holes}
      {#each ex.s.ents as e (e.id)}
        {#if e.kind === 'circle' && e.mark}
          {@const c = exPts.get(e.c)!}
          <path class="drill" d="M{sx(c.x) - 6} {sy(c.y)}h12M{sx(c.x)} {sy(c.y) - 6}v12" />
        {/if}
      {/each}
    {/if}
    {#each axisPaths as a (a.id)}<path class="axis" d={a.d} />{/each}
    {#each ghost?.paths ?? [] as d, i (i)}<path class="ghost" {d} />{/each}
    <!-- The line of the finger, while it draws and behind what it became. -->
    {#if ink.length > 1}<path class="ink" d="M{ink.map((q) => `${q.x} ${q.y}`).join('L')}" />
    {:else if store.stroke}<path class="ink past" d="M{store.stroke.ink.map((q) => `${sx(q.x)} ${sy(q.y)}`).join('L')}" />{/if}
    {#if piece}<path class="piece" d="M{pieceTrace(store.s, piece).map((q) => `${sx(q.x)} ${sy(q.y)}`).join('L')}" />{/if}
    {#if refMark}
      <!-- The reference: a magenta cross like the laser crosshair it is found with at the machine. -->
      <g class="refmark" aria-hidden="true">
        <circle cx={refMark.x} cy={refMark.y} r="11" />
        <path d="M{refMark.x - 18} {refMark.y}H{refMark.x + 18}M{refMark.x} {refMark.y - 18}V{refMark.y + 18}" />
      </g>
    {/if}
    {#each scene.rings as r (r.key)}<circle class="ring" cx={r.cx} cy={r.cy} r={r.r} />{/each}
    {#each scene.strokes as st (st.key)}
      <path class={st.kind === 'dim' ? 'dim' : st.kind === 'ref' ? 'angle ref' : 'angle'} class:on={isOn(st)} d={st.d} />
    {/each}
    {#if preview}<path class="preview" d={preview} />{/if}
    {#if chosenJoint?.legs.length}
      <path class="legs" d="M{chosenJoint.legs[0]!.x} {chosenJoint.legs[0]!.y}L{chosenJoint.p.x} {chosenJoint.p.y}L{chosenJoint.legs[1]!.x} {chosenJoint.legs[1]!.y}" />
    {/if}
    {#if chosenCorner?.r}
      <path class="legs" d="M{chosenCorner.legs[0]!.x} {chosenCorner.legs[0]!.y}L{chosenCorner.p.x} {chosenCorner.p.y}L{chosenCorner.legs[1]!.x} {chosenCorner.legs[1]!.y}" />
    {/if}
    {#each dots as p (p.id)}
      {@const on = store.corner === p.id || store.joint === p.id}
      {#if on || !cut.has(p.id)}<circle class="pt" class:on cx={sx(p.x)} cy={sy(p.y)} r={on ? 7 : calm || corners.has(p.id) ? 3 : 4} />{/if}
    {/each}
    {#if store.spot && !readonly}
      <!-- Where "Ecke hier einfügen" puts one. -->
      {@const at = { x: sx(store.spot.x), y: sy(store.spot.y) }}
      <path class="spot" d="M{at.x - 8} {at.y}h16M{at.x} {at.y - 8}v16" />
    {/if}
    {#each pending as p, i (i)}<circle class="pending" cx={sx(p.x)} cy={sy(p.y)} r="6" />{/each}
    {#if hover && store.tool !== 'select' && store.tool !== 'dim' && store.tool !== 'trim' && store.tool !== 'free'}
      <circle class="hover" class:onpt={hover.pt !== undefined} cx={sx(hover.x)} cy={sy(hover.y)} r={hover.pt !== undefined ? 10 : 5} />
    {/if}
    {#each scene.items as l (l.key)}
      {#if l.leader}<path class="leader {l.tone ?? ''}" d={l.leader} />{/if}
      {#if l.kind === 'tag'}
        <g class="tag {l.tone}" class:live={l.pat !== undefined && store.tool === 'select' && !still} data-pat={l.pat}>
          {#if l.pat !== undefined}<rect class="tag-hit" x={l.x - Math.max(l.w, 48) / 2} y={l.y - 24} width={Math.max(l.w, 48)} height="48" />{/if}
          <rect x={l.x - l.w / 2} y={l.y - l.h / 2} width={l.w} height={l.h} rx={l.h / 2} />
          <text x={l.x} y={l.y}>{l.text}</text>
        </g>
      {:else if l.kind === 'ask'}
        <rect class="ask" x={l.x - l.w / 2} y={l.y - l.h / 2} width={l.w} height={l.h} rx="6" />
        <text class="ask" x={l.x} y={l.y}>{l.text}</text>
      {:else if l.kind === 'size'}
        <!-- A size is a small plate of its own, readable on any line or grid behind it. -->
        <rect class="pill" class:on={isOn(l)} x={l.x - l.w / 2} y={l.y - l.h / 2} width={l.w} height={l.h} rx="5" />
        <text class="size" class:on={isOn(l)} x={l.x} y={l.y}>{l.text}</text>
      {:else if l.kind === 'help'}
        <text class="helptag" x={l.x} y={l.y}>{l.text}</text>
      {:else if l.kind === 'ref'}
        <text class="reftag" x={l.x} y={l.y}>{l.text}</text>
      {:else}
        <text class={l.kind} x={l.x} y={l.y}>{l.text}</text>
      {/if}
    {/each}
    {#each taps as t, i (t.key)}
      <rect class="hit" class:live={store.tool === 'select' && !still} data-tap={i} x={t.x} y={t.y} width={t.w} height="48" />
    {/each}
  </svg>
  {#if store.tool === 'line' && pending.length}
    <div class="done"><Button variant="primary" onclick={finish}>{say.endLine}</Button></div>
  {:else if store.tool === 'path' && pending.length >= 3}
    <div class="done"><Button variant="primary" onclick={closeContour}>{say.contour.close}</Button></div>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .canvas {
    flex: 1;
    min-height: 0;
    width: 100%;
    background: var(--canvas);
    border-radius: var(--radius-l);
    touch-action: none;
    user-select: none;
  }
  .behind {
    opacity: 0.42;
    pointer-events: none;
  }
  .grid line {
    stroke: var(--border);
    stroke-width: 0.5;
    opacity: 0.5;
  }
  .grid line.major {
    opacity: 1;
  }
  .axes line {
    stroke: var(--text-muted);
    stroke-width: 1;
    opacity: 0.5;
  }
  .part {
    fill: var(--sheet);
    fill-rule: evenodd;
    stroke: none;
  }
  .ent {
    fill: none;
    stroke: var(--text);
    stroke-width: 2;
    stroke-linecap: round;
  }
  /* A helper line: carries sizes, never cut. */
  .ent.help {
    stroke: var(--text-muted);
    stroke-width: 1.5;
    stroke-dasharray: 10 6;
  }
  text.helptag {
    fill: var(--text-2);
    font-family: var(--font-ui);
    font-size: 13px;
  }
  .refmark {
    pointer-events: none;
  }
  .refmark circle,
  .refmark path {
    fill: none;
    stroke: var(--laser);
    stroke-width: 2;
  }
  text.reftag {
    fill: var(--laser);
    font-family: var(--font-ui);
    font-size: 13px;
    font-weight: 700;
  }
  /* Not fully defined yet. */
  .ent.free {
    stroke-dasharray: 9 6;
  }
  .ent.bad {
    stroke: var(--warn);
  }
  .ent.sel {
    stroke: var(--accent);
    stroke-width: 3.5;
  }
  /* Its line is replaced by the blue one. */
  .ent.old {
    stroke: var(--text-muted);
    stroke-width: 1.5;
  }
  /* Only marked, to be drilled: not a cut line. */
  .ent.mark,
  .copy.mark {
    stroke-dasharray: 3 4;
    stroke-width: 1.5;
  }
  .drill {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .axis {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 14 5 3 5;
    pointer-events: none;
  }
  .ghost {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.5;
    pointer-events: none;
  }
  .ink {
    fill: none;
    stroke: var(--accent);
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }
  .ink.past {
    stroke: var(--text-muted);
    stroke-width: 9;
    opacity: 0.35;
  }
  .piece {
    fill: none;
    stroke: var(--accent);
    stroke-width: 7;
    stroke-linecap: round;
    pointer-events: none;
  }
  /* "Bemaßen": the element under the pressed finger, taken when it is let go. */
  .ent.press {
    stroke: var(--accent);
    stroke-width: 6;
    stroke-opacity: 0.6;
  }
  /* Copies of a pattern: like the elements, a bit quieter; they carry no sizes of their own. */
  .copy {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 2;
    pointer-events: none;
  }
  .copy.skipped {
    stroke: var(--text-muted);
    stroke-dasharray: 4 4;
    stroke-width: 1.5;
  }
  .copy.bad {
    stroke: var(--warn);
    stroke-width: 2.5;
  }
  .copy.lit {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .copy.picked {
    stroke: var(--accent);
    stroke-dasharray: 5 4;
    stroke-width: 2.5;
  }
  .ring {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1;
    stroke-dasharray: 5 5;
    opacity: 0.7;
    pointer-events: none;
  }
  rect.ask {
    fill: var(--accent-bg);
    stroke: var(--accent);
    stroke-dasharray: 4 3;
    pointer-events: none;
  }
  text.ask {
    fill: var(--accent);
    font-weight: 700;
    stroke: none;
  }
  text.sub {
    fill: var(--text-muted);
    font-family: var(--font-ui);
    font-size: 13px;
  }
  .tag {
    pointer-events: none;
  }
  .tag.live {
    pointer-events: all;
    cursor: pointer;
  }
  .tag-hit {
    fill: transparent;
  }
  .tag rect:not(.tag-hit) {
    stroke-width: 1;
  }
  .tag text {
    font-family: var(--font-ui);
    font-size: 13px;
    font-weight: 600;
    stroke: none;
  }
  .tag.accent rect:not(.tag-hit) {
    fill: var(--accent-bg);
    stroke: var(--accent);
  }
  .tag.accent text {
    fill: var(--accent);
  }
  .tag.warn rect:not(.tag-hit) {
    fill: color-mix(in srgb, var(--warn-fill) 16%, var(--canvas));
    stroke: var(--warn);
  }
  .tag.warn text {
    fill: var(--warn);
  }
  .tag.muted rect:not(.tag-hit) {
    fill: var(--surface-2);
    stroke: var(--border-strong);
  }
  .tag.muted text {
    fill: var(--text-2);
  }
  /* Sizes take taps only with "Auswählen"; the drawing tools put points there. */
  .hit {
    fill: none;
    pointer-events: none;
  }
  .hit.live {
    pointer-events: all;
    cursor: pointer;
  }
  .preview {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
  }
  .pt {
    fill: var(--canvas);
    stroke: var(--text-2);
    stroke-width: 1.5;
  }
  .pt.on {
    fill: var(--accent);
    stroke: var(--canvas);
  }
  /* The corner a rounding cuts off, while it is chosen. */
  .legs {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 5 4;
    pointer-events: none;
  }
  .spot {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.5;
    stroke-linecap: round;
    pointer-events: none;
  }
  .pending {
    fill: var(--accent);
  }
  .hover {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  .hover.onpt {
    stroke-width: 2.5;
  }
  text {
    font-family: var(--font-mono);
    font-size: 14px;
    text-anchor: middle;
    dominant-baseline: central;
    paint-order: stroke;
    stroke: var(--canvas);
    stroke-width: 4px;
    pointer-events: none;
  }
  /* On its own plate: no halo, which would draw a second outline around each figure. */
  text.size {
    fill: var(--text);
    stroke: none;
  }
  .angle {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
  }
  .dim {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1;
  }
  .dim.on {
    stroke: var(--accent);
  }
  .angle.on {
    stroke: var(--accent);
  }
  text.size.on {
    fill: var(--accent);
  }
  .angle.ref {
    stroke-dasharray: 4 4;
  }
  text.mark {
    fill: var(--text-2);
    font-family: inherit;
    font-size: 18px;
  }
  .done {
    position: absolute;
    right: var(--space-3);
    bottom: var(--space-3);
  }
  rect.pill {
    fill: var(--surface-2);
    stroke: var(--border-strong);
    stroke-width: 1;
    pointer-events: none;
  }
  rect.pill.on {
    stroke: var(--accent);
  }
  .leader {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    pointer-events: none;
  }
  .leader.accent {
    stroke: var(--accent);
  }
  .leader.warn {
    stroke: var(--warn);
  }
</style>
