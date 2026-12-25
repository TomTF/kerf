<script lang="ts">
  /**
   * What is cut of a part in space: a bent sheet laid flat, flat faces, tapped on the part or in
   * the list, or its outline from one side. Which of them changes only with the button below.
   */
  import { untrack } from 'svelte';
  import BendSide from './BendSide.svelte';
  import StripPicture from './StripPicture.svelte';
  import StripSide from './StripSide.svelte';
  import BendDrawing from '../../lib/components/BendDrawing.svelte';
  import Button from '../../lib/components/Button.svelte';
  import SolidView from '../../lib/components/SolidView.svelte';
  import { contourBox, shapeView } from '../../lib/cam/layout';
  import { fmt, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { plate as sheet } from '../../lib/cam/plate.svelte';
  import type { Cut } from '../../lib/cam/types';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { num } from '../../lib/i18n/format';
  import { bending, measuredK, possible, stripLength, stripTemplate } from '../../lib/models/bending.svelte';
  import { sameSheet } from '../../lib/models/names';
  import type { NextButton } from '../../lib/next-state';
  import { axes, corner, normalOf, samePlate, STRAIGHT, type Eye, telling } from '../../lib/models/solid-picture';
  import { isFace, isUnfold, isView, laid, model, type Item } from '../../lib/models/parts.svelte';
  import { cutFacts, sizeOf } from '../../lib/models/words';

  let { item, onclose, onopensheet }: { item: Item; onclose: () => void; onopensheet: () => void } = $props();
  const t = $derived(m().models);
  /** That many faces in the list, no edges of plates; those chosen besides. All can be tapped on the part. */
  const LISTED = 6;
  const EDGE = 0.15;

  const part = $derived(item.part!);
  const faces = $derived(part.cuts.filter(isFace));
  const views = $derived(part.cuts.filter(isView));
  const flat = $derived(part.cuts.find(isUnfold));
  const unfolded = $derived(flat ? laid(part, flat) : null);
  const idOf = (key: string) => key.slice(5);

  // What it was at the start; the page is closed before another part shows.
  const start = untrack(() => item.cuts);
  type Mode = 'unfold' | 'face' | 'view';
  const modeOf = (c: Cut): Mode => (isUnfold(c) ? 'unfold' : isFace(c) ? 'face' : 'view');
  let mode = $state<Mode>(untrack(() => (start[0] ? modeOf(start[0]) : flat ? 'unfold' : faces.length ? 'face' : 'view')));
  const byFace = $derived(mode === 'face');
  const modes = $derived([...(flat ? [{ mode: 'unfold' as const, name: t.unfoldTab }] : []), ...(faces.length ? [{ mode: 'face' as const, name: t.facesTab }] : []), ...(views.length ? [{ mode: 'view' as const, name: t.outline }] : [])]);
  let picked = $state(start.filter(isFace).map((c) => c.key));
  let view = $state(start.find(isView)?.key ?? untrack(() => views[0]?.key) ?? null);
  /** The face at the right. */
  let last = $state(untrack(() => start.find(isFace)?.key ?? faces[0]?.key ?? null));
  const eyeFor = (key: string | null): Eye => corner(part.mesh && key ? normalOf(part.mesh, idOf(key)) : null);
  let eye = $state(untrack(() => eyeFor(last)));
  let missed = $state(false);

  const area = (c: Cut) => {
    const b = contourBox(c.shape.outer);
    return (b.maxX - b.minX) * (b.maxY - b.minY);
  };
  const plate = (a: Cut, b: Cut) => part.mesh !== null && samePlate(part.mesh, idOf(a.key), idOf(b.key), a.thickness);
  /** Of the two sides of a plate one is enough: the one chosen, else the first. */
  const spare = (f: Cut, i: number) => faces.some((g, k) => plate(f, g) && area(g) >= 0.8 * area(f) && (picked.includes(g.key) || k < i));
  const listed = $derived(faces.filter((f, i) => picked.includes(f.key) || (area(f) >= EDGE * area(faces[0]!) && !spare(f, i))).filter((f, i) => i < LISTED || picked.includes(f.key)));
  const behind = $derived(part.mesh !== null && picked.some((k) => {
    const n = normalOf(part.mesh!, idOf(k));
    const to = axes(eye).n;
    return n !== null && n[0] * to[0] + n[1] * to[1] + n[2] * to[2] < 0.01;
  }));
  const shown = $derived(byFace ? faces.find((f) => f.key === last) : views.find((v) => v.key === view));
  const chosen = $derived(mode === 'unfold' ? ['unfold'] : byFace ? picked : view ? [view] : []);

  function toggle(key: string) {
    const on = !picked.includes(key);
    const f = faces.find((x) => x.key === key)!;
    // The other side of the same plate goes: it would be cut twice.
    picked = on ? [...picked.filter((k) => !plate(f, faces.find((x) => x.key === k)!)), key] : picked.filter((k) => k !== key);
    last = key;
  }
  /** From the list: turned so that it is seen; a chosen one goes only when it was seen already. */
  function fromList(key: string) {
    missed = false;
    if (picked.includes(key) && last !== key) last = key;
    else toggle(key);
    eye = eyeFor(key);
  }
  function tap(face: string | null) {
    if (!byFace || face === null) return;
    const key = `face:${face}`;
    missed = !faces.some((f) => f.key === key);
    if (!missed) toggle(key);
  }
  function take() {
    model.choose(item.id, part.cuts.filter((c) => chosen.includes(c.key)).map((c) => c.key));
    if (!model.counts[item.id]) model.count(item.id, 1);
    onclose();
  }
  /** The test strip for bends of this radius is open. */
  let strip = $state<number | null>(null);
  const begun = $derived(strip !== null && part.bent ? bending.strip(part.bent.thickness, strip) : null);
  const k = $derived(begun && part.bent ? measuredK(begun, part.bent.thickness, strip!) : null);
  const back = () => (strip === null ? onclose() : (strip = null));
  function stripToSheet() {
    const long = stripLength(part.bent!.thickness, strip!);
    if (!begun) bending.setStrip(part.bent!.thickness, strip!, { long, a: null, b: null });
    const missing = sheet.add(stripTemplate(long), t.bend.strip.name, 1);
    showPlaced(missing ? placedNote(0, 1) : t.bend.strip.onSheet, !missing, onopensheet);
  }
  function keepK() {
    bending.setFactor(part.bent!.thickness, strip!, k!, 'measured');
    bending.setStrip(part.bent!.thickness, strip!, null);
    strip = null;
  }
  const next = $derived.by((): NextButton & { text: string; run: () => void } => {
    if (strip !== null && part.bent) {
      const thick = part.bent.thickness;
      if (k !== null) return { state: possible(k) ? 'ready' : 'locked', why: possible(k) ? null : t.bend.strip.check, text: possible(k) ? t.bend.strip.keep(num(k, 2)) : t.bend.strip.keepNone, run: keepK };
      if (begun) return { state: 'locked', why: t.bend.strip.type, text: t.bend.strip.keepNone, run: keepK };
      const right = sameSheet(thick, sheet.thickness);
      return { state: right ? 'ready' : 'open', why: right ? null : t.wrongSheet(fmt(thick), fmt(sheet.thickness)), text: t.bend.strip.toSheet, run: stripToSheet };
    }
    const text = mode === 'unfold' ? t.takeUnfold : !byFace ? t.takeOutline : picked.length ? t.takeFaces(picked.length) : t.takeNone;
    return { state: chosen.length ? 'ready' : 'locked', why: chosen.length ? null : t.faceFirst, text, run: take };
  });
  const hint = $derived(!byFace && view ? t.outlineHint(t.views[idOf(view) as 'top'], !!shown?.shape.holes.length) : missed ? t.notThis : behind ? `${t.turnHint} ${t.behind}` : t.turnHint);
</script>

<section class="cut" aria-label={item.name}>
  <div class="head">
    <Button variant="text" onclick={back}>‹ {t.back}</Button>
    <h2>{strip === null ? item.name : `${item.name} · ${t.bend.strip.name}`}</h2>
  </div>
  <div class="two">
    <div class="big">
      {#if strip !== null && part.bent}
        <div class="space"><StripPicture thickness={part.bent.thickness} radius={strip} label={t.bend.strip.name} /></div>
        <p>{t.bend.strip.hint}</p>
      {:else if mode === 'unfold' && unfolded}
        <div class="space">
          {#if unfolded.bent}<BendDrawing shape={unfolded.shape} info={unfolded.bent} measures label={item.name} />{/if}
        </div>
        <p>{t.bend.hint[bending.mark]}</p>
      {:else}
        {#if part.mesh}
          <div class="space">
            {#if byFace}
              <SolidView mesh={part.mesh} {eye} chosen={picked.map(idOf)} steady label={item.name} onturn={(e) => (eye = e)} onpick={tap} />
            {:else if view && shown}
              <SolidView mesh={part.mesh} eye={STRAIGHT[view]!} rim={shown.shape} label={item.name} />
            {/if}
          </div>
        {/if}
        <p class:missed role="status">{part.mesh ? hint : t.noMesh}</p>
      {/if}
    </div>

    <div class="side">
      <div class="middle">
        {#if strip !== null && part.bent}
          <StripSide sheet={part.bent} radius={strip} {k} onagain={begun ? stripToSheet : undefined} />
        {:else}
          {#if modes.length > 1}
            <div class="seg" role="group" aria-label={item.name}>
              {#each modes as x (x.mode)}<button type="button" class:sel={mode === x.mode} aria-pressed={mode === x.mode} onclick={() => (mode = x.mode)}>{x.name}</button>{/each}
            </div>
          {/if}
          {#if mode === 'unfold' && unfolded && part.bent}
            <BendSide sheet={part.bent} cut={unfolded} onmeasure={(r) => (strip = r)} />
            {#if part.mesh}
              <div class="done"><span><SolidView mesh={part.mesh} eye={telling(part.mesh)} /></span><p class="say">{t.bend.done}</p></div>
            {/if}
          {:else}
            <p class="say">{byFace ? t.facesLead : t.outlineLead}</p>
            {#if shown}
              {@const v = shapeView(shown.shape, 0.12)}
              <svg class="contour" viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
              <p class="facts">{cutFacts(shown)}</p>
            {/if}
            <h3>{!byFace ? t.seenFrom : picked.length ? t.facesChosen(picked.length) : t.largest}</h3>
            <ul>
              {#each byFace ? listed : views as c (c.key)}
                {@const on = chosen.includes(c.key)}
                {@const v = shapeView(c.shape, 0.1)}
                <li>
                  <button type="button" class:sel={byFace ? last === c.key : on} aria-pressed={on} onclick={() => (byFace ? fromList(c.key) : (view = c.key))}>
                    {#if byFace}<span class="check" aria-hidden="true">{on ? '✓' : ''}</span>{/if}
                    <span class="pic">
                      {#if byFace && part.mesh}
                        <SolidView mesh={part.mesh} eye={eyeFor(c.key)} chosen={[idOf(c.key)]} />
                      {:else}
                        <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
                      {/if}
                    </span>
                    <span class="where">{byFace ? (c.side ? t.sides[c.side] : '') : t.views[idOf(c.key) as 'top']}</span>
                    {#if byFace}<small>{sizeOf(c).replace(' mm', '')}</small>{/if}
                  </button>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </div>
      <div class="foot">
<Button variant="primary" size="l" stacked state={next.state} why={next.why} warns={next.state === 'open'} onclick={next.run}>{next.text}</Button>
      </div>
    </div>
  </div>
</section>

<style>
  .cut {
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
  .head > :global(.btn) {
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
  .big {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--canvas);
    border-radius: var(--radius-l);
  }
  .space {
    flex: 1;
    min-height: 0;
    padding: var(--space-4) var(--space-4) 0;
  }
  .big p {
    margin: auto 0 0;
    padding: var(--space-3) var(--space-4) var(--space-4);
    font-size: 14px;
    text-align: center;
    color: var(--text-2);
  }
  .big p.missed {
    color: var(--warn);
  }
  .side,
  .middle {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .middle {
    flex: 1;
    overflow-y: auto;
    scrollbar-color: var(--rim) transparent;
  }
  .middle > * {
    flex: none;
  }
  .say,
  .facts {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-muted);
  }
  .facts {
    color: var(--text-2);
  }
  .contour {
    display: block;
    width: 100%;
    height: 128px;
    background: var(--canvas);
    border-radius: var(--radius-m);
  }
  path {
    fill: var(--sheet);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
  }
  li button {
    position: relative;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    padding: var(--space-2);
    background: var(--surface);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  li button.sel {
    background: var(--chosen);
    border-color: var(--accent);
  }
  .pic {
    width: 100%;
    height: 62px;
  }
  .pic svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .where {
    font-weight: 600;
  }
  li small {
    font-size: 12.5px;
    white-space: nowrap;
    color: var(--text-muted);
  }
  .done {
    display: grid;
    grid-template-columns: 84px 1fr;
    align-items: center;
    gap: var(--space-3);
  }
  .done > span {
    height: 64px;
  }
  .check {
    position: absolute;
    z-index: 1;
    right: 6px;
    top: 6px;
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--text-muted);
    border-radius: 5px;
    background: var(--surface);
    color: var(--accent);
    font-weight: 700;
  }
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  @media (max-height: 740px) {
    .done {
      display: none;
    }
    .contour {
      height: 92px;
    }
    .pic {
      height: 46px;
    }
  }
</style>
