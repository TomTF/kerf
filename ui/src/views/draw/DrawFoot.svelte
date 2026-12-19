<script lang="ts">
  /**
   * The bottom bar of "Zeichnen" (Z1, Z2, Z4): name, count, "In Bibliothek" at the left, the one
   * main button "Aufs Blech" ("Weiter zum Schneiden" for a hole pattern) fixed at the bottom right
   * (rules 1 and 6) in its three states.
   */
  import Button from '../../lib/components/Button.svelte';
  import CountStepper from '../../lib/components/CountStepper.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import type { Question } from '../../lib/cam/keep';
  import type { NextButton } from '../../lib/next-state';
  import { m } from '../../lib/i18n/i18n.svelte';

  let {
    name = $bindable(),
    placeholder,
    count,
    oncount,
    canKeep,
    onkeep,
    asking,
    many = false,
    onanswer,
    next,
    onnext,
    label,
    nocount = false,
  }: {
    name: string;
    placeholder: string;
    count: number;
    oncount: (v: number) => void;
    canKeep: boolean;
    onkeep: () => void;
    /** The question before saving over a library entry, while it is open. */
    asking: Question | null;
    many?: boolean;
    onanswer: (how: 'replace' | 'new' | null) => void;
    next: NextButton;
    onnext: () => void;
    /** The main button's words; "Aufs Blech" when not given. */
    label?: string;
    /** No count ("Nur Löcher": one pattern for the part on the table). */
    nocount?: boolean;
  } = $props();

  const t = $derived(m().draw);
</script>

<div class="foot">
  <label class="name">
    <span>{t.name}</span>
    <input bind:value={name} {placeholder} maxlength="40" />
  </label>
  {#if !nocount}<CountStepper inline label={t.count} value={count} onchange={oncount} />{/if}
  <span class="keep"><Button variant="quiet" disabled={!canKeep} onclick={onkeep}>{t.saveToLibrary}</Button></span>
  {#if asking}
    <SaveChoice question={asking} {many} onreplace={() => onanswer('replace')} onnew={() => onanswer('new')} oncancel={() => onanswer(null)} />
  {/if}
  <span class="gap"></span>
  <div class="next">
    <Button variant="primary" size="l" stacked state={next.state} why={next.why} onclick={onnext}>{label ?? t.toSheet}</Button>
  </div>
</div>

<style>
  .foot {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }
  .name {
    flex: 0 1 260px;
    min-width: 140px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch-l);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text-muted);
  }
  .name:focus-within {
    border-color: var(--accent);
  }
  input {
    flex: 1;
    min-width: 0;
    min-height: calc(var(--touch) - 2px);
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    outline: none;
  }
  .gap {
    flex: 1;
  }
  .keep {
    flex: none;
    display: flex;
  }
  .keep :global(.btn) {
    white-space: nowrap;
  }
  .next {
    flex: none;
    width: 250px;
    display: flex;
  }
  .next :global(.btn) {
    flex: 1;
  }
  @media (max-width: 1100px) {
    .foot {
      gap: var(--space-2);
    }
    .next {
      width: 220px;
    }
  }
</style>
