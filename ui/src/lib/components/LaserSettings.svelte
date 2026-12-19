<script lang="ts">
  import Button from './Button.svelte';
  import NumberField from './NumberField.svelte';
  import { plate } from '../cam/plate.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { nav } from '../nav.svelte';
  import { thicknessDiffers } from '../probe-hole';
  import { dayText, probeHole } from '../probe-hole.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /** "Versatz prüfen": the flow runs in Maschine, its steps in the left column, its picture in the job tab. */
  function openProbe() {
    probeHole.open();
    if (probeHole.flow) nav.jobTab = true;
  }
</script>

<!-- The laser crosshair for tracing a free sheet shape: a point is the torch position plus this offset. -->
<div class="two">
  <NumberField label={m().machine.form.laserX} value={sheetForm.laser.x} min={-300} max={300} onchange={(v) => sheetForm.setLaser(v, sheetForm.laser.y)} />
  <NumberField label={m().machine.form.laserY} value={sheetForm.laser.y} min={-300} max={300} onchange={(v) => sheetForm.setLaser(sheetForm.laser.x, v)} />
</div>
<p class="hint">{m().machine.form.laserHow}</p>
<div class="foot">
  <p class="hint state">
    {#if sheetForm.laserMeta.checkedAt !== null}
      {m().machine.probeHole.row.checked(dayText(sheetForm.laserMeta.checkedAt), num(sheetForm.laserMeta.thickness ?? 0))}
      {#if thicknessDiffers(sheetForm.laserMeta.thickness, plate.thickness)}<br /><span class="warn">{m().machine.probeHole.row.thickness(num(plate.thickness))}</span>{/if}
    {:else}
      {m().machine.probeHole.row.entered(sheetForm.laserMeta.at !== null ? dayText(sheetForm.laserMeta.at) : null)}{m().machine.probeHole.row.never}
    {/if}
  </p>
  <Button disabled={!!probeHole.block} onclick={openProbe}>{m().machine.probeHole.row.check}</Button>
</div>
{#if probeHole.block}<p class="hint lock">{probeHole.block}</p>{/if}

<style>
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .hint {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  .state {
    font-size: 13px;
    color: var(--text-muted);
  }
  .lock {
    font-size: 13px;
    color: var(--text-muted);
    text-align: right;
  }
  .warn {
    color: var(--warn);
  }
</style>
