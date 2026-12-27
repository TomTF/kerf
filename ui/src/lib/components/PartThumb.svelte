<script lang="ts">
  /** A part's outline as a small picture, as wide and high as its place; empty when it makes no shape. */
  import { shapeView } from '../cam/layout';
  import { plate } from '../cam/plate.svelte';
  import type { Template } from '../cam/types';
  import { cam } from '../cam/wasm';

  let { template, label }: { template: Template; label?: string } = $props();
  const v = $derived(plate.ready && !plate.check(template) ? shapeView(cam.shape(template), 0.06) : null);
</script>

{#if v}<svg viewBox={v.box} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}><path d={v.d} transform="scale(1 -1)" /></svg>{/if}

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  path {
    fill: var(--surface-2);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
</style>
