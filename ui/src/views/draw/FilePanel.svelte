<script lang="ts">
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import OnshapeFailure from './OnshapeFailure.svelte';
  import OnshapePicker from './OnshapePicker.svelte';
  import DrawingView from '../../lib/components/DrawingView.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import SpotList from '../../lib/components/SpotList.svelte';
  import { fmt, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { confirmSize, drawing, drawingSize, openDrawing, partNames, rereadDrawing, resizeDrawing, sameSheet, setInch, sizeAsMm, sizeIn, spotAt, takeAsMm } from '../../lib/cam/file.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { contourBox } from '../../lib/cam/layout';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import type { NextButton } from '../../lib/next-state';
  import { m } from '../../lib/i18n/i18n.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let error = $state<string | null>(null);
  const t = $derived(m().draw.file);
  const to = $derived(m().onshape);
  void onshape.look();

  async function open(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    attempt(openDrawing, file.name, await file.text());
    // Read: it shows. If not, the reason does, beside what was open.
    onshape.stop();
    onshape.open = false;
  }

  /** Runs a change of the drawing; if it cannot be read, the reason shows and all stays. */
  function attempt<A extends unknown[]>(f: (...a: A) => void, ...a: A) {
    error = null;
    try {
      f(...a);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  $effect(() => {
    if (plate.ready) rereadDrawing();
  });

  /** Those from Onshape have their own names. */
  const names = $derived(drawing.from && drawing.result ? partNames(drawing.result.parts) : null);
  /** Name a part of the drawing gets on the sheet and in the list. */
  const partName = (i: number) => {
    if (names) return names[i]!;
    const file = drawing.file ?? t.defaultName;
    return drawing.result && drawing.result.parts.length === 1 ? file : `${file} ${i + 1}`;
  };

  const missingIn = (it: { holes: number; missing: number }) => (it.holes ? t.spots.missing(it.missing) : t.spots.missingWhat(it.missing, 0));
  /** From Onshape: how thick the part is, and whether it is made for another sheet. */
  const sheetOf = (p: { thickness?: number | null; bent?: boolean }) => ({
    thick: !drawing.from ? null : p.thickness == null ? to.unknown : to.thick(fmt(p.thickness)),
    unknown: !!drawing.from && p.thickness == null,
    other: p.thickness != null && !sameSheet(p.thickness, plate.thickness) ? p.thickness : null,
    bent: p.bent ?? false,
  });
  const facts = $derived.by(() => {
    const r = drawing.result;
    if (!r) return null;
    const items = r.parts.map((p, i) => {
      const box = contourBox(p.shape.outer);
      return { i, size: `${fmt(box.maxX)} × ${fmt(box.maxY)} mm`, holes: p.shape.holes.length, missing: p.missing ?? 0, ...sheetOf(p) };
    });
    return { items, ...drawingSize(r) };
  });
  /** Under the drawing: its size, and of a single part the holes, so it needs no list. */
  const sizeText = $derived.by(() => {
    const r = drawing.result;
    if (!facts || !r || (!r.parts.length && !r.missingParts)) return '';
    // Laid side by side by Kerf: together they have no size of their own.
    if (drawing.from && facts.items.length > 1) return '';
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
  /** Ticked parts for another sheet than the one set in Schneiden. */
  const wrongSheet = $derived.by(() => {
    const others = (facts?.items ?? []).filter((it) => drawing.on[it.i] && it.other !== null).map((it) => it.other!);
    if (!others.length) return facts?.items.some((it) => drawing.on[it.i] && it.unknown) ? to.unknown : null;
    const sheet = fmt(plate.thickness);
    return others.every((x) => sameSheet(x, others[0]!)) ? to.wrongSheet(fmt(others[0]!), sheet) : to.wrongSheets(sheet);
  });
  const next = $derived.by((): NextButton => {
    if (drawing.result?.parts.length === 0) return { state: 'locked', why: drawing.result.missingParts ? t.spots.repairFirst : t.spots.nothingClosed };
    if (!chosen) return { state: 'locked', why: t.nonePicked };
    if (drawing.svg?.size === 'ask') return { state: 'open', why: t.sizeFirst };
    // It places all the same: what is missing may be meant.
    if (missing ?? wrongSheet) return { state: 'open', why: missing ?? wrongSheet };
    return { state: 'ready', why: null };
  });

  /** "Aufs Blech"; with the size open it leads to the question instead. */
  function go() {
    if (drawing.svg?.size !== 'ask') return add();
    askBox?.scrollIntoView({ block: 'nearest' });
    askBox?.querySelector('button')?.focus();
  }

  function add() {
    const r = drawing.result;
    if (!r) return;
    let placed = 0;
    let wanted = 0;
    r.parts.forEach((p, i) => {
      if (!drawing.on[i]) return;
      wanted += drawing.count;
      placed += drawing.count - plate.add({ kind: 'custom', shape: p.shape }, partName(i), drawing.count);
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
    const file = drawing.file ?? undefined;
    const from = $state.snapshot(drawing.from);
    return r.parts.flatMap((p, i) =>
      drawing.on[i] ? [{ name: partName(i), template: { kind: 'custom', shape: $state.snapshot(p.shape) }, source: from && p.id ? { kind: 'onshape', from, part: p.id, thickness: p.thickness ?? null } : { kind: 'dxf', file } }] : [],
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

<input bind:this={fileInput} type="file" accept=".dxf,.svg" hidden onchange={open} />

{#if onshape.open}
  <OnshapePicker onfile={() => fileInput?.click()} {error} />
{:else if drawing.result && facts}
  <div class="draw-grid side-foot two">
    <section class="draw-preview pic" aria-label={t.drawing(drawing.file ?? '')}>
      <DrawingView result={drawing.result} on={drawing.on} label={t.drawing(drawing.file ?? '')} size={sizeText} missing={sizeMissing ? missingIn(sizeMissing) : null} />
    </section>

    <div class="side">
      <div class="head">
        <h2 title={drawing.file}>{drawing.file}</h2>
        {#if !onshape.hint}<Button variant="text" onclick={() => fileInput?.click()}>{t.openOther} ›</Button>{/if}
      </div>
      {#if onshape.hint}
        <!-- Both ways to other parts; of a Part Studio also the way to its state of now. -->
        <div class="ways">
          {#if drawing.from}
            {@const from = drawing.from}
            {#if onshape.busy}
              <LinkState text={to.fetching} tone="busy" />
              <Button variant="text" onclick={() => onshape.stop()}>{m().common.cancel}</Button>
            {:else}
              <!-- A version never changes. -->
              {#if from.at.kind === 'w'}<Button variant="text" onclick={() => onshape.get(from)}>{to.again} ›</Button>{/if}
              <Button variant="text" onclick={() => onshape.show()}>{to.otherPart} ›</Button>
            {/if}
          {:else}
            <Button variant="text" onclick={() => fileInput?.click()}>{to.otherFile} ›</Button>
            <Button variant="text" onclick={() => onshape.show()}>{to.from} ›</Button>
          {/if}
        </div>
        {#if drawing.from && onshape.failure}
          <OnshapeFailure onfile={() => fileInput?.click()} />
        {:else if drawing.from && onshape.lost && !chosen}
          <p class="draw-why" role="status">{to.lost(onshape.lost, drawing.file ?? '')}</p>
        {/if}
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
        {#if !drawing.from && !drawing.result.parts.length && !drawing.result.missingParts}<p class="how">{t.spots.nothingHow}</p>{/if}

        {#if drawing.result.warnings.length}
          <ul class="draw-warnings">
            {#each drawing.result.warnings as w (w)}<li>{w}</li>{/each}
          </ul>
        {/if}

        {#snippet notes()}
          <ul class="notes">
            {#each drawing.result?.notes ?? [] as n (n)}<li>{n}</li>{/each}
          </ul>
        {/snippet}
        <!-- From Onshape: parts that are not in the list below. -->
        {#if drawing.from && drawing.result.notes.length}{@render notes()}{/if}
        {#if (facts.items.length > 1 || drawing.from) && !spotAt()}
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
                  <span class="pname">{names ? (names.length > 1 ? `${it.i + 1} · ${names[it.i]}` : names[it.i]) : t.part(it.i + 1)}</span>
                  <span class="psize">{it.size}{it.holes ? ` · ${m().draw.holes(it.holes)}` : ''}{#if it.missing}{it.holes ? ', ' : ' · '}<strong>{missingIn(it)}</strong>{/if}</span>
                </span>
                {#if it.thick}
                  <span class="sheet"><span class:other={(it.other !== null || it.unknown) && drawing.on[it.i]}>{it.thick}</span>{#if it.bent}<span>{to.bent}</span>{/if}</span>
                {/if}
              </button>
            </li>
          {/each}
        </ul>
        {/if}
        <!-- What was put right without asking. -->
        {#if !drawing.from && drawing.result.notes.length && !spotAt()}{@render notes()}{/if}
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
        {#if wrongSheet && !asking}<div class="ways"><Button variant="text" onclick={onopensheet}>{to.changeSheet} ›</Button></div>{/if}
        <Button variant="primary" size="l" stacked state={next.state} why={next.why} warns={next.why === (missing ?? wrongSheet)} onclick={go}>{m().draw.toSheet}</Button>
      </div>
    </div>
  </div>
{:else}
  <div class="empty">
    <p class="lead">{t.lead}</p>
    <p class="draw-size">{t.about}</p>
    <span class="gap" aria-hidden="true"></span>
    <div class="start" class:both={onshape.available}>
      <Button variant="primary" size="l" disabled={!plate.ready} onclick={() => fileInput?.click()}>{t.open}</Button>
      {#if onshape.available}<Button size="l" disabled={!plate.ready} onclick={() => onshape.show()}>{to.from}</Button>{/if}
    </div>
    {#if error}<p class="draw-why">{error}</p>{/if}
    {#if !error}<p class="aside">{t.program}{#if !onshape.available}<br />{to.inApp}{/if}</p>{/if}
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
  /* Two ways to begin, equally wide. */
  .start.both {
    display: grid;
    grid-template-columns: repeat(2, minmax(200px, 1fr));
    gap: var(--space-3);
  }
  .ways {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--touch);
    margin-top: calc(-1 * var(--space-2));
    font-size: 14px;
    color: var(--text-2);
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
  /* For which sheet it is, at the right edge. */
  .sheet {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-muted);
  }
  .sheet .other {
    font-weight: 600;
    color: var(--warn);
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
