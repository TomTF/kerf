<script lang="ts">
  import Button from '../Button.svelte';
  import NumberField from '../NumberField.svelte';
  import SourcePicker from '../SourcePicker.svelte';
  import SwitchRow from '../SwitchRow.svelte';
  import { num } from '../../i18n/format';
  import { dataName, m } from '../../i18n/i18n.svelte';
  import { notice } from '../../notice.svelte';
  import { LIMITS, NOZZLE_AMPS, cleanKey, consumableKeys } from '../../profile/profile';
  import { profiles } from '../../profile/profile.svelte';
  import { SOURCES, sourceOf } from '../../profile/sources';
  import { renameConsumable, rowsOf, setNozzleAmps, sourceBlock, useSource } from '../../profile/switch';
  import { edit } from './edit';

  /** The plasma source: one with a preset is chosen and done; another one is described by its nozzles. */
  let { locked }: { locked: boolean } = $props();

  const t = $derived(m().settings.profile);
  const plasma = $derived(profiles.active.plasma);
  const arcOk = $derived(profiles.active.equipment.arcOk);
  const preset = $derived(sourceOf(plasma.source));
  const nozzles = $derived(plasma.consumable === 'nozzle');
  const blocked = $derived(SOURCES.some((s) => sourceBlock(s.id) !== null));

  /** A name for a further cartridge or nozzle that is not taken. */
  function add() {
    const taken = consumableKeys(plasma.consumables);
    const base = nozzles ? t.nozzle : t.cartridge;
    let i = taken.length + 1;
    while (taken.includes(`${base} ${i}`)) i++;
    edit((d) => d.plasma.consumables.push({ key: cleanKey(`${base} ${i}`), amps: NOZZLE_AMPS }));
  }
  function rename(from: string, input: HTMLInputElement) {
    const to = cleanKey(input.value);
    // As the texts show it: "Standard" keeps its data key.
    if (to === dataName(from)) return;
    if (!to || consumableKeys(plasma.consumables).includes(to)) {
      notice.show(to ? t.error.nameTaken(to) : t.error.nameMissing, null, 'warn');
      input.value = dataName(from);
      return;
    }
    renameConsumable(from, to);
  }
</script>

<section>
  <SourcePicker value={plasma.source} disabled={locked} blocked={(id) => sourceBlock(id) !== null} onpick={(id) => useSource(id)} />
  {#if blocked}<p class="hint">{t.sourceBlock}</p>{/if}
</section>

{#if preset}
  <!-- Nothing to enter: what the preset brings along. -->
  <dl>
    <div><dt>{t.cutValues}</dt><dd>{t.fromChart(preset.maker, preset.chart)}</dd></div>
    <div>
      <dt>{nozzles ? t.nozzles : t.cartridges}</dt>
      <dd class="parts">{#each plasma.consumables as c (c.key)}<span>{dataName(c.key)}{#if c.part}&nbsp;<small class="mono">{c.part}</small>{/if}</span>{/each}</dd>
    </div>
    {#if plasma.marking}<div><dt>{t.markingShort}</dt><dd>{t.markWith(num(plasma.marking.amps), dataName(plasma.marking.consumable))}</dd></div>{/if}
  </dl>
{:else}
  <section>
    <label class="field"><span>{t.sourceName}</span><input value={plasma.name} placeholder={m().cut.material.source} maxlength="40" disabled={locked} spellcheck="false" autocomplete="off" onchange={(e) => { const v = e.currentTarget.value; edit((d) => (d.plasma.name = v)); }} /></label>
    <div class="seg" role="radiogroup" aria-label={t.nozzles}>
      {#each [['nozzle', t.nozzles], ['cartridge', t.cartridges]] as const as [k, label] (k)}
        <button type="button" role="radio" class:sel={plasma.consumable === k} aria-checked={plasma.consumable === k} disabled={locked} onclick={() => edit((d) => (d.plasma.consumable = k))}>{label}</button>
      {/each}
    </div>
    <ul>
      {#each plasma.consumables as c (c.key)}
        {@const used = rowsOf(c.key) > 0 || plasma.marking?.consumable === c.key}
        <li>
          <label class="field"><span>{t.partName}</span><input value={dataName(c.key)} maxlength="40" disabled={locked} onchange={(e) => rename(c.key, e.currentTarget)} /></label>
          <div class="field"><span>{t.amps}</span><NumberField compact int label={`${dataName(c.key)}: ${t.amps}`} unit="A" value={c.amps ?? NOZZLE_AMPS} min={LIMITS.nozzle.min} max={LIMITS.nozzle.max} disabled={locked} onchange={(v) => setNozzleAmps(c.key, v)} /></div>
          <label class="field"><span>{t.partNo}</span><input value={c.part ?? ''} maxlength="40" disabled={locked} onchange={(e) => { const v = e.currentTarget.value; edit((d) => (d.plasma.consumables.find((k) => k.key === c.key)!.part = v)); }} /></label>
          {#if plasma.consumables.length > 1}
            <Button variant="quiet" disabled={locked || used} onclick={() => edit((d) => (d.plasma.consumables = d.plasma.consumables.filter((k) => k.key !== c.key)))}>{t.removePart}</Button>
            {#if used}<small class="used">{t.used}</small>{/if}
          {/if}
        </li>
      {/each}
    </ul>
    <div><Button variant="quiet" disabled={locked || plasma.consumables.length >= 12} onclick={add}>{nozzles ? t.addNozzle : t.addCartridge}</Button></div>
    <p class="hint">{t.partsHint}</p>
  </section>
{/if}

<section>
  <SwitchRow label={t.arcOk} hint={arcOk ? t.arcOkHint : t.noArcOkHint} on={arcOk} disabled={locked} onchange={(v) => edit((d) => (d.equipment.arcOk = v))} />
  {#if !preset}
    <SwitchRow label={t.marking} hint={t.markingHint} on={plasma.marking !== null} disabled={locked} onchange={(v) => edit((d) => (d.plasma.marking = v ? { consumable: d.plasma.consumables[0]!.key, amps: 20, height: 3, dwell: 0.3 } : null))} />
    {#if plasma.marking}
      {@const mark = plasma.marking}
      {#if plasma.consumables.length > 1}
        <div class="seg wrap" role="radiogroup" aria-label={t.markingWith}>
          {#each plasma.consumables as c (c.key)}
            <button type="button" role="radio" class:sel={mark.consumable === c.key} aria-checked={mark.consumable === c.key} disabled={locked} onclick={() => edit((d) => (d.plasma.marking!.consumable = c.key))}>{dataName(c.key)}</button>
          {/each}
        </div>
      {/if}
      <div class="two">
        <NumberField label={t.markingAmps} unit="A" value={mark.amps} min={LIMITS.amps.min} max={LIMITS.amps.max} disabled={locked} onchange={(v) => edit((d) => (d.plasma.marking!.amps = v))} />
        <NumberField label={t.markingHeight} value={mark.height} min={LIMITS.height.min} max={LIMITS.height.max} disabled={locked} onchange={(v) => edit((d) => (d.plasma.marking!.height = v))} />
        <NumberField label={t.markingDwell} unit="s" value={mark.dwell} min={LIMITS.dwell.min} max={LIMITS.dwell.max} disabled={locked} onchange={(v) => edit((d) => (d.plasma.marking!.dwell = v))} />
      </div>
    {/if}
  {/if}
</section>

<style>
  dl {
    margin: 0;
    display: flex;
    flex-direction: column;
  }
  dl > div {
    display: grid;
    grid-template-columns: 140px minmax(0, 1fr);
    gap: var(--space-3);
    padding: var(--space-3) 0;
    border-bottom: 1px solid var(--border);
  }
  dl > div:first-child {
    border-top: 1px solid var(--border);
  }
  dt {
    font-size: 14px;
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    font-size: 15px;
  }
  .parts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-5);
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  li {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) 110px minmax(0, 1fr) auto;
    gap: var(--space-2);
    align-items: end;
  }
  .used {
    grid-column: 1 / -1;
  }
  .wrap {
    flex-wrap: wrap;
  }
  @media (max-width: 600px) {
    li {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    dl > div {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-1);
    }
  }
</style>
