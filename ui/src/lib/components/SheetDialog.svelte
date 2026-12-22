<script lang="ts">
  /**
   * Size, margin and gap of the sheet, opened from the size button above the sheet in Schneiden.
   * `onnew`: "Neues Blech …" from here, for the narrow screen where its own button gives way.
   */
  import Button from './Button.svelte';
  import NumberField from './NumberField.svelte';
  import { plate } from '../cam/plate.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { num } from '../i18n/format';
  import { tableSize } from '../machine-limits';

  let { onclose, onnew, newBlock = null }: { onclose: () => void; onnew?: () => void; newBlock?: string | null } = $props();

  const t = $derived(m().cut.sheet);
</script>

<!-- The keypad of a field handles its own Escape first. -->
<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.defaultPrevented && onclose()} />

<button type="button" class="backdrop k-fade" aria-label={t.close} onclick={onclose}></button>
<div class="dialog k-pop" role="dialog" aria-label={t.title}>
  <h2>{t.title}</h2>
  <div class="two">
    <NumberField label={t.width} value={plate.sheet.w} min={50} max={tableSize().w} onchange={(v) => plate.setSheet({ w: v })} />
    <NumberField label={t.height} value={plate.sheet.h} min={50} max={tableSize().h} onchange={(v) => plate.setSheet({ h: v })} />
    <NumberField label={t.margin} value={plate.sheet.margin} min={0} max={100} onchange={(v) => plate.setSheet({ margin: v })} />
    <NumberField label={t.gap} value={plate.sheet.gap} min={2} max={100} onchange={(v) => plate.setSheet({ gap: v })} />
  </div>
  {#if plate.sheet.margin < plate.clearance || plate.sheet.gap < plate.clearance}
    <p>{t.clearance(num(plate.clearance))}</p>
  {/if}
  <p>{t.zeroNote}</p>
  <div class="buttons">
    {#if onnew}<Button variant="quiet" state={newBlock ? 'locked' : 'ready'} why={newBlock} onclick={onnew}>{m().cut.newSheet.open}</Button>{/if}
    <Button onclick={onclose}>{t.done}</Button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0 0 var(--statusbar-h) 0;
    z-index: 9;
    border: none;
    background: transparent;
    cursor: default;
  }
  /* Below the bar above the sheet (`--bar-h` from CutView), however many rows it has. */
  .dialog {
    position: absolute;
    top: calc(var(--space-3) + var(--bar-h, 48px) + var(--space-2));
    left: var(--space-3);
    z-index: 10;
    width: min(440px, calc(100% - 2 * var(--space-3)));
    padding: var(--space-4);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    box-shadow: 0 12px 32px rgb(0 0 0 / 45%);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  p {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-muted);
  }
  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
