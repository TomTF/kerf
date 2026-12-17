<script lang="ts">
  /**
   * The bottom of a drawing card (sticky unless `sticky` is false): name, count, "Auf die Tafel".
   * What happened after a tap shows in the notice line above the status bar.
   */
  import type { Snippet } from 'svelte';

  let { sticky = true, children }: { sticky?: boolean; children: Snippet } = $props();
</script>

<div class="add" class:sticky>
  {@render children()}
</div>

<style>
  .add {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .sticky {
    position: sticky;
    bottom: calc(-1 * var(--space-4));
    margin: 0 calc(-1 * var(--space-4)) calc(-1 * var(--space-4));
    padding: var(--space-3) var(--space-4) var(--space-4);
    background: var(--surface);
    border-top: 1px solid var(--border);
    border-radius: 0 0 var(--radius-l) var(--radius-l);
  }
</style>
