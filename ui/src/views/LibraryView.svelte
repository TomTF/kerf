<script lang="ts">
  import BendDrawing from '../lib/components/BendDrawing.svelte';
  import BendList from '../lib/components/BendList.svelte';
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import ConfirmBox from '../lib/components/ConfirmBox.svelte';
  import HolePicture from '../lib/components/HolePicture.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import { storedPattern, type HolePattern } from '../lib/sketch/holes';
  import { templateInfo, templateSize } from '../lib/cam/catalog';
  import { shapeView } from '../lib/cam/layout';
  import { editable, library, type LibraryItem, type PartSource } from '../lib/cam/library.svelte';
  import { plate } from '../lib/cam/plate.svelte';
  import { nameIn } from '../lib/places/path';
  import { sameSheet } from '../lib/models/names';
  import { cam } from '../lib/cam/wasm';
  import { editItem, fmt, placedNote, replacesWork, showPlaced } from '../lib/cam/draw.svelte';
  import { onTable } from '../lib/history/on-table.svelte';
  import { pastView } from '../lib/history/view.svelte';
  import PastPage from './history/PastPage.svelte';
  import { notice, undoAction } from '../lib/notice.svelte';
  import { unchecked } from '../lib/sketch/sizes';
  import { m } from '../lib/i18n/i18n.svelte';
  import { num } from '../lib/i18n/format';

  let { onopensheet, ondraw, onmachine }: { onopensheet: () => void; ondraw: () => void; onmachine: () => void } = $props();

  const t = $derived(m().library);

  let selectedId = $state<number | null>(null);
  let count = $state(1);

  const sel = $derived(library.items.find((i) => i.id === selectedId) ?? library.items[0] ?? null);

  /** Preview of an item; null if it no longer makes a shape. */
  function view(i: LibraryItem): { d: string; box: string; holes: number } | null {
    if (!plate.ready || plate.check(i.template)) return null;
    const s = cam.shape(i.template);
    return { ...shapeView(s), holes: s.holes.length };
  }

  /** A hole pattern (6b): its holes around the reference, with the helper lines of its sketch. */
  function holesOf(i: LibraryItem): HolePattern | null {
    const s = i.source?.kind === 'sketch' ? i.source.sketch : null;
    return s?.holes && i.template.kind === 'custom' ? storedPattern(i.name, i.template.shape, s) : null;
  }

  /** A bent sheet laid flat keeps its bends. */
  const bentOf = (i: LibraryItem) => (i.template.kind === 'custom' ? (i.template.bent ?? null) : null);

  /** An outline and a sketch say nothing about the sheet they are for. */
  const hasThickness = (cut: string) => cut === 'flat' || cut === 'unfold' || cut.startsWith('face:');

  /** Of a part of a 3D model (mm); null if it is not known, undefined of everything else. */
  const thick = $derived.by(() => {
    const s = sel?.source;
    if (s?.kind === 'dxf') return s.thickness;
    return s?.kind === 'onshape' && hasThickness(s.cut) ? s.thickness : undefined;
  });
  /** Made for another sheet than the one set in Schneiden, as in Zeichnen. */
  const wrongSheet = $derived.by(() => {
    if (thick === undefined) return null;
    if (thick === null) return m().models.unknown;
    return sameSheet(thick, plate.thickness) ? null : m().models.wrongSheet(fmt(thick), fmt(plate.thickness));
  });

  function kindName(i: LibraryItem): string {
    if (holesOf(i)) return t.kind.holes;
    if (i.template.kind !== 'custom') return templateInfo(i.template.kind).name;
    const kind = t.kind[i.source?.kind ?? 'own'];
    // Its sizes, or some of them, are those of a photo and were not checked.
    return i.source?.kind === 'sketch' && unchecked(i.source.sketch).length ? `${kind} ${m().photo.origin}` : kind;
  }
  /** The day of the last save; nothing for an entry without a readable date. */
  function date(iso: string): string {
    const d = new Date(iso);
    return iso && !Number.isNaN(d.getTime()) ? m().cut.day(d) : '';
  }

  /** Asked before "Bearbeiten" replaces work in "Zeichnen". */
  let replacing = $state<string | null>(null);

  function pick(i: LibraryItem) {
    selectedId = i.id;
    count = 1;
    replacing = null;
  }

  function add() {
    if (!sel) return;
    const holes = holesOf(sel);
    if (holes) {
      // Its own job in Schneiden, not a part on the sheet.
      plate.setHoles($state.snapshot(holes));
      onopensheet();
      return;
    }
    // Drawn as "Nur Löcher" but without a reference now: never a part with its outline cut.
    if (sel.source?.kind === 'sketch' && sel.source.sketch.holes) {
      notice.show(t.holesNoRef, null, 'warn');
      return;
    }
    const { template, name } = sel;
    const source = $state.snapshot(sel.source) as PartSource | undefined;
    const n = count;
    onTable.start(() => {
      const missing = plate.add($state.snapshot(template), name, n, 0, source);
      showPlaced(placedNote(n - missing, n), !missing, onopensheet, t.goToSheet, false);
    });
  }

  function edit() {
    if (!sel) return;
    replacing = replacesWork(sel);
    if (!replacing) open();
  }

  function open() {
    replacing = null;
    if (sel && editItem($state.snapshot(sel))) ondraw();
  }

  function remove() {
    if (!sel) return;
    const r = library.remove(sel.id);
    if (!r) return;
    // The neighbour gets the selection, so the card does not jump to the top of the list.
    selectedId = (library.items[r.index] ?? library.items[r.index - 1])?.id ?? null;
    notice.show(
      t.removed(r.item.name),
      undoAction(() => {
        library.restore(r);
        selectedId = r.item.id;
      }),
    );
  }
</script>

<div class="seg tabs" role="group" aria-label={m().history.tabs.label}>
  {#each ['saved', 'past'] as const as tab (tab)}
    <button type="button" class:sel={pastView.tab === tab} aria-pressed={pastView.tab === tab} onclick={() => (pastView.tab = tab)}>{m().history.tabs[tab]}</button>
  {/each}
</div>
{#if pastView.tab === 'past'}
  <PastPage {ondraw} {onopensheet} {onmachine} />
{:else}
<div class="grid">
  <section class="list" aria-label={t.label}>
    {#if library.items.length === 0}
      <div class="empty">
        <p>{t.empty}</p>
        <p class="muted">{t.emptyHint}</p>
        <Button variant="primary" size="l" onclick={ondraw}>{t.drawPart}</Button>
      </div>
    {:else}
      <ul class="tiles">
        {#each library.items as i (i.id)}
          {@const v = view(i)}
          {@const hp = holesOf(i)}
          {@const bent = bentOf(i)}
          <li>
            <button type="button" class="tile" class:sel={sel?.id === i.id} aria-pressed={sel?.id === i.id} onclick={() => pick(i)}>
              {#if hp}
                <span class="pic"><HolePicture pattern={hp} /></span>
                <span class="mark">{t.kind.holes}</span>
              {:else if v && bent && i.template.kind === 'custom'}
                <span class="pic"><BendDrawing shape={i.template.shape} info={bent} /></span>
              {:else if v}
                <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
              {:else}
                <span class="broken">{t.broken}</span>
              {/if}
              <span class="name">{i.name}</span>
              <span class="size">{templateSize(i.template)} mm</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  {#if sel}
    {@const v = view(sel)}
    {@const hp = holesOf(sel)}
    {@const bent = bentOf(sel)}
    <Card title={sel.name} name>
      <div class="preview">
        {#if hp}
          <div class="pic"><HolePicture pattern={hp} labels /></div>
        {:else if v && bent && sel.template.kind === 'custom'}
          <div class="pic bent"><BendDrawing shape={sel.template.shape} info={bent} measures label="{sel.name} {templateSize(sel.template)} mm" /></div>
        {:else if v}
          <svg viewBox={v.box} role="img" aria-label="{sel.name} {templateSize(sel.template)} mm"><path d={v.d} transform="scale(1 -1)" /></svg>
        {:else}
          <p class="broken">{t.brokenLong}</p>
        {/if}
      </div>
      <dl class:short={!!bent}>
        <dt>{t.type}</dt><dd>{kindName(sel)}</dd>
        <dt>{t.size}</dt><dd class="mono">{templateSize(sel.template)} mm</dd>
        {#if sel.source?.kind === 'text' && sel.source.text.fontName}<dt>{t.font}</dt><dd>{sel.source.text.fontName}</dd>{/if}
        {#if v}<dt>{t.holes}</dt><dd class="mono">{v.holes}</dd>{/if}
        {#if thick !== undefined}<dt>{m().models.thickness}</dt><dd class="mono">{thick === null ? '?' : `${fmt(thick)} mm`}</dd>{/if}
        {#each bent?.k ?? [] as k (k.r)}<dt>{bent!.k.length > 1 ? m().models.bend.kFor(fmt(k.r)) : m().models.bend.k}</dt><dd>{m().models.bend.kept(num(k.k, 2), k.from)}</dd>{/each}
        <dt>{t.saved}</dt><dd>{date(sel.saved)}</dd>
      </dl>
      {#if bent}<div class="bends"><BendList info={bent} /></div>{/if}
      {#if hp}
        <p class="muted">{t.holesNote}</p>
        <Button variant="primary" size="l" onclick={add}>{t.toCut}</Button>
      {:else}
        <NumberField label={t.count} value={count} unit="" min={1} max={200} int onchange={(n) => (count = n)} />
        <Button variant="primary" size="l" stacked disabled={!v} state={wrongSheet ? 'open' : 'ready'} why={wrongSheet} warns onclick={add}>{t.toSheet}</Button>
      {/if}
      {#if replacing}
        <ConfirmBox label={replacing} oncancel={() => (replacing = null)}>
          <p>{replacing} {t.replaceNote(sel.name)}</p>
          <div class="pair">
            <Button onclick={() => (replacing = null)}>{m().common.cancel}</Button>
            <Button variant="primary" onclick={open}>{t.replace}</Button>
          </div>
        </ConfirmBox>
      {:else}
        <div class="pair">
          <Button disabled={!editable(sel)} onclick={edit}>{sel.source?.kind === 'onshape' || (sel.source?.kind === 'dxf' && editable(sel)) ? m().onshape.fetch : t.edit}</Button>
          <Button onclick={remove}>{t.remove}</Button>
        </div>
      {/if}
      {#if sel.source?.kind === 'dxf'}
        <p class="muted">{sel.source.at && editable(sel) ? m().places.note(nameIn(sel.source.at.path), sel.source.at.label) : t.dxfNote(sel.source.file)}</p>
      {:else if sel.source?.kind === 'onshape'}
        <p class="muted">{(editable(sel) ? m().onshape.note : sel.source.from.at.kind === 'w' ? m().onshape.noteAway : m().onshape.noteVersion)(sel.source.from.title || sel.source.from.name)}</p>
      {:else if !editable(sel)}
        <p class="muted">{t.notEditable}</p>
      {/if}
    </Card>
  {/if}
</div>
{/if}

<style>
  .tabs {
    flex: none;
    align-self: flex-start;
    margin: var(--space-3) var(--space-6) 0;
  }
  .tabs button {
    flex: 0 0 auto;
    min-width: 0;
    padding: 0 var(--space-3);
  }
  .grid {
    flex: 1;
    min-height: 0;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: var(--space-5);
    align-items: start;
    overflow-y: auto;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .tiles {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: var(--space-3);
  }
  .tile {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-1);
    padding: var(--space-3);
    background: var(--surface);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .tile svg {
    height: 96px;
    width: 100%;
    margin-bottom: var(--space-1);
  }
  .pic {
    display: block;
    height: 96px;
    margin-bottom: var(--space-1);
  }
  .preview .pic {
    height: 200px;
  }
  .preview svg {
    width: 100%;
    height: 200px;
  }
  .preview .pic.bent {
    height: 240px;
  }
  @media (max-height: 740px) {
    .preview .pic,
    .preview svg {
      height: 170px;
    }
    .preview .pic.bent {
      height: 170px;
    }
    /* Kind and date of a bent sheet: its bends say more. */
    .short > :is(dt, dd):first-of-type,
    .short > :is(dt, dd):last-of-type {
      display: none;
    }
  }
  .pic :global(svg) {
    margin: 0;
  }
  /* "Nur Löcher": it goes to Schneiden as its own job, not onto the sheet. */
  .mark {
    align-self: flex-start;
    padding: 0 var(--space-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-s);
    color: var(--text-2);
    font-size: 12px;
    font-weight: 600;
  }
  svg path {
    fill: var(--surface-2);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .size {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
  .broken {
    min-height: 96px;
    display: grid;
    place-items: center;
    color: var(--warn);
    font-size: 13px;
  }
  /* Nothing saved yet: the note fills the whole page, centred like the DXF start. */
  .list:has(.empty) {
    grid-column: 1 / -1;
    align-self: stretch;
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
  }
  .empty p {
    margin: 0;
    font-size: 16px;
    color: var(--text-2);
  }
  .empty p.muted {
    font-size: 15px;
  }
  .muted {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    font-size: 14px;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
