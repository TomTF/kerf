<script lang="ts">
  /** A sheet with its parts as a small picture; what is cut (`off`) faint, locked areas too. */
  import { shapePath } from '../../lib/cam/layout';
  import { plate } from '../../lib/cam/plate.svelte';
  import type { Template } from '../../lib/cam/types';
  import { cam } from '../../lib/cam/wasm';

  interface Lies {
    template: Template;
    x: number;
    y: number;
    rot: number;
    off: boolean;
  }
  let { w, h, outline = null, parts, areas = [], label }: { w: number; h: number; outline?: readonly (readonly [number, number])[] | null; parts: Lies[]; areas?: { minX: number; minY: number; maxX: number; maxY: number }[]; label: string } = $props();

  const pad = $derived(Math.max(w, h) * 0.006);
  const drawn = $derived(
    plate.ready ? parts.flatMap((p) => (plate.check(p.template) ? [] : [{ d: shapePath(cam.placed({ shape: cam.shape(p.template), x: p.x, y: p.y, rot: p.rot, name: '' })), off: p.off }])) : [],
  );
  const edge = $derived(outline?.length ? `M${outline.map(([x, y]) => `${x} ${y}`).join('L')}Z` : `M0 0H${w}V${h}H0Z`);
</script>

<svg viewBox="{-pad} {-h - pad} {w + 2 * pad} {h + 2 * pad}" role="img" aria-label={label}>
  <g transform="scale(1 -1)">
    <path class="edge" d={edge} />
    {#each areas as a, i (i)}<rect class="off" x={a.minX} y={a.minY} width={a.maxX - a.minX} height={a.maxY - a.minY} />{/each}
    {#each drawn as p, i (i)}<path class:off={p.off} class:part={!p.off} d={p.d} />{/each}
  </g>
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  path,
  rect {
    vector-effect: non-scaling-stroke;
    stroke-width: 1.5;
    fill-rule: evenodd;
  }
  .edge {
    fill: none;
    stroke: var(--border-strong);
  }
  .part {
    fill: var(--surface-2);
    stroke: var(--text-2);
  }
  .off {
    fill: none;
    stroke: var(--done);
    opacity: 0.55;
  }
</style>
