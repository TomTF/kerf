<script lang="ts">
  import type { Snippet } from 'svelte';
  import { spot, type SpotId } from '../spot.svelte';

  /** Wraps a control that `ring(id)` can point to: it scrolls into view and is ringed. */
  let { id, children }: { id: SpotId; children: Snippet } = $props();

  let node: HTMLElement | undefined = $state();
  const on = $derived(spot.id === id);
  $effect(() => {
    // Also when the view with the control opens only now (from the preview).
    if (on) node?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
</script>

<span bind:this={node} class="spot" class:on>{@render children()}</span>

<style>
  .spot {
    display: grid;
    border-radius: var(--radius-m);
    transition: box-shadow 0.3s;
  }
  .spot.on {
    box-shadow: 0 0 0 3px var(--accent);
  }
</style>
