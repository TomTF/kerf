<script lang="ts">
  /**
   * The sheet from above, in mm with Y up and the work zero at the lower left corner.
   * Parts can be tapped (select) and dragged (move); toolpaths are drawn on top when given.
   */
  import { contourBox, shapePath, svgPath, type Box } from '../cam/layout';
  import { placeLabels } from '../cam/labels';
  import type { Shape, Sheet, Toolpath } from '../cam/types';
  import { m } from '../i18n/i18n.svelte';
  import { num } from '../i18n/format';
  import { insetPolygon } from '../sheet-shape';

  let {
    sheet,
    parts,
    selected = null,
    clashes = new Set<number>(),
    paths = null,
    focus = null,
    disabled = false,
    onselect,
    onmove,
  }: {
    sheet: Sheet;
    parts: Map<number, Shape>;
    selected?: number | null;
    clashes?: Set<number>;
    paths?: Toolpath[] | null;
    /** Area to show (sheet mm); the whole sheet when null. */
    focus?: Box | null;
    disabled?: boolean;
    onselect: (id: number | null) => void;
    onmove: (id: number, dx: number, dy: number) => void;
  } = $props();

  let svg: SVGSVGElement | undefined = $state();
  let flip: SVGGElement | undefined = $state();
  let drag = $state<{ id: number; x0: number; y0: number; dx: number; dy: number; moved: boolean } | null>(null);
  let size = $state({ w: 1, h: 1 });

  $effect(() => {
    if (!svg) return;
    const ro = new ResizeObserver(() => (size = { w: svg!.clientWidth || 1, h: svg!.clientHeight || 1 }));
    ro.observe(svg);
    return () => ro.disconnect();
  });

  const area = $derived(focus ?? { minX: 0, minY: 0, maxX: sheet.w, maxY: sheet.h });
  const pad = $derived(Math.max(area.maxX - area.minX, area.maxY - area.minY, 1) * 0.04);
  const vw = $derived(area.maxX - area.minX + 2 * pad);
  const vh = $derived(area.maxY - area.minY + 2 * pad);
  /** Screen pixels per mm (the view keeps its aspect). */
  const scale = $derived(Math.min(size.w / vw, size.h / vh));
  /** Text 13 px high on screen, whatever the zoom. */
  const font = $derived(13 / scale);
  // In screen coordinates (Y down) the sheet's top edge is at 0.
  const viewBox = $derived(`${area.minX - pad} ${sheet.h - area.maxY - pad} ${vw} ${vh}`);

  const boxes = $derived(new Map([...parts].map(([id, s]) => [id, contourBox(s.outer)] as const)));

  /** A free sheet shape (4a, S3): its edge solid, the margin dashed inside it (rule 5). */
  const list = (ps: [number, number][]) => ps.map((p) => p.join(',')).join(' ');
  const outline = $derived(sheet.outline ? list(sheet.outline) : null);
  const inner = $derived(sheet.outline && sheet.margin > 0 ? (insetPolygon(sheet.outline, sheet.margin) ?? null) : null);

  function toSheet(e: PointerEvent): { x: number; y: number } {
    const inv = flip!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inv);
    return { x: p.x, y: p.y };
  }

  function down(e: PointerEvent, id: number) {
    e.stopPropagation();
    onselect(id);
    if (disabled) return;
    const p = toSheet(e);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag = { id, x0: p.x, y0: p.y, dx: 0, dy: 0, moved: false };
  }

  function move(e: PointerEvent) {
    if (!drag) return;
    const p = toSheet(e);
    const dx = Math.round(p.x - drag.x0);
    const dy = Math.round(p.y - drag.y0);
    // A small wobble of the finger (under 8 px) is a tap, not a move.
    if (!drag.moved && Math.hypot(dx, dy) * scale < 8) return;
    drag = { ...drag, dx, dy, moved: true };
  }

  function up() {
    if (drag?.moved) onmove(drag.id, drag.dx, drag.dy);
    drag = null;
  }

  const shift = (id: number) => (drag?.id === id ? `translate(${drag.dx} ${drag.dy})` : undefined);

  /** Cut order numbers, moved aside where they would cover each other (screen axes, Y down). */
  const order = $derived(paths ? placeLabels(paths.map((t) => [t.pierce[0], sheet.h - t.pierce[1]] as const), font) : []);

  /** Hit area at least 48 px on screen, centred on the part. */
  function hit(b: Box) {
    const min = 48 / scale;
    const w = Math.max(b.maxX - b.minX, min);
    const h = Math.max(b.maxY - b.minY, min);
    return { x: (b.minX + b.maxX - w) / 2, y: (b.minY + b.maxY - h) / 2, w, h };
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<svg
  bind:this={svg}
  class="sheetview"
  {viewBox}
  role="img"
  aria-label={m().cut.board.image(num(sheet.w), num(sheet.h), parts.size)}
  onclick={() => onselect(null)}
>
  <defs>
    <pattern id="sheet-grid" width="100" height="100" patternUnits="userSpaceOnUse">
      <path class="gridline" d="M100 0H0V100" />
    </pattern>
  </defs>
  <g bind:this={flip} transform="matrix(1 0 0 -1 0 {sheet.h})">
    {#if outline}
      <polygon class="sheet" points={outline} />
      <polygon class="grid" points={outline} />
      {#if inner}<polygon class="margin shape" points={list(inner)} />{/if}
    {:else}
      <rect class="sheet" x="0" y="0" width={sheet.w} height={sheet.h} />
      <rect class="grid" x="0" y="0" width={sheet.w} height={sheet.h} />
    {/if}
    {#if sheet.margin > 0 && !outline}
      <rect class="margin" x={sheet.margin} y={sheet.margin} width={Math.max(0, sheet.w - 2 * sheet.margin)} height={Math.max(0, sheet.h - 2 * sheet.margin)} />
    {/if}
    {#each [...parts] as [id, shape] (id)}
      <path class="part" class:dim={!!paths} d={shapePath(shape)} transform={shift(id)} />
    {/each}
    {#if paths && !drag}
      {#each paths as t, i (i)}
        <path class="cut" d={svgPath(t.path.verts)} />
        <path class="lead" d={svgPath(t.leadIn, t.path.verts[0])} />
        {#if t.leadOut.length > 1}<path class="lead" d={svgPath(t.leadOut.slice(0, -1), t.leadOut.at(-1))} />{/if}
        <circle class="pierce" cx={t.pierce[0]} cy={t.pierce[1]} r={3 / scale} />
      {/each}
    {/if}
    <!-- Selection and clashes above the toolpaths, so they always show. -->
    {#each [...parts] as [id, shape] (id)}
      {#if id === selected || clashes.has(id)}
        <path class="mark" class:sel={id === selected} class:clash={clashes.has(id)} d={shapePath(shape)} transform={shift(id)} />
      {/if}
    {/each}
    {#each [...boxes] as [id, b] (id)}
      {@const h = hit(b)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <rect
        class="hit"
        x={h.x}
        y={h.y}
        width={h.w}
        height={h.h}
        transform={shift(id)}
        onpointerdown={(e) => down(e, id)}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={() => (drag = null)}
        onlostpointercapture={() => (drag = null)}
        onclick={(e) => e.stopPropagation()}
      />
    {/each}
    <!-- A measured shape has no corner to set: its zero comes from the shape (4a "Keine Ecke nötig"). -->
    {#if !outline}<path class="zero" d="M0 0h{font * 2}M0 0v{font * 2}" />{/if}
  </g>
  {#if paths && !drag}
    {#each order as o (o.n)}
      <text class="num" x={o.x} y={o.y} text-anchor={o.anchor} font-size={font} stroke-width={3 / scale}>{o.n}</text>
    {/each}
  {/if}
  {#if !outline}
    <text class="zero-label" x={font / 2} y={sheet.h + font * 1.3} font-size={font}>{m().cut.board.zero}</text>
  {:else}
    <text class="legend" x={area.minX - pad + font / 2} y={sheet.h - area.maxY - pad + font * 1.4} font-size={font}>{m().cut.newSheet.legend(num(sheet.margin))}</text>
  {/if}
</svg>

<style>
  .sheetview {
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
    user-select: none;
  }
  .gridline {
    fill: none;
    stroke: var(--border);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .grid {
    fill: url(#sheet-grid);
    pointer-events: none;
  }
  .sheet {
    fill: var(--surface);
    stroke: var(--border-strong);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .margin {
    fill: none;
    stroke: var(--border);
    stroke-dasharray: 6 6;
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .part {
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .part.dim {
    fill: var(--surface-2);
    stroke: none;
  }
  .cut {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .lead {
    fill: none;
    stroke: var(--arc);
    stroke-width: 2.5px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .pierce {
    fill: var(--arc);
    pointer-events: none;
  }
  .mark {
    fill: none;
    stroke-width: 3px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .mark.sel {
    stroke: var(--accent);
    filter: drop-shadow(0 0 3px var(--accent));
  }
  .mark.clash {
    stroke: var(--danger);
  }
  .hit {
    fill: transparent;
    cursor: grab;
  }
  .num {
    fill: var(--text-2);
    font-family: var(--font-mono);
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--canvas);
  }
  .zero {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .zero-label,
  .legend {
    fill: var(--text-muted);
  }
  /* The margin of a free shape: plainer than the faint rectangle line, it is part of the picture. */
  .margin.shape {
    stroke: var(--text-2);
  }
</style>
