<script lang="ts">
  import { shapePath } from '../cam/layout';
  import type { ImportedPart } from '../cam/types';
  import { addCon, addEnt, addPoint, bounds, distance, gapEnds, legs, middle, point, radius, sweep, type Ent, type Sketch } from '../sketch/model';
  import { sketch, type SizeTap } from '../sketch/sketch.svelte';
  import Button from './Button.svelte';

  /** `onsize`: a size label was tapped (select the entities, open their field). */
  let { parts = [], onsize }: { parts?: ImportedPart[]; onsize?: (t: SizeTap) => void } = $props();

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

  /** Fits the drawing into the view (or a 200 mm area when empty). */
  export function fit() {
    const b = bounds(sketch.s) ?? { minX: 0, minY: 0, maxX: 200, maxY: 120 };
    const bw = Math.max(b.maxX - b.minX, 20);
    const bh = Math.max(b.maxY - b.minY, 20);
    view = { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, k: Math.min((w * 0.8) / bw, (h * 0.8) / bh) };
  }
  let fitted = false;
  $effect(() => {
    if (!fitted && w > 0 && h > 0) {
      fitted = true;
      fit();
    }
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

  type Snap = { x: number; y: number; pt?: number };
  /** Nearest point within 24 px (other than `skip`), else the grid. */
  function snap(p: { x: number; y: number }, skip?: number): Snap {
    let best: Snap | null = null;
    let d = 24 / view.k;
    for (const q of sketch.s.pts) {
      if (q.id === skip) continue;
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
  $effect(() => {
    // A new tool, or the sketch jumped (undo, clearing): start over.
    void sketch.tool;
    void sketch.jumps;
    pending = [];
  });

  /** Ends a line chain (Fertig / Escape). */
  export function finish() {
    pending = [];
  }

  /** The tapped point if it still exists, else a new one there. */
  const resolve = (s: Sketch, p: Snap) => (p.pt !== undefined && s.pts.some((q) => q.id === p.pt) ? p.pt : addPoint(s, p.x, p.y));

  /** Applies a new shape with its automatic conditions; without them if they cannot hold. */
  function draw(fn: (s: Sketch, auto: boolean) => void) {
    if (!sketch.change((s) => fn(s, true))) sketch.change((s) => fn(s, false), true);
  }
  const SNAP_ANGLE = Math.tan((3 * Math.PI) / 180);

  function tap(p: Snap) {
    const t = sketch.tool;
    if (t === 'select') return;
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
      const q = sketch.s.pts.find((x) => x.id === end);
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
      sketch.change((s) => void addEnt(s, { kind: 'circle', c: resolve(s, c), r: rr }), true);
      pending = [];
      return;
    }
    if (t === 'arc' && all.length === 3) {
      const [a, b, m] = all as [Snap, Snap, Snap];
      const c = centre(a, b, m);
      pending = [];
      if (!c) return;
      // Counter-clockwise from start to end, unless the middle tap lies the other way round.
      const ang = (p: Snap) => Math.atan2(p.y - c.y, p.x - c.x);
      const ccw = (from: number, to: number) => (to - from + 4 * Math.PI) % (2 * Math.PI);
      const through = ccw(ang(a), ang(m)) < ccw(ang(a), ang(b));
      sketch.change((s) => {
        const ia = resolve(s, a);
        const ib = resolve(s, b);
        const ic = addPoint(s, c.x, c.y);
        addEnt(s, through ? { kind: 'arc', c: ic, a: ia, b: ib } : { kind: 'arc', c: ic, a: ib, b: ia });
      }, true);
      return;
    }
    pending = all;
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
    /** `label`: on a size label; a tap opens it, moving pans. */
    kind: 'pan' | 'point' | 'pinch' | 'label';
    tap?: SizeTap;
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
    if (dragTo) sketch.drag(dragTo.id, dragTo.x, dragTo.y);
    dragTo = null;
  }
  function stopDrag(onto?: number, from?: number) {
    if (frame) cancelAnimationFrame(frame);
    dragFrame();
    sketch.dragEnd(onto !== undefined && from !== undefined ? { from, onto } : undefined);
  }

  function hitPoint(p: { x: number; y: number }): number | null {
    let best: number | null = null;
    let d = 24 / view.k;
    for (const q of sketch.s.pts) {
      const dq = Math.hypot(q.x - p.x, q.y - p.y);
      if (dq < d) {
        d = dq;
        best = q.id;
      }
    }
    return best;
  }

  /** The entity within 18 px, and how far (px). */
  function nearEnt(p: { x: number; y: number }): { id: number; px: number } | null {
    let best: { id: number; px: number } | null = null;
    for (const e of sketch.s.ents) {
      const px = distance(sketch.s, e, p.x, p.y) * view.k;
      if (px < (best?.px ?? 18)) best = { id: e.id, px };
    }
    return best;
  }
  const hitEnt = (p: { x: number; y: number }) => nearEnt(p)?.id ?? null;

  function down(e: PointerEvent) {
    el?.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      if (gesture?.kind === 'point') stopDrag();
      const [p, q] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture = { kind: 'pinch', x0: (p.x + q.x) / 2, y0: (p.y + q.y) / 2, view0: { ...view }, moved: true, d0: Math.hypot(p.x - q.x, p.y - q.y) };
      return;
    }
    const at = world(e);
    let pt = sketch.tool === 'select' ? hitPoint(at) : null;
    // Sizes are tapped with "Auswählen" only; the drawing tools put points there.
    const label = sketch.tool === 'select' ? (e.target as Element | null)?.closest?.('[data-tap]') : null;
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
        const p = point(sketch.s, pt);
        if (Math.hypot(p.x - at.x, p.y - at.y) * view.k > 12) pt = null;
      }
    }
    const kind = pt !== null ? 'point' : tap ? 'label' : 'pan';
    gesture = { kind, id: pt ?? undefined, tap: kind === 'label' ? tap : undefined, x0: e.clientX, y0: e.clientY, view0: { ...view }, moved: false };
  }

  function move(e: PointerEvent) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const at = world(e);
    if (sketch.tool !== 'select') hover = snap(at);
    if (!gesture) return;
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
      return;
    }
    const dx = e.clientX - gesture.x0;
    const dy = e.clientY - gesture.y0;
    if (!gesture.moved && Math.hypot(dx, dy) < 8) return;
    gesture.moved = true;
    if (gesture.kind === 'point' && gesture.id !== undefined) {
      const s = snap(at, gesture.id);
      gesture.onto = s.pt;
      dragTo = { id: gesture.id, x: s.x, y: s.y };
      frame ||= requestAnimationFrame(dragFrame);
    } else if (gesture.kind === 'pan' || gesture.kind === 'label') {
      view = { ...view, cx: gesture.view0.cx - dx / view.k, cy: gesture.view0.cy + dy / view.k };
    }
  }

  function up(e: PointerEvent) {
    pointers.delete(e.pointerId);
    const g = gesture;
    if (pointers.size > 0) return;
    gesture = null;
    if (!g) return;
    if (g.kind === 'point') {
      if (g.moved) stopDrag(g.onto, g.id);
      else sketch.select(hitEnt(world(e)));
      return;
    }
    if (g.moved || g.kind === 'pinch') return;
    if (g.kind === 'label' && g.tap) {
      sizeTapped(g.tap);
      return;
    }
    const at = world(e);
    if (sketch.tool === 'select') sketch.select(hitEnt(at));
    else tap(snap(at));
  }

  /**
   * A size of one element is tapped like the element: with another one chosen, both are chosen
   * (for an angle or distance between them). Its keypad opens when it alone is chosen.
   */
  function sizeTapped(t: SizeTap) {
    const [id] = t.ids;
    if (t.ids.length !== 1 || id === undefined) return onsize?.(t);
    if (!(sketch.sel.length === 1 && sketch.sel[0] === id)) sketch.select(id);
    if (sketch.sel.length === 1 && sketch.sel[0] === id) onsize?.(t);
  }

  function wheel(e: WheelEvent) {
    e.preventDefault();
    const at = world(e);
    const k = Math.min(200, Math.max(0.05, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    // Zoom around the pointer.
    view = { k, cx: at.x - (at.x - view.cx) * (view.k / k), cy: at.y - (at.y - view.cy) * (view.k / k) };
  }

  const n = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

  /** SVG path of an entity in screen coordinates. */
  function entPath(e: Ent): string {
    const s = sketch.s;
    if (e.kind === 'line') {
      const a = point(s, e.a);
      const b = point(s, e.b);
      return `M${sx(a.x)} ${sy(a.y)}L${sx(b.x)} ${sy(b.y)}`;
    }
    const c = point(s, e.c);
    const r = radius(s, e) * view.k;
    if (e.kind === 'circle') return `M${sx(c.x) - r} ${sy(c.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    const a = point(s, e.a);
    const b = point(s, e.b);
    const sw = sweep(s, e);
    // Sweep flag 0: the screen is mirrored (Y down), so the drawing's counter-clockwise arc is drawn this way.
    return `M${sx(a.x)} ${sy(a.y)}A${r} ${r} 0 ${sw > Math.PI ? 1 : 0} 0 ${sx(b.x)} ${sy(b.y)}`;
  }

  /** Labels for the sizes (outside the drawing) and conditions (inside). */
  const labels = $derived.by(() => {
    const s = sketch.s;
    const b = bounds(s);
    const mx = b ? (b.minX + b.maxX) / 2 : 0;
    const my = b ? (b.minY + b.maxY) / 2 : 0;
    /** Unit normal of a line pointing away from the middle of the drawing (screen Y down). */
    const away = (e: Extract<Ent, { kind: 'line' }>) => {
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
    };
    const out: { key: number; x: number; y: number; text: string; kind: 'size' | 'mark'; tap?: SizeTap }[] = [];
    const marks = new Map<number, string[]>();
    const mark = (e: number, t: string) => marks.set(e, [...(marks.get(e) ?? []), t]);
    for (const c of s.cons) {
      const e = s.ents.find((x) => x.id === c.e);
      if (!e) continue;
      if (c.kind === 'angle' || c.kind === 'between' || c.kind === 'distance') continue;
      if (c.kind === 'length' || c.kind === 'radius') {
        // Lines: beside the middle, outwards; arcs and circles: above the top.
        let m = middle(s, e);
        if (e.kind === 'circle') m = { x: point(s, e.c).x, y: point(s, e.c).y + e.r };
        let ox = 0;
        let oy = -14;
        if (e.kind === 'line') {
          const n = away(e);
          ox = n.x * 16;
          oy = n.y * 16;
        }
        const text = c.kind === 'length' ? n(c.value) : e.kind === 'circle' ? `Ø${n(c.value * 2)}` : `R${n(c.value)}`;
        const field = c.kind === 'length' ? 'length' : e.kind === 'circle' ? 'diameter' : 'radius';
        out.push({ key: c.id, x: sx(m.x) + ox, y: sy(m.y) + oy, text, kind: 'size', tap: { ids: [e.id], field } });
      } else {
        // Small signs beside the line: ↔ waagrecht, ↕ senkrecht, = gleich, ∥ parallel, ⊥ rechtwinklig, ⌒ berührend.
        // U+FE0E: draw the arrows as text, not as coloured emoji.
        const sym = { horizontal: '↔\uFE0E', vertical: '↕\uFE0E', equal: '=', parallel: '∥', perpendicular: '⊥', tangent: '⌒' }[c.kind];
        mark(c.e, sym);
        if ('f' in c) mark(c.f, sym);
      }
    }
    for (const [id, syms] of marks) {
      const e = s.ents.find((x) => x.id === id);
      if (!e) continue;
      const m = middle(s, e);
      let ox = 0;
      let oy = 16;
      if (e.kind === 'line') {
        const n = away(e);
        ox = -n.x * 16;
        oy = -n.y * 16;
      }
      out.push({ key: -id, x: sx(m.x) + ox, y: sy(m.y) + oy, text: syms.join(' '), kind: 'mark' });
    }
    return out;
  });

  /**
   * Set angles: an arc between the two legs and the value beside it. A line against the
   * horizontal gets a short dashed reference from its left end.
   */
  const angleMarks = $derived.by(() => {
    const s = sketch.s;
    const out: { key: number; d: string; ref: string; x: number; y: number; text: string; sel: boolean; tap: SizeTap }[] = [];
    const big = w > 1100 ? 50 : 34;
    let on = false;
    let tap: SizeTap = { ids: [], field: 'slope' };
    /** Arc of `r` px at screen point (px, py) from model direction u to model direction v. */
    const mark = (key: number, px: number, py: number, u: number, v: number, r: number, value: number, ref = '') => {
      const th = Math.atan2(Math.sin(v - u), Math.cos(v - u));
      const at = (t: number, k: number) => [px + k * Math.cos(t), py - k * Math.sin(t)] as const;
      const [x0, y0] = at(u, r);
      const [x1, y1] = at(v, r);
      const [lx, ly] = at(u + th / 2, r + 24);
      // Model counter-clockwise is sweep flag 0 on the mirrored screen.
      out.push({ key, d: `M${x0} ${y0}A${r} ${r} 0 0 ${th > 0 ? 0 : 1} ${x1} ${y1}`, ref, x: lx, y: ly, text: `${n(value)}°`, sel: on, tap });
    };
    for (const c of s.cons) {
      const e = s.ents.find((x) => x.id === c.e);
      on = sketch.sel.includes(c.e) || ('f' in c && sketch.sel.includes(c.f));
      tap = c.kind === 'between' ? { ids: [c.e, c.f], field: 'between' } : { ids: [c.e], field: e?.kind === 'arc' ? 'sweep' : 'slope' };
      if (c.kind === 'angle' && e?.kind === 'arc') {
        const m = middle(s, e);
        const o = point(s, e.c);
        const l = Math.hypot(m.x - o.x, m.y - o.y) || 1;
        out.push({ key: c.id, d: '', ref: '', x: sx(m.x) - ((m.x - o.x) / l) * 18, y: sy(m.y) + ((m.y - o.y) / l) * 18, text: `${n(c.value)}°`, sel: on, tap });
      } else if (c.kind === 'angle' && e?.kind === 'line') {
        let a = point(s, e.a);
        let b = point(s, e.b);
        if (b.x < a.x) [a, b] = [b, a];
        const len = Math.hypot(b.x - a.x, b.y - a.y) * view.k;
        const r = Math.max(18, Math.min(big, len * 0.4));
        const ref = `M${sx(a.x)} ${sy(a.y)}h${r + 14}`;
        mark(c.id, sx(a.x), sy(a.y), 0, Math.atan2(b.y - a.y, b.x - a.x), r, c.value, ref);
      } else if (c.kind === 'between') {
        const f = s.ents.find((x) => x.id === c.f);
        if (e?.kind !== 'line' || f?.kind !== 'line') continue;
        const ids = legs(e, f);
        const [p, q, r0, t] = ids.map((id) => point(s, id)) as [ReturnType<typeof point>, ReturnType<typeof point>, ReturnType<typeof point>, ReturnType<typeof point>];
        const u = Math.atan2(q.y - p.y, q.x - p.x);
        const v = Math.atan2(t.y - r0.y, t.x - r0.x);
        if (ids[0] === ids[2]) {
          const short = Math.min(Math.hypot(q.x - p.x, q.y - p.y), Math.hypot(t.x - p.x, t.y - p.y)) * view.k;
          mark(c.id, sx(p.x), sy(p.y), u, v, Math.max(18, Math.min(big, short * 0.4)), c.value);
        } else {
          // Lines apart: only the value, between their middles.
          const a = middle(s, e);
          const b = middle(s, f);
          out.push({ key: c.id, d: '', ref: '', x: sx((a.x + b.x) / 2), y: sy((a.y + b.y) / 2), text: `∠ ${n(c.value)}°`, sel: on, tap });
        }
      }
    }
    return out;
  });

  /**
   * Distances: a thin line from the centre (or the middle of the other line) square onto the
   * line, or centre to centre, with the value in its middle. Where the foot lies beyond the
   * line's ends, a dashed extension of the line leads to it.
   */
  const dims = $derived.by(() => {
    const s = sketch.s;
    const out: { key: number; d: string; ext: string; x: number; y: number; text: string; sel: boolean; tap: SizeTap }[] = [];
    for (const c of s.cons) {
      if (c.kind !== 'distance') continue;
      const e = s.ents.find((x) => x.id === c.e);
      const f = s.ents.find((x) => x.id === c.f);
      if (!e || !f) continue;
      const { from, to, foot } = gapEnds(s, e, f);
      let ext = '';
      if (foot) {
        const ends = [foot.a, foot.b];
        const dx = foot.b.x - foot.a.x;
        const dy = foot.b.y - foot.a.y;
        const t = ((to.x - foot.a.x) * dx + (to.y - foot.a.y) * dy) / (dx * dx + dy * dy || 1);
        const end = t < 0 ? ends[0] : t > 1 ? ends[1] : null;
        if (end) ext = `M${sx(end.x)} ${sy(end.y)}L${sx(to.x)} ${sy(to.y)}`;
      }
      out.push({
        key: c.id,
        d: `M${sx(from.x)} ${sy(from.y)}L${sx(to.x)} ${sy(to.y)}`,
        ext,
        x: (sx(from.x) + sx(to.x)) / 2,
        y: (sy(from.y) + sy(to.y)) / 2,
        text: n(c.value),
        sel: sketch.sel.includes(c.e) && sketch.sel.includes(c.f),
        tap: { ids: [c.e, c.f], field: 'distance' },
      });
    }
    return out;
  });

  /** Tappable sizes, each with a hit box of at least 48 × 48 px around its text. */
  const taps = $derived(
    [...angleMarks, ...dims, ...labels].flatMap((l) => {
      if (!l.tap) return [];
      const bw = Math.max(48, l.text.length * 9 + 16);
      return [{ key: l.key, x: l.x - bw / 2, y: l.y - 24, w: bw, tap: l.tap }];
    }),
  );

  /** Entities not fully defined yet: drawn dashed. */
  const free = $derived(new Set(sketch.free));

  /** What the current tool would draw with the finger where it is. */
  const preview = $derived.by(() => {
    const p = hover;
    const t = sketch.tool;
    if (!p || t === 'select') return '';
    const [a, b] = pending;
    if (!a) return '';
    if (t === 'line') return `M${sx(a.x)} ${sy(a.y)}L${sx(p.x)} ${sy(p.y)}`;
    if (t === 'rect') return `M${sx(a.x)} ${sy(a.y)}H${sx(p.x)}V${sy(p.y)}H${sx(a.x)}Z`;
    if (t === 'circle') {
      const r = Math.hypot(p.x - a.x, p.y - a.y) * view.k;
      return `M${sx(a.x) - r} ${sy(a.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
    }
    if (t === 'arc') return b ? `M${sx(a.x)} ${sy(a.y)}L${sx(p.x)} ${sy(p.y)}L${sx(b.x)} ${sy(b.y)}` : `M${sx(a.x)} ${sy(a.y)}L${sx(p.x)} ${sy(p.y)}`;
    return '';
  });

  const hint = $derived(
    {
      select: 'Element antippen zum Auswählen, Punkt ziehen zum Verschieben, Maß antippen zum Ändern',
      line: pending.length ? 'Nächsten Punkt antippen · am Startpunkt schließen' : 'Startpunkt antippen',
      rect: pending.length ? 'Gegenüberliegende Ecke antippen' : 'Erste Ecke antippen',
      circle: pending.length ? 'Punkt auf dem Kreis antippen' : 'Mittelpunkt antippen',
      arc: pending.length === 0 ? 'Anfang des Bogens antippen' : pending.length === 1 ? 'Ende des Bogens antippen' : 'Punkt auf dem Bogen antippen',
    }[sketch.tool],
  );
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && finish()} />

<div class="wrap">
  <svg
    bind:this={el}
    class="canvas"
    role="application"
    aria-label="Skizze, {sketch.s.ents.length} Elemente"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={(e) => {
      pointers.delete(e.pointerId);
      if (gesture?.kind === 'point') stopDrag();
      gesture = null;
    }}
    onpointerleave={() => (hover = null)}
    onwheel={wheel}
  >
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
    {#each sketch.s.ents as e (e.id)}
      <path class="ent" class:sel={sketch.sel.includes(e.id)} class:free={free.has(e.id)} d={entPath(e)} />
    {/each}
    {#if preview}<path class="preview" d={preview} />{/if}
    {#each sketch.s.pts as p (p.id)}
      <circle class="pt" cx={sx(p.x)} cy={sy(p.y)} r="4" />
    {/each}
    {#each pending as p, i (i)}<circle class="pending" cx={sx(p.x)} cy={sy(p.y)} r="6" />{/each}
    {#if hover && sketch.tool !== 'select'}
      <circle class="hover" class:onpt={hover.pt !== undefined} cx={sx(hover.x)} cy={sy(hover.y)} r={hover.pt !== undefined ? 10 : 5} />
    {/if}
    {#each dims as m (m.key)}
      {#if m.ext}<path class="angle ref" class:on={m.sel} d={m.ext} />{/if}
      <path class="dim" class:on={m.sel} d={m.d} />
      <text class="size" class:on={m.sel} x={m.x} y={m.y}>{m.text}</text>
    {/each}
    {#each angleMarks as m (m.key)}
      {#if m.ref}<path class="angle ref" class:on={m.sel} d={m.ref} />{/if}
      {#if m.d}<path class="angle" class:on={m.sel} d={m.d} />{/if}
      <text class="size" class:on={m.sel} x={m.x} y={m.y}>{m.text}</text>
    {/each}
    {#each labels as l (l.key)}
      <text class={l.kind} x={l.x} y={l.y}>{l.text}</text>
    {/each}
    {#each taps as t, i (t.key)}
      <rect class="hit" class:live={sketch.tool === 'select'} data-tap={i} x={t.x} y={t.y} width={t.w} height="48" />
    {/each}
  </svg>
  <p class="hint">{hint} · Raster {n(grid)} mm</p>
  {#if sketch.tool === 'line' && pending.length}
    <div class="done"><Button variant="primary" onclick={finish}>Linie beenden</Button></div>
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
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    touch-action: none;
    user-select: none;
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
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: none;
  }
  .ent {
    fill: none;
    stroke: var(--text);
    stroke-width: 2;
    stroke-linecap: round;
  }
  /* Not fully defined yet. */
  .ent.free {
    stroke-dasharray: 9 6;
  }
  .ent.sel {
    stroke: var(--accent);
    stroke-width: 3.5;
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
  text.size {
    fill: var(--text);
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
  .hint {
    position: absolute;
    left: var(--space-3);
    bottom: var(--space-2);
    margin: 0;
    padding: 2px var(--space-2);
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--canvas) 80%, transparent);
    color: var(--text-muted);
    font-size: 13px;
    pointer-events: none;
  }
</style>
