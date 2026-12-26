<script lang="ts">
  /**
   * The part of a side panel that scrolls on its own, between a fixed head and buttons pinned
   * at the bottom. While more follows below, its lower edge fades out with a small ▾, so nothing
   * is cut off without a sign, not even where the edge falls between two rows.
   */
  import type { Snippet } from 'svelte';

  let { children }: { children: Snippet } = $props();

  let el: HTMLDivElement | undefined = $state();
  let more = $state(false);
  const measure = () => {
    if (el) more = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  };

  $effect(() => {
    const area = el;
    if (!area) return;
    const ro = new ResizeObserver(measure);
    ro.observe(area);
    // Content grows and shrinks with the selection, or once its fonts are in: measure again then
    // too (the area's own box does not change for that).
    const watch = (changes: MutationRecord[] = []) => {
      for (const ch of changes) ch.removedNodes.forEach((n) => n instanceof Element && ro.unobserve(n));
      for (const c of area.children) ro.observe(c);
      measure();
    };
    const mo = new MutationObserver(watch);
    mo.observe(area, { childList: true, subtree: true, characterData: true });
    watch();
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  });
</script>

<div class="area" class:more bind:this={el} onscroll={measure}>
  {@render children()}
  <span class="sign" aria-hidden="true">▾</span>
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
    mask-image: linear-gradient(to bottom, #000 calc(100% - 32px), transparent), linear-gradient(#000, #000);
    mask-size: 100% 100%, 40px 20px;
    mask-position: 0 0, center bottom;
    mask-repeat: no-repeat;
  }
  .sign {
    position: sticky;
    bottom: 0;
    flex: none;
    align-self: center;
    width: 40px;
    height: 20px;
    /* Takes no room of its own. */
    margin-top: calc(-20px - var(--space-3));
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--text);
    font-size: 14px;
    line-height: 20px;
    text-align: center;
    pointer-events: none;
    visibility: hidden;
  }
  .more .sign {
    visibility: visible;
  }
</style>
