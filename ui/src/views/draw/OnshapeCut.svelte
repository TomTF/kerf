<script lang="ts">
  /**
   * What is cut of a part in space: flat faces, tapped on the part or in the list, or its outline
   * from one side. Nothing changes before the button below.
   */
  import { untrack } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import SolidView from '../../lib/components/SolidView.svelte';
  import { contourBox, shapeView } from '../../lib/cam/layout';
  import type { Cut } from '../../lib/cam/types';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { onshape } from '../../lib/onshape/onshape.svelte';
  import { axes, corner, normalOf, samePlate, STRAIGHT, type Eye } from '../../lib/onshape/solid-picture';
  import { isFace, isView, type Item } from '../../lib/onshape/studio.svelte';
  import { cutFacts, sizeOf } from '../../lib/onshape/words';

  let { item, onclose }: { item: Item; onclose: () => void } = $props();
  const t = $derived(m().onshape);
  /** That many faces in the list, no edges of plates; those chosen besides. All can be tapped on the part. */
  const LISTED = 6;
  const EDGE = 0.15;

  const part = $derived(item.part!);
  const faces = $derived(part.cuts.filter(isFace));
  const views = $derived(part.cuts.filter(isView));
  const idOf = (key: string) => key.slice(5);

  // What it was at the start; the page is closed before another part shows.
  const start = untrack(() => item.cuts);
  let byFace = $state(untrack(() => (start[0] ? isFace(start[0]) : faces.length > 0)));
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
  const chosen = $derived(byFace ? picked : view ? [view] : []);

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
    onshape.studio.choose(item.id, part.cuts.filter((c) => chosen.includes(c.key)).map((c) => c.key));
    if (!onshape.studio.counts[item.id]) onshape.studio.count(item.id, 1);
    onclose();
  }
  const hint = $derived(!byFace && view ? t.outlineHint(t.views[idOf(view) as 'top'], !!shown?.shape.holes.length) : missed ? t.notThis : behind ? `${t.turnHint} ${t.behind}` : t.turnHint);
</script>

<section class="cut" aria-label={item.name}>
  <div class="head">
    <Button variant="text" onclick={onclose}>‹ {t.back}</Button>
    <h2>{item.name}</h2>
  </div>
  <div class="two">
    <div class="big">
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
    </div>

    <div class="side">
      <div class="middle">
        {#if faces.length && views.length}
          <div class="seg" role="group" aria-label={item.name}>
            <button type="button" class:sel={byFace} aria-pressed={byFace} onclick={() => (byFace = true)}>{t.facesTab}</button>
            <button type="button" class:sel={!byFace} aria-pressed={!byFace} onclick={() => (byFace = false)}>{t.outline}</button>
          </div>
        {/if}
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
      </div>
      <div class="foot">
        <Button variant="primary" size="l" stacked state={chosen.length ? 'ready' : 'locked'} why={chosen.length ? null : t.faceFirst} onclick={take}>{!byFace ? t.takeOutline : picked.length ? t.takeFaces(picked.length) : t.takeNone}</Button>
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
    .contour {
      height: 92px;
    }
    .pic {
      height: 46px;
    }
  }
</style>
