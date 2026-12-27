<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import type { NextState } from '../next-state';

  /**
   * `sim`: actions that go to the simulator, in its own violet, never the main blue.
   * `quiet`: an expert or check action beside the main ones (per-axis "Null", "Antasten testen").
   * `link`: a small text action that asks first ("Job beenden …"); still a full touch target.
   *
   * `state` gives a "next" button its three looks (next-state.ts, rule 1): `ready` is the variant
   * as given (green Start, blue otherwise); `open` is quiet but tappable, with `why` (what is
   * missing) at its right in blue; `locked` is dashed, with a lock and `why` (the reason), and
   * cannot be tapped (without `why` only the lock, the reason stands beside the button).
   * `stacked` puts `why` on a second line under the label, for a fixed-width button that must
   * never wrap its label ("Aufs Blech"), in every state; with no `why` it is a plain button (a lock alone stays beside the label).
   */
  type Variant = 'primary' | 'secondary' | 'ok' | 'warn' | 'danger' | 'danger-rim' | 'sim' | 'quiet' | 'text' | 'link';
  let {
    variant = 'secondary',
    size = 'm',
    disabled = false,
    label,
    type = 'button',
    autofocus = false,
    state = 'ready',
    why = null,
    warns = false,
    stacked = false,
    expanded,
    onclick,
    children,
  }: {
    variant?: Variant;
    /** `s`: 40 px to see, still 48 px to tap (rows in a list, Design-Konzept 12.7). */
    size?: 's' | 'm' | 'l';
    disabled?: boolean;
    /** Accessible name when the content is only an icon. */
    label?: string;
    /** 'submit' inside a form, so the button sends the form. */
    type?: 'button' | 'submit';
    /** Focus when shown (first safe choice in a confirmation). */
    autofocus?: boolean;
    state?: NextState;
    why?: string | null;
    /** `why` warns instead of leading on: the button works all the same ("2 Löcher fehlen"). */
    warns?: boolean;
    stacked?: boolean;
    /** What the button opens is open, for a screen reader. */
    expanded?: boolean;
    onclick?: () => void;
    children: Snippet;
  } = $props();
</script>

<!-- svelte-ignore a11y_autofocus -->
<button
  {type}
  {autofocus}
  class="btn {variant} {size}"
  class:open={state === 'open'}
  class:locked={state === 'locked'}
  class:stacked={stacked && !!why}
  disabled={disabled || state === 'locked'}
  aria-label={label}
  aria-expanded={expanded}
  title={label}
  {onclick}
>
  {@render children()}
  <!-- The label left, what is missing or why it is locked right (locked without `why`: the lock alone). -->
  {#if (why && (state !== 'ready' || stacked)) || state === 'locked'}
    <span class="why" class:warns>{#if state === 'locked'}<span class="lock"><Icon name="lock" size={16} /></span>{/if}{why ?? ''}</span>
  {/if}
</button>

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border-radius: var(--radius-m);
    border: 1px solid transparent;
    font-weight: 700;
    font-size: 15px;
    cursor: pointer;
    transition:
      filter 0.1s,
      background-color 150ms var(--ease-out),
      border-color 150ms var(--ease-out),
      color 150ms var(--ease-out);
  }
  .btn:active:not(:disabled) {
    filter: var(--press);
  }
  /* Disabled looks neutral in every variant, so "not available" never reads as a dimmed colour. */
  .btn:disabled {
    background: var(--button-quiet);
    border-color: transparent;
    color: var(--text-muted);
    opacity: var(--dim);
    cursor: not-allowed;
  }
  .btn:disabled :global(.moves-dot) {
    border-color: var(--text-muted);
  }
  /* Compact: 40 px to see, so a row keeps air above and below; the tap area stays 48 px. */
  .s {
    position: relative;
    min-height: 40px;
  }
  .s::after {
    content: '';
    position: absolute;
    inset: -4px 0;
  }
  .l {
    min-height: var(--touch-l);
    min-width: 120px;
    font-size: 17px;
    font-weight: 700;
    border-radius: 14px;
  }
  /* A surface without a rim (Design-Konzept 12): one step lighter than coloured actions. */
  .secondary {
    font-weight: 600;
    background: var(--button);
    color: var(--text);
  }
  .primary {
    background: var(--accent);
    color: var(--on-accent);
  }
  .ok {
    background: var(--ok-fill);
    color: var(--on-ok);
  }
  .warn {
    background: var(--warn-fill);
    color: var(--on-warn);
  }
  .danger {
    background: var(--danger);
    color: var(--on-danger);
  }
  /* Stopp at rest: same size, red rim and red text, filled only while something moves (11.1). */
  .danger-rim {
    background: transparent;
    border: 2px solid var(--danger);
    color: var(--danger);
  }
  /* The quiet button (Design-Konzept 12.2 rule 3): a light surface, no rim, for a button in a row
     or under fields ("Auf 137 V", "Nochmal", "Muster auflösen"). */
  .quiet {
    font-weight: 600;
    background: var(--button-quiet);
    color: var(--text);
  }
  .quiet:disabled {
    border-color: transparent;
  }
  /* The text button (rule 3): no rim, no surface, only at fixed places and always with a sign
     (› leads on, ▾ opens, + adds, … asks). Light and bold, never grey; a surface shows while it is
     pressed. Still a full touch target. */
  .text {
    font-weight: 600;
    background: transparent;
    color: var(--text);
  }
  .text:active:not(:disabled) {
    background: var(--button-quiet);
  }
  .text:disabled {
    background: transparent;
    border-color: transparent;
  }
  .sim {
    background: var(--sim-bg);
    border-color: color-mix(in srgb, var(--sim) 55%, transparent);
    color: var(--sim);
  }
  .link {
    padding: 0 var(--space-2);
    font-size: 14px;
    font-weight: 600;
    background: transparent;
    color: var(--accent);
  }
  .link:disabled {
    background: transparent;
    border-color: transparent;
  }
  /* "Next" buttons (rule 1). Open: quiet but tappable, what is missing in blue at the right. */
  .btn.open {
    justify-content: flex-start;
    padding: 0 var(--space-5);
    background: var(--button-quiet);
    border-color: transparent;
    color: var(--text);
    font-weight: 600;
  }
  /* Locked (Design-Konzept 12.2 rule 3): a lock before the reason, grey, no surface and no dashed
     rim; readable (not dimmed), the reason must be read. */
  .btn.locked:disabled {
    justify-content: flex-start;
    white-space: nowrap;
    padding: 0 var(--space-5);
    background: transparent;
    border: 1px solid transparent;
    color: var(--text-muted);
    font-weight: 600;
    opacity: 1;
  }
  .why {
    flex: none;
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: 13px;
    font-weight: 600;
  }
  .open .why {
    font-size: 15px;
    color: var(--accent);
  }
  .open .why.warns {
    color: var(--warn);
  }
  /* The reason reads clearer than the dimmed label: it says what to do. */
  .locked .why {
    font-size: 14px;
    color: var(--text);
  }
  /* Under the label of a narrow button: one step smaller, so a short reason fits whole. */
  .stacked.locked .why {
    font-size: 13px;
  }
  .lock {
    display: inline-flex;
    color: var(--warn);
  }
  /* Label on top, reason below, both on one line each; a long reason ends in "…". */
  .btn.stacked {
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 0;
    white-space: nowrap;
    line-height: 1.2;
    overflow: hidden;
  }
  .btn.stacked:not(.open):not(.locked) {
    align-items: center;
  }
  /* Ready all the same: something to know, in the middle under the label. */
  .btn.stacked:not(.open):not(.locked) .why {
    margin: 0;
  }
  /* The large one is the main button of its column: it keeps its shape and its label its place in
     all three states. Locked without a surface it was two loose lines where a button belongs. */
  .btn.l.stacked {
    align-items: center;
  }
  /* Two lines stand in the middle of the height; `.locked` alone would push them to the top. */
  .btn.stacked.locked:disabled {
    justify-content: center;
  }
  .btn.l.stacked.locked:disabled {
    background: var(--button-quiet);
  }
  .stacked .why {
    margin-left: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
