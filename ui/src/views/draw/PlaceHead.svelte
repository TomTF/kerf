<script lang="ts">
  /** The head over the files of a place: back, the path to tap, at the right what this place offers. */
  import type { Snippet } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { shortened } from '../../lib/places/path';

  interface Step {
    name: string;
    run: () => void;
  }
  /** `steps`: from the place down to what is open, the last one. */
  let { steps, onback, onstart, right }: { steps: Step[]; onback: () => void; onstart: () => void; right?: Snippet } = $props();
  const t = $derived(m().places);
  const all = $derived(shortened<Step>([{ name: t.title, run: onstart }, ...steps]));
  const last = $derived(all[all.length - 1]!);
  let title = $state<HTMLElement>();
  // The tile that was tapped is gone: the keyboard goes on from here, a reader says where it is.
  $effect(() => {
    void steps.length;
    void last.name;
    if (title && (document.activeElement === document.body || !document.activeElement)) title.focus({ preventScroll: true });
  });
</script>

<div class="head">
  <Button variant="text" onclick={onback}>‹ {t.back}</Button>
  <nav aria-label={t.path}>
    {#each all.slice(0, -1) as c, i (i)}
      <button type="button" aria-label={c.gap ? t.gap(c.name) : undefined} onclick={c.run}>{c.gap ? '…' : c.name}</button><span aria-hidden="true">›</span>
    {/each}
    <h2 bind:this={title} tabindex="-1" title={last.name}>{last.name}</h2>
  </nav>
  {@render right?.()}
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-height: var(--touch);
  }
  /* Text buttons end where the rows end. */
  .head > :global(.btn) {
    flex: none;
    padding: 0;
  }
  nav {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    font-size: 18px;
    font-weight: 600;
    white-space: nowrap;
  }
  nav > span {
    flex: none;
    color: var(--text-muted);
    font-weight: 400;
  }
  button {
    flex: 0 1 auto;
    min-width: 48px;
    min-height: var(--touch);
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: none;
    color: var(--text-2);
    font: inherit;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  button:hover {
    background: var(--hover);
  }
  h2 {
    flex: 0 2 auto;
    min-width: 60px;
    margin: 0;
    padding: 0 var(--space-2);
    font-size: 18px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  h2:focus {
    outline: none;
  }
</style>
