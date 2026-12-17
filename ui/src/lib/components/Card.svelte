<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * `name`: the title is a name (a part's), shown as typed instead of as a small heading.
   * `anchor`: id to scroll to; `spot` rings the card for a moment (a link pointed here).
   */
  let {
    title,
    name = false,
    anchor,
    spot = false,
    aside,
    children,
  }: { title?: string; name?: boolean; anchor?: string; spot?: boolean; aside?: Snippet; children: Snippet } = $props();
  const id = $props.id();
</script>

<section class="card" class:spot id={anchor} aria-labelledby={title ? id : undefined}>
  {#if title || aside}
    <header>
      {#if title}<h2 {id} class:name>{title}</h2>{/if}
      {#if aside}{@render aside()}{/if}
    </header>
  {/if}
  {@render children()}
</section>

<style>
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
    transition: box-shadow 0.3s;
  }
  .card.spot {
    box-shadow: 0 0 0 2px var(--accent);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  h2.name {
    font-size: 17px;
    letter-spacing: 0;
    text-transform: none;
    color: var(--text);
  }
</style>
