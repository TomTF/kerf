<script lang="ts">
  /**
   * An opened drawing (Zeichnen › Datei): its parts, and in amber the lines that are not cut, each
   * place to look at with a ring and the number it has in the list (among many: a dot). A spot chosen (`drawing.at`) is
   * seen close up, with what the repair adds dashed in blue. Drawn in screen pixels, so rings and
   * numbers keep their size whatever the drawing measures.
   */
  import { untrack } from 'svelte';
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';
  import Button from './Button.svelte';
  import { boxOf, contourBox, contourPath, linePath, shapePath } from '../cam/layout';
  import { drawing, lookAt, nextSpot, spotAt, wholeDrawing, type Drawing } from '../cam/file.svelte';
  import { clustered, numbered, sections } from '../cam/spots';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { motion } from '../motion';

  let { result, on, label, size, missing }: { result: Drawing; on: boolean[]; label: string; /** Said below the whole drawing. */ size: string; missing: string | null } = $props();

  const t = $derived(m().draw.file.spots);
  let w = $state(0);
  let h = $state(0);

  const items = $derived(
    result.parts.map((p, i) => {
      const b = contourBox(p.shape.outer);
      return { i, d: shapePath(p.shape), x: p.x, y: p.y, box: { minX: p.x, minY: p.y, maxX: p.x + b.maxX, maxY: p.y + b.maxY } };
    }),
  );
  const box = $derived.by(() => {
    const b = boxOf(result.lines, result.stranded);
    for (const { box: p } of items) {
      b.minX = Math.min(b.minX, p.minX);
      b.minY = Math.min(b.minY, p.minY);
      b.maxX = Math.max(b.maxX, p.maxX);
      b.maxY = Math.max(b.maxY, p.maxY);
    }
    return b;
  });

  /** Room around the whole drawing (px): numbers and the size below it stand there. */
  const PAD = 56;
  const whole = $derived({
    x: (box.minX + box.maxX) / 2,
    y: (box.minY + box.maxY) / 2,
    k: Math.max(0.001, Math.min((w - 2 * PAD) / Math.max(box.maxX - box.minX, 0.1), (h - 2 * PAD) / Math.max(box.maxY - box.minY, 0.1))),
  });
  const spot = $derived(spotAt());
  /** What is seen: its middle in the drawing and px per mm. */
  const goal = $derived.by(() => {
    if (!spot) return whole;
    // A gap fills about a ninth of the picture: its lines still show where they come from.
    const across = spot.fix === 'none' ? spot.size * 1.5 : Math.max(3, spot.size * 9);
    return { x: spot.x, y: spot.y, k: Math.max(whole.k, Math.min(w, h) / across) };
  });
  const glide = new Tween({ x: 0, y: 0, zoom: 0 }, { easing: cubicOut });
  let seen: Drawing['spots'][number]['id'] | null = null;
  $effect(() => {
    const { x, y, k } = goal;
    const at = drawing.at;
    untrack(() => {
      // Only the way to a spot and back glides; a new file or size is there at once.
      const moves = at !== seen;
      seen = at;
      void glide.set({ x, y, zoom: Math.log(k) }, { duration: moves ? motion(280) : 0 });
    });
  });
  const v = $derived({ x: glide.current.x, y: glide.current.y, k: Math.exp(glide.current.zoom) });
  const sx = (x: number) => w / 2 + (x - v.x) * v.k;
  const sy = (y: number) => h / 2 - (y - v.y) * v.k;
  const place = $derived(`matrix(${v.k} 0 0 ${-v.k} ${w / 2 - v.x * v.k} ${h / 2 + v.y * v.k})`);

  const list = $derived(sections(result.spots));
  const open = $derived([...list.auto, ...list.single, ...list.out]);
  const marks = $derived.by(() => {
    if (spot) return [];
    const at = open.map((s) => ({ id: s.id, x: sx(s.x), y: sy(s.y) }));
    return list.many ? clustered(at) : numbered(at, w, h);
  });

  const next = $derived(nextSpot());
  /** The way on in blue: nothing left to decide here, but at another spot. */
  const way = $derived.by((): 'next' | 'whole' | null => {
    const undecided = [...list.auto, ...list.single].map((s) => s.id);
    if (!spot || !undecided.length || undecided.includes(spot.id)) return null;
    return drawing.tour.slice(drawing.tour.indexOf(spot.id) + 1).some((id) => undecided.includes(id)) ? 'next' : 'whole';
  });

  /** The small picture of the whole drawing (px), with the part of it that is seen. */
  const MINI = { w: 150, h: 104, pad: 10 };
  const mini = $derived.by(() => {
    const k = Math.min((MINI.w - 2 * MINI.pad) / Math.max(box.maxX - box.minX, 0.1), (MINI.h - 2 * MINI.pad) / Math.max(box.maxY - box.minY, 0.1));
    const side = { w: Math.max(12, (w / v.k) * k), h: Math.max(12, (h / v.k) * k) };
    const at = { x: MINI.w / 2 + (v.x - whole.x) * k, y: MINI.h / 2 - (v.y - whole.y) * k };
    return { place: `matrix(${k} 0 0 ${-k} ${MINI.w / 2 - whole.x * k} ${MINI.h / 2 + whole.y * k})`, x: at.x - side.w / 2, y: at.y - side.h / 2, ...side };
  });
</script>

{#snippet shapes()}
  {#each items as it (it.i)}
    <path class="part" class:off={!on[it.i]} d={it.d} transform="translate({it.x} {it.y})" />
  {/each}
  {#each result.stranded as c, i (i)}<path class="stranded" d={contourPath(c)} />{/each}
  {#each result.lines as c, i (i)}<path class="open" d={linePath(c)} />{/each}
{/snippet}

<div class="view" bind:clientWidth={w} bind:clientHeight={h}>
  {#if w > 0 && h > 0}
    <svg width={w} height={h} role="img" aria-label={label}>
      <g transform={place}>
        {@render shapes()}
        {#if spot && spot.state !== 'left'}
          {#if spot.state === 'open'}
            {#each spot.cut as c, i (i)}<path class="cut" d={linePath(c)} />{/each}
          {/if}
          {#each spot.add as c, i (i)}<path class="add" class:done={spot.state === 'done'} d={linePath(c)} />{/each}
        {/if}
      </g>
      {#if spot}
        {#if spot.state === 'open'}
          {#each spot.add as c, i (i)}
            {@const [a, z] = [c.verts[0]!, c.verts[c.verts.length - 1]!]}
            <circle class="end" cx={sx(a.x)} cy={sy(a.y)} r="6" />
            <circle class="end" cx={sx(z.x)} cy={sy(z.y)} r="6" />
          {/each}
          {#if spot.kind === 'over'}<circle class="corner" cx={sx(spot.x)} cy={sy(spot.y)} r="6" />{/if}
        {/if}
        {#if spot.fix !== 'none'}<text x={sx(spot.x) + 28} y={sy(spot.y) + (spot.kind === 'over' ? 34 : 0)}>{num(spot.size, 1)} mm</text>{/if}
      {:else}
        {#if items.length > 1}
          {#each items as it (it.i)}
            <circle class="badge" cx={sx(it.box.minX) - 8} cy={sy(it.box.maxY) - 8} r="14" />
            <text class="nr" x={sx(it.box.minX) - 8} y={sy(it.box.maxY) - 8}>{it.i + 1}</text>
          {/each}
        {/if}
        {#if list.many}
          {#each open as s (s.id)}<circle class="dot" cx={sx(s.x)} cy={sy(s.y)} r="5" />{/each}
        {/if}
        {#each marks.filter((k) => k.tag) as k (k.ids[0])}
          <!-- A line of no shape is seen whole: its number points at it, no ring. -->
          {@const s = result.spots[k.ids[0]!]}
          {@const r = s?.fix === 'none' ? 0 : 17}
          {#if r}<circle class="ring" class:left={s?.state === 'left'} cx={k.x} cy={k.y} {r} />{/if}
          {#if k.tag}
            {@const d = Math.hypot(k.tag.x - k.x, k.tag.y - k.y)}
            <path class="lead" class:left={s?.state === 'left'} d="M{k.x + ((k.tag.x - k.x) * r) / d} {k.y + ((k.tag.y - k.y) * r) / d}L{k.x + ((k.tag.x - k.x) * 27) / d} {k.y + ((k.tag.y - k.y) * 27) / d}" />
          {/if}
        {/each}
      {/if}
    </svg>

    {#each marks as k (k.ids[0])}
      {@const at = k.tag ?? k}
      <button
        type="button"
        class="mark"
        style:left="{at.x}px"
        style:top="{at.y}px"
        aria-label={k.ids.length > 1 ? t.marks(k.ids.length) : t.mark(k.ids[0]! + 1)}
        onclick={() => lookAt(k.ids[0]!, k.ids.length > 1 ? k.ids : open.map((s) => s.id))}
      >
        {#if k.tag}<span class:left={result.spots[k.ids[0]!]?.state === 'left'}>{k.ids[0]! + 1}</span>{/if}
      </button>
    {/each}

    {#if spot}
      <div class="bar">
        <Button variant={way === 'whole' ? 'primary' : 'secondary'} onclick={wholeDrawing}>‹ {t.whole}</Button>
        {#if drawing.tour.length > 1}
          <span>{t.of(drawing.tour.indexOf(spot.id) + 1, drawing.tour.length)}</span>
          <Button variant={way === 'next' ? 'primary' : 'secondary'} disabled={next === null} onclick={() => next !== null && lookAt(next, drawing.tour)}>{t.next} ›</Button>
        {/if}
      </div>
      <svg class="mini" width={MINI.w} height={MINI.h} aria-hidden="true">
        <g transform={mini.place}>{@render shapes()}</g>
        <rect x={mini.x} y={mini.y} width={mini.w} height={mini.h} rx="3" />
      </svg>
    {:else}
      <p class="draw-size">{size}{#if missing}{size.endsWith('mm') ? ' · ' : ', '}<strong>{missing}</strong>{/if}</p>
    {/if}
  {/if}
</div>

<style>
  .view {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  .draw-size {
    position: absolute;
    inset: auto 0 var(--space-5);
  }
  .draw-size strong {
    font-weight: 600;
    color: var(--warn);
  }
  svg {
    position: absolute;
    inset: 0;
    display: block;
  }
  path {
    fill: none;
    stroke: var(--text);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .part {
    fill: var(--sheet);
    fill-rule: evenodd;
  }
  .part.off {
    fill: none;
    stroke: var(--text-muted);
    stroke-dasharray: 4 4;
  }
  .stranded {
    stroke: var(--text-muted);
  }
  .open {
    stroke: var(--warn);
    stroke-width: 3px;
  }
  .add {
    stroke: var(--accent);
    stroke-width: 4px;
    stroke-dasharray: 8 6;
  }
  .add.done {
    stroke-dasharray: none;
  }
  /* The piece to go: the amber line below shows only between the dashes. */
  .cut {
    stroke: var(--canvas);
    stroke-width: 4px;
    stroke-dasharray: 5 5;
  }
  .end {
    fill: var(--canvas);
    stroke: var(--warn);
    stroke-width: 3;
  }
  .corner {
    fill: var(--accent);
  }
  .ring {
    fill: none;
    stroke: var(--warn);
    stroke-width: 3;
  }
  .dot {
    fill: var(--warn);
    stroke: var(--sheet);
    stroke-width: 1.5;
  }
  .lead {
    stroke: var(--warn);
  }
  /* Left on purpose: decided, so it no longer calls. */
  .ring.left,
  .lead.left {
    stroke: var(--text-muted);
  }
  .badge {
    fill: var(--accent-bg-strong);
  }
  text {
    fill: var(--text);
    font-size: 16px;
    font-weight: 600;
    dominant-baseline: central;
    paint-order: stroke;
    stroke: var(--paper);
    stroke-width: 5px;
  }
  .nr {
    font-size: 14px;
    text-anchor: middle;
    stroke: none;
  }
  /* 48 px to tap around a number of 28. */
  .mark {
    position: absolute;
    width: var(--touch);
    height: var(--touch);
    padding: 0;
    display: grid;
    place-items: center;
    background: none;
    border: 0;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    cursor: pointer;
  }
  .mark span {
    min-width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    background: var(--bg);
    border: 2px solid var(--warn);
    border-radius: 14px;
    color: var(--warn);
    font-size: 14px;
    font-weight: 700;
  }
  .mark span.left {
    border-color: var(--text-muted);
    color: var(--text-muted);
  }
  .bar {
    position: absolute;
    inset: var(--space-3) var(--space-3) auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .bar span {
    padding: var(--space-1) var(--space-3);
    background: var(--canvas);
    border-radius: var(--radius-m);
    font-weight: 600;
  }
  /* On a part of the same tone they need their own surface (dark theme). */
  .bar :global(.btn.secondary) {
    background: var(--canvas);
  }
  .mini {
    inset: auto auto var(--space-3) var(--space-3);
    background: var(--canvas);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-s);
    overflow: hidden;
  }
  .mini path {
    stroke-width: 1px;
  }
  .mini .open {
    stroke-width: 2px;
  }
  .mini rect {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }
</style>
