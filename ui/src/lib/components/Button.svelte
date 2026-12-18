<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * `sim`: actions that go to the simulator, in its own violet, never the main blue.
   * `quiet`: an expert or check action beside the main ones (per-axis "Null", "Antasten testen").
   */
  type Variant = 'primary' | 'secondary' | 'ok' | 'warn' | 'danger' | 'sim' | 'quiet';
  let {
    variant = 'secondary',
    size = 'm',
    disabled = false,
    label,
    type = 'button',
    autofocus = false,
    onclick,
    children,
  }: {
    variant?: Variant;
    size?: 'm' | 'l';
    disabled?: boolean;
    /** Accessible name when the content is only an icon. */
    label?: string;
    /** 'submit' inside a form, so the button sends the form. */
    type?: 'button' | 'submit';
    /** Focus when shown (first safe choice in a confirmation). */
    autofocus?: boolean;
    onclick?: () => void;
    children: Snippet;
  } = $props();
</script>

<!-- svelte-ignore a11y_autofocus -->
<button {type} {autofocus} class="btn {variant} {size}" {disabled} aria-label={label} {onclick}>
  {@render children()}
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
    transition: filter 0.1s;
  }
  .btn:active:not(:disabled) {
    filter: brightness(1.15);
  }
  /* Disabled looks neutral in every variant, so "not available" never reads as a dimmed colour. */
  .btn:disabled {
    background: var(--surface-2);
    border-color: var(--border-strong);
    color: var(--text-muted);
    opacity: 0.55;
    cursor: not-allowed;
  }
  .btn:disabled :global(.moves-dot) {
    border-color: var(--text-muted);
  }
  .l {
    min-height: var(--touch-l);
    min-width: 120px;
    font-size: 17px;
    font-weight: 700;
    border-radius: 14px;
  }
  .secondary {
    font-weight: 600; /* one step lighter than coloured actions */
    background: var(--surface-2);
    border-color: var(--border-strong);
    color: var(--text);
  }
  .primary {
    background: var(--accent);
    color: var(--on-accent);
  }
  .ok {
    background: var(--ok);
    color: var(--on-ok);
  }
  .warn {
    background: var(--warn);
    color: var(--on-warn);
  }
  .danger {
    background: var(--danger);
    color: var(--on-danger);
  }
  .quiet {
    font-weight: 600;
    background: transparent;
    border-color: var(--border);
    color: var(--text-2);
  }
  .quiet:disabled {
    background: transparent;
    border-color: var(--border);
  }
  .sim {
    background: var(--sim-bg);
    border-color: color-mix(in srgb, var(--sim) 55%, transparent);
    color: var(--sim);
  }
</style>
