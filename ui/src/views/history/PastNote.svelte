<script lang="ts">
  /** In Zeichnen: this part came from the history, for which sheet, and the way back (V5). */
  import Button from '../../lib/components/Button.svelte';
  import { past } from '../../lib/cam/draw.svelte';
  import { materialName } from '../../lib/finish-state.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { nav } from '../../lib/nav.svelte';

  const t = $derived(m().history);
</script>

<div class="past">
  <span>{past.want ? t.from(materialName(past.want)) : t.fromPlain}</span>
  <Button variant="text" onclick={() => (nav.past = true)}>‹ {t.back}</Button>
</div>

<style>
  .past {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    font-size: 14px;
    line-height: 1.3;
    color: var(--text-2);
  }
  .past span {
    min-width: 0;
  }
  .past > :global(.btn) {
    flex: none;
  }
</style>
