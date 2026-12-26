<script lang="ts">
  /** The digits of a keypad with decimal key and backspace, below them the sign where values may be negative. */
  import type { Key } from '../keypad';
  import { decimalSign } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';

  let { int = false, signed = false, onkey }: { int?: boolean; signed?: boolean; onkey: (k: Key) => void } = $props();

  const KEYS: Key[] = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'del'];
</script>

<div class="keys">
  {#each KEYS as k (k)}
    <button type="button" class="key" disabled={k === ',' && int} aria-label={k === 'del' ? m().keypad.del : k === ',' ? m().keypad.decimal : k} onclick={() => onkey(k)}>
      {k === 'del' ? '⌫' : k === ',' ? decimalSign() : k}
    </button>
  {/each}
  {#if signed}
    <button type="button" class="key sign" aria-label={m().keypad.sign} onclick={() => onkey('±')}>+/−</button>
  {/if}
</div>

<style>
  .keys {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-2);
  }
  .key {
    min-height: var(--touch-l);
    font-size: 22px;
    font-family: var(--font-mono);
    background: var(--button);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    cursor: pointer;
  }
  .key:active:not(:disabled) {
    background: var(--accent-bg-strong);
  }
  .key:disabled {
    opacity: 0.35;
  }
  /* Below the digits across the pad, so the usual keys stay where they always are. */
  .key.sign {
    grid-column: 1 / -1;
  }
</style>
