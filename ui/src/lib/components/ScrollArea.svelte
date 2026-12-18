<script lang="ts">
  /**
   * The part of a side panel that scrolls on its own, between a fixed head and buttons pinned
   * at the bottom. While more follows below, its lower edge fades out, so nothing is cut off
   * without a sign.
   */
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  let el: HTMLDivElement | undefined = $state();
  let more = $state(false);
  const measure = () => {
    if (el) more = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  };

  $effect(() => {
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Content grows and shrinks with the selection: measure again then too.
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    measure();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  });
</script>

<div class="area" class:more bind:this={el} onscroll={measure}>
  {@render children()}
</div>

<style>
  .area {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    /* Room for the scrollbar beside the fields, dark and of normal width to grab on touch. */
    margin-right: calc(-1 * var(--space-2));
    padding-right: var(--space-2);
    scrollbar-width: auto;
    scrollbar-color: var(--border-strong) transparent;
  }
  .area.more {
    mask-image: linear-gradient(to bottom, #000 calc(100% - 32px), transparent);
  }
</style>
