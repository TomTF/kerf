<script lang="ts" module>
  /**
   * The keypad takes the keyboard at once (digits, comma, Enter, Escape). Not right away: the
   * backdrop around it is moved to the end of <body> (portal) after this runs, and moving a node
   * drops its focus. So it is taken a frame later, once the keypad sits where it stays.
   */
  function focus(node: HTMLElement) {
    const id = requestAnimationFrame(() => node.focus({ preventScroll: true }));
    return { destroy: () => cancelAnimationFrame(id) };
  }
</script>

<script lang="ts">
  /**
   * A number the operator taps to change: opens a keypad (touch first, the hardware keyboard
   * works too). The value only changes on "Übernehmen" and only within min…max. Numbers in the
   * UI language: `2,5` or `2.5`.
   */
  import Button from './Button.svelte';
  import { entryValue, keyOf, press, type Key } from '../keypad';
  import { decimalSign, num } from '../i18n/format';
  import { portal } from '../portal';
  import { m } from '../i18n/i18n.svelte';

  let {
    label,
    value,
    unit = 'mm',
    min = 0,
    max = 10000,
    int = false,
    disabled = false,
    compact = false,
    sign = '',
    ask = null,
    none = false,
    onchange,
  }: {
    label: string;
    value: number;
    unit?: string;
    min?: number;
    max?: number;
    int?: boolean;
    disabled?: boolean;
    /** Only the value in the field (the label names the keypad), e.g. between − and + buttons. */
    compact?: boolean;
    /** Before the value: ⌀. */
    sign?: string;
    /** A size not set yet: dashed, this text in place of the value ("antippen und eingeben"). */
    ask?: string | null;
    /** Nothing set, and nothing asked for: a dash in place of the value. */
    none?: boolean;
    onchange: (v: number) => void;
  } = $props();

  const show = (v: number) => num(v, 3);

  let shown = $state(false);
  let entry = $state('');
  /** The first key replaces the old value, later keys append. */
  let fresh = $state(true);

  /** Below zero allowed: the keypad gets a sign key, the keyboard takes "-". */
  const signed = $derived(min < 0);
  const parsed = $derived(entryValue(entry));
  const problem = $derived(
    Number.isNaN(parsed)
      ? m().keypad.enterValue
      : parsed < min
        ? m().keypad.atLeast(show(min), unit)
        : parsed > max
          ? m().keypad.atMost(show(max), unit)
          : null,
  );

  function start() {
    if (disabled) return;
    entry = show(value);
    fresh = true;
    shown = true;
  }

  /** Opens the keypad, as a tap on the field does (e.g. from a size tapped on the sketch). */
  export function open() {
    start();
  }

  function key(k: Key) {
    const next = press({ text: entry, fresh }, k, { int, signed, sep: decimalSign() });
    entry = next.text;
    fresh = next.fresh;
  }

  function take() {
    if (problem) return;
    onchange(int ? Math.round(parsed) : parsed);
    shown = false;
  }

  function onkeydown(e: KeyboardEvent) {
    const k = keyOf(e.key, decimalSign());
    if (k) key(k);
    else if (e.key === 'Enter') take();
    else if (e.key === 'Escape') shown = false;
    else return;
    e.preventDefault();
  }

  const KEYS: Key[] = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'del'];
</script>

<button type="button" class="field" class:compact class:ask={!!ask} {disabled} aria-label={compact ? `${label}: ${show(value)} ${unit}`.trim() : undefined} onclick={start}>
  {#if !compact}<span class="label">{label}</span>{/if}
  {#if ask}
    <span class="asking">{ask}</span>
  {:else if none}
    <span class="value none">–</span>
  {:else}
    <span class="value">{sign ? `${sign} ` : ''}{show(value)}{#if unit}<small class:deg={unit === '°'}>{unit}</small>{/if}</span>
  {/if}
</button>

{#if shown}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="backdrop k-fade" use:portal onclick={() => (shown = false)}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
    <div class="pad k-pop" role="dialog" aria-modal="true" aria-label={label} tabindex="-1" {onkeydown} onclick={(e) => e.stopPropagation()} use:focus>
      <div class="head">{label}</div>
      <output class="entry" class:fresh>{entry || ' '}{#if unit}<small class:deg={unit === '°'}>{unit}</small>{/if}</output>
      <p class="hint" class:bad={!!problem && !fresh}>{problem && !fresh ? problem : m().keypad.range(show(min), show(max), unit)}</p>
      <div class="keys">
        {#each KEYS as k (k)}
          <button type="button" class="key" disabled={k === ',' && int} aria-label={k === 'del' ? m().keypad.del : k === ',' ? m().keypad.decimal : k} onclick={() => key(k)}>
            {k === 'del' ? '⌫' : k === ',' ? decimalSign() : k}
          </button>
        {/each}
        {#if signed}
          <button type="button" class="key sign" aria-label={m().keypad.sign} onclick={() => key('±')}>+/−</button>
        {/if}
      </div>
      <div class="actions">
        <Button onclick={() => (shown = false)}>{m().common.cancel}</Button>
        <Button variant="primary" disabled={!!problem} onclick={take}>{m().common.apply}</Button>
      </div>
    </div>
  </div>
{/if}

<style>
  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--field-border);
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .field.compact {
    justify-content: center;
  }
  .field.ask {
    border: 1.5px dashed var(--accent);
    background: var(--accent-bg);
    color: var(--text);
  }
  .asking {
    color: var(--accent);
    font-weight: 600;
    white-space: nowrap;
  }
  .field:hover:not(:disabled) {
    border-color: var(--field-hover);
  }
  .field:disabled {
    opacity: var(--dim);
    cursor: default;
  }
  .label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .value {
    font-family: var(--font-mono);
    color: var(--text);
    white-space: nowrap;
  }
  .value.none {
    color: var(--text-muted);
  }
  small {
    margin-left: 0.3em;
    color: var(--text-2);
    font-size: max(0.8em, 13px);
  }
  small.deg {
    margin-left: 0.05em;
  }
  .backdrop {
    position: fixed;
    inset: 0 0 var(--statusbar-h) 0;
    background: var(--veil);
    display: grid;
    place-items: center;
    z-index: 20;
  }
  .pad {
    width: 320px;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-l);
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    outline: none;
  }
  .head {
    font-weight: 600;
  }
  .entry {
    font-family: var(--font-mono);
    font-size: 28px;
    text-align: right;
    padding: var(--space-2) var(--space-3);
    background: var(--bg);
    border-radius: var(--radius-s);
    min-height: 52px;
  }
  .entry.fresh {
    color: var(--accent-strong);
  }
  .hint {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    min-height: 1.3em;
  }
  .hint.bad {
    color: var(--warn);
  }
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
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
