<script lang="ts">
  /** Size, margin and gap of the sheet, opened from the size button above the sheet in Schneiden. */
  import Button from './Button.svelte';
  import NumberField from './NumberField.svelte';
  import { plate } from '../cam/plate.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const n = (v: number) => String(v).replace('.', ',');
</script>

<!-- The keypad of a field handles its own Escape first. -->
<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.defaultPrevented && onclose()} />

<button type="button" class="backdrop" aria-label="Tafelmaße schließen" onclick={onclose}></button>
<div class="dialog" role="dialog" aria-label="Tafel">
  <h2>Tafel</h2>
  <div class="two">
    <NumberField label="Breite (X)" value={plate.sheet.w} min={50} max={1000} onchange={(v) => plate.setSheet({ w: v })} />
    <NumberField label="Höhe (Y)" value={plate.sheet.h} min={50} max={1500} onchange={(v) => plate.setSheet({ h: v })} />
    <NumberField label="Rand" value={plate.sheet.margin} min={0} max={100} onchange={(v) => plate.setSheet({ margin: v })} />
    <NumberField label="Abstand" value={plate.sheet.gap} min={2} max={100} onchange={(v) => plate.setSheet({ gap: v })} />
  </div>
  {#if plate.sheet.margin < plate.clearance || plate.sheet.gap < plate.clearance}
    <p>Rand und Abstand gelten mit mindestens {n(plate.clearance)} mm: so weit reicht der Anschnitt mit Fuge über das Teil hinaus.</p>
  {/if}
  <p>Nullpunkt ist die Ecke links vorne. Beim Einrichten X und Y dort nullen.</p>
  <Button onclick={onclose}>Fertig</Button>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9;
    border: none;
    background: transparent;
    cursor: default;
  }
  .dialog {
    position: absolute;
    top: 68px;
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
    letter-spacing: 0.04em;
    text-transform: uppercase;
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
</style>
