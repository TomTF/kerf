<script lang="ts">
  /** One thing that is there or not: label and hint left, the switch right; the whole row is the target. */
  let { label, hint = '', on, disabled = false, plain = false, onchange }: { label: string; hint?: string; on: boolean; disabled?: boolean; /** Within a row that has its own lines. */ plain?: boolean; onchange: (on: boolean) => void } = $props();
</script>

<button type="button" class="switch" class:plain role="switch" aria-checked={on} {disabled} onclick={() => onchange(!on)}>
  <span class="text"><span class="label">{label}</span>{#if hint}<small>{hint}</small>{/if}</span>
  <span class="track" class:on aria-hidden="true"><span class="knob"></span></span>
</button>

<style>
  /* Never lower than its text, also where the column is full. */
  .switch {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    width: 100%;
    min-height: var(--touch);
    padding: var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .switch.plain {
    padding: var(--space-2) 0;
    background: none;
    border-color: transparent;
    border-width: 0;
  }
  .switch.plain .label {
    font-weight: 600;
  }
  .switch:hover:not(:disabled) {
    border-color: var(--border-strong);
  }
  .switch:disabled {
    cursor: default;
  }
  .switch:disabled .label,
  .switch:disabled .track {
    opacity: var(--dim);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  small {
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .track {
    flex: none;
    width: 48px;
    height: 28px;
    padding: 3px;
    border-radius: 14px;
    background: var(--track-off);
    transition: background-color 150ms var(--ease-out);
  }
  .track.on {
    background: var(--accent);
  }
  .knob {
    display: block;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--knob);
    transition: transform 150ms var(--ease-out);
  }
  .on .knob {
    transform: translateX(20px);
    background: var(--on-accent);
  }
</style>
