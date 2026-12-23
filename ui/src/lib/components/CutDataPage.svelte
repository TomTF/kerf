<script lang="ts">
  import { untrack } from 'svelte';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CutEdge from './CutEdge.svelte';
  import NumberField from './NumberField.svelte';
  import { cutRow, GROUPS, suggest, SYMPTOMS, type Change, type CutRow, type RowId, type Symptom } from '../cam/cut-help';
  import { checkedText, fieldRange, standardKey } from '../cam/cut-overrides';
  import { DEFAULT_OPTIONS, plate, type CutBefore } from '../cam/plate.svelte';
  import { num } from '../i18n/format';
  import { dataName, m } from '../i18n/i18n.svelte';
  import { hasThc } from '../machine-limits';
  import { nav } from '../nav.svelte';
  import { notice, undoAction } from '../notice.svelte';
  import { profiles } from '../profile/profile.svelte';
  import { sourceOf } from '../profile/sources';
  import { sourceName } from '../profile/words';

  /**
   * The cut data of the chosen material (Design-Konzept section 5, S2): the values in the order of
   * a cut, each with its plain name, what it does and the technical word small; a changed value
   * shows its guide value to go back to. Right "Wie war der Schnitt?": a picture per cut edge, the
   * likely cause and one change to take over in the same box (rule 3), kept for this material.
   * Opened from "Wie war der Schnitt?" (nav.cutHelp) with what was seen already picked.
   */
  let { onclose }: { onclose: () => void } = $props();

  const t = $derived(m().cut.cutData);
  const chart = $derived(sourceOf(profiles.active.plasma.source));
  const cut = $derived(plate.cut);
  const table = $derived(plate.tableCut);
  const cutName = $derived(`${dataName(plate.material)} ${num(plate.thickness, 3)} mm`);
  const overburn = $derived({ now: plate.options.overburn, base: DEFAULT_OPTIONS.overburn });
  const rows = $derived.by(() => {
    if (!cut || !table) return null;
    const row = (id: RowId) => cutRow(id, cut, table, overburn);
    // The cut voltage is the THC's set point: without one it does nothing.
    const cutting = GROUPS.cut.filter((id) => id !== 'volts' || hasThc());
    return { pierce: GROUPS.pierce.map(row), end: GROUPS.end.map(row), cut: cutting.map(row) };
  });
  // The overburn is one value for every material: it is not this material's change, and
  // "Zurücksetzen" leaves it (its own ↺ sets it back).
  const changed = $derived(rows ? [...rows.pierce, ...rows.cut].filter((r) => r.changed).length : 0);

  let symptom = $state<Symptom | null>(nav.cutHelp?.rating ?? null);
  // What was seen in Fertig is picked, also when it comes after the page opened (the preview sets
  // it once the cut data are loaded).
  $effect(() => {
    const seen = nav.cutHelp?.rating;
    if (seen) untrack(() => pick(seen));
  });
  const change = $derived(symptom && cut && table ? suggest(symptom, cut, table, hasThc()) : null);
  /** The suggestion taken over, until another edge is picked; its undo in the box. */
  let applied = $state<{ symptom: Symptom; fast: boolean; name: string; to: number; unit: string; before: CutBefore } | null>(null);

  /** Dross below with the feed above the guide value: it can come from cutting too fast, too. */
  const fast = $derived(symptom === 'drossBelow' && (applied ? applied.fast : !!cut && !!table && cut.feed > table.feed));

  const n = (v: number) => num(v, 3);
  const name = (id: RowId) => t.rows[id].name;

  function pick(s: Symptom) {
    symptom = s;
    applied = null;
  }

  function set(id: RowId, v: number) {
    applied = null;
    if (id === 'overburn') plate.setOptions({ overburn: v });
    else if (id !== 'current') plate.setCutValue(id, v);
  }

  /** "↺ 3800": the guide value again, with undo. */
  function back(r: CutRow) {
    applied = null;
    if (r.id === 'overburn') {
      const before = plate.options.overburn;
      plate.setOptions({ overburn: r.base });
      notice.show(t.valueReset(name(r.id)), undoAction(() => plate.setOptions({ overburn: before })));
      return;
    }
    if (r.id === 'current') return;
    const before = plate.setCutValue(r.id, r.base);
    if (before) notice.show(t.valueReset(name(r.id)), undoAction(() => plate.restoreCut(before)));
  }

  function take() {
    // Kept: once the value is set, `change` is already the next suggestion, or none.
    const c = change;
    const wasFast = fast;
    if (!c || !symptom) return;
    const before = plate.setCutValue(c.field, c.to);
    if (before) applied = { symptom, fast: wasFast, name: name(c.field), to: c.to, unit: cutRow(c.field, cut!, table!, overburn).unit, before };
  }

  function undoTake() {
    if (applied) plate.restoreCut(applied.before);
    applied = null;
  }

  function testGood() {
    const r = plate.markCutChecked();
    if (r) notice.show(m().cut.notice.checked(cutName), undoAction(() => plate.restoreCut(r)));
  }

  /** This material's values back to the table (not the overburn: it holds for every material). */
  function resetAll() {
    const before = plate.resetCut();
    if (!before) return;
    applied = null;
    notice.show(m().cut.notice.reset(cutName), undoAction(() => plate.restoreCut(before)));
  }

  /** `+10 %`, `−10 %`, that it is the guide value, or why the cut voltage changes. */
  const why = ({ pct, toTable }: Change) => (toTable ? t.help.tableValue(plate.estimated) : pct === null ? t.help.lower : `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`);
  const tip = (s: Symptom) => {
    if (s === 'drossBelow') return t.help.tip.drossBelow(hasThc());
    if (s === 'drossAbove' && !hasThc()) return t.help.drossAboveNoThc;
    const x = t.help.tip[s];
    return typeof x === 'function' ? x(n(cut?.current ?? 0), sourceName()) : x;
  };
  /** What a value does, on this machine. */
  const effectOf = (id: RowId) => {
    if (id === 'cutHeight' && !hasThc()) return t.cutHeightNoThc;
    if (id === 'pierceDelay' && !profiles.active.equipment.arcOk) return t.pierceNoArcOk;
    const x = t.rows[id].effect;
    return typeof x === 'function' ? x(sourceName()) : x;
  };
</script>

{#snippet row(r: CutRow)}
  {@const text = t.rows[r.id]}
  {@const range = r.id === 'overburn' ? { min: 0, max: 10 } : r.id === 'current' ? { min: 0, max: 0 } : fieldRange(r.id, cut!)}
  <div class="row" class:hit={change?.field === r.id}>
    <div class="text">
      <span class="name">{text.name}{#if text.term}{' '}<small>({text.term})</small>{/if}</span>
      <span class="effect">{effectOf(r.id)}</span>
      {#if r.id === 'overburn'}<span class="scope">{t.allMaterials}</span>{/if}
    </div>
    <div class="value" class:own={r.changed}>
      {#if r.editable}
        <NumberField label={text.name} compact unit={r.unit} value={r.value} {...range} onchange={(v) => set(r.id, v)} />
      {:else}
        <span class="fixed">{n(r.value)}<small>{r.unit}</small></span>
      {/if}
      {#if r.changed && r.editable}
        <button type="button" class="back" aria-label={t.resetValue(text.name, n(r.base), r.unit)} onclick={() => back(r)}>↺ {n(r.base)}</button>
      {/if}
    </div>
  </div>
{/snippet}

<div class="page">
  <header class="head">
    <Button variant="text" onclick={onclose}>‹ {t.back}</Button>
    <h2><strong>{cutName}</strong>{#if cut}<span class="torch">&nbsp;· {dataName(cut.torch)}{#if cut.cartridge !== standardKey() || (chart && !chart.keepCartridge)}&nbsp;· {dataName(cut.cartridge)}{/if}</span>{/if}</h2>
    <span class="spacer"></span>
    <span class="state" class:ok={cut?.checked && plate.cutOverride?.checkedAt}>
      {#if cut?.checked && plate.cutOverride?.checkedAt}✓ {checkedText(plate.cutOverride.checkedAt)}{:else if changed}{t.own(changed)}{:else}{plate.ownRow ? t.guideOwn : chart ? t.guide(chart.maker) : t.guideEstimate}{/if}
    </span>
    {#if cut && !plate.cutOverride?.checkedAt}<Button label={t.testGoodLabel} onclick={testGood}>{t.testGood}</Button>{/if}
    <Button variant="quiet" label={t.resetLabel} disabled={changed === 0} onclick={resetAll}>{t.reset}</Button>
  </header>

  {#if rows}
    <section class="card vals" aria-label={t.label}>
      <div class="col">
        <h3>{t.groups.pierce}</h3>
        {#each rows.pierce as r (r.id)}{@render row(r)}{/each}
        <h3>{t.groups.end}</h3>
        {#each rows.end as r (r.id)}{@render row(r)}{/each}
        <p class="muted">{t.machineNote}</p>
      </div>
      <div class="col">
        <h3>{t.groups.cut}</h3>
        {#each rows.cut as r (r.id)}{@render row(r)}{/each}
      </div>
    </section>
  {/if}

  <div class="help">
    <Card title={t.help.title}>
      {#if nav.cutHelp}<p class="seen">{m().cut.material.seen(m().machine.finished.ratings[nav.cutHelp.rating])}</p>{/if}
      <div class="tiles" role="group" aria-label={t.help.title}>
        {#each SYMPTOMS as s (s)}
          <button type="button" class="tile" class:sel={symptom === s} aria-pressed={symptom === s} onclick={() => pick(s)}>
            <CutEdge rating={s} width={70} height={40} /><span>{m().machine.finished.ratings[s]}</span>
          </button>
        {/each}
      </div>
      {#if symptom && cut}
        <!-- What was seen, its likely cause, and the change in the same box (rule 3). -->
        <div class="box" role="status">
          <p><strong>{m().machine.finished.ratings[symptom]}</strong> {fast ? t.help.causeFast : t.help.cause[symptom]}</p>
          {#if applied}
            <p class="done">✓ {t.help.applied(applied.name, n(applied.to), applied.unit, cutName)} {t.help.after}</p>
            <Button variant="quiet" onclick={undoTake}>{m().common.undo}</Button>
          {:else if change}
            {@const unit = cutRow(change.field, cut, table!, overburn).unit}
            <p>
              {t.help.propose}
              {name(change.field)} <span class="mono">{n(change.from)}</span> → <strong class="mono">{n(change.to)}</strong>
              {unit} ({why(change)})
            </p>
            <Button variant="primary" label={t.help.applyLabel(name(change.field), n(change.to), unit, cutName)} onclick={take}>{t.help.apply}</Button>
          {:else if symptom === 'drossBelow'}
            <!-- The feed is at the guide value: faster is no suggestion any more. -->
            <p>{t.help.atTable(n(table!.feed), plate.estimated, hasThc())}</p>
          {:else}
            <p>{t.help.atEdge(name(symptom !== 'bevel' ? 'feed' : hasThc() ? 'volts' : 'cutHeight'))}</p>
          {/if}
          {#if symptom !== 'drossBelow' || applied || change}<p class="muted">{tip(symptom)}</p>{/if}
        </div>
      {:else}
        <p class="muted">{t.help.pick}</p>
      {/if}
      {#if !symptom}<p class="muted note">{t.help.note}</p>{/if}
    </Card>
  </div>
</div>

<style>
  /* Fixed zones (rule 6): the header, the values and the help fill the view, nothing scrolls the page. */
  .page {
    flex: 1;
    min-height: 0;
    padding: var(--space-5) var(--space-6) var(--space-4);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    grid-template-rows: auto minmax(0, 1fr);
    gap: var(--space-4) var(--space-5);
  }
  .head {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }
  .head > :global(*) {
    flex: none;
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
    white-space: nowrap;
  }
  .torch {
    font-family: var(--font-body, inherit);
    font-size: 15px;
    font-weight: 400;
    color: var(--text-muted);
  }
  .spacer {
    flex: 1 1 0;
  }
  .head .state {
    flex: 0 1 auto;
    min-width: 0;
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-muted);
    text-align: right;
  }
  .state.ok {
    color: var(--ok);
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-3) var(--space-4);
  }
  .vals {
    min-height: 0;
    overflow-y: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0 var(--space-5);
    align-content: start;
    scrollbar-color: var(--border-strong) transparent;
  }
  .col {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  h3 {
    margin: var(--space-2) 0 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 112px;
    gap: var(--space-3);
    align-items: center;
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--border);
  }
  /* The value the suggestion changes. */
  .row.hit .name {
    color: var(--accent);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .name {
    font-weight: 600;
    color: var(--text);
  }
  /* The technical word stays in one piece: "(THC-Soll)" never breaks inside. */
  .name small {
    white-space: nowrap;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .effect {
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-2);
  }
  .scope {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .value {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  /* An own value: the field framed in the accent, its guide value below to go back to. */
  .value.own :global(.field) {
    border-color: var(--accent);
  }
  .fixed {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    color: var(--text);
  }
  .fixed small {
    margin-left: 0.3em;
    font-size: 13px;
    color: var(--text-2);
  }
  .back {
    min-height: var(--touch);
    padding: 0 var(--space-2);
    background: none;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    font-family: var(--font-mono);
    font-size: 13px;
    white-space: nowrap;
    cursor: pointer;
  }
  .muted {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .col > .muted {
    margin-top: var(--space-2);
  }
  .help {
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .help > :global(.card) {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .tile {
    min-height: 80px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    padding: var(--space-2);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg-strong);
  }
  .box {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
  }
  .box p {
    margin: 0;
    line-height: 1.4;
  }
  .box .muted {
    margin: 0;
  }
  .done {
    color: var(--ok);
  }
  /* What was seen at the last cut (from Fertig). */
  .seen {
    margin: 0;
    font-weight: 600;
    color: var(--text);
  }
  .mono {
    font-family: var(--font-mono);
  }
  /* A low or narrow screen: flat tiles, so the box with its button stays in view. */
  @media (max-height: 760px), (max-width: 1180px) {
    .tile {
      min-height: var(--touch);
      flex-direction: row;
      gap: var(--space-2);
    }
    .tile :global(svg) {
      width: 40px;
      height: 23px;
    }
    .note {
      display: none;
    }
  }
  @media (max-width: 1180px) {
    .page {
      grid-template-columns: minmax(0, 1fr) 300px;
      padding: var(--space-4) var(--space-5) var(--space-4);
      gap: var(--space-3) var(--space-4);
    }
    .vals {
      gap: 0 var(--space-4);
    }
    .row {
      grid-template-columns: minmax(0, 1fr) 104px;
      gap: var(--space-2);
      padding: 6px 0;
    }
    h3 {
      margin-top: var(--space-1);
    }
    .head .state {
      max-width: 240px;
    }
    /* The torch is named in the material card too; the header keeps its buttons in one row. */
    .torch {
      display: none;
    }
  }
</style>
