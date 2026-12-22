<script lang="ts">
  import type { Risk } from '../gcode-help';
  import { m } from '../i18n/i18n.svelte';

  let { risk }: { risk: Risk } = $props();
</script>

{#if risk !== 'none'}<span class="tag {risk}">{m().console.risk[risk]}</span>{/if}

<style>
  .tag {
    flex-shrink: 0;
    font-size: 13px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    white-space: nowrap;
  }
  .moves {
    color: var(--warn);
    background: color-mix(in srgb, var(--warn-fill) 14%, transparent);
  }
  .offset,
  .mode {
    color: var(--text-2);
    background: var(--surface-3);
  }
</style>
