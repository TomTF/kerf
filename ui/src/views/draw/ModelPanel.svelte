<script lang="ts">
  /**
   * The parts and sketches of the open 3D model as tiles, at the right what is cut of the one tapped.
   * A tap shows, the box ticks. Where it came from says FilePanel.svelte, with what only that can do.
   */
  import type { Snippet } from 'svelte';
  import BendDrawing from '../../lib/components/BendDrawing.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import LinkState from '../../lib/components/LinkState.svelte';
  import LongName from '../../lib/components/LongName.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import ModelCut from './ModelCut.svelte';
  import ModelPicture from './ModelPicture.svelte';
  import { fmt, past, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { shapeView } from '../../lib/cam/layout';
  import { plate } from '../../lib/cam/plate.svelte';
  import { lands } from '../../lib/lands';
  import { m } from '../../lib/i18n/i18n.svelte';
  import type { NextButton } from '../../lib/next-state';
  import { notice } from '../../lib/notice.svelte';
  import { inView } from '../../lib/when-seen';
  import { nameOf, sourceOf } from '../../lib/models/from';
  import { isFace, isUnfold, isView, model, type Item, type Page } from '../../lib/models/parts.svelte';
  import { templateOf } from '../../lib/models/bending.svelte';
  import { facts, thickness, tileNote } from '../../lib/models/words';

  interface Props {
    /** The way back to where it was chosen from. */
    onback?: () => void;
    /** Where that is, if it has a name. */
    backTo?: string;
    /** Where the file is from, and of when. */
    about?: string;
    /** At the right of the name: other ways on. */
    ways: Snippet;
    /** What went wrong. */
    trouble: Snippet;
    /** Shows the sketches; without it the model has none. */
    onturn?: (page: Page) => void;
    /** What is being waited for, and how to call it off. */
    waiting?: { text: string; stop: () => void } | null;
    /** An open sketch goes on as a drawing with gaps. */
    onrepair?: (item: Item) => void;
    onopensheet: () => void;
  }
  let { onback, backTo, about = '', ways, trouble, onturn, waiting = null, onrepair, onopensheet }: Props = $props();

  const t = $derived(m().models);
  const studio = model;
  const from = $derived(studio.from!);
  const name = $derived(nameOf(from));
  const sel = $derived(studio.shown);
  const sheet = $derived(plate.thickness);
  let changing = $state(false);
  /** Bent sheet that Kerf cannot lay flat, and why: that says already that only a side of it is cut. */
  const folded = $derived(sel?.part?.notes.filter((n) => n.startsWith('bent')) ?? []);

  const groups = $derived(
    studio.page === 'sketches'
      ? [{ name: null, all: false, items: studio.drawn }]
      : [
          { name: t.flat, all: true, items: studio.flat },
          { name: t.solid, all: false, items: studio.solid },
        ].filter((g) => g.items.length),
  );
  const loaded = $derived(studio[studio.page] !== null);
  const piecesOf = (list: Item[]) => list.reduce((n, i) => n + (studio.counts[i.id] ?? 0) * i.cuts.length, 0);
  const tabs = $derived([
    { page: 'parts' as const, name: t.parts, n: piecesOf([...studio.flat, ...studio.solid]) },
    { page: 'sketches' as const, name: t.sketches, n: piecesOf(studio.drawn) },
  ]);

  /** From this many parts on they can be ticked and cleared at once; what is cut of a 3D part is to be looked at first. */
  const MANY = 5;
  function tickAll(items: Item[], n: number) {
    for (const i of items) if (i.cuts.length && !studio.counts[i.id] === n > 0) studio.count(i.id, n);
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

  const add = () => onTable.start(place, past.want);
  function place() {
    let placed = 0;
    for (const i of studio.ticked) {
      const n = studio.counts[i.id]!;
      for (const { cut, name } of cutsOf(i)) placed += n - plate.add(templateOf(cut), name, n, 0, sourceOf(structuredClone(from), i.id, cut));
    }
    studio.touched = false;
    showPlaced(placedNote(placed, studio.pieces), placed === studio.pieces, onopensheet);
  }

  let asking = $state<Question | null>(null);
  const pieces = (): Piece[] =>
    studio.ticked.flatMap((i) => cutsOf(i).map(({ cut, name }) => ({ name, template: templateOf(cut), source: sourceOf(structuredClone(from), i.id, cut) })));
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
  <ModelCut item={sel} onclose={() => (changing = false)} {onopensheet} />
{:else}
  <section class="studio" aria-label={name}>
    <div class="head">
      {#if onback}<Button variant="text" onclick={onback}>‹ {backTo ?? t.back}</Button>{/if}
      <h2 use:lands title={name}>{name}{#if !onturn && studio.pieces}<span class="sum beside">{t.ticked(studio.pieces)}</span>{/if}</h2>
      {#if about}<span class="about">{about}</span>{/if}
      {@render ways()}
    </div>
    <div class="two">
      <div class="left">
        {#if onturn}
          <div class="bar">
            <div class="seg" role="group" aria-label={name}>
              {#each tabs as x (x.page)}
                <button type="button" class:sel={studio.page === x.page} aria-pressed={studio.page === x.page} onclick={() => onturn(x.page)}>{x.name}{x.n ? ` · ${x.n}` : ''}</button>
              {/each}
            </div>
            {#if waiting}
              <span class="wait" role="status"><LinkState text={waiting.text} tone="busy" /><Button variant="text" onclick={waiting.stop}>{m().common.cancel}</Button></span>
            {:else if studio.pieces}
              <span class="sum">{t.ticked(studio.pieces)}</span>
            {/if}
          </div>
        {/if}
        {@render trouble()}
        {#if studio.lost}<p class="draw-why" role="status">{studio.lost.what === 'part' ? t.lostPart(studio.lost.name, name) : t.lostCut(studio.lost.name)}</p>{/if}
        <div class="tiles">
          {#each groups as g (g.name)}
            {#if g.name}
              <div class="group">
                <h3>{g.name}</h3>
                {#if g.items.length >= MANY}
                  {#if g.all && g.items.some((i) => i.cuts.length && !studio.counts[i.id])}<Button variant="text" onclick={() => tickAll(g.items, 1)}>{t.all}</Button>{/if}
                  {#if g.items.some((i) => studio.counts[i.id])}<Button variant="text" onclick={() => tickAll(g.items, 0)}>{t.none}</Button>{/if}
                {/if}
              </div>
            {/if}
            <ul>
              {#each g.items as i (i.id)}
                {@const on = studio.ticked.includes(i)}
                {@const note = tileNote(i, on, sheet)}
                <li class:sel={sel?.id === i.id} use:inView={sel?.id === i.id}>
                  <button type="button" class="show" class:box={i.cuts.length > 0} aria-pressed={sel?.id === i.id} onclick={() => tap(i)}>
                    <span class="pic"><ModelPicture item={i} ticked={on} /></span>
                    <span class="line">
                      <span class="words"><span class="name"><LongName name={i.name} /></span><span class="note" class:warns={note.warns}>{note.text}</span></span>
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
            <h2 title={sel.name}><LongName name={sel.name} /></h2>
            {#if sel.cuts.length}
              <div class="contours" class:many={sel.cuts.length > 1} class:small={sel.part?.kind === 'solid' || !!sel.part?.notes.length}>
                {#each sel.cuts as c (c.key)}
                  {#if c.bent}
                    <div class="flat"><BendDrawing shape={c.shape} info={c.bent} /></div>
                  {:else}
                    {@const v = shapeView(c.shape, 0.12)}
                    <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
                  {/if}
                {/each}
              </div>
              <p class="facts">{facts(sel)}{#if thick}<br /><span class:warns={thick.wrong && on}>{thick.text}</span>{/if}{sel.cuts[0]!.bent ? ` · ${t.bends(sel.cuts[0]!.bent.bends.length)}` : ''}</p>
            {:else if sel.sketch}
              <div class="contours"><ModelPicture item={sel} /></div>
            {/if}
            {#if sel.part}
              {#if !sel.cuts.length}<p class="say">{t.nothingToCut}</p>
              {:else if sel.cuts.some(isFace)}{#if !folded.length}<p class="say">{t.onlyFaces(sel.cuts.length)}</p>{/if}
              {:else if isView(sel.cuts[0]!)}<p class="say">{sel.part.proposed?.startsWith('view:') ? t.noFace : t.outlineLead} {t.sheetThick}</p>{/if}
              {#if sel.part.cuts.length > 1}
                <Button onclick={() => (changing = true)}>{sel.cuts.some(isUnfold) ? t.showUnfolded : sel.cuts[0] && isView(sel.cuts[0]) ? t.changeOutline : t.changeFaces}</Button>
              {/if}
              {#each sel.part.notes as n (n)}<p class="say">{t.notes[n]}</p>{/each}
            {:else if sel.sketch?.dxf && onrepair}
              <p class="say">{t.sketchOpen}</p>
              <Button onclick={() => onrepair(sel)}>{t.showGaps} ›</Button>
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
  .about {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    color: var(--text-muted);
  }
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
  .sum.beside {
    margin-left: var(--space-4);
    font-weight: 400;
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
  .group {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin-bottom: var(--space-2);
  }
  .group > :global(.btn) {
    margin: calc(-1 * var(--space-3)) 0;
    padding: 0;
  }
  h3 {
    flex: 1;
    margin: 0;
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
  .contours > :global(svg),
  .flat {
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
