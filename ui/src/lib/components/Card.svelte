<script lang="ts">
  import type { Snippet } from 'svelte';

  /** `name`: the title is a name (a part's), shown as typed instead of as a small heading. */
  let { title, name = false, aside, children }: { title?: string; name?: boolean; aside?: Snippet; children: Snippet } = $props();
  const id = $props.id();
</script>

<section class="card" aria-labelledby={title ? id : undefined}>
  {#if title || aside}
    <header>
      {#if title}<h2 {id} class:name>{title}</h2>{/if}
      {#if aside}{@render aside()}{/if}
    </header>
  {/if}
  {@render children()}
</section>

<style>
  /* No frame and no surface (Design-Konzept 12, direction D1): a group is made by space and type
     size. Only what can be tapped, and the step to do now, get a surface. */
  .card {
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
    color: var(--text-muted);
  }
  h2.name {
    font-size: 17px;
    letter-spacing: 0;
    text-transform: none;
    color: var(--text);
  }
</style>
