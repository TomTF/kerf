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
  /*
   * The ring is light and stands off the control by a gap, so it shows on any button: the blue
   * main button too (a blue ring there was blue on blue). It closes in twice, then stays until
   * the spot ends; "reduce motion" keeps it still.
   */
  .spot {
    display: grid;
    border-radius: var(--radius-m);
    outline: 3px solid transparent;
    outline-offset: 4px;
    transition: outline-color 0.3s;
  }
  .spot.on {
    outline-color: var(--text);
    animation: spot-in 0.6s var(--ease-out) 2;
  }
  @keyframes spot-in {
    from {
      outline-offset: 12px;
      outline-color: transparent;
    }
  }
</style>
