<script lang="ts">
  import type { Outcome } from '../job/run';

  /**
   * How the last job run ended, beside Start: done, stopped after the last contour, or a start the
   * controller refused. A run with contours left is the phase "Unterbrochen" (InterruptedCard).
   */
  let { outcome }: { outcome: Outcome } = $props();
</script>

<div class="result {outcome.kind}" role="status">
  <strong>{outcome.title}</strong>
  {#if outcome.reason}<span class="reason">{outcome.reason}</span>{/if}
</div>

<style>
  .result {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: 10px 12px;
    border: 1px solid var(--warn);
    border-radius: var(--radius-s);
    font-size: 14px;
  }
  .result strong {
    font-size: 17px;
    color: var(--warn);
  }
  .result.done {
    border-color: var(--border-strong);
  }
  .result.done strong {
    color: var(--ok);
  }
  .reason {
    color: var(--text-2);
    line-height: 1.4;
  }
</style>
