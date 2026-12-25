<script lang="ts">
  /**
   * The sheet from above, in mm with Y up and the work zero at the lower left corner.
   * Parts can be tapped (select) and dragged (move); toolpaths are drawn on top when given.
   * Areas cut already (S1) are hatched with the parts cut there faintly inside; a tap selects one
   * (the bar below the sheet frees it). `label` names the sheet and its size above its upper edge.
   */
  import { contourBox, shapePath, svgPath, type Box } from '../cam/layout';
  import { placeLabels } from '../cam/labels';
  import { DRILL_DIAMETER, type Shape, type Sheet, type Toolpath } from '../cam/types';
  import { m } from '../i18n/i18n.svelte';
  import { num } from '../i18n/format';
  import { insetPolygon } from '../sheet-shape';
  import { clockTime } from '../job/preflight';
  import { usedLabels, type UsedArea } from '../cam/used-area';
  import { numbersFit, sheetBreaks } from '../sheet-view-box';

  let {
    sheet,
    parts,
    selected = null,
    clashes = new Set<number>(),
    paths = null,
    dots = [],
    focus = null,
    disabled = false,
    used = [],
    usedSel = null,
    label = null,
    onusedselect,
    onselect,
    onmove,
  }: {
    sheet: Sheet;
    parts: Map<number, Shape>;
    selected?: number | null;
    clashes?: Set<number>;
    paths?: Toolpath[] | null;
    /** Dots on bend lines (sheet mm). */
    dots?: [number, number][];
    /** Area to show (sheet mm); the whole sheet when null. */
    focus?: Box | null;
    disabled?: boolean;
    /** Areas cut already (sheet mm, the safety distance included). */
    used?: UsedArea[];
    /** The cut area selected (index in `used`); null when none. */
    usedSel?: number | null;
    /** The sheet's name and size, above its upper edge (`Restblech 1500 × 1000 mm`); null: none. */
    label?: string | null;
    /** A tap on a cut area: select it. */
    onusedselect?: (index: number) => void;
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
  const fitW = $derived(area.maxX - area.minX + 2 * pad);
  // Room above and below for a line of text (the sheet's size, the corner): about 13 px at the
  // scale without it, so the picture is never cut there.
  const line = $derived(13 / Math.min(size.w / fitW, size.h / (area.maxY - area.minY + 2 * pad)));
  const padTop = $derived(label && area.maxY >= sheet.h ? Math.max(pad, line * 1.8) : pad);
  const padBottom = $derived(area.minY <= 0 ? Math.max(pad, line * 1.8) : pad);
  const fitH = $derived(area.maxY - area.minY + padTop + padBottom);
  /**
   * A picture taller than the area shows more of the sheet behind it instead of an empty band
   * (Review-D1 12): the front edge stays at the bottom, the extra height goes on top.
   */
  const extra = $derived(Math.max(0, (fitW * size.h) / size.w - fitH));
  const vh = $derived(fitH + extra);
  /**
   * The same across: a picture wider than the area shows more of the sheet at the sides, not
   * strips where the sheet beyond the break line would show through (Nutzer 21.12.). The extra
   * width goes to the right, away from the corner, as far as the sheet goes, then to the left as
   * far as the sheet goes; what is left beyond both edges is split evenly, so the whole sheet sits
   * in the middle (its empty hint with it, not across its edge).
   */
  const extraW = $derived(Math.max(0, (fitH * size.w) / size.h - fitW));
  const vw = $derived(fitW + extraW);
  const toRight = $derived(Math.min(extraW, Math.max(0, sheet.w - area.maxX)));
  const toLeft = $derived(Math.min(extraW - toRight, Math.max(0, area.minX)));
  const beyond = $derived(extraW - toRight - toLeft);
  /** Screen pixels per mm (the view keeps its aspect). */
  const scale = $derived(Math.min(size.w / vw, size.h / vh));
  /** Text 13 px high on screen, whatever the zoom. */
  const font = $derived(13 / scale);
  // In screen coordinates (Y down) the sheet's top edge is at 0.
  const x0 = $derived(area.minX - pad - toLeft - beyond / 2);
  const y0 = $derived(sheet.h - area.maxY - padTop - extra);
  const viewBox = $derived(`${x0} ${y0} ${vw} ${vh}`);
  /**
   * Where the sheet runs past the picture it ends in a break line, as in a technical drawing
   * (Nutzer 21.12.): "goes on, cut off here", neither an edge nor something to scroll.
   */
  const breaks = $derived(sheetBreaks({ x: x0, y: y0, w: vw, h: vh }, { x: 0, y: 0, w: sheet.w, h: sheet.h }, 1 / scale));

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

  /**
   * Cut order numbers, moved aside where they would cover each other (screen axes, Y down). Only
   * where two of them are 18 px apart at least (11.4); else a tap on a part shows its own.
   */
  /** Start holes to drill (thick sheet), in cutting order: B1, B2 … */
  const drills = $derived((paths ?? []).filter((t) => t.start === 'drill').map((t) => t.pierce));
  const order = $derived.by(() => {
    if (!paths) return [];
    const fit = numbersFit(paths.map((t) => t.pierce as [number, number]), scale);
    const box = selected !== null ? boxes.get(selected) : undefined;
    const shown = fit ? paths.map((t, i) => [t, i] as const) : box ? paths.map((t, i) => [t, i] as const).filter(([t]) => t.pierce[0] >= box.minX && t.pierce[0] <= box.maxX && t.pierce[1] >= box.minY && t.pierce[1] <= box.maxY) : [];
    return placeLabels(shown.map(([t]) => [t.pierce[0], sheet.h - t.pierce[1]] as const), font).map((l) => ({ ...l, n: shown[l.n - 1]![1] + 1 }));
  });

  /**
   * "geschnitten 12:48 · gesperrt" once per cut at the edge of its areas, clear of the parts and
   * the order numbers (screen axes, Y down).
   */
  const cutLabels = $derived.by(() => {
    if (!used.length) return [];
    const taken: Box[] = [...boxes.values()];
    for (const o of order) {
      const w = String(o.n).length * font * 0.62;
      const x0 = o.anchor === 'end' ? o.x - w : o.x;
      taken.push({ minX: x0, maxX: x0 + w, minY: sheet.h - o.y - font * 0.2, maxY: sheet.h - o.y + font * 0.9 });
    }
    const t = m().cut.board;
    // Below the sheet, past the corner's label ("Ecke links vorne").
    const belowX = outline ? 0 : font * (t.zero.length * 0.56 + 1.5);
    // A test hole for the laser offset (11.9) is no cut job: "Probeloch 12:52".
    const holes = new Set(used.filter((a) => a.probe).map((a) => a.at));
    const long = (at: number) => (holes.has(at) ? t.probeLabel(clockTime(at)) : t.usedLabel(clockTime(at)));
    const short = (at: number) => (holes.has(at) ? t.probeLabel(clockTime(at)) : t.usedLabelShort(clockTime(at)));
    return usedLabels(used, font, taken, long, short, belowX).map((l) => ({
      ...l,
      y: sheet.h - l.y,
    }));
  });

  const selArea = $derived(usedSel !== null ? (used[usedSel] ?? null) : null);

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
    <!-- Hatching about 9 px apart on screen, whatever the zoom. -->
    <pattern id="used-hatch" width={9 / scale} height={9 / scale} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <path class="hatch" d="M0 0V{9 / scale}" />
    </pattern>
    <!-- A locked area ends at the edge of a free shape: its safety distance does not reach past it. -->
    {#if outline}<clipPath id="sheet-clip"><polygon points={outline} /></clipPath>{/if}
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
    {#each used as a, i (i)}
      {@const h = hit(a)}
      <rect class="used" x={a.minX} y={a.minY} width={a.maxX - a.minX} height={a.maxY - a.minY} clip-path={outline ? 'url(#sheet-clip)' : undefined} />
      {#if a.d}<path class="usedpart" d={a.d} />{/if}
      {#if onusedselect && !disabled}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <rect
          class="hit pickarea"
          x={h.x}
          y={h.y}
          width={h.w}
          height={h.h}
          aria-label={m().cut.board.pickArea}
          onclick={(e) => {
            e.stopPropagation();
            onusedselect(i);
          }}
        />
      {/if}
    {/each}
    {#if selArea}
      <rect class="usedsel" x={selArea.minX} y={selArea.minY} width={selArea.maxX - selArea.minX} height={selArea.maxY - selArea.minY} />
    {/if}
    {#each [...parts] as [id, shape] (id)}
      <path class="part" class:dim={!!paths} d={shapePath(shape)} transform={shift(id)} />
    {/each}
    {#if paths && !drag}
      {#each paths as t, i (i)}
        <path class="cut" d={svgPath(t.path.verts)} />
        <path class="lead" d={svgPath(t.leadIn, t.path.verts[0])} />
        {#if t.leadOut.length > 1}<path class="lead" d={svgPath(t.leadOut.slice(0, -1), t.leadOut.at(-1))} />{/if}
        <!-- A start hole to drill before the job (thick sheet): at its size, never smaller than
             a mark, with a cross so it is not taken for a pierce point. -->
        {#if t.start === 'drill'}
          {@const r = Math.max(DRILL_DIAMETER / 2, 7 / scale)}
          <circle class="drill" cx={t.pierce[0]} cy={t.pierce[1]} {r} />
          <path class="drill" d="M{t.pierce[0] - r} {t.pierce[1]}h{2 * r}M{t.pierce[0]} {t.pierce[1] - r}v{2 * r}" />
        {/if}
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
    <!-- Dots on bend lines, to be marked before the cut. -->
    {#each dots as [x, y], k (k)}
      {@const r = 4 / scale}
      <path class="dot" d="M{x - r} {sheet.h - y}h{2 * r}M{x} {sheet.h - y - r}v{2 * r}" />
    {/each}
    <!-- Start holes are named B1, B2 … as in the list in Schneiden and the start confirmation; always shown. -->
    {#each drills as [x, y], k (k)}
      <text class="drillname" x={x - Math.max(DRILL_DIAMETER / 2, 7 / scale) - font * 0.3} y={sheet.h - y + font * 1.1} text-anchor="end" font-size={font} stroke-width={3 / scale}>B{k + 1}</text>
    {/each}
  {/if}
  {#each cutLabels as l (l.at)}
    <text class="usedlabel" x={l.x} y={l.y} font-size={font} stroke-width={3 / scale}>{l.text}</text>
  {/each}
  {#if label && area.maxY >= sheet.h}
    <!-- The sheet and its size above its upper edge, at the right (S1). -->
    <text class="sizelabel" x={Math.min(sheet.w, area.maxX + pad)} y={-font * 0.5} text-anchor="end" font-size={font}>{label}</text>
  {/if}
  {#each breaks as b, i (i)}
    <polygon class="beyond" points={b.cover.map((p) => p.join(',')).join(' ')} />
    <polyline class="break" points={b.line.map((p) => p.join(',')).join(' ')} />
    <text
      class="beyondlabel"
      x={b.label.x}
      y={b.label.y}
      text-anchor={b.label.anchor}
      dominant-baseline={b.label.hang ? 'hanging' : undefined}
      transform={b.label.turned ? `rotate(-90 ${b.label.x} ${b.label.y})` : undefined}
      font-size={font}
      stroke-width={4 / scale}>{m().cut.board.beyond(b.side, num(Math.round(b.hidden / 10) * 10), b.label.turned)}</text
    >
  {/each}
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
  .beyond {
    fill: var(--bg);
    pointer-events: none;
  }
  /* On a halo in the sheet's colour: where the words lie on a part, they stay readable and the part's line yields. */
  .beyondlabel {
    fill: var(--text-muted);
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--paper);
  }
  .break {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.5px;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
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
    stroke: var(--text-muted);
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
  .drill {
    fill: var(--bg);
    stroke: var(--text);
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
  .dot {
    fill: none;
    stroke: var(--text);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .drillname {
    fill: var(--text);
    font-family: var(--font-mono);
    font-weight: 600;
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--paper);
  }
  .num {
    fill: var(--text-2);
    font-family: var(--font-mono);
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--paper);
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
  /* Cut already (S1): hatched, dashed edge, the parts cut there faintly inside. */
  .used {
    fill: url(#used-hatch);
    stroke: var(--text-muted);
    stroke-dasharray: 4 3;
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .hatch {
    stroke: var(--hatch);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .usedpart {
    fill: none;
    fill-rule: evenodd;
    stroke: var(--text-muted);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .hit.pickarea {
    cursor: pointer;
  }
  .usedsel {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.5px;
    vector-effect: non-scaling-stroke;
    filter: drop-shadow(0 0 3px var(--accent));
    pointer-events: none;
  }
  .sizelabel {
    fill: var(--text-muted);
    pointer-events: none;
  }
  .usedlabel {
    fill: var(--text-2);
    pointer-events: none;
    paint-order: stroke;
    stroke: var(--paper);
  }
  /* The margin of a free shape: plainer than the faint rectangle line, it is part of the picture. */
  .margin.shape {
    stroke: var(--text-2);
  }
</style>
