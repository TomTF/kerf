<script lang="ts">
  /** What a file cuts, as lines; nothing when that was too much to keep. */
  import type { PastFile } from '../../lib/history/entry';

  let { file, label }: { file: PastFile; label?: string } = $props();
  const pad = $derived(Math.max(file.w, file.h) * 0.06);
</script>

{#if file.d}
  <svg viewBox="{-pad} {-file.h - pad} {file.w + 2 * pad} {file.h + 2 * pad}" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}><path d={file.d} transform="scale(1 -1)" /></svg>
{/if}

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  path {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
</style>
