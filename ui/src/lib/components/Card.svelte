<script lang="ts">
  import type { Snippet } from 'svelte';

  let { title, aside, children }: { title?: string; aside?: Snippet; children: Snippet } = $props();
  const id = $props.id();
</script>

<section class="card" aria-labelledby={title ? id : undefined}>
  {#if title || aside}
    <header>
      {#if title}<h2 {id}>{title}</h2>{/if}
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
</style>
