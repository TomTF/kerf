<script lang="ts">
  import Button from './Button.svelte';
  import NumberField from './NumberField.svelte';
  import { cartridgeKeys, cartridgeOf } from '../cam/cut-overrides';
  import { plate } from '../cam/plate.svelte';
  import type { CutParams } from '../cam/types';
  import { dataName, m } from '../i18n/i18n.svelte';
  import { hasThc, maxXyRate } from '../machine-limits';
  import { notice } from '../notice.svelte';
  import { MATERIALS, OWN_TORCH, ROW_LIMITS } from '../profile/profile';
  import { profiles } from '../profile/profile.svelte';

  /**
   * A row of the operator's own in the cut table (machine profile): a new one starts from the values
   * chosen now, `was` is the own row to change. Never "checked": only a test cut does that.
   */
  let { was = null, onclose }: { was?: CutParams | null; onclose: () => void } = $props();

  const t = $derived(m().cut.row);
  const tm = $derived(m().cut.material);
  const rows = $derived(m().cut.cutData.rows);
  const kinds = $derived(cartridgeKeys());

  /** Where a table without any row starts: common values, to be overwritten from the manual. */
  const START: CutParams = {
    torch: OWN_TORCH,
    cartridge: cartridgeKeys()[0]!,
    material: 'Baustahl',
    thickness: 3,
    current: 40,
    feed: 2000,
    pierceHeight: 3.8,
    pierceDelay: 0.5,
    cutHeight: 1.5,
    kerf: 1.5,
    volts: 120,
    checked: false,
  };
  function start(): CutParams {
    const from = was ?? plate.cut ?? START;
    return { ...START, ...from, torch: OWN_TORCH, cartridge: cartridgeOf(from), feed: Math.min(from.feed, maxXyRate()), checked: false };
  }
  let row = $state(start());
  const set = (key: keyof typeof ROW_LIMITS) => (v: number) => {
    row[key] = v;
  };

  const problem = $derived(plate.taken(row, was) ? t.taken : row.pierceHeight < row.cutHeight ? t.pierceLow : null);

  function save() {
    if (problem) return;
    const { edgeStart, ...rest } = $state.snapshot(row);
    plate.saveRow(edgeStart ? { ...rest, edgeStart } : rest, was);
    onclose();
  }

  function remove() {
    if (!was) return;
    const gone = $state.snapshot(was);
    plate.removeRow(gone);
    notice.show(t.removed(dataName(gone.material), gone.thickness), { label: m().common.undo, run: () => plate.saveRow(gone) });
    onclose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.defaultPrevented && onclose()} />

<button type="button" class="backdrop k-fade" aria-label={m().common.cancel} onclick={onclose}></button>
<div class="dialog k-pop" role="dialog" aria-label={was ? tm.rowEdit : tm.rowNew}>
  <h2>{was ? tm.rowEdit : tm.rowNew}</h2>
  <div class="seg" role="group" aria-label={tm.title}>
    {#each MATERIALS as k (k)}
      <button type="button" class:sel={row.material === k} aria-pressed={row.material === k} onclick={() => (row.material = k)}>{dataName(k)}</button>
    {/each}
  </div>
  {#if kinds.length > 1}
    <span class="label">{profiles.active.plasma.consumable === 'nozzle' ? tm.nozzle : tm.cartridge}</span>
    <div class="seg wrap" role="group" aria-label={profiles.active.plasma.consumable === 'nozzle' ? tm.nozzle : tm.cartridge}>
      {#each kinds as k (k)}
        <button type="button" class:sel={row.cartridge === k} aria-pressed={row.cartridge === k} onclick={() => (row.cartridge = k)}>{dataName(k)}</button>
      {/each}
    </div>
  {/if}
  <div class="grid">
    <NumberField label={t.thickness} value={row.thickness} min={ROW_LIMITS.thickness.min} max={ROW_LIMITS.thickness.max} onchange={set('thickness')} />
    <NumberField label={rows.current.name} unit="A" value={row.current} min={ROW_LIMITS.current.min} max={ROW_LIMITS.current.max} onchange={set('current')} />
    <NumberField label={rows.feed.name} unit="mm/min" int value={row.feed} min={ROW_LIMITS.feed.min} max={maxXyRate()} onchange={set('feed')} />
    <NumberField label={rows.kerf.name} value={row.kerf} min={ROW_LIMITS.kerf.min} max={ROW_LIMITS.kerf.max} onchange={set('kerf')} />
    <NumberField label={rows.pierceHeight.name} value={row.pierceHeight} min={ROW_LIMITS.pierceHeight.min} max={ROW_LIMITS.pierceHeight.max} onchange={set('pierceHeight')} />
    <NumberField label={rows.cutHeight.name} value={row.cutHeight} min={ROW_LIMITS.cutHeight.min} max={ROW_LIMITS.cutHeight.max} onchange={set('cutHeight')} />
    <NumberField label={t.pierceDelay} unit="s" value={row.pierceDelay} min={ROW_LIMITS.pierceDelay.min} max={ROW_LIMITS.pierceDelay.max} onchange={set('pierceDelay')} />
    {#if hasThc()}
      <NumberField label={rows.volts.name} unit="V" value={row.volts} min={ROW_LIMITS.volts.min} max={ROW_LIMITS.volts.max} onchange={set('volts')} />
    {/if}
  </div>
  <label class="check">
    <input type="checkbox" checked={row.edgeStart === true} onchange={(e) => (row.edgeStart = e.currentTarget.checked)} />
    <span>{t.edgeStart}</span>
  </label>
  {#if !profiles.active.equipment.arcOk}<p class="hint">{t.noArcOk}</p>{/if}
  <p class="hint">{t.manual}</p>
  {#if problem}<p class="problem" role="status">{problem}</p>{/if}
  <div class="buttons">
    {#if was}<span class="left"><Button variant="link" onclick={remove}>{t.remove}</Button></span>{/if}
    <Button onclick={onclose}>{m().common.cancel}</Button>
    <Button variant="primary" disabled={problem !== null} onclick={save}>{t.save}</Button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0 0 var(--statusbar-h) 0;
    z-index: 9;
    border: none;
    background: rgb(0 0 0 / 55%);
    cursor: default;
  }
  .dialog {
    position: fixed;
    top: calc((100vh - var(--statusbar-h)) / 2);
    left: 50%;
    z-index: 10;
    transform: translate(-50%, -50%);
    width: min(620px, calc(100vw - 2 * var(--space-4)));
    max-height: calc(100vh - var(--statusbar-h) - 2 * var(--space-4));
    overflow-y: auto;
    padding: var(--space-5);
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
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
  }
  .label {
    font-size: 13px;
    color: var(--text-muted);
  }
  .wrap {
    flex-wrap: wrap;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    font-size: 14px;
    color: var(--text-2);
  }
  .check input {
    width: 24px;
    height: 24px;
    flex: none;
    accent-color: var(--accent);
  }
  .hint,
  .problem {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .problem {
    color: var(--warn);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .left {
    margin-right: auto;
  }
  @media (max-width: 560px) {
    .grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
