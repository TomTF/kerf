<script lang="ts">
  /** The bottom of a drawing card (sticky unless `sticky` is false): count, "Auf die Tafel", notes. */
  import type { Snippet } from 'svelte';

  let {
    added = null,
    kept = null,
    sticky = true,
    onopensheet,
    children,
  }: { added?: string | null; kept?: string | null; sticky?: boolean; onopensheet: () => void; children: Snippet } = $props();
</script>

<div class="add" class:sticky>
  {@render children()}
  {#if added}
    <p class="note" role="status">{added} <button type="button" class="link" onclick={onopensheet}>Zur Tafel</button></p>
  {/if}
  {#if kept}<p class="note" role="status">{kept}</p>{/if}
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
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
  }
  .link {
    min-height: var(--touch);
    background: none;
    border: none;
    padding: 0 var(--space-2);
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
