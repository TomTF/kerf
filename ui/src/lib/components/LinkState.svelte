<script lang="ts">
  import type { ChipTone } from '../connection';

  /** Dot and text of the connection state, in the chip and in its menu. The simulator has its own violet. */
  let { text, tone }: { text: string; tone: ChipTone } = $props();
</script>

<span class="state {tone}"><span class="dot"></span><span class="text">{text}</span></span>

<style>
  .state {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }
  .text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-muted);
  }
  .ok .dot {
    background: var(--ok);
  }
  .sim {
    color: var(--sim);
  }
  .sim .dot {
    background: var(--sim);
  }
  .busy .dot {
    background: var(--accent);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      opacity: 0.25;
    }
  }
  .lost,
  .wait {
    color: var(--warn);
  }
  .wait .dot {
    background: var(--warn-fill);
    box-shadow: inset 0 0 0 1px var(--warn);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  .lost .dot {
    background: var(--warn-fill);
    box-shadow: inset 0 0 0 1px var(--warn);
  }
</style>
