<script lang="ts">
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import ModelPanel from './ModelPanel.svelte';
  import OnshapeFailure from './OnshapeFailure.svelte';
  import OnshapePicker from './OnshapePicker.svelte';
  import FolderPicker from './FolderPicker.svelte';
  import PlacesStart from './PlacesStart.svelte';
  import PlaceTrouble from './PlaceTrouble.svelte';
  import DrawingView from '../../lib/components/DrawingView.svelte';
  import SpotList from '../../lib/components/SpotList.svelte';
  import { fmt, past, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { confirmSize, drawing, drawingSize, rereadDrawing, resizeDrawing, setInch, sizeAsMm, sizeIn, spotAt, takeAsMm } from '../../lib/cam/file.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { contourBox } from '../../lib/cam/layout';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import type { PartSource } from '../../lib/cam/library.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import { modelFile } from '../../lib/models/file.svelte';
  import { nameOf } from '../../lib/models/from';
  import { model } from '../../lib/models/parts.svelte';
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import { places } from '../../lib/places/places.svelte';
  import { take, type Fetched } from '../../lib/places/take';
  import { day, moment, size as amount } from '../../lib/places/words';
  import type { NextButton } from '../../lib/next-state';
  import { lands } from '../../lib/lands';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  const error = $derived(modelFile.trouble);
  const t = $derived(m().draw.file);
  const to = $derived(m().onshape);
  const tp = $derived(m().places);
  void onshape.look();

  async function open(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    places.stop();
    places.trouble = null;
    if (await take(file)) places.view = null;
  }
  const choose = () => fileInput?.click();
  /** Back to where it was chosen: the folder, or the places. */
  const back = (from: Fetched | null | undefined) => {
    if (!from) return { name: tp.title, run: () => places.start() };
    return { name: places.folderName(from.at), run: () => void places.folderOf(from.at) };
  };
  /** To the lists of Onshape from its parts. */
  function toLists() {
    onshape.stop();
    onshape.clear();
    onshape.choose();
    if (!onshape.found && !onshape.document) void onshape.documents('');
  }

  /** Runs a change of the drawing; if it cannot be read, the reason shows and all stays. */
  function attempt<A extends unknown[]>(f: (...a: A) => void, ...a: A) {
    modelFile.trouble = null;
    try {
      f(...a);
    } catch (err) {
      modelFile.trouble = err instanceof Error ? err.message : String(err);
    }
  }

  $effect(() => {
    if (plate.ready) rereadDrawing();
  });

  /** Name a part of the drawing gets on the sheet and in the list. */
  const partName = (i: number) => {
    const file = drawing.file ?? t.defaultName;
    return drawing.result && drawing.result.parts.length === 1 ? file : `${file} ${i + 1}`;
  };

  const missingIn = (it: { holes: number; missing: number }) => (it.holes ? t.spots.missing(it.missing) : t.spots.missingWhat(it.missing, 0));
  const facts = $derived.by(() => {
    const r = drawing.result;
    if (!r) return null;
    const items = r.parts.map((p, i) => {
      const box = contourBox(p.shape.outer);
      return { i, size: `${fmt(box.maxX)} × ${fmt(box.maxY)} mm`, holes: p.shape.holes.length, missing: p.missing ?? 0 };
    });
    return { items, ...drawingSize(r) };
  });
  /** Under the drawing: its size, and of a single part the holes, so it needs no list. */
  const sizeText = $derived.by(() => {
    const r = drawing.result;
    if (!facts || !r || (!r.parts.length && !r.missingParts)) return '';
    const unit = !drawing.svg && drawing.inch === null && r.unit !== 'mm' ? ` · ${t.unit(r.unit)}` : '';
    return t.size(fmt(facts.w), fmt(facts.h)) + unit + (facts.items.length === 1 && facts.items[0]!.holes ? ` · ${m().draw.holes(facts.items[0]!.holes)}` : '');
  });
  const sizeMissing = $derived(facts?.items.length === 1 && facts.items[0]!.missing ? facts.items[0]! : null);
  /** A size on a narrow button: no decimals where they say nothing. */
  const short = (s: { w: number; h: number }) => {
    const f = (v: number) => fmt(Math.max(s.w, s.h) >= 1000 ? Math.round(v) : v);
    return t.size(f(s.w), f(s.h));
  };
  const chosen = $derived(drawing.on.filter(Boolean).length);
  /** From this many parts on, all of them can be ticked at once. */
  const MANY = 5;
  const asMm = $derived(sizeAsMm());
  let askBox = $state<HTMLElement>();
  /** Holes and parts that are missing on the sheet as long as nobody has decided about them. */
  const missing = $derived.by(() => {
    const r = drawing.result;
    if (!r?.spots.some((s) => s.closes && s.state === 'open')) return null;
    const holes = r.parts.reduce((n, p, i) => n + (drawing.on[i] ? (p.missing ?? 0) : 0), 0);
    return holes + r.missingParts > 0 ? t.spots.missingWhat(holes, r.missingParts) : null;
  });
  const next = $derived.by((): NextButton => {
    if (drawing.result?.parts.length === 0) return { state: 'locked', why: drawing.result.missingParts ? t.spots.repairFirst : t.spots.nothingClosed };
    if (!chosen) return { state: 'locked', why: t.nonePicked };
    if (drawing.svg?.size === 'ask') return { state: 'open', why: t.sizeFirst };
    // It places all the same: what is missing may be meant.
    if (missing) return { state: 'open', why: missing };
    return { state: 'ready', why: null };
  });

  /** "Aufs Blech"; with the size open it leads to the question instead. */
  function go() {
    if (drawing.svg?.size !== 'ask') return add();
    askBox?.scrollIntoView({ block: 'nearest' });
    askBox?.querySelector('button')?.focus();
  }

  const sourceOf = (): PartSource => ({ kind: 'dxf', file: drawing.file ?? undefined, ...(drawing.from ? { at: $state.snapshot(drawing.from.at) } : {}) });
  const add = () => onTable.start(place, past.want);
  function place() {
    const r = drawing.result;
    if (!r) return;
    let placed = 0;
    let wanted = 0;
    r.parts.forEach((p, i) => {
      if (!drawing.on[i]) return;
      wanted += drawing.count;
      placed += drawing.count - plate.add({ kind: 'custom', shape: p.shape }, partName(i), drawing.count, 0, sourceOf());
    });
    showPlaced(placedNote(placed, wanted), placed === wanted, onopensheet);
  }

  /** Saving asks first when a part's name is taken in the library. */
  let asking = $state<Question | null>(null);
  $effect(() => {
    void drawing.result;
    void [...drawing.on];
    asking = null;
  });

  /** The chosen parts, each with the file it came from. */
  function pieces(): Piece[] {
    const r = drawing.result;
    if (!r) return [];
    return r.parts.flatMap((p, i) =>
      drawing.on[i] ? [{ name: partName(i), template: { kind: 'custom', shape: $state.snapshot(p.shape) }, source: sourceOf() }] : [],
    );
  }

  function keep() {
    const ps = pieces();
    if (!ps.length) return;
    asking = question(ps, null);
    if (!asking) save('replace');
  }

  function save(how: 'replace' | 'new') {
    const r = keepParts(pieces(), asking, how);
    asking = null;
    // In the library a part no longer shows that something of it is missing.
    const lacks = r.ok ? missing : null;
    notice.show(lacks ? t.spots.savedLacking(r.text, lacks) : r.text, null, r.ok && !lacks ? 'info' : 'warn');
  }
</script>

<input bind:this={fileInput} type="file" accept=".dxf,.svg,.step,.stp" hidden onchange={open} />

{#snippet origin(from: Fetched)}
  {#if from.old && !places.trouble}
    <p class="old" role="status">{from.old} {tp.old(day(from.at.modified ?? from.when, true))}</p>
  {/if}
{/snippet}

{#if modelFile.reading !== null}
  <div class="empty" role="status">
    <LinkState text={m().models.reading(modelFile.reading)} tone="busy" />
    <p class="aside slow">{m().models.slow}</p>
    <Button variant="text" onclick={() => modelFile.stop()}>{m().common.cancel}</Button>
  </div>
{:else if places.fetching && places.slow}
  {@const f = places.fetching}
  <div class="empty" role="status">
    <p class="lead">{tp.fetching(f.name)}</p>
    <div class="bar"><span style:width="{f.total ? Math.min(100, (100 * f.got) / f.total) : 0}%"></span></div>
    <p class="draw-size">{f.total && f.got ? tp.amount(amount(f.got), amount(f.total)) : amount(f.total || f.got)}</p>
    <Button variant="text" onclick={() => places.stop()}>{m().common.cancel}</Button>
  </div>
{:else if model.open && onshape.origin}
  {@const from = onshape.origin}
  <ModelPanel
    onback={toLists}
    onturn={(page) => onshape.turn(page)}
    onrepair={(item) => onshape.repair(item)}
    waiting={onshape.busy === 'studio' ? { text: to.loading, stop: () => onshape.stop() } : null}
    {onopensheet}
  >
    {#snippet ways()}
      <!-- A version never changes. -->
      {#if from.at.kind === 'w'}<Button variant="text" disabled={onshape.busy !== null} onclick={() => onshape.refresh()}>{to.again} ›</Button>{/if}
    {/snippet}
    {#snippet trouble()}
      {#if error}<p class="draw-why">{error}</p>{/if}
      <OnshapeFailure onfile={choose} />
    {/snippet}
  </ModelPanel>
{:else if model.open}
  {@const from = model.from?.kind === 'file' ? model.from.from : null}
  {@const way = back(from)}
  <ModelPanel onback={places.available ? way.run : undefined} backTo={way.name} about={from ? tp.about(from.at.label, from.at.modified === null ? null : day(from.at.modified, true)) : ''} {onopensheet}>
    {#snippet ways()}
      {#if !places.available}<Button variant="text" onclick={choose}>{t.openOther} ›</Button>
      {:else if from}<Button variant="text" onclick={() => places.openAgain(from.at, true)}>{tp.again} ›</Button>{/if}
    {/snippet}
    {#snippet trouble()}
      {#if error}<p class="draw-why">{error}</p>{/if}
      <PlaceTrouble />
      {#if from}{@render origin(from)}{/if}
    {/snippet}
  </ModelPanel>
{:else if onshape.open}
  <OnshapePicker {error} />
{:else if places.view === 'folder' && places.place}
  <FolderPicker onwindow={choose} {error} />
{:else if drawing.result && facts && places.view === null}
  <div class="draw-grid side-foot two">
    <section class="draw-preview pic" aria-label={t.drawing(drawing.file ?? '')}>
      <DrawingView result={drawing.result} on={drawing.on} label={t.drawing(drawing.file ?? '')} size={sizeText} missing={sizeMissing ? missingIn(sizeMissing) : null} />
    </section>

    <div class="side">
      <div class="head">
        <h2 use:lands title={drawing.file}>{drawing.file}</h2>
        {#if !places.available}<Button variant="text" onclick={choose}>{t.openOther} ›</Button>{/if}
      </div>
      {#if places.available}
        {@const from = drawing.from}
        <div class="ways">
          {#if onshape.origin && onshape.mending === drawing.source}
            <Button variant="text" onclick={() => onshape.show()}>‹ {nameOf(model.from!)}</Button>
          {:else}
            {@const way = back(from)}
            <Button variant="text" onclick={way.run}>‹ {way.name}</Button>
            {#if from}<Button variant="text" onclick={() => places.openAgain(from.at, true)}>{tp.again} ›</Button>{/if}
          {/if}
        </div>
        <PlaceTrouble />
        {#if from?.old}{@render origin(from)}
        {:else if from}<p class="times">{from.at.place === 'pc' && from.at.label === tp.pc ? tp.originPc : tp.origin(from.at.label)}<br />{tp.times(from.at.modified === null ? null : moment(from.at.modified), moment(from.when))}</p>{/if}
      {/if}
      {#if error}<p class="draw-why">{error}</p>{/if}

      <!-- The middle scrolls when it is long, file and "Aufs Blech" stay where they are. -->
      <div class="middle">
        {#if drawing.svg}
          {#if drawing.svg.size === 'ask'}
            <!-- Both readings of the file side by side: the one shown, and its numbers as mm. -->
            <div class="ask" role="group" aria-label={asMm ? t.which : t.ask} bind:this={askBox}>
              <p><strong>{asMm ? t.which : t.ask}</strong> {t.askWhy}</p>
              <div class="pair">
                <Button onclick={confirmSize}>{asMm ? t.size(fmt(facts.w), fmt(facts.h)) : t.sizeOk(fmt(facts.w), fmt(facts.h))}</Button>
                {#if asMm}
                  <Button onclick={() => attempt(takeAsMm)}>{t.size(fmt(asMm.w), fmt(asMm.h))}</Button>
                {/if}
              </div>
            </div>
          {/if}
          <h3>{t.whole}</h3>
          <div class="pair">
            <NumberField label={t.width} value={Math.round(facts.w * 10) / 10} min={1} max={3000} onchange={(v) => attempt(resizeDrawing, 'w', v)} />
            <NumberField label={t.height} value={Math.round(facts.h * 10) / 10} min={1} max={3000} onchange={(v) => attempt(resizeDrawing, 'h', v)} />
          </div>
        {/if}

        {#if drawing.inch !== null}
          <div class="unit">
            <h3 id="file-unit">{t.unitOf}</h3>
            <span>{t.unitMissing}</span>
            <div class="seg" role="radiogroup" aria-labelledby="file-unit">
              {#each [false, true] as inch (inch)}
                {@const s = sizeIn(inch)}
                <button type="button" role="radio" aria-checked={drawing.inch === inch} class:sel={drawing.inch === inch} onclick={() => attempt(setInch, inch)}>
                  {inch ? t.inch : t.millimetres}
                  {#if s}<span class="mono">{short(s)}</span>{/if}
                </button>
              {/each}
            </div>
          </div>
        {/if}

        <SpotList />
        {#if !drawing.result.parts.length && !drawing.result.missingParts}<p class="how">{t.spots.nothingHow}</p>{/if}

        {#if drawing.result.warnings.length}
          <ul class="draw-warnings">
            {#each drawing.result.warnings as w (w)}<li>{w}</li>{/each}
          </ul>
        {/if}

        {#if facts.items.length > 1 && !spotAt()}
        <div class="head">
          <h3>{t.partsOf(chosen, facts.items.length)}</h3>
          {#if facts.items.length >= MANY}
            <span class="which">
              <Button variant="text" disabled={chosen === facts.items.length} onclick={() => (drawing.on = drawing.on.map(() => true))}>{t.all}</Button>
              <Button variant="text" disabled={chosen === 0} onclick={() => (drawing.on = drawing.on.map(() => false))}>{t.none}</Button>
            </span>
          {/if}
        </div>
        <ul class="found">
          {#each facts.items as it (it.i)}
            <li>
              <button type="button" class:on={drawing.on[it.i]} aria-pressed={drawing.on[it.i]} onclick={() => (drawing.on[it.i] = !drawing.on[it.i])}>
                <span class="check" aria-hidden="true">{drawing.on[it.i] ? '✓' : ''}</span>
                <span class="what">
                  <!-- The number, as in the picture. -->
                  <span class="pname">{t.part(it.i + 1)}</span>
                  <span class="psize">{it.size}{it.holes ? ` · ${m().draw.holes(it.holes)}` : ''}{#if it.missing}{it.holes ? ', ' : ' · '}<strong>{missingIn(it)}</strong>{/if}</span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
        {/if}
        <!-- What was put right without asking. -->
        {#if drawing.result.notes.length && !spotAt()}
          <ul class="notes">
            {#each drawing.result.notes as n (n)}<li>{n}</li>{/each}
          </ul>
        {/if}
      </div>

      <div class="foot">
        <!-- No name here (the file's): "In Bibliothek" as the library symbol beside the count. The
             question takes its place, so the parts it is about stay in sight. -->
        {#if !asking}
        <div class="draw-namerow">
          <NumberField label={t.countEach} value={drawing.count} unit="" min={1} max={200} int onchange={(v) => (drawing.count = v)} />
          <Button variant="quiet" label={m().draw.saveToLibrary} disabled={!chosen} onclick={keep}><Icon name="library" size={22} /></Button>
        </div>
        {:else}
          <SaveChoice question={asking} many={pieces().length > 1} onreplace={() => save('replace')} onnew={() => save('new')} oncancel={() => (asking = null)} />
        {/if}
        <Button variant="primary" size="l" stacked state={next.state} why={next.why} warns={next.why === missing} onclick={go}>{m().draw.toSheet}</Button>
      </div>
    </div>
  </div>
{:else if places.available}
  <PlacesStart {error} />
{:else}
  <div class="empty">
    <p class="lead">{t.lead}</p>
    <p class="draw-size">{t.about}</p>
    <span class="gap" aria-hidden="true"></span>
    <Button variant="primary" size="l" disabled={!plate.ready} onclick={choose}>{t.open}</Button>
    {#if error}<p class="draw-why">{error}</p>{:else}<p class="aside">{t.program}<br />{tp.inApp}</p>{/if}
  </div>
{/if}

<style>
  .two {
    grid-template-columns: minmax(300px, 1fr) var(--draw-side);
  }
  /* Seen close up, the drawing goes to the edges. */
  .draw-preview.pic {
    position: relative;
    overflow: hidden;
  }
  .empty {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    margin: var(--space-4) var(--space-6) var(--space-5);
    padding: var(--space-6);
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    text-align: center;
  }
  .gap {
    height: var(--space-2);
  }
  .bar {
    width: 320px;
    max-width: 100%;
    height: 6px;
    border-radius: 3px;
    background: var(--track-off);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 150ms linear;
  }
  .old,
  .times {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .old {
    color: var(--warn);
  }
  .ways {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--touch);
    margin-top: calc(-1 * var(--space-2));
  }
  /* The words begin and end where the fields do. */
  .ways > :global(.btn) {
    padding: 0;
  }
  .lead {
    margin: 0;
    font-size: 18px;
    color: var(--text);
  }
  .aside {
    margin: var(--space-3) 0 0;
    font-size: 14px;
    color: var(--text-muted);
  }
  /* Only when it takes a while; its place is kept. */
  .slow {
    margin: 0;
    animation: later 0.3s 4s both;
  }
  @keyframes later {
    from {
      opacity: 0;
    }
  }
  .side {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-width: 0;
  }
  h2 {
    margin: 0;
    min-width: 0;
    font-size: 17px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .head > :global(.btn) {
    flex: none;
  }
  /* The words of a text button end where the fields below end. */
  .head > :global(.btn),
  .which > :global(.btn:last-child) {
    padding-right: 0;
  }
  .which {
    display: flex;
  }
  /* Head and note on one line, the two units below it over the full width. */
  .unit {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: baseline;
    gap: var(--space-2);
  }
  .unit > span {
    font-size: 13px;
    color: var(--text-muted);
    text-align: right;
  }
  .unit > .seg {
    grid-column: 1 / -1;
  }
  /* What the drawing measures in each unit: the wrong one shows at a glance. */
  .unit > .seg span {
    display: block;
    font-size: 13px;
    font-weight: 400;
  }
  .middle {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-color: var(--rim) transparent;
    /* Fades out at the bottom: there is more to scroll to. The room below lets the end stand clear. */
    padding-bottom: var(--space-4);
    mask-image: linear-gradient(to top, transparent, var(--text) var(--space-4));
  }
  .middle > * {
    flex: none;
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: var(--space-2);
  }
  .ask {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3);
    border-radius: var(--radius-m);
    background: color-mix(in srgb, var(--warn) 12%, var(--bg));
  }
  /* On the tint a quiet button needs an edge (dark theme). */
  .ask :global(.btn) {
    border-color: var(--text-muted);
  }
  .ask p {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  .ask strong {
    display: block;
    font-size: 16px;
    color: var(--text);
  }
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  .found {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .found button {
    width: 100%;
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-1) var(--space-3);
    text-align: left;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text-muted);
    font: inherit;
    cursor: pointer;
  }
  .found button.on {
    color: var(--text);
    border-color: var(--border-strong);
  }
  .check {
    flex: none;
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--text-muted);
    border-radius: 5px;
    color: var(--accent);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .pname {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .psize {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
  .psize strong {
    color: var(--warn);
  }
  .how {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  /* Both units the same width, whatever their numbers. */
  .unit .seg > button {
    flex: 1 1 0;
    min-width: 0;
    padding: 0 var(--space-1);
  }
  .notes {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: 14px;
    color: var(--text-muted);
  }
</style>
