<script lang="ts">
  import Button from './Button.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { dayText, probeHole } from '../probe-hole.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * The line "Laserkreuz am Brenner · Versatz eingetragen 02.12., nie geprüft · Prüfen ›" in the
   * job tab (Design-Konzept 11.9), shown once, while the offset was never checked with a test
   * hole. Locked with its reason where the test hole cannot start.
   */
  const t = $derived(m().machine.probeHole.row);
  const at = $derived(sheetForm.laserMeta.at);
  const block = $derived(probeHole.block);
</script>

{#if !probeHole.checked && !probeHole.flow}
  <div class="row">
    <span class="text">
      {t.label} · {t.entered(at !== null ? dayText(at) : null)}<span class="never">{t.never}</span>
      {#if block}<span class="why">{block}</span>{/if}
    </span>
    <Button variant="quiet" state={block ? 'locked' : 'ready'} onclick={() => probeHole.open()}>{t.open} ›</Button>
  </div>
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
    font-size: 13px;
    color: var(--text-muted);
  }
  .text {
    display: flex;
    flex-wrap: wrap;
    column-gap: 2px;
  }
  .never {
    color: var(--warn);
  }
  .why {
    flex-basis: 100%;
  }
  .row :global(button) {
    flex: none;
    white-space: nowrap;
  }
</style>
