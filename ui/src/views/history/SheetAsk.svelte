<script lang="ts">
  /** The question about the sheet over the view that asked it (Bibliothek, Zeichnen). */
  import SheetQuestion from './SheetQuestion.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';

  const t = $derived(m().history.table);
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.defaultPrevented && onTable.back()} />

<button type="button" class="backdrop k-fade" aria-label={t.back} onclick={() => onTable.back()}></button>
<div class="dialog k-pop" role="dialog" aria-label={t.title}><SheetQuestion /></div>

<style>
  .backdrop {
    position: fixed;
    inset: 0 0 var(--statusbar-h) 0;
    z-index: 9;
    border: none;
    background: var(--veil);
    cursor: default;
  }
  .dialog {
    position: fixed;
    top: calc((100vh - var(--statusbar-h)) / 2);
    left: 50%;
    z-index: 10;
    transform: translate(-50%, -50%);
    width: min(460px, calc(100vw - 2 * var(--space-4)));
    max-height: calc(100vh - var(--statusbar-h) - 2 * var(--space-4));
    overflow-y: auto;
    padding: var(--space-5);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
  }
</style>
