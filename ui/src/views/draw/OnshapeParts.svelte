<script lang="ts">
  /**
   * The parts and sketches of an Onshape Part Studio as tiles, at the right what is cut of the one
   * tapped. A tap shows, the box ticks.
   */
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import OnshapeCut from './OnshapeCut.svelte';
  import OnshapeFailure from './OnshapeFailure.svelte';
  import StudioPicture from './StudioPicture.svelte';
  import { fmt, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { shapeView } from '../../lib/cam/layout';
  import { plate } from '../../lib/cam/plate.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import type { NextButton } from '../../lib/next-state';
  import { notice } from '../../lib/notice.svelte';
  import { called } from '../../lib/onshape/link';
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import { inView } from '../../lib/when-seen';
  import { isFace, isView, type Item } from '../../lib/onshape/studio.svelte';
  import { facts, thickness, tileNote } from '../../lib/onshape/words';

  let { onfile, error, onopensheet }: { onfile: () => void; error: string | null; onopensheet: () => void } = $props();

  const t = $derived(m().onshape);
  const studio = onshape.studio;
  const from = $derived(studio.from!);
  const sel = $derived(studio.shown);
  const sheet = $derived(plate.thickness);
  let changing = $state(false);

  const groups = $derived(
    studio.page === 'sketches'
      ? [{ name: null, items: studio.drawn }]
      : [
          { name: t.flat, items: studio.flat },
          { name: t.solid, items: studio.solid },
        ].filter((g) => g.items.length),
  );
  const loaded = $derived(studio[studio.page] !== null);
  const piecesOf = (list: Item[]) => list.reduce((n, i) => n + (studio.counts[i.id] ?? 0) * i.cuts.length, 0);
  const tabs = $derived([
    { page: 'parts' as const, name: t.parts, n: piecesOf([...studio.flat, ...studio.solid]) },
    { page: 'sketches' as const, name: t.sketches, n: piecesOf(studio.drawn) },
  ]);

  function back() {
    onshape.stop();
    onshape.clear();
    onshape.view = 'choose';
    if (!onshape.found && !onshape.document) void onshape.documents('');
  }
  function tap(i: Item) {
    studio.show(i.id);
  }
  const toggle = (i: Item) => {
    studio.count(i.id, studio.counts[i.id] ? 0 : 1);
    studio.show(i.id);
  };

  /** Ticked for another sheet. Which one is said if it is not the one at the right, as far as the name fits. */
  const wrong = $derived.by(() => {
    const all = studio.ticked.flatMap((i) => {
      const x = thickness(i.cuts, sheet);
      return x?.wrong ? [{ i, x }] : [];
    });
    if (!all.length) return null;
    const { i, x } = all[0]!;
    if (all.length > 1) return t.otherThickness(all.length);
    if (i.id === sel?.id) return x.text;
    if (i.name.length > 14) return t.otherThickness(1);
    return `${i.name}: ${x.mm === null ? x.text : t.wrongShort(fmt(x.mm), fmt(sheet))}`;
  });
  const next = $derived.by((): NextButton => {
    if (!studio.pieces) return { state: 'locked', why: t.tickFirst };
    // It places all the same: that may be meant.
    return wrong ? { state: 'open', why: wrong } : { state: 'ready', why: null };
  });
  /** Each cut is a part of its own; with several of one they are numbered. */
  const cutsOf = (i: Item) => i.cuts.map((cut, k) => ({ cut, name: i.cuts.length > 1 ? `${i.name} ${k + 1}` : i.name }));

  function add() {
    let placed = 0;
    for (const i of studio.ticked) {
      const n = studio.counts[i.id]!;
      for (const { cut, name } of cutsOf(i)) placed += n - plate.add({ kind: 'custom', shape: structuredClone(cut.shape) }, name, n);
    }
    studio.touched = false;
    showPlaced(placedNote(placed, studio.pieces), placed === studio.pieces, onopensheet);
  }

  let asking = $state<Question | null>(null);
  const pieces = (): Piece[] =>
    studio.ticked.flatMap((i) => cutsOf(i).map(({ cut, name }) => ({ name, template: { kind: 'custom', shape: structuredClone(cut.shape) }, source: { kind: 'onshape', from: structuredClone(from), part: i.id, cut: cut.key, thickness: cut.thickness } })));
  $effect(() => {
    void studio.ticked;
    asking = null;
  });
  function keep() {
    asking = question(pieces(), null);
    if (!asking) save('replace');
  }
  function save(how: 'replace' | 'new') {
    const r = keepParts(pieces(), asking, how);
    asking = null;
    if (r.ok) studio.touched = false;
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
  }
</script>

{#if changing && sel?.part}
  <OnshapeCut item={sel} onclose={() => (changing = false)} />
{:else}
  <section class="studio" aria-label={called(from)}>
    <div class="head">
      <Button variant="text" onclick={back}>‹ {t.back}</Button>
      <h2>{called(from)}</h2>
      <!-- A version never changes. -->
      {#if from.at.kind === 'w'}<Button variant="text" disabled={onshape.busy !== null} onclick={() => onshape.refresh()}>{t.again} ›</Button>{/if}
    </div>
    <div class="two">
      <div class="left">
        <div class="bar">
          <div class="seg" role="group" aria-label={called(from)}>
            {#each tabs as x (x.page)}
              <button type="button" class:sel={studio.page === x.page} aria-pressed={studio.page === x.page} onclick={() => onshape.turn(x.page)}>{x.name}{x.n ? ` · ${x.n}` : ''}</button>
            {/each}
          </div>
          {#if onshape.busy === 'studio'}
            <span class="wait" role="status"><LinkState text={t.loading} tone="busy" /><Button variant="text" onclick={() => onshape.stop()}>{m().common.cancel}</Button></span>
          {:else if studio.items.length}
            <span class="sum">{t.ticked(studio.pieces)}</span>
          {/if}
        </div>
        {#if error}<p class="draw-why">{error}</p>{/if}
        <OnshapeFailure {onfile} />
        {#if studio.lost}<p class="draw-why" role="status">{studio.lost.what === 'part' ? t.lostPart(studio.lost.name, called(from)) : t.lostCut(studio.lost.name)}</p>{/if}
        <div class="tiles">
          {#each groups as g (g.name)}
            {#if g.name}<h3>{g.name}</h3>{/if}
            <ul>
              {#each g.items as i (i.id)}
                {@const on = studio.ticked.includes(i)}
                {@const note = tileNote(i, on, sheet)}
                <li class:sel={sel?.id === i.id} use:inView={sel?.id === i.id}>
                  <button type="button" class="show" class:box={i.cuts.length > 0} aria-pressed={sel?.id === i.id} onclick={() => tap(i)}>
                    <span class="pic"><StudioPicture item={i} ticked={on} /></span>
                    <span class="line">
                      <span class="words"><span class="name">{i.name}</span><span class="note" class:warns={note.warns}>{note.text}</span></span>
                      {#if on && studio.counts[i.id]! > 1}<span class="times">{studio.counts[i.id]}×</span>{/if}
                    </span>
                  </button>
                  {#if i.cuts.length}
                    <button type="button" class="tick" role="checkbox" aria-checked={on} aria-label={t.tick(i.name)} onclick={() => toggle(i)}><span class="check">{on ? '✓' : ''}</span></button>
                  {/if}
                </li>
              {/each}
            </ul>
          {/each}
          {#if loaded && !groups.some((g) => g.items.length)}<p class="say">{studio.page === 'parts' ? t.noParts : t.noSketches}</p>{/if}
        </div>
      </div>

      <div class="side">
        <div class="middle">
          {#if sel && loaded}
            {@const on = studio.ticked.includes(sel)}
            {@const thick = thickness(sel.cuts, sheet)}
            <h2 title={sel.name}>{sel.name}</h2>
            {#if sel.cuts.length}
              <div class="contours" class:many={sel.cuts.length > 1} class:small={sel.part?.kind === 'solid'}>
                {#each sel.cuts as c (c.key)}
                  {@const v = shapeView(c.shape, 0.12)}
                  <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
                {/each}
              </div>
              <p class="facts">{facts(sel)}{#if thick}<br /><span class:warns={thick.wrong && on}>{thick.text}</span>{/if}</p>
            {:else if sel.sketch}
              <div class="contours"><StudioPicture item={sel} /></div>
            {/if}
            {#if sel.part}
              {#if !sel.cuts.length}<p class="say">{t.nothingToCut}</p>
              {:else if sel.cuts.some(isFace)}<p class="say">{t.onlyFaces(sel.cuts.length)}</p>
              {:else if sel.part.kind === 'solid'}<p class="say">{sel.part.proposed?.startsWith('view:') ? t.noFace : t.outlineLead} {t.sheetThick}</p>{/if}
              {#if sel.part.kind === 'solid' && sel.part.cuts.length > 1}
                <Button onclick={() => (changing = true)}>{isView(sel.cuts[0]!) ? t.changeOutline : t.changeFaces}</Button>
              {/if}
              {#each sel.part.notes as n (n)}<p class="say">{t.notes[n]}</p>{/each}
            {:else if sel.sketch?.dxf}
              <p class="say">{t.sketchOpen}</p>
              <Button onclick={() => onshape.repair(sel)}>{t.showGaps} ›</Button>
            {:else}
              <p class="say">{sel.cuts.length ? t.sketchThick : t.sketchUnread}</p>
            {/if}
          {/if}
        </div>
        {#if sel?.cuts.length && loaded && !asking}
          {@const on = studio.ticked.includes(sel)}
          <div class="pair">
            <button type="button" class="also" role="checkbox" aria-checked={on} onclick={() => toggle(sel)}><span>{t.also}</span><span class="check" aria-hidden="true">{on ? '✓' : ''}</span></button>
            <NumberField label={t.count} value={studio.counts[sel.id] ?? 1} none={!on} unit="" min={1} max={200} int onchange={(n) => studio.count(sel.id, n)} />
          </div>
        {/if}
        <div class="foot">
          {#if asking}
            <SaveChoice question={asking} many={pieces().length > 1} onreplace={() => save('replace')} onnew={() => save('new')} oncancel={() => (asking = null)} />
          {/if}
          <div class="go">
            <Button variant="quiet" size="l" label={m().draw.saveToLibrary} disabled={!studio.pieces} onclick={keep}><Icon name="library" size={24} /></Button>
            <Button variant="primary" size="l" stacked state={next.state} why={next.why} warns={next.state === 'open'} onclick={add}>{studio.pieces ? t.toSheet(studio.pieces) : t.toSheetNone}</Button>
          </div>
        </div>
      </div>
    </div>
  </section>
{/if}

<style>
  .studio {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-6) var(--space-4);
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-height: var(--touch);
  }
  .head > :global(.btn),
  .wait > :global(.btn) {
    flex: none;
    padding: 0;
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .two {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--draw-side);
    gap: var(--space-5);
  }
  .left,
  .side,
  .middle {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: var(--touch);
  }
  .bar .seg button {
    flex: 0 0 auto;
    padding: 0 var(--space-4);
    white-space: nowrap;
  }
  .sum {
    font-size: 14px;
    color: var(--text-muted);
  }
  .wait {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
    font-size: 14px;
  }
  .tiles {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-color: var(--rim) transparent;
    padding-bottom: var(--space-4);
  }
  h3 {
    margin: 0 0 var(--space-2);
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  ul {
    list-style: none;
    margin: 0 0 var(--space-4);
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
    gap: var(--space-3);
  }
  li {
    position: relative;
    /* The name of its group stays in sight. */
    scroll-margin-top: 28px;
    min-width: 0;
    background: var(--surface);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
  }
  li:hover {
    border-color: var(--border-strong);
  }
  li.sel {
    background: var(--chosen);
    border-color: var(--accent);
  }
  .show {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    background: none;
    border: none;
    border-radius: inherit;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .pic {
    height: 100px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 38px;
  }
  /* The box lies at the end of this line, its target reaches into the corner. */
  .box .line {
    padding-right: 34px;
  }
  .words {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name,
  .note {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    font-weight: 600;
  }
  .note {
    font-size: 13px;
    color: var(--text-muted);
  }
  .warns {
    font-weight: 600;
    color: var(--warn);
  }
  .times {
    flex: none;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-2);
  }
  .tick {
    position: absolute;
    right: 0;
    bottom: 6px;
    width: var(--touch);
    height: var(--touch);
    display: grid;
    place-items: center;
    padding: 0;
    background: none;
    border: none;
    cursor: pointer;
  }
  .check {
    flex: none;
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--text-muted);
    border-radius: 6px;
    color: var(--accent);
    font-weight: 700;
  }
  .say {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-muted);
  }
  .middle {
    flex: 1;
    overflow-y: auto;
    scrollbar-color: var(--rim) transparent;
  }
  .middle > :global(*) {
    flex: none;
  }
  .middle h2 {
    min-height: var(--touch);
    line-height: var(--touch);
  }
  .contours {
    height: 190px;
  }
  .contours.many {
    height: auto;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .contours > :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
    background: var(--canvas);
    border-radius: var(--radius-m);
  }
  .contours.many > :global(svg) {
    height: 140px;
  }
  .contours path {
    fill: var(--sheet);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .facts {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .pair {
    flex: none;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  /* Like the field beside it. */
  .also {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--field-border);
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    cursor: pointer;
  }
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  .go {
    display: grid;
    grid-template-columns: var(--touch-l) minmax(0, 1fr);
    gap: var(--space-2);
  }
  .go > :global(.btn) {
    min-width: 0;
  }
  .go > :global(.btn:first-child) {
    padding: 0;
  }
  @media (max-height: 740px) {
    .pic {
      height: 84px;
    }
    .contours {
      height: 150px;
    }
    .contours.small {
      height: 104px;
    }
    .contours.many {
      height: auto;
    }
    .contours.many > :global(svg) {
      height: 88px;
    }
  }
</style>
