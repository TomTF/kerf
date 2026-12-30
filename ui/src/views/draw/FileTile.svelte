<script lang="ts">
  /** One file, model or document: its picture, its name over two lines at most, a note. */
  import type { Snippet } from 'svelte';

  let { name, note = '', disabled = false, onclick, picture }: { name: string; note?: string; disabled?: boolean; onclick: () => void; picture: Snippet } = $props();
  /** Long names from a CAD program break at the underscores. */
  const parts = $derived(name.split(/(?<=[_-])/));
</script>

<li>
  <button type="button" {disabled} title={name} {onclick}>
    <span class="pic">{@render picture()}</span>
    <span class="name">{#each parts as p, i (i)}{p}<wbr />{/each}</span>
    {#if note}<span class="note">{note}</span>{/if}
  </button>
</li>

<style>
  li {
    min-width: 0;
  }
  button {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 10px var(--space-3) 11px;
    background: var(--surface);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  button:hover:enabled {
    background: var(--hover);
    border-color: var(--border-strong);
  }
  button:disabled {
    cursor: default;
    color: var(--text-muted);
  }
  .pic {
    flex: none;
    height: 104px;
    margin-bottom: var(--space-2);
  }
  @media (max-height: 740px) {
    .pic {
      height: 84px;
    }
  }
  .name {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }
  .note {
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text-muted);
  }
</style>
