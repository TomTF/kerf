<script lang="ts">
  /** Zeichnen › Foto, the column beside the photo: what was found, the thickness, one size to check, and what is unsure. */
  import Button from '../../lib/components/Button.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import SwitchRow from '../../lib/components/SwitchRow.svelte';
  import { num } from '../../lib/i18n/format';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { PENS, photo, SHEET_RANGE, SHEET_W, type Pen, type Unsure } from '../../lib/photo/photo.svelte';
  import { boxOf, type Look } from '../../lib/photo/shapes';

  let { zoom = $bindable(null) }: { zoom?: Unsure | null } = $props();
  const t = $derived(m().photo);

  let width: NumberField | undefined = $state();
  let thick: NumberField | undefined = $state();
  /** The group whose cutouts are listed one by one. */
  let opened = $state<number | null>(null);
  let refused = $state(false);
  $effect(() => {
    void [photo.read, photo.off];
    refused = false;
  });

  const v = (mm: number) => num(mm, 1);
  const size = (look: Look, w: number, h: number) => (look === 'circle' ? `⌀ ${v(w)}` : `${v(w)} × ${v(h)}`);
  const outer = $derived(photo.read!.found[0]!);
  const count = (look: Look, n: number) => (look === 'circle' ? t.holes(n) : look === 'slot' ? t.slots(n) : t.cuts(n));
  const fine = $derived.by(() => {
    const [o, hole] = [photo.fine!.found[0]!, photo.fine!.found.find((f, i) => i > 0 && f.look === 'circle')];
    return [size(o.look, o.w, o.h), hole && size('circle', hole.w, hole.h)].filter(Boolean).join(' · ');
  });
  const place = (x: number, y: number) => [x && (x < 0 ? t.side.left : t.side.right), y && (y < 0 ? t.side.below : t.side.above)].filter(Boolean).join(' ') || t.side.middle;
  /** Several rows of one cutout each would read alike: then where it lies says which. */
  const rowName = (look: Look, of: number[]) => {
    const alike = photo.groups.filter((g) => g.of.length === 1 && (g.look === 'circle') === (look === 'circle') && (g.look === 'slot') === (look === 'slot'));
    if (of.length > 1 || alike.length < 2) return count(look, of.length);
    const [a, b] = [boxOf(photo.part!.shapes[of[0]!]!.edge), boxOf(photo.part!.shapes[0]!.edge)];
    const third = (v: number) => (v < 1 / 3 ? -1 : v > 2 / 3 ? 1 : 0);
    return `${t.one[look]} ${place(third(((a.minX + a.maxX) / 2 - b.minX) / (b.maxX - b.minX)), third(((a.minY + a.maxY) / 2 - b.minY) / (b.maxY - b.minY)))}`;
  };
  const what = $derived(outer.look === 'circle' ? t.diameter : t.width);

  const where = (s: Unsure) => `${s.hole ? t.one[photo.read?.found.find((f) => f.of === s.shape)?.look ?? 'circle'] : t.edge} ${place(s.x, s.y)}`;

  const next = $derived(photo.open === 'thick' ? { state: 'open' as const, why: t.noThick } : photo.open === 'spots' ? { state: 'open' as const, why: t.lookAt(photo.left.length) } : { state: 'ready' as const, why: null });
  function go() {
    if (photo.open === 'thick') {
      photo.mending = false;
      zoom = null;
      // The field is there once the page has changed back.
      requestAnimationFrame(() => thick?.open());
    } else if (photo.open === 'spots') {
      photo.mending = true;
      zoom = photo.left[0]!;
    } else if (!photo.use()) refused = true;
  }
  function pass(s: Unsure) {
    photo.pass(s);
    zoom = null;
  }
  const PEN = Object.keys(PENS) as Pen[];
</script>

{#snippet kind()}
  <div class="seg" role="group" aria-label={t.kind}>
    <button type="button" class:sel={!photo.pen} aria-pressed={!photo.pen} disabled={photo.busy} onclick={() => photo.setPen(null)}>{t.part}</button>
    <button type="button" class:sel={!!photo.pen} aria-pressed={!!photo.pen} disabled={photo.busy} onclick={() => photo.pen ?? photo.setPen('ballpoint')}>{t.pen}</button>
  </div>
{/snippet}
{#snippet go2(words: string, on: () => void)}
  <button type="button" class="way" onclick={on}><span>{words}</span><i aria-hidden="true">›</i></button>
{/snippet}

<header>
  <h2>{photo.mending ? (photo.spots.length ? t.placesTitle : t.adjustTitle) : photo.pen ? t.kind : photo.open || photo.firm ? t.foundTitle : t.controlTitle}</h2>
  {#if photo.mending}<Button variant="text" onclick={() => ((photo.mending = false), (zoom = null))}>‹ {t.back}</Button>{/if}
</header>
<ScrollArea>
  {#if photo.mending}
    {#if photo.spots.length}
      <ul class="rows">
        {#each photo.spots as s, i (i)}
          <li class:done={photo.passed(s)}>
            <button type="button" class="place" class:sel={zoom === s} aria-pressed={zoom === s} onclick={() => (zoom = zoom === s ? null : s)}><b>{i + 1}</b><span>{where(s)}</span></button>
            {#if photo.passed(s)}<span class="tick">{t.ok} ✓</span>{:else}<Button onclick={() => pass(s)}>{t.ok}</Button>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p>{t.noPlaces}</p>
    {/if}
    {#if !photo.pen}
      <div>
        {@render go2(t.penTip, () => photo.reset())}
        <p>{t.penHint}</p>
      </div>
    {/if}
    <h3>{t.everywhere}</h3>
    <div class="pair">
      <Button disabled={photo.busy} onclick={() => photo.widen(-1)}>{t.tighter}</Button>
      <Button disabled={photo.busy} onclick={() => photo.widen(1)}>{t.wider}</Button>
    </div>
    <h3>{t.kind}</h3>
    {@render kind()}
  {:else if photo.open === 'thick'}
    <p class="all">{t.openings(photo.read!.found.length - 1)}</p>
    <NumberField bind:this={thick} label={t.thick} value={0} ask={t.enter} missing min={0} max={50} onchange={(mm) => photo.setThick(mm)} />
    <p>{t.thickHint}</p>
    {@render go2(t.wrong, () => (photo.mending = true))}
    {@render go2(t.other, () => photo.reset())}
  {:else}
    {#if photo.pen}
      {@render kind()}
      <h3>{t.penTitle}</h3>
      <div class="seg" role="group" aria-label={t.penTitle}>
        {#each PEN as p (p)}<button type="button" class:sel={photo.pen === p} aria-pressed={photo.pen === p} disabled={photo.busy} onclick={() => photo.setPen(p)}>{t.pens[p]}</button>{/each}
      </div>
    {/if}
    {#if photo.open !== 'spots'}
    {#if !photo.firm && photo.pen}<h3>{t.controlTitle}</h3>{/if}
    <NumberField bind:this={width} label={what} value={Math.round(photo.width * 10) / 10} about={!photo.firm} min={1} max={5000} onchange={(mm) => photo.measure(mm)} />
    {#if !photo.firm}
      <div class="pair">
        <Button onclick={() => photo.confirm()}>{t.fits(v(photo.width))}</Button>
        <Button onclick={() => width?.open()}>{t.differs}</Button>
      </div>
    {/if}
    {#if photo.sheet === null && !photo.firm}
      <!-- Printed a little smaller, every size would be too large: said until sheet or part was measured. -->
      <NumberField label={t.sheet} value={SHEET_W} ask={t.enter} missing min={SHEET_RANGE[0]} max={SHEET_RANGE[1]} onchange={(mm) => photo.setSheet(mm)} />
      <p>{t.sheetHint(SHEET_W)}</p>
    {/if}
    {/if}
    {#if photo.pen || (!photo.firm && !photo.open)}<h3>{t.foundTitle}</h3>{/if}
    <ul class="rows">
      <li><span class="grow">{t.outline}</span><span class="v">{size(outer.look, outer.w, outer.h)}</span></li>
      {#each photo.groups as g, i (i)}
        {@const on = g.of.filter((o) => !photo.off.has(o)).length}
        <li>
          <button type="button" class="tickrow" role="checkbox" aria-checked={on === g.of.length ? true : on ? 'mixed' : false} onclick={() => photo.toggle(g.of)}>
            <span class="box" class:on={on > 0} aria-hidden="true">{on === g.of.length ? '✓' : on ? '–' : ''}</span>
            <span class="grow">{rowName(g.look, g.of)}</span>
            <span class="v">{size(g.look, g.w, g.h)}</span>
          </button>
          {#if g.of.length > 1}
            <button type="button" class="fold" class:up={opened === i} aria-expanded={opened === i} aria-label={t.each(count(g.look, g.of.length))} onclick={() => (opened = opened === i ? null : i)}>▾</button>
          {/if}
        </li>
        {#if opened === i && g.of.length > 1}
          {#each g.of as o, j (o)}
            <li class="in">
              <button type="button" class="tickrow" role="checkbox" aria-checked={!photo.off.has(o)} onclick={() => photo.toggle([o])}>
                <span class="box" class:on={!photo.off.has(o)} aria-hidden="true">{photo.off.has(o) ? '' : '✓'}</span>
                <span class="grow">{t.one[g.look]} {j + 1}</span>
              </button>
            </li>
          {/each}
        {/if}
      {/each}
    </ul>
    {#if !photo.pen}
      <NumberField label={t.thick} value={photo.thick ?? 0} min={0} max={50} onchange={(mm) => photo.setThick(mm)} />
    {/if}
    <SwitchRow plain label={t.half} hint={t.asMeasured(fine)} on={photo.half} onchange={(on) => (photo.half = on)} />
    {#if photo.read!.beside}<p>{t.beside(photo.read!.beside)}</p>{/if}
    {@render go2(t.wrong, () => (photo.mending = true))}
    {@render go2(t.other, () => photo.reset())}
  {/if}
</ScrollArea>
<div class="foot">
  {#if refused}<p class="warn" role="status">{t.noFit}</p>{/if}
  <Button variant="primary" size="l" stacked state={next.state} why={next.why} disabled={photo.busy} onclick={go}>{t.use}</Button>
</div>

<style>
  header {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 24px;
  }
  header :global(.btn) {
    margin: -12px calc(-1 * var(--space-4)) -12px 0;
  }
  h2,
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  h3 {
    margin-top: var(--space-1);
  }
  p {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.45;
  }
  .all {
    color: var(--text);
    font-size: 16px;
  }
  .warn {
    color: var(--warn);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .seg {
    flex: none;
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 52px;
  }
  li + li {
    border-top: 1px solid var(--border);
  }
  li.in {
    padding-left: 34px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .v {
    font-family: var(--font-mono);
    font-weight: 600;
    white-space: nowrap;
  }
  .tickrow,
  .place {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: 0;
    background: none;
    border: none;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .box {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 1.5px solid var(--rim);
    border-radius: 6px;
    color: var(--accent);
    font-weight: 700;
    font-size: 15px;
  }
  .fold {
    flex: none;
    width: var(--touch);
    min-height: var(--touch);
    margin-right: calc(-1 * var(--space-3));
    padding: 0;
    background: none;
    border: none;
    color: var(--accent);
    font-size: 18px;
    cursor: pointer;
  }
  .fold.up {
    transform: scaleY(-1);
  }
  .place b {
    flex: none;
    width: 20px;
    font-family: var(--font-mono);
  }
  .place.sel span {
    font-weight: 600;
    color: var(--accent);
  }
  .done .place {
    color: var(--text-muted);
  }
  .tick {
    color: var(--ok);
    font-weight: 600;
    font-size: 14px;
  }
  .way {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: var(--touch);
    padding: 0;
    background: none;
    border: none;
    color: var(--text);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .way i {
    color: var(--accent);
    font-style: normal;
  }
  .foot {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
</style>
