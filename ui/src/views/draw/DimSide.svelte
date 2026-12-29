<script lang="ts">
  /**
   * The side column while a size is open (Design-Konzept 22): what it is, the number, the keys,
   * and below them the ways to measure it, or what stands in the way of the number.
   */
  import Button from '../../lib/components/Button.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import KeyGrid from '../../lib/components/KeyGrid.svelte';
  import { keyOf } from '../../lib/keypad';
  import { decimalSign, num } from '../../lib/i18n/format';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { dimming } from '../../lib/sketch/dimming.svelte';
  import { shown, type Choice } from '../../lib/sketch/measure';
  import { places } from '../../lib/sketch/sizes';
  import { entity, type Con } from '../../lib/sketch/model';
  import { sketch } from '../../lib/sketch/sketch.svelte';

  let { describe }: { describe: (c: Con) => string } = $props();

  const t = $derived(m().draw.sketch.dim);
  const d = dimming;
  const title = $derived(d.between.length ? t.whichTitle : d.gauge ? d.called(d.gauge) : d.targets.length ? d.name(d.targets[0]!) : '');
  const unit = $derived(d.degrees ? '°' : 'mm');
  const held = $derived(d.id === null ? undefined : sketch.s.cons.find((c) => c.id === d.id));
  /** From a photo and not checked yet: right as it is, or typed anew. */
  const photo = $derived(held?.from === 'photo');
  const sources = $derived((d.derived ?? []).flatMap((id) => sketch.s.cons.find((c) => c.id === id) ?? []));
  const sized = $derived(sources.some((c) => 'value' in c));
  const same = $derived(d.gauge?.kind === 'radius' ? places(sketch.s, d.gauge.e) : 1);

  function valueOf(c: Con): string {
    if (!('value' in c)) return '';
    const v = num(shown(sketch.s, c), 1);
    if (c.kind === 'radius') return `${entity(sketch.s, c.e)?.kind === 'circle' ? '⌀' : 'R'}${v}`;
    return c.kind === 'angle' || c.kind === 'between' ? `${v}°` : v;
  }

  type Way = { name: string; value: string | null; on: boolean; go: () => void };
  const way = (name: string, to: Partial<Choice>, on: boolean, go: () => void): Way => {
    const v = d.value4(to);
    return { name, value: v === null ? null : `${num(v, 1)}${d.degrees ? '°' : ''}`, on, go };
  };
  /** "Waagrecht · Senkrecht · Direkt" with what each measures now. */
  const dirs = $derived.by((): Way[] => {
    if (d.pair?.kind !== 'spots') return [];
    return (['x', 'y', 'd'] as const).map((dir) => way(t.dir[dir], { dir }, d.choice.dir === dir, () => d.setDir(dir)));
  });
  /** To the middle or the rim, or the angle inside or outside. */
  const ends = $derived.by((): Way[] => {
    if (d.pair?.kind === 'angle') return t.sides.map((name, i) => way(name, { outer: i === 1 }, d.choice.outer === (i === 1), () => d.setOuter(i === 1)));
    if (!d.pair?.rims) return [];
    return (d.pair.rims === 2 ? t.rims2 : t.rims1).map((name, i) => way(name, { rim: i === 1 }, d.choice.rim === (i === 1), () => d.setRim(i === 1)));
  });

  function onkeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey || target?.closest('input, textarea, [role="dialog"]')) return;
    const k = keyOf(e.key, decimalSign());
    if (k) d.key(k);
    // On a button Enter presses that button; on the keys and the ways to measure it takes the number typed.
    else if (e.key === 'Enter' && (target?.tagName !== 'BUTTON' || (d.typed && !target.closest('.pair, .rows, header')))) d.apply();
    else if (e.key === 'Escape') d.reset();
    else return;
    e.preventDefault();
  }
</script>

<svelte:window {onkeydown} />

{#snippet row(c: Con, word: string, go: () => void)}
  <button type="button" class="row" onclick={go}>
    {#if 'value' in c}<b>{valueOf(c)}</b><span>{d.called(c, true)}</span>{:else}<span>{describe(c)}</span>{/if}
    <span class="go">{word} <span aria-hidden="true">›</span></span>
  </button>
{/snippet}

{#snippet segments(ways: Way[], label: string, two: boolean)}
  <div class="seg" role="radiogroup" aria-label={label} style:grid-template-columns="repeat({ways.length}, 1fr)">
    {#each ways as w (w.name)}
      <button type="button" role="radio" aria-checked={w.on} class:on={w.on} disabled={!w.on && w.value === null} onclick={w.go}>
        {w.name}{#if two || (!w.on && w.value === null)}<small class:word={w.value === null}>{w.value ?? t.overlapShort}</small>{/if}
      </button>
    {/each}
  </div>
{/snippet}

<section class="dim" aria-label={title}>
  <header>
    <h2>{title}</h2>
    {#if d.id !== null}<button type="button" class="remove" onclick={() => d.remove()}>{t.remove}</button>{/if}
  </header>

  {#if d.between.length}
    <div class="rows">
      {#each d.between as id (id)}
        <button type="button" class="row" onclick={() => d.take(id)}><span>{d.name(id)}</span><span class="go" aria-hidden="true">›</span></button>
      {/each}
    </div>
    <span class="gap"></span>
    <Button size="l" onclick={() => d.reset()}>{t.cancel}</Button>
  {:else if !d.gauge}
    <p>{t.cornerWhat}</p>
    <span class="gap"></span>
    <Button size="l" onclick={() => d.reset()}>{t.cancel}</Button>
  {:else if d.derived}
    {@const now = num(d.now, 1)}
    <output class="fixed">{now}<small>{unit}</small></output>
    <ScrollArea>
      <div class="why-fixed">
        {#if dirs.length}{@render segments(dirs, title, true)}{/if}
        {#if ends.length}{@render segments(ends, title, d.degrees)}{/if}
        <p>{sized ? t.follows(sources.length, now) : t.followsCons}</p>
        <div class="rows">
          {#each sources as c (c.id)}{@render row(c, 'value' in c ? t.drop : t.loosen, () => d.free(c))}{/each}
        </div>
      </div>
    </ScrollArea>
    <div class="pair">
      <Button size="l" onclick={() => d.reset()}>{t.close}</Button>
      <Button size="l" onclick={() => d.setBracket(!d.bracket)}>{d.bracket ? t.noBrackets : t.inBrackets}</Button>
    </div>
  {:else}
    <output class="entry" class:bad={!!d.failed}>
      <span class="was">{d.id === null ? m().draw.sketch.walk.drawn(num(d.now, d.degrees ? 1 : 0)) : t.now(num(d.now, 2))}</span>
      <span>{d.typed ? d.entry.text : ''}<i aria-hidden="true"></i><small>{unit}</small></span>
    </output>
    <KeyGrid onkey={(k) => d.key(k)} />
    <ScrollArea>
      <div class="below">
        {#if d.failed}
          <p class="why" role="status">{d.failed.length ? t.notWith(d.text) : t.notAtAll(d.text)}</p>
          <div class="rows">
            {#each d.failed as c (c.id)}{@render row(c, 'value' in c ? t.change : t.loosen, () => d.change(c))}{/each}
          </div>
        {:else}
          {#if dirs.length}{@render segments(dirs, title, true)}{/if}
          {#if ends.length}{@render segments(ends, title, d.degrees)}{/if}
          {#if same > 1}<p>{entity(sketch.s, d.gauge.e)?.kind === 'circle' ? m().photo.sameHoles(same) : m().photo.sameRounds(same)}</p>{/if}
        {/if}
      </div>
    </ScrollArea>
    <div class="pair">
      <Button size="l" onclick={() => d.reset()}>{d.id !== null && !d.typed ? t.close : t.cancel}</Button>
      {#if photo && !d.typed && held}
        <Button size="l" variant="primary" onclick={() => (sketch.confirm(`c${held.id}`), d.reset())}>{m().photo.fits(valueOf(held))}</Button>
      {:else}
        <Button size="l" variant="primary" disabled={!d.typed || !d.good || !!d.failed} onclick={() => d.apply()}>{t.take}</Button>
      {/if}
    </div>
  {/if}
</section>

<style>
  .dim {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  header {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 28px;
  }
  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--text-muted);
  }
  /* As high as a finger, without taking that height from the column. */
  .remove {
    flex: none;
    min-height: var(--touch);
    margin: -10px 0;
    padding: 0;
    background: none;
    border: none;
    color: var(--text);
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
  }
  .entry {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 60px;
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--accent);
    border-radius: var(--radius-s);
    font-family: var(--font-mono);
    font-size: 24px;
  }
  .entry.bad {
    border-color: var(--warn);
  }
  .entry span {
    display: inline-flex;
    align-items: center;
  }
  .entry .was {
    font-family: var(--font-ui);
    font-size: 15px;
    color: var(--text-muted);
  }
  /* The cursor: what is typed goes in here. */
  .entry i {
    width: 2px;
    height: 28px;
    margin-left: 3px;
    background: var(--accent);
  }
  .entry small,
  .fixed small {
    margin-left: var(--space-2);
    font-size: 16px;
    color: var(--text-2);
  }
  .fixed {
    flex: none;
    font-family: var(--font-mono);
    font-size: 30px;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .why {
    color: var(--warn);
  }
  .gap {
    flex: 1;
  }
  /* What is said or offered to the number changes; field, keys and buttons stay where they are. */
  .below {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .why-fixed {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .seg {
    flex: none;
    display: grid;
    gap: 2px;
    padding: 2px;
    background: var(--band);
    border-radius: var(--radius-s);
  }
  .seg button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: var(--touch);
    min-width: 0;
    padding: 0 2px;
    background: none;
    border: 1px solid transparent;
    border-radius: 6px;
    color: var(--text-2);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.25;
    cursor: pointer;
  }
  .seg small {
    font-family: var(--font-mono);
    font-size: 13px;
    font-weight: 500;
  }
  .seg small.word {
    font-family: inherit;
  }
  .seg button.on {
    background: var(--band-on);
    border-color: var(--border-strong);
    color: var(--text);
  }
  .seg button:disabled {
    opacity: var(--dim);
    cursor: default;
  }
  .rows {
    display: flex;
    flex-direction: column;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: 0;
    background: none;
    border: none;
    border-bottom: 1px solid var(--border);
    color: var(--text-2);
    font: inherit;
    font-size: 14px;
    text-align: left;
    cursor: pointer;
  }
  .row b {
    min-width: 52px;
    font-family: var(--font-mono);
    font-size: 16px;
    font-weight: 500;
    color: var(--text);
  }
  .row .go {
    flex: none;
    margin-left: auto;
    font-weight: 600;
    color: var(--text);
  }
  .pair {
    flex: none;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  @media (max-height: 720px) {
    .dim {
      --touch-l: 50px;
    }
    .entry {
      min-height: 52px;
    }
  }
</style>
