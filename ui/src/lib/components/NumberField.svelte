<script lang="ts" module>
  function focus(node: HTMLElement) {
    node.focus();
  }
</script>

<script lang="ts">
  /**
   * A number the operator taps to change: opens a keypad (touch first, the hardware keyboard
   * works too). The value only changes on "Übernehmen" and only within min…max.
   */
  import Button from './Button.svelte';

  let {
    label,
    value,
    unit = 'mm',
    min = 0,
    max = 10000,
    int = false,
    disabled = false,
    onchange,
  }: {
    label: string;
    value: number;
    unit?: string;
    min?: number;
    max?: number;
    int?: boolean;
    disabled?: boolean;
    onchange: (v: number) => void;
  } = $props();

  const show = (v: number) => String(Math.round(v * 1000) / 1000).replace('.', ',');

  let shown = $state(false);
  let entry = $state('');
  /** The first key replaces the old value, later keys append. */
  let fresh = $state(true);

  const parsed = $derived(entry === '' || entry === ',' ? NaN : Number(entry.replace(',', '.')));
  const problem = $derived(
    Number.isNaN(parsed)
      ? 'Wert eingeben'
      : parsed < min
        ? `Mindestens ${show(min)} ${unit}`.trim()
        : parsed > max
          ? `Höchstens ${show(max)} ${unit}`.trim()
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

  function key(k: string) {
    if (k === 'del') {
      entry = fresh ? '' : entry.slice(0, -1);
    } else if (k === ',') {
      if (int) return;
      if (fresh) entry = '0,';
      else if (!entry.includes(',')) entry = (entry || '0') + ',';
    } else {
      const next = fresh ? k : entry === '0' ? k : entry + k;
      const decimals = next.split(',')[1];
      if (next.replace(',', '').length > 7 || (decimals && decimals.length > 2)) return;
      entry = next;
    }
    fresh = false;
  }

  function take() {
    if (problem) return;
    onchange(int ? Math.round(parsed) : parsed);
    shown = false;
  }

  function onkeydown(e: KeyboardEvent) {
    if (/^[0-9]$/.test(e.key)) key(e.key);
    else if (e.key === ',' || e.key === '.') key(',');
    else if (e.key === 'Backspace') key('del');
    else if (e.key === 'Enter') take();
    else if (e.key === 'Escape') shown = false;
    else return;
    e.preventDefault();
  }

  const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'del'];
</script>

<button type="button" class="field" {disabled} onclick={start}>
  <span class="label">{label}</span>
  <span class="value">{show(value)}{#if unit}<small class:deg={unit === '°'}>{unit}</small>{/if}</span>
</button>

{#if shown}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="backdrop" onclick={() => (shown = false)}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
    <div class="pad" role="dialog" aria-modal="true" aria-label={label} tabindex="-1" {onkeydown} onclick={(e) => e.stopPropagation()} use:focus>
      <div class="head">{label}</div>
      <output class="entry" class:fresh>{entry || ' '}{#if unit}<small class:deg={unit === '°'}>{unit}</small>{/if}</output>
      <p class="hint" class:bad={!!problem && !fresh}>{problem && !fresh ? problem : `${show(min)} bis ${show(max)} ${unit}`.trim()}</p>
      <div class="keys">
        {#each KEYS as k (k)}
          <button type="button" class="key" disabled={k === ',' && int} aria-label={k === 'del' ? 'Löschen' : k === ',' ? 'Komma' : k} onclick={() => key(k)}>
            {k === 'del' ? '⌫' : k}
          </button>
        {/each}
      </div>
      <div class="actions">
        <Button onclick={() => (shown = false)}>Abbrechen</Button>
        <Button variant="primary" disabled={!!problem} onclick={take}>Übernehmen</Button>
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
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .field:hover:not(:disabled) {
    border-color: var(--border-strong);
  }
  .field:disabled {
    opacity: 0.55;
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
    inset: 0;
    background: rgb(0 0 0 / 0.55);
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
    background: var(--surface-3);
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
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
