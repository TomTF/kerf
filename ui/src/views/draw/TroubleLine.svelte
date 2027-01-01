<script lang="ts">
  /** What went wrong at a place, a hint below it, at the right what helps. The same for all places and Onshape. */
  import type { Snippet } from 'svelte';
  import LinkState from '../../lib/components/LinkState.svelte';

  let { text, hint = '', children }: { text: string; hint?: string; children?: Snippet } = $props();
</script>

<div class="trouble" role="status">
  <div class="words">
    <LinkState {text} tone="lost" />
    {#if hint}<p>{hint}</p>{/if}
  </div>
  {@render children?.()}
</div>

<style>
  .trouble {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-height: var(--touch);
    line-height: 1.4;
  }
  .words {
    flex: 1 1 280px;
    min-width: 0;
    font-weight: 600;
  }
  .words > :global(.state .text) {
    white-space: normal;
  }
  p {
    margin: 2px 0 0 var(--space-4);
    font-size: 14px;
    font-weight: 400;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  .trouble > :global(.btn) {
    flex: none;
  }
  .trouble > :global(.btn.text) {
    padding: 0;
  }
</style>
