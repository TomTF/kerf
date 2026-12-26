<script lang="ts">
  /** The foot of a side column that shows a change before it is made. */
  import Button from '../../lib/components/Button.svelte';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { ready }: { ready: boolean } = $props();
</script>

{#if sketch.message === 'conflict'}<p class="draw-why" role="status">{m().draw.sketch.conflict}</p>{/if}
<div class="foot">
  <Button size="l" onclick={() => (sketch.trial = null)}>{m().common.cancel}</Button>
  <Button size="l" variant="primary" disabled={!ready} onclick={() => sketch.takeTrial()}>{m().common.apply}</Button>
</div>

<style>
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
</style>
