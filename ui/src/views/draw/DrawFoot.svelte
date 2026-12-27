<script lang="ts">
  /**
   * The foot of the right column of "Zeichnen" (template and sketch), as Text and DXF have it:
   * name, count and "In Bibliothek", then the one main button "Aufs Blech" ("Weiter zum
   * Schneiden" for a hole pattern) at the bottom right (rules 1 and 6) in its three states.
   * The drawing beside it reaches down to the bottom.
   */
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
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
    warns = false,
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
    /** `next.why` warns: the button works all the same. */
    warns?: boolean;
    /** No count ("Nur Löcher": one pattern for the part on the table). */
    nocount?: boolean;
  } = $props();

  const t = $derived(m().draw);
</script>

<div class="foot">
  <!-- "In Bibliothek" as the library symbol beside the name it is kept under: one row less. -->
  <div class="namerow">
    <label class="name">
      <span>{t.name}</span>
      <input bind:value={name} {placeholder} maxlength="40" />
    </label>
    <Button variant="quiet" label={t.saveToLibrary} disabled={!canKeep} onclick={onkeep}><Icon name="library" size={22} /></Button>
  </div>
  {#if !nocount}<CountStepper inline label={t.count} value={count} onchange={oncount} />{/if}
  {#if asking}
    <SaveChoice question={asking} {many} onreplace={() => onanswer('replace')} onnew={() => onanswer('new')} oncancel={() => onanswer(null)} />
  {/if}
  <div class="next">
    <Button variant="primary" size="l" stacked state={next.state} why={next.why} {warns} onclick={onnext}>{label ?? t.toSheet}</Button>
  </div>
</div>

<style>
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    /* No frame (Design-Konzept 12): a line above it separates it from the fields. */
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  /* The count across the column: its name left, − n + at the right like the size fields. */
  .foot :global(.stepper.inline) {
    grid-template-columns: 1fr var(--touch) 56px var(--touch);
  }
  .namerow {
    display: flex;
    gap: var(--space-2);
  }
  .namerow > :global(.btn) {
    flex: none;
    width: var(--touch-l);
    min-height: var(--touch-l);
    padding: 0;
  }
  .name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch-l);
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--field-border);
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
  .next {
    display: flex;
  }
  .next :global(.btn) {
    flex: 1;
  }
</style>
