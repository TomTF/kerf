<script lang="ts">
  /**
   * A count with − and +: a tap on the number opens the keypad. `inline`: the label sits in the
   * frame at the left ("Anzahl − 4 +" in the bottom bar of "Zeichnen"); otherwise only the
   * three buttons (the label stands beside it in a form row).
   */
  import Icon from './Icon.svelte';
  import NumberField from './NumberField.svelte';
  import { m } from '../i18n/i18n.svelte';

  let {
    label,
    value,
    min = 1,
    max = 200,
    inline = false,
    onchange,
  }: { label: string; value: number; min?: number; max?: number; inline?: boolean; onchange: (v: number) => void } = $props();

  const set = (v: number) => onchange(Math.min(max, Math.max(min, v)));
</script>

<div class="stepper" class:inline role="group" aria-label={label}>
  {#if inline}<span class="label">{label}</span>{/if}
  <button type="button" class="step" aria-label={m().draw.less(label)} disabled={value <= min} onclick={() => set(value - 1)}><Icon name="minus" size={20} /></button>
  <span class="value"><NumberField compact {label} {value} unit="" {min} {max} int onchange={set} /></span>
  <button type="button" class="step" aria-label={m().draw.more(label)} disabled={value >= max} onclick={() => set(value + 1)}><Icon name="plus" size={20} /></button>
</div>

<style>
  .stepper {
    display: grid;
    grid-template-columns: var(--touch) minmax(56px, 1fr) var(--touch);
    align-items: center;
    gap: var(--space-2);
  }
  .stepper.inline {
    grid-template-columns: auto var(--touch) 56px var(--touch);
    gap: var(--space-1);
    min-height: var(--touch-l);
    padding: 0 var(--space-1) 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
  }
  .label {
    margin-right: var(--space-2);
    color: var(--text-muted);
  }
  .step {
    display: grid;
    place-items: center;
    min-height: var(--touch);
    min-width: var(--touch);
    background: var(--button-quiet);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-s);
    color: var(--text);
    cursor: pointer;
  }
  .inline .step {
    background: transparent;
    border-color: transparent;
  }
  .step:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .value {
    font-size: 17px;
    font-weight: 700;
  }
  .inline .value :global(.field) {
    background: var(--canvas);
    padding: 0 var(--space-2);
  }
</style>
