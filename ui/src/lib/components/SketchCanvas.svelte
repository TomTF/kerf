<script lang="ts">
  import { shapePath } from '../cam/layout';
  import type { ImportedPart } from '../cam/types';
  import { DEG, addCon, addEnt, addPoint, alike, bounds, distance, gap, isHelp, length as lengthOf, middle, point, type Ent, type Lay, type Pattern, type PatternSize, type Sketch } from '../sketch/model';
  import { contourSegs, legsOf, roundings, segPoints, segReach } from '../sketch/contour';
  import { boxAround, contourAt, placeIn } from '../sketch/free';
  import { quiet, shownSizes } from '../sketch/quiet';
  import { edgeOf, reference } from '../sketch/holes';
  import { fits, opening, sidesAt } from '../sketch/corners';
  import { axisLines, axisSpan, sideOf, span } from '../sketch/mirror';
  import { circleAt, circleStep, expand, loops, total, type Finding, type XY } from '../sketch/pattern';
  import { dimming } from '../sketch/dimming.svelte';
  import { dimsOf, overallDims, partBox, type Eye, type Meta, type SceneIn } from '../sketch/dimscene';
  import { dragged, extent, layout, widthOf, type Dim, type Drawn, type Env, type LineDim } from '../sketch/dims';
  import { corners as measurable, existing, ownGauge, type Gauge } from '../sketch/measure';
  import { mapped, readings } from '../sketch/stroke';
  import { pieceAt, pieceTrace, type Piece } from '../sketch/trim';
  import { place, type Obstacle, type Rect } from '../sketch/labels';
  import type { Seek } from '../assist/find';
  import { sketch, type SketchStore, type SizeTap } from '../sketch/sketch.svelte';
  import { fitView, LABEL_ROOM, PATTERN_ROOM, type Room } from '../sketch/view';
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

  type Snap = { x: number; y: number; pt?: number };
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

  /** The view that shows the drawing with all its sizes (or a 200 mm area when empty). */
  function fitted(): typeof view {
    const box = bounds(ex.s) ?? { minX: 0, minY: 0, maxX: 200, maxY: 120 };
    // "Nur Löcher" names its helper lines and the reference outside the drawing.
    const least = store.s.holes ? PATTERN_ROOM : LABEL_ROOM;
    // Left and below there is always room for one size more: the next one does not move the picture.
    const room: Room = readonly ? { l: least, r: least, t: least, b: least } : { l: Math.max(least, 76), r: least, t: least, b: Math.max(least, 56) };
    let v = fitView(box, w, h, room);
    // The sizes keep their distance in px, whatever the scale: what they need is known after a round or two.
    for (let i = 0; i < 3; i++) {
      const eye = eyeAt(v);
      const part = partBox(ex.s, eye);
      const all = part && extent(measure(eye, true).drawn);
      if (!part || !all) break;
      const most = 0.4;
      const next: Room = {
        l: Math.min(w * most, Math.max(room.l, part.x0 - all.x0 + 10)),
        r: Math.min(w * most, Math.max(least, all.x1 - part.x1 + 10)),
        t: Math.min(h * most, Math.max(least, part.y0 - all.y0 + 10)),
        b: Math.min(h * most, Math.max(room.b, all.y1 - part.y1 + 10)),
      };
      v = fitView(box, w, h, next);
    }
    return v;
  }
  /** Fits the drawing with its sizes into the view. */
  export function fit() {
    cancelAnimationFrame(gliding);
    view = fitted();
    fittedFor = { w, h };
    untouched = true;
  }
  /** The same, but the drawing moves there: it was in use, a jump would lose the place. */
  let gliding = 0;
  function glide() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return fit();
    cancelAnimationFrame(gliding);
    const [from, to, t0] = [{ ...view }, fitted(), performance.now()];
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 260);
      const k = 1 - (1 - t) ** 3;
      view = { cx: from.cx + (to.cx - from.cx) * k, cy: from.cy + (to.cy - from.cy) * k, k: from.k * (to.k / from.k) ** k };
      if (t < 1) gliding = requestAnimationFrame(step);
      else untouched = true;
    };
    gliding = requestAnimationFrame(step);
  }
  $effect(() => () => cancelAnimationFrame(gliding));

  /** No pan or zoom by hand since the last fit: a new canvas size fits again. */
  let untouched = true;
  /** Taps of the tool so far, and where the finger is now. */
  let pending = $state<Snap[]>([]);
  let hover = $state<Snap | null>(null);
  /** Between two points of a shape the scale stays: the next point is aimed at already. */
  const drawing = $derived(pending.length > 0);
  let fittedFor = { w: 0, h: 0 };
  $effect(() => {
    // The canvas resized (or measured for the first time) while not moved by hand; a pixel or two, when the line above changes, is nothing.
    if (w > 0 && h > 0 && !drawing && untouched && (Math.abs(w - fittedFor.w) > 8 || Math.abs(h - fittedFor.h) > 8)) untrack(fit);
  });
  $effect(() => {
    // A sketch opened, a pattern made or grown.
    void store.refits;
    untrack(() => w > 0 && h > 0 && fit());
  });
  $effect(() => {
    // A size entered, or one asked for: what left the picture by that is brought back.
    void store.s;
    void open?.asked.look;
    void dimming.choice;
    void dimming.targets;
    if (store.dragging || (store.tool !== 'select' && store.tool !== 'dim')) return;
    untrack(() => {
      const part = w > 0 && h > 0 ? partBox(ex.s, eyeAt(view)) : null;
      if (!part || gesture) return;
      const all = untouched ? (extent(measures.drawn) ?? part) : part;
      const [x0, y0, x1, y1] = [Math.min(part.x0, all.x0), Math.min(part.y0, all.y0), Math.max(part.x1, all.x1), Math.max(part.y1, all.y1)];
      if (x0 < -1 || y0 < -1 || x1 > w + 1 || y1 > h + 1) glide();
    });
  });
  $effect(() => {
    // Sizes named in the side column have to be seen.
    const named = [...(dimming.failed ?? []).map((c) => c.id), ...(dimming.derived ?? [])];
    if (!named.length || !own) return;
    untrack(() => {
      if (measures.drawn.some((d) => named.some((id) => d.key === `s:${id}`) && (d.x < 0 || d.y < 0 || d.x > w || d.y > h))) glide();
    });
  });

  const sx = (x: number) => w / 2 + (x - view.cx) * view.k;
  const sy = (y: number) => h / 2 - (y - view.cy) * view.k;
  const eyeAt = (v: typeof view): Eye => ({ x: (x) => w / 2 + (x - v.cx) * v.k, y: (y) => h / 2 - (y - v.cy) * v.k, k: v.k });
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

  /** "Bemaßen" is in hand, or a size was opened by its number. */
  const own = $derived(!readonly && store === sketch);
  const measuring = $derived(own && (store.tool === 'dim' || dimming.active));
  /** What is under the pressed finger with "Bemaßen": a number, one target, or two equally near. */
  type Aim = { key?: string; ids: number[] };
  let aim = $state.raw<Aim | null>(null);
  /** A size being moved: where its line would go, and the finger. */
  let moving = $state.raw<{ key: string; lay: Lay; at: XY } | null>(null);
  $effect(() => {
    // A new tool, or the sketch jumped (undo, clearing): start over.
    void store.tool;
    void store.jumps;
    pending = [];
    piece = null;
    ink = [];
    aim = null;
    moving = null;
  });
  $effect(() => {
    void store.tool;
    if (own) untrack(() => dimming.reset());
  });
  $effect(() => {
    void store.s;
    if (own) untrack(() => dimming.check());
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
  /** Points a size can go to: corners and line ends. */
  const spots = $derived(measuring ? measurable(store.s) : []);
  const px = (p: XY, at: XY) => Math.hypot(p.x - at.x, p.y - at.y) * view.k;
  /** How far around a corner a tap means it (px): less on short sides, so that these can be tapped as well. */
  function reachOf(id: number): number {
    const sides = store.s.ents.flatMap((e) => (e.kind === 'line' && (e.a === id || e.b === id) ? [lengthOf(store.s, e) * view.k] : []));
    return Math.min(14, ...sides.map((l) => l / 3.5));
  }
  /**
   * What the finger means with "Bemaßen" (Design-Konzept 22a, 3): a number before a corner, a
   * corner before a hole or line. A hole is one target, its rim, its area and its middle.
   */
  function aimAt(at: XY): Aim {
    const s = store.s;
    const ents: { id: number; px: number }[] = [];
    const whole = bounds(ex.s);
    for (const e of s.ents) {
      if (e.kind === 'path') continue;
      let d = distance(s, e, at.x, at.y) * view.k;
      if (e.kind === 'circle' && d > 0) {
        const outline = whole && Math.abs(2 * e.r - (whole.maxX - whole.minX)) < 1e-6;
        const c = point(s, e.c);
        const inside = Math.hypot(c.x - at.x, c.y - at.y) < e.r;
        // The area of a hole counts as the hole; of the outline only its middle does.
        if (inside && !outline) d = Math.min(d, 6 + (e.r * view.k) / 100);
        else if (px(c, at) < 14) d = Math.min(d, px(c, at));
      }
      if (d < 18) ents.push({ id: e.id, px: d });
    }
    ents.sort((a, b) => a.px - b.px);
    const pts = spots.map((id) => ({ id, px: px(point(s, id), at) })).filter((p) => p.px < 18).sort((a, b) => a.px - b.px);
    const nearest = Math.min(ents[0]?.px ?? Infinity, pts[0]?.px ?? Infinity);
    const num = tapAt({ x: sx(at.x), y: sy(at.y) }, nearest);
    if (num?.dim) return { key: num.key, ids: [] };
    const [p, p2] = pts;
    if (p && p.px <= reachOf(p.id)) return { ids: p2 && p2.px - p.px < 4 && p2.px <= reachOf(p2.id) ? [p.id, p2.id] : [p.id] };
    const [e, f] = ents;
    if (!e) return { ids: [] };
    if (!f || f.px - e.px >= 4) return { ids: [e.id] };
    // Two lines equally near just outside the corner they share: that corner is meant.
    const ends = (id: number) => { const x = s.ents.find((y) => y.id === id); return x?.kind === 'line' || x?.kind === 'arc' ? [x.a, x.b] : []; };
    const shared = ends(e.id).find((q) => ends(f.id).includes(q));
    return { ids: shared === undefined ? [e.id, f.id] : [shared] };
  }

  /** Ends a line chain (Fertig / Escape). */
  export function finish() {
    pending = [];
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
    kind: 'pan' | 'point' | 'pinch' | 'label' | 'number' | 'badge' | 'dim' | 'trim' | 'stroke';
    tap?: SizeTap;
    pat?: number;
    id?: number;
    /** A size on the drawing: a tap opens it, moving takes its line along; where its number stood. */
    key?: string;
    from?: XY;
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
      aim = null;
      moving = null;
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
      aim = aimAt(at);
      const d = measures.drawn.find((x) => x.key === aim?.key);
      gesture = { kind: d ? 'number' : 'dim', key: d?.key, from: d && { x: d.x, y: d.y }, x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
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
    const near = nearEnt(at);
    let hit = store.tool === 'select' ? tapAt({ x: sx(at.x), y: sy(at.y) }, near?.px ?? Infinity) : null;
    // A label wins over a point, unless the finger is right on the point.
    if (hit && pt !== null) {
      if (px(point(store.s, pt), at) > 12) pt = null;
      else hit = null;
    }
    const badge = store.tool === 'select' ? (e.target as Element | null)?.closest?.('[data-pat]') : null;
    if (badge && pt === null && !hit) {
      gesture = { kind: 'badge', pat: Number(badge.getAttribute('data-pat')), x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
      return;
    }
    const kind = pt !== null ? 'point' : hit?.dim ? 'number' : hit ? 'label' : 'pan';
    const d = hit?.dim ? measures.drawn.find((x) => x.key === hit.key) : undefined;
    gesture = { kind, id: pt ?? undefined, tap: hit?.tap, key: d?.key, from: d && { x: d.x, y: d.y }, x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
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
      aim = aimAt(at);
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
    if (gesture.kind === 'number' && gesture.key && gesture.from && movable(gesture.key)) {
      aim = null;
      const d = measures.dims.find((x) => x.key === gesture!.key);
      const r = el!.getBoundingClientRect();
      if (d) moving = { key: d.key, lay: dragged(d, { x: gesture.from.x + dx, y: gesture.from.y + dy }, measures.env, measures.drawn), at: { x: e.clientX - r.left, y: e.clientY - r.top } };
      return;
    }
    if (gesture.kind === 'point' && gesture.id !== undefined) {
      const s = snap(at, gesture.id);
      gesture.onto = s.pt;
      dragTo = { id: gesture.id, x: s.x, y: s.y };
      frame ||= requestAnimationFrame(dragFrame);
    } else if (gesture.kind === 'pan' || gesture.kind === 'label' || gesture.kind === 'badge' || gesture.kind === 'number') {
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
      const a = aim;
      aim = null;
      if (a?.key) numberTapped(a.key);
      else {
        store.pick([]);
        if (a?.ids.length && store.panel !== null) store.pick([]);
        dimming.tap(a?.ids ?? []);
      }
      return;
    }
    if (g.kind === 'number') {
      const m = moving;
      aim = null;
      moving = null;
      if (m) layDown(m.key, m.lay);
      else if (!g.moved && g.key) numberTapped(g.key);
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
    if (store.tool === 'select') {
      // A size open by its number: the tap elsewhere takes over what was typed, then means what it hits.
      if (!own || dimming.close()) tapEnt(at);
    } else tap(snap(at));
  }

  /** What a size of the drawing belongs to: a condition, or a size of a pattern. */
  function owner(key: string): { id: number; pat?: PatternSize | 'n' } | null {
    const { con, pat } = measures.meta.get(key) ?? {};
    return pat ? { id: pat.id, pat: pat.which } : con ? { id: con.id } : null;
  }
  const movable = (key: string) => own && !still && !key.startsWith('p:') ? !!owner(key) : own && !still && !/:e\d+$/.test(key);
  function layDown(key: string, lay: Lay) {
    const o = owner(key);
    if (!o) return;
    store.setLay(o.id, lay, o.pat);
    dimming.moved = o;
  }
  /** A number tapped: a size opens in the side column, one of a pattern opens the pattern. */
  /** The size of a pattern that was tapped to open it. */
  let patKey = $state<string | null>(null);
  function numberTapped(key: string) {
    const m = measures.meta.get(key);
    const tap = measures.taps.get(key);
    if (tap) return dimming.close() ? sizeTapped(tap) : undefined;
    if (m?.pat) {
      if (!dimming.close()) return;
      patKey = key;
      return onpattern?.(m.pat.id);
    }
    if (dimming.open?.id === m?.con?.id && dimming.active) return;
    store.pick([]);
    if (m?.con && 'value' in m.con) dimming.show(m.con);
    // "? mm": the open size the note points at.
    else if (ask?.length && !dimming.active) for (const id of ask) dimming.take(id);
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
   * A label of the canvas before it is placed: what it says, where it wants to be and which way it
   * may move (`dir`: out). A tag moved off its `anchor` gets a leader.
   */
  type Item = {
    key: string;
    /** Always with a line to its anchor. */
    led?: boolean;
    x: number;
    y: number;
    text: string;
    kind: 'size' | 'mark' | 'tag' | 'help' | 'ref';
    tone?: Tone;
    on?: boolean;
    tap?: SizeTap;
    pat?: number;
    anchor?: XY;
    dir?: XY;
    /** Spots to try first. */
    tries?: XY[];
    optional?: boolean;
  };
  /** Size of a label's pill (px), by its kind and text. */
  function boxOf(i: Pick<Item, 'kind' | 'text'>): { w: number; h: number } {
    if (i.kind === 'tag') return { w: i.text.length * 7.6 + 22, h: 26 };
    if (i.kind === 'mark') return { w: i.text.length * 9 + 8, h: 22 };
    if (i.kind === 'help') return { w: i.text.length * 7.2 + 8, h: 18 };
    if (i.kind === 'ref') return { w: i.text.length * 8 + 8, h: 18 };
    return { w: widthOf(i.text), h: 30 };
  }

  /** Unit vector from a to b on the screen. */
  const unit = (a: XY, b: XY): XY => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };

  /** Marks of the patterns: "Vorlage" or "7×", the bolt circle, and what is left out or does not fit. */
  function patternScene(items: Item[], rings: { key: string; cx: number; cy: number; r: number }[]) {
    const t = say.pattern;
    for (const p of store.s.pats) {
      if (p.kind === 'mirror') continue;
      const own = ex.copies.filter((c) => c.pat === p.id);
      const tb = screenBox(p.of);
      // To look at, a pattern shows its sizes at once: the operator cannot open it.
      const on = readonly || active.has(p.id);
      const top = { x: (tb.x0 + tb.x1) / 2, y: tb.y0 };
      if (on && !readonly) items.push({ key: `t:v${p.id}`, x: top.x, y: tb.y0 - 20, text: t.template, kind: 'tag', tone: 'accent', anchor: top });
      // "6 × ⌀18" or "5 × 40 = 200" says it already, and opens the pattern.
      else if (![...measures.meta.values()].some((x) => x.pat?.id === p.id)) {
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
        items.push({ key: `t:f${p.id}`, x: b.x1 + 10 + w / 2, y: (b.y0 + b.y1) / 2, text, kind: 'tag', tone: 'warn', anchor: { x: b.x1, y: (b.y0 + b.y1) / 2 }, tries: [{ x: b.x1 + 10 + w / 2, y: (b.y0 + b.y1) / 2 }, { x: b.x0 - w / 2, y: b.y0 - 22 }, { x: b.x0 - w / 2, y: b.y1 + 22 }] });
      }
      if (p.kind === 'circle') {
        const c = circleAt(store.s, p);
        const [cx, cy, r] = [sx(c.c.x), sy(c.c.y), c.r * view.k];
        rings.push({ key: `r${p.id}`, cx, cy, r });
        // All round the count says it.
        if (on && !p.whole) {
          // The step between the template and the next copy, inside the circle.
          const step = circleStep(p);
          const ang = (c.start + step / 2) * DEG;
          const rr = Math.max(r - Math.max(tb.x1 - tb.x0, tb.y1 - tb.y0) / 2 - 26, r * 0.5);
          items.push({ key: `g:a${p.id}`, x: cx + rr * Math.sin(ang), y: cy - rr * Math.cos(ang), text: `${n(step)}°`, kind: 'size' });
        }
      }
      if (!on) continue;
      const left = own.find((c) => c.skipped);
      if (left) {
        const b = screenBox(left.ents);
        // On a circle away from its middle, else below.
        const c = p.kind === 'circle' ? circleAt(store.s, p).c : null;
        const at = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
        const dir = c ? unit(at, { x: sx(c.x), y: sy(c.y) }) : { x: 0, y: -1 };
        const size = boxOf({ kind: 'tag', text: t.skippedTag });
        items.push({ key: `t:s${p.id}`, x: at.x - dir.x * ((b.x1 - b.x0) / 2 + size.w / 2 + 8), y: at.y - dir.y * ((b.y1 - b.y0) / 2 + 18), dir: { x: -dir.x, y: -dir.y }, text: t.skippedTag, kind: 'tag', tone: 'muted', anchor: { x: (b.x0 + b.x1) / 2, y: b.y1 } });
      }
      const picked = own.find((c) => store.copy?.pat === p.id && store.copy.index === c.index);
      if (picked) {
        const b = screenBox(picked.ents);
        items.push({ key: `t:c${p.id}`, x: (b.x0 + b.x1) / 2, y: b.y1 + 22, text: t.copyTagAt(picked.index + 1), kind: 'tag', tone: 'accent', anchor: { x: (b.x0 + b.x1) / 2, y: b.y1 } });
      }
    }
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

  /** On the chosen element the signs of its conditions. */
  function markScene(items: Item[]) {
    const s = store.s;
    // Only for the one chosen: on a whole template they would crowd it.
    const one = store.sel.length === 1 && !walking && !measuring && !store.trial ? store.sel[0] : undefined;
    const e = s.ents.find((x) => x.id === one);
    if (!e) return;
    // ↔ horizontal, ↕ vertical, = equal, ∥ parallel, ⊥ perpendicular, ⌒ tangent.
    // U+FE0E: draw the arrows as text, not as coloured emoji.
    const sym: Record<string, string> = { horizontal: '↔\uFE0E', vertical: '↕\uFE0E', equal: '=', parallel: '∥', perpendicular: '⊥', tangent: '⌒' };
    const syms = s.cons.flatMap((c) => (c.kind in sym && (c.e === one || ('f' in c && c.f === one)) ? [sym[c.kind]!] : []));
    if (!syms.length) return;
    const mid = middle(s, e);
    const dir = e.kind === 'line' ? away(s, e, hub) : { x: 0, y: 1 };
    // Inside the drawing, beside the line.
    items.push({ key: `k:${one}`, x: sx(mid.x) - dir.x * 16, y: sy(mid.y) - dir.y * 16, text: syms.join(' '), kind: 'mark', dir: { x: -dir.x, y: -dir.y }, optional: true });
  }

  /** The conditions whose sizes are drawn: with many of them those that matter now. */
  const sizes = $derived.by(() => {
    const s = store.s;
    const said = own ? [...(dimming.failed ?? []).map((c) => c.id), ...(dimming.derived ?? []), ...(dimming.id === null ? [] : [dimming.id])] : [];
    const some = shownSizes(s, seek ? seek.ents : own && dimming.active ? dimming.targets : store.sel);
    const all = said.length ? [...some, ...s.cons.filter((c) => said.includes(c.id) && !some.includes(c))] : some;
    // The hole gets a new size: the old one beside it would only confuse.
    const trial = store.trial?.kind === 'screw' && store.trial.m !== null ? alike(s, store.trial.id) : [];
    return trial.length ? all.filter((c) => !(c.kind === 'radius' && trial.includes(c.e))) : all;
  });

  /** The open size the note points at ("? mm"), while no other is open. */
  const askGauge = $derived.by((): Gauge | null => {
    const [e, f] = (ask ?? []).map((id) => store.s.ents.find((x) => x.id === id));
    if (!e) return null;
    if (!f) return ownGauge(store.s, e.id);
    const g = gap(store.s, e, f);
    if (g) return { kind: 'distance', e: e.id, f: f.id, value: g.value, side: g.side };
    return e.kind === 'line' && f.kind === 'line' ? { kind: 'between', e: e.id, f: f.id, value: 0, side: 1 } : null;
  });
  /** The size open now, as it is typed. */
  const open = $derived.by((): SceneIn['open'] => {
    if (own && dimming.active) return dimming.open;
    const g = askGauge;
    return g ? { id: existing(store.s, g)?.id ?? null, asked: { g, text: g.kind === 'between' ? '? °' : say.unknownSize, look: 'ask' } } : null;
  });
  const lookOf = $derived.by(() => {
    const bad = new Set(own ? (dimming.failed ?? []).map((c) => c.id) : []);
    const part = new Set(own ? (dimming.derived ?? []) : []);
    const both = store.sel.length === 2 ? store.sel : [];
    return (c: { id: number; e: number; f?: number }) => (bad.has(c.id) ? 'bad' : part.has(c.id) ? 'part' : asked === `c${c.id}` || (c.f !== undefined && both.includes(c.e) && both.includes(c.f)) ? 'chosen' : undefined);
  });

  /** All sizes as dimension lines, for a view: where they stand and what a tap on each means. */
  function measure(eye: Eye, fitting = false): { drawn: Drawn[]; dims: Dim[]; meta: Map<string, Meta>; taps: Map<string, SizeTap>; env: Env } {
    const { dims, meta } = dimsOf({
      s: store.s,
      all: ex.s,
      eye,
      sizes,
      open,
      look: lookOf,
      lay: moving,
      pats: calm && !readonly ? store.s.pats.filter((p) => active.has(p.id)) : store.s.pats,
      asRead: readonly,
      brief: w < 640,
      n,
      ring: say.pattern.pcdTag,
    });
    const taps = new Map<string, SizeTap>();
    const extra = (d: LineDim, tap?: SizeTap) => {
      dims.push(d);
      meta.set(d.key, { look: d.on ? 'chosen' : undefined });
      if (tap) taps.set(d.key, tap);
    };
    overallScene(eye, extra);
    if (!fitting) placeScene(eye, extra);
    for (const [key, x] of meta) {
      if (x.pat && (asked === `p${x.pat.id}:${x.pat.which}` || (key === patKey && store.panel === x.pat.id && store.tool === 'dim'))) {
        x.look = 'chosen';
        const d = dims.find((q) => q.key === key);
        if (d) d.on = true;
      }
    }
    const part = partBox(ex.s, eye) ?? { x0: 0, y0: 0, x1: w, y1: h };
    const env: Env = { part, view: fitting ? { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 } : { x0: 2, y0: 2, x1: w - 2, y1: h - 2 }, k: eye.k, small: w < 640, shape: shapes(eye) };
    return { drawn: layout(dims, env), dims, meta, taps, env };
  }
  const measures = $derived(measure(eyeAt(view)));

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

  /** Overall width under and height left of the drawing. */
  function overallScene(eye: Eye, add: (d: LineDim, tap?: SizeTap) => void) {
    for (const { id, box: b } of overall) {
      const on = id !== null && store.contour?.id === id && store.corner === null;
      // A free contour has its own size from the photo; the overall one of a quiet sketch is that of its outline.
      const e = id === null ? undefined : store.s.ents.find((x) => x.id === id);
      const from = (v: number) => (e?.kind === 'path' ? !!e.from : store.s.cons.some((c) => c.from && 'value' in c && Math.abs(c.value - v) < 0.05));
      const [wide, high] = overallDims(String(id), b, eye, (v) => near(from(v), n(v)), on) as [LineDim, LineDim];
      add(wide, id === null ? undefined : { ids: [id], field: 'width' });
      add(high, id === null ? undefined : { ids: [id], field: 'height' });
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
  /** From the left and the bottom edge of the contour to its chosen corner, or to the middle of the chosen shape in it. */
  function placeScene(eye: Eye, add: (d: LineDim, tap?: SizeTap) => void) {
    const [e, pt] = [store.contour, store.corner];
    const to = (p: XY, box: { minX: number; minY: number }, tap: (field: 'left' | 'bottom') => SizeTap) => {
      const q = { x: eye.x(p.x), y: eye.y(p.y) };
      const [l, b] = [p.x - box.minX, p.y - box.minY];
      if (Math.abs(l) * eye.k > 12) add({ key: 'o:x', kind: 'h', a: { x: eye.x(box.minX), y: q.y }, b: q, at: q.y, text: n(l), on: true }, tap('left'));
      if (Math.abs(b) * eye.k > 12) add({ key: 'o:y', kind: 'v', a: { x: q.x, y: eye.y(box.minY) }, b: q, at: q.x, text: n(b), on: true }, tap('bottom'));
    };
    if (e && pt !== null) return to(point(store.s, pt), boxAround(store.s, e), (field) => ({ ids: [], field, corner: pt }));
    if (readonly || store.sel.length !== 1) return;
    const id = store.sel[0]!;
    const p = placeIn(store.s, id);
    if (p) to({ x: p.box.minX + p.x, y: p.box.minY + p.y }, p.box, (field) => ({ ids: [id], field }));
  }
  /** The radius of the chosen corner; that of a soft one follows from its sides: nothing to type. */
  function radiusScene(items: Item[]) {
    const [e, pt] = [store.contour, store.corner];
    if (!e || pt === null || !chosenCorner) return;
    const r = e.r[e.v.indexOf(pt)]!;
    if (r) items.push({ key: 'c:r', x: chosenCorner.p.x, y: chosenCorner.p.y - 26, text: `R${n(chosenCorner.r)}`, kind: 'size', on: true, tap: r === 'soft' ? undefined : { ids: [], field: 'radius', corner: pt } });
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
      items.push({ key: `c:${key}`, x: sx(at.x) + dir.x * (18 + widthOf(text) / 2), y: sy(at.y) + dir.y * 34, text, kind: 'size', on: p === store.joint, dir, led: true, anchor: { x: sx(at.x) + dir.x * 3, y: sy(at.y) + dir.y * 3 }, tap: { ids: [], field: 'cut', corner: p } });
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
    } else if (t.m !== null) items.push({ key: 't:d', x: sx((b.minX + b.maxX) / 2), y: sy(b.minY) + 22, text: `⌀${n(b.maxX - b.minX)}`, kind: 'size', on: true, dir: { x: 0, y: 1 } });
  }

  /** The drawing itself on the screen: no number goes on it. */
  function shapes(eye: Eye, cutOnly = false): Obstacle[] {
    const out: Obstacle[] = [];
    const P = (id: number) => exPts.get(id)!;
    const S = (q: XY): XY => ({ x: eye.x(q.x), y: eye.y(q.y) });
    for (const e of ex.s.ents) {
      // Helper lines bound nothing.
      if (cutOnly && isHelp(e)) continue;
      if (e.kind === 'line') out.push({ kind: 'seg', a: S(P(e.a)), b: S(P(e.b)) });
      else if (e.kind === 'circle') out.push({ kind: 'ring', c: S(P(e.c)), r: e.r * eye.k });
      else if (e.kind === 'path') {
        for (const g of contourSegs(P, e)) {
          const q = segPoints(g, 1 / eye.k).map(S);
          for (let k = 1; k < q.length; k++) out.push({ kind: 'seg', a: q[k - 1]!, b: q[k]! });
        }
      } else {
        const c = P(e.c);
        const a = P(e.a);
        const r = Math.hypot(a.x - c.x, a.y - c.y);
        const a0 = Math.atan2(a.y - c.y, a.x - c.x);
        let sw = Math.atan2(P(e.b).y - c.y, P(e.b).x - c.x) - a0;
        while (sw <= 1e-9) sw += 2 * Math.PI;
        const at = (k: number) => S({ x: c.x + r * Math.cos(a0 + (sw * k) / 12), y: c.y + r * Math.sin(a0 + (sw * k) / 12) });
        for (let k = 0; k < 12; k++) out.push({ kind: 'seg', a: at(k), b: at(k + 1) });
      }
    }
    return out;
  }

  /** Whether a place on the screen lies on the part: the plate of a number there has the colour of the sheet. */
  const sheet = $derived(parts.length ? shapes(eyeAt(view), true) : []);
  function onSheet(x: number, y: number): boolean {
    let odd = false;
    for (const o of sheet) {
      if (o.kind === 'seg') {
        if (o.a.y > y !== o.b.y > y && x < o.a.x + ((y - o.a.y) / (o.b.y - o.a.y)) * (o.b.x - o.a.x)) odd = !odd;
      } else if (o.kind === 'ring' && Math.hypot(o.c.x - x, o.c.y - y) < o.r) odd = !odd;
    }
    return odd;
  }

  /** The labels over the sketch, placed so none covers the drawing, a size or another label. */
  const scene = $derived.by(() => {
    const items: Item[] = [];
    const rings: { key: string; cx: number; cy: number; r: number }[] = [];
    // In order of who gets the best spot; last what may be left out.
    const pat: Item[] = [];
    patternScene(pat, rings);
    items.push(...pat.filter((i) => i.kind === 'size'));
    trialScene(items);
    radiusScene(items);
    cornerScene(items);
    helpScene(items);
    mirrorScene(items);
    items.push(...pat.filter((i) => i.kind === 'tag'));
    markScene(items);
    const obstacles: Obstacle[] = [...measures.env.shape];
    for (const d of measures.drawn) {
      for (const [a, b] of d.segs) obstacles.push({ kind: 'seg', a, b });
    }
    for (const r of rings) obstacles.push({ kind: 'ring', c: { x: r.cx, y: r.cy }, r: r.r });
    // The reference cross: no size goes on it.
    if (refMark) obstacles.push({ kind: 'box', box: { x0: refMark.x - 18, y0: refMark.y - 18, x1: refMark.x + 18, y1: refMark.y + 18 } });
    const placed = place(
      items.map((i) => ({ key: i.key, x: i.x, y: i.y, ...boxOf(i), dir: i.dir, tries: i.tries, optional: i.optional })),
      obstacles,
      { x0: 0, y0: 0, x1: w, y1: h },
      measures.drawn.map((d) => ({ x0: d.x - d.w / 2, y0: d.y - d.h / 2, x1: d.x + d.w / 2, y1: d.y + d.h / 2 })),
    );
    const shown = items.flatMap((i) => {
      const p = placed.get(i.key);
      // Left out: no room for it.
      if (!p) return [];
      const b = boxOf(i);
      // A tag moved off what it names points back at it.
      let leader = '';
      if (i.anchor && (p.moved || i.led)) {
        const qx = Math.max(p.x - b.w / 2, Math.min(i.anchor.x, p.x + b.w / 2));
        const qy = Math.max(p.y - b.h / 2, Math.min(i.anchor.y, p.y + b.h / 2));
        if (Math.hypot(qx - i.anchor.x, qy - i.anchor.y) > 6) leader = `M${i.anchor.x} ${i.anchor.y}L${qx} ${qy}`;
      }
      return [{ ...i, x: p.x, y: p.y, w: b.w, h: b.h, leader }];
    });
    return { items: shown, rings };
  });

  /** The labels that carry the size looked for. */
  const said = $derived.by(() => {
    const all = [...measures.drawn, ...scene.items.filter((i) => i.kind === 'size')];
    const texts = seek?.labels(all.map((i) => i.text)) ?? new Set<string>();
    return new Set(all.filter((i) => texts.has(i.text)).map((i) => i.key));
  });
  const isOn = (x: { key: string; on?: boolean }) => (seek ? said.has(x.key) : x.on);
  /** Elements lit up: the chosen ones, or the sides as long as the size looked for; without any trace of it all it may belong to. */
  const lit = $derived.by(() => {
    if (store.trial?.kind === 'around') return [];
    if (store.stroke) return store.stroke.ids;
    if (measuring) return dimming.lit;
    if (walking && store.sel.length === 1) return alike(store.s, store.sel[0]!);
    if (!seek) return store.sel;
    const sides = store.s.ents.filter((e) => e.kind === 'line' && !isHelp(e) && seek.side(lengthOf(store.s, e))).map((e) => e.id);
    return sides.length || said.size ? sides : seek.ents;
  });

  /** What can be tapped: every size, and the labels at corners, each with at least 48 × 48 px around its text. */
  type Tap = { key: string; x: number; y: number; w: number; h: number; dim?: boolean; tap?: SizeTap };
  const taps = $derived<Tap[]>([
    ...measures.drawn.flatMap((d) => {
      const m = measures.meta.get(d.key);
      return m?.con || m?.pat || measures.taps.has(d.key) || d.key === 'open' ? [{ key: d.key, x: d.x, y: d.y, w: d.w, h: d.h, dim: true }] : [];
    }),
    ...scene.items.flatMap((l) => (l.tap ? [{ key: l.key, x: l.x, y: l.y, w: l.w, h: l.h, tap: l.tap }] : [])),
  ]);
  /** The number under the finger, unless something of the drawing (`near`, px) is closer to it than the plate. */
  function tapAt(at: XY, near: number): Tap | null {
    let best: Tap | null = null;
    let d = Infinity;
    for (const t of taps) {
      const [dx, dy] = [Math.abs(at.x - t.x), Math.abs(at.y - t.y)];
      if (dx > Math.max(24, t.w / 2 + 2) || dy > 24) continue;
      const off = Math.hypot(Math.max(0, dx - t.w / 2), Math.max(0, dy - t.h / 2));
      if (off < d) [best, d] = [t, off];
    }
    return best && (d === 0 || d < near) ? best : null;
  }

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
        const [x, y, z] = [sx(top.x), sy(top.y), sy(Math.min(a.y, b.y))];
        const beside = Array.from({ length: Math.max(0, Math.floor((z - y - 20) / 12)) }, (_, i) => ({ x: x + 8 + w / 2, y: y + 12 + 12 * i }));
        items.push({ key: `h:${e.id}`, x: x + w / 2 - 4, y: y - 16, text, kind: 'help', dir: { x: 0, y: -1 }, tries: [...[0, 1, 2].map((i) => ({ x: x + w / 2 - 4, y: y - 16 - 12 * i })), ...beside] });
      } else {
        // Under the line, its text ending at the right end.
        const right = a.x > b.x ? a : b;
        // Under the line or on it, wherever along it nothing else runs; else beyond its end.
        const [x, y, z] = [sx(right.x), sy(right.y), sx(Math.min(a.x, b.x))];
        const along = Array.from({ length: Math.max(1, Math.floor((x - z - w) / 12)) }, (_, i) => x - w / 2 - 12 * i);
        items.push({ key: `h:${e.id}`, x: x - w / 2, y: y + 16, text, kind: 'help', dir: { x: 0, y: 1 }, tries: [...[16, -14].flatMap((o) => along.map((q) => ({ x: q, y: y + o }))), { x: x + w / 2 + 10, y }] });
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
  /** What is under the finger, by its name. */
  function aimed(): string {
    if (aim?.key) return say.dim.onNumber;
    return aim?.ids.length ? aim.ids.map((id) => dimming.name(id)).join(say.dim.or) : dimming.say();
  }
  const next = $derived.by(() => {
    const h = say.hint;
    const next = pending.length > 0;
    if (moving) return say.dim.letGo;
    if (measuring) return aim ? aimed() : store.panel !== null && !dimming.active ? say.dim.pattern : dimming.say();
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
      dim: '',
    }[store.tool];
  });
  $effect(() => {
    // The grid matters while points are put down or moved.
    const plain = measuring || store.trial || store.tool === 'trim' || store.tool === 'free' || (store.tool === 'select' && (store.joint !== null || store.s.pats.some((p) => p.kind === 'mirror' && p.id === store.panel)));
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
      aim = null;
      moving = null;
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
      <path class="ent" class:help={isHelp(e)} class:mark={e.kind === 'circle' && e.mark && !store.s.holes} class:sel={corner === undefined ? lit.includes(e.id) : corner === store.joint || sidesAt(store.s, corner)?.every((x) => lit.includes(x.id))} class:old={store.trial?.kind === 'around' && store.trial.as === 'part' && !!ghost && store.trial.of.includes(e.id)} class:press={aim?.ids.includes(e.id)} class:free={free.has(e.id)} class:bad={outside.has(e.id)} d={entPath(e)} />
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
    {#each measures.drawn as d (d.key)}
      <g class="dm {measures.meta.get(d.key)?.look ?? ''}" class:on={moving ? moving.key === d.key : seek && said.has(d.key)}>
        {#if d.ext}<path class="ext" d={d.ext} />{/if}
        {#if d.mid}<path class="ext mid" d={d.mid} />{/if}
        <path class="dim" d={d.line} />
        {#if d.heads}<path class="head" d={d.heads} />{/if}
      </g>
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
      {#if !measuring && (on || !cut.has(p.id))}<circle class="pt" class:on cx={sx(p.x)} cy={sy(p.y)} r={on ? 7 : calm || corners.has(p.id) ? 3 : 4} />{/if}
    {/each}
    {#if measuring}
      <!-- Corners and line ends can be measured to: larger dots. -->
      {#each spots as id (id)}
        {@const p = point(store.s, id)}
        {@const on = dimming.targets.includes(id) || dimming.between.includes(id)}
        {#if aim?.ids.includes(id)}<circle class="halo" cx={sx(p.x)} cy={sy(p.y)} r="22" />{/if}
        <circle class="pt" class:on cx={sx(p.x)} cy={sy(p.y)} r={on ? 8 : reachOf(id) < 12 ? 3.5 : 6} />
      {/each}
    {/if}
    {#if store.spot && !readonly}
      <!-- Where "Ecke hier einfügen" puts one. -->
      {@const at = { x: sx(store.spot.x), y: sy(store.spot.y) }}
      <path class="spot" d="M{at.x - 8} {at.y}h16M{at.x} {at.y - 8}v16" />
    {/if}
    {#each pending as p, i (i)}<circle class="pending" cx={sx(p.x)} cy={sy(p.y)} r="6" />{/each}
    {#if hover && store.tool !== 'select' && store.tool !== 'dim' && store.tool !== 'trim' && store.tool !== 'free' && !measuring}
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
      {:else if l.kind === 'size'}
        <rect class="plate" class:sheet={onSheet(l.x, l.y)} class:on={isOn(l)} x={l.x - l.w / 2} y={l.y - l.h / 2} width={l.w} height={l.h} rx="6" />
        <text class="size" class:on={isOn(l)} x={l.x} y={l.y}>{l.text}</text>
      {:else if l.kind === 'help'}
        <text class="helptag" x={l.x} y={l.y}>{l.text}</text>
      {:else if l.kind === 'ref'}
        <text class="reftag" x={l.x} y={l.y}>{l.text}</text>
      {:else}
        <text class={l.kind} x={l.x} y={l.y}>{l.text}</text>
      {/if}
    {/each}
    {#each measures.drawn as d (d.key)}
      {@const look = measures.meta.get(d.key)?.look ?? ''}
      <g class="num {look}" class:gone={moving?.key === d.key}>
        <rect class="plate" class:sheet={onSheet(d.x, d.y)} class:on={seek ? said.has(d.key) : look === 'chosen' || look === 'ask'} x={d.x - d.w / 2} y={d.y - d.h / 2} width={d.w} height={d.h} rx="6" />
        <text class="size" class:big={d.on} class:on={seek ? said.has(d.key) : look === 'chosen' || look === 'ask'} x={d.x} y={d.y}>{d.text}</text>
      </g>
    {/each}
    {#if moving}
      <!-- The number being moved, above the finger that would cover it. -->
      {@const d = measures.drawn.find((x) => x.key === moving?.key)}
      {#if d}
        <g class="num lifted">
          <rect class="plate on" x={moving.at.x - d.w / 2} y={moving.at.y - 66} width={d.w} height={d.h} rx="6" />
          <text class="lift on" x={moving.at.x} y={moving.at.y - 51}>{d.text}</text>
        </g>
      {/if}
    {/if}
    {#each taps as t (t.key)}
      <rect class="hit" class:live={(store.tool === 'select' || store.tool === 'dim') && !still} x={t.x - Math.max(24, t.w / 2 + 2)} y={t.y - 24} width={Math.max(48, t.w + 4)} height="48" />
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
  /* The bolt circle: a middle line. */
  .ring {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1;
    stroke-dasharray: 9 3 2 3;
    opacity: 0.6;
    pointer-events: none;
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
  /* Dimension lines as on a workshop drawing: thin and grey, the part itself stays in front. */
  .dm path {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.2;
    pointer-events: none;
  }
  .dm path.ext {
    stroke-width: 1;
    opacity: 0.6;
  }
  .dm path.mid {
    stroke-dasharray: 9 3 2 3;
  }
  .dm path.head {
    fill: var(--text-2);
    stroke: none;
  }
  .dm.chosen path,
  .dm.ask path,
  .dm.on path {
    stroke: var(--accent);
  }
  .dm.chosen path.dim,
  .dm.ask path.dim {
    stroke-width: 1.8;
  }
  .dm.chosen path.head,
  .dm.ask path.head,
  .dm.on path.head {
    fill: var(--accent);
    stroke: none;
  }
  .dm.bad path {
    stroke: var(--warn);
  }
  .dm.bad path.head {
    fill: var(--warn);
    stroke: none;
  }
  .plate {
    fill: var(--canvas);
    stroke: none;
    pointer-events: none;
  }
  .plate.sheet {
    fill: var(--sheet);
  }
  .plate.on {
    fill: var(--accent-bg);
    stroke: var(--accent);
    stroke-width: 1;
  }
  .num.ask .plate {
    stroke-dasharray: 4 3;
  }
  /* A size another one follows from. */
  .num.part .plate {
    stroke: var(--text);
    stroke-width: 1.5;
  }
  .num.bad .plate {
    fill: color-mix(in srgb, var(--warn-fill) 16%, var(--canvas));
    stroke: var(--warn);
    stroke-width: 1.5;
  }
  .num.bad text.size {
    fill: var(--warn);
  }
  .num.follows text.size {
    fill: var(--text-2);
  }
  .num.gone text {
    opacity: 0.35;
  }
  text.size,
  text.lift {
    font-size: 18px;
  }
  text.size.big,
  text.lift {
    font-size: 20px;
  }
  text.size.on,
  text.lift.on {
    fill: var(--accent);
    font-weight: 600;
    stroke: none;
  }
  .halo {
    fill: var(--accent);
    opacity: 0.22;
    pointer-events: none;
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
