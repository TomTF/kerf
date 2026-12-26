<script lang="ts">
  /**
   * The part of a side panel that scrolls on its own, between a fixed head and buttons pinned
   * at the bottom. While more follows below, its lower edge fades out over a "▾ mehr" that
   * scrolls on, so nothing is cut off without a sign, not even where the edge falls between two rows.
   */
  import type { Snippet } from 'svelte';
  import { m } from '../i18n/i18n.svelte';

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
  <!-- For the finger only: with the keyboard and a screen reader the area scrolls by itself. -->
  <button type="button" class="more-sign" tabindex="-1" aria-hidden="true" onclick={() => el?.scrollBy({ top: el.clientHeight * 0.7, behavior: 'smooth' })}>▾ {m().common.more}</button>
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
  .more-sign {
    position: sticky;
    bottom: 0;
    z-index: 1;
    flex: none;
    height: var(--touch);
    /* Takes no room of its own. */
    margin-top: calc(-1 * var(--touch) - var(--space-3));
    padding: 0;
    display: flex;
    align-items: end;
    justify-content: center;
    border: none;
    background: linear-gradient(to bottom, transparent, var(--bg) 50%);
    color: var(--text-2);
    font: inherit;
    font-size: 13px;
    line-height: 22px;
    cursor: pointer;
    visibility: hidden;
  }
  .more .more-sign {
    visibility: visible;
  }
</style>
