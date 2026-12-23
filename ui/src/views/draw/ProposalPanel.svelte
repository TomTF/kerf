<script lang="ts">
  import { tick } from 'svelte';
  /**
   * The proposal beside the canvas (concept 13): what the operator has to tick, sizes that can be
   * changed there, what came from the text, a change in words, and "Verwerfen" or "Übernehmen".
   */
  import Button from '../../lib/components/Button.svelte';
  import Dictate from '../../lib/components/Dictate.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import PhotoBox from './PhotoBox.svelte';
  import { describe, type Item } from '../../lib/assist/describe.svelte';
  import { fieldOf, places, shapeAt, type Field, type Shape } from '../../lib/assist/plan';
  import type { Read, Ref } from '../../lib/assist/said';
  import { num } from '../../lib/i18n/format';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { upperFirst } from '../../lib/i18n/fitting';
  import { sketch } from '../../lib/sketch/sketch.svelte';

  const t = $derived(m().assist);
  const p = $derived(describe.proposal!);

  // A change that did not work is there again to be put right.
  let changing = $state(describe.changing !== null);
  let change = $state(describe.changing ?? '');
  let list: HTMLElement | undefined = $state();
  /** The row whose shapes are lit up on the canvas. */
  let lit = $state<number | null>(null);

  /** The size read from the photo that is being looked at. */
  let picked = $state<string | null>(null);

  /** Sizes the model read wrong, as it read them, with what the photo really says. */
  let fixes = $state<Record<string, string>>({});
  const fixing = $derived(Object.keys(fixes).length > 0);
  const fixed = $derived(fixing && Object.entries(fixes).every(([raw, v]) => v.trim() && v.trim() !== raw));
  /** Sizes with a line of their own under the numbers: the one looked at and all being put right. */
  const opened = $derived(p.read.filter((r) => r.raw === picked || r.raw in fixes));
  function toggleFix(raw: string) {
    if (raw in fixes) delete fixes[raw];
    else {
      // Starts from what was read: "4x ⌀8" says more than "8".
      fixes[raw] = raw;
      changing = false;
    }
  }
  /** The model draws anew: other sizes may hang on the one read wrong. */
  function sendFixes() {
    if (!fixed) return;
    const said = Object.entries(fixes).map(([raw, v]) => t.photo.says(v.trim(), raw));
    fixes = {};
    picked = null;
    describe.change(said.join('\n'));
  }
  /** The field may open below the edge of the list. */
  const focus = (node: HTMLInputElement) => {
    node.focus({ preventScroll: true });
    // A bare number is typed anew, in "4x ⌀9" only a part of it changes.
    node.setSelectionRange(/^\d+([.,]\d+)?$/.test(node.value) ? 0 : node.value.length, node.value.length);
    node.scrollIntoView({ block: 'center' });
  };
  const reveal = (node: HTMLElement) => node.scrollIntoView({ block: 'nearest' });
  let numbers: HTMLElement | undefined = $state();
  async function stopFixing() {
    fixes = {};
    await tick();
    numbers?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }
  /** Why a size is to be checked that nobody gave. */
  const unsaid = $derived(!p.photo ? t.unsaid : p.text ? t.photo.unsaid : t.photo.only);

  const COUNTS: Field[] = ['count', 'columns', 'rows'];
  const ANGLES: Field[] = ['angle', 'start'];

  function shapeName(i: number): string {
    if (i === 0) return t.outline;
    const name = (c: Shape) => (places(c) > 1 ? t.shapes : t.shape)[c.kind];
    const own = name(shapeAt(p.plan, i)!);
    const alike = p.plan.cutouts.flatMap((c, k) => (name(c) === own ? [k + 1] : []));
    return alike.length > 1 ? `${own} ${alike.indexOf(i) + 1}` : own;
  }
  function fieldName(r: Ref): string {
    return p.plan.outline.kind === 'circle' && (r.field === 'x' || r.field === 'y') ? t.fieldRound[r.field] : t.field[r.field];
  }
  const value = (r: Ref) => fieldOf(shapeAt(p.plan, r.shape)!, r.field);
  const unit = (f: Field) => (COUNTS.includes(f) ? '' : ANGLES.includes(f) ? '°' : 'mm');
  function range(f: Field): [number, number] {
    if (COUNTS.includes(f)) return [1, 1000];
    if (ANGLES.includes(f)) return [-360, 360];
    if (f === 'x' || f === 'y' || f === 'dx' || f === 'dy') return [-5000, 5000];
    return [f === 'corner' ? 0 : 0.1, 5000];
  }

  function words({ row, own }: Item): { title: string; why: string; shapes: number[]; ref: Ref | null } {
    if (own && (row.kind === 'assumed' || row.kind === 'unsaid') && row.refs[0]) return { ...words({ row: { kind: 'unsaid', refs: row.refs }, ticked: true }), why: t.byYou };
    switch (row.kind) {
      case 'read':
        return { title: row.raw, why: t.photo.unused, shapes: [], ref: null };
      case 'assumed':
        return { title: row.label, why: row.reason, shapes: row.refs.map((r) => r.shape), ref: row.refs[0] ?? null };
      case 'unsaid': {
        const r = row.refs[0]!;
        return { title: r.field === 'circle' ? upperFirst(t.field.circle) : t.size(row.refs.length > 1 ? t.shapes[shapeAt(p.plan, r.shape)!.kind] : shapeName(r.shape), fieldName(r)), why: unsaid, shapes: row.refs.map((x) => x.shape), ref: r };
      }
      case 'sides':
        return { title: t.sides(shapeName(row.shape), row.values.map((v) => num(v, 1)).join(' · ')), why: unsaid, shapes: [row.shape], ref: null };
      case 'free':
        return { title: t.free(shapeName(row.shape), num(row.w, 1), num(row.h, 1)), why: t.freeWhy, shapes: [row.shape], ref: null };
      case 'skipped':
        return { title: t.skipped(shapeAt(p.plan, row.shape)!.repeat.skip.length), why: unsaid, shapes: [row.shape], ref: null };
      case 'unused':
        return { title: t.unused(row.raw), why: t.unusedWhy, shapes: [], ref: null };
      case 'missing':
        return { title: row.text, why: t.missing, shapes: [], ref: null };
    }
  }

  /** Where a size went: `Loch: Mitte ab links, Mitte ab unten`. */
  function whereOf(refs: Ref[], shapes: number[]): string {
    return shapes
      .map((i) => {
        const fields = refs.filter((r) => r.shape === i).map(fieldName);
        return fields.length ? t.size(shapeName(i), fields.join(', ')) : shapeName(i);
      })
      .join(' · ');
  }

  /** Sizes, a line for each shape: `Löcher: ⌀ 26, Teilkreis ⌀ 240, 7 von 8`. */
  function sizes(refs: Ref[]): string[] {
    const lines = new Map<number, string[]>();
    for (const r of refs) {
      const s = shapeAt(p.plan, r.shape)!;
      const v = num(value(r), 2);
      const of = lines.get(r.shape) ?? [];
      lines.set(r.shape, of);
      if (r.field === 'diameter') of.push(`⌀ ${v}`);
      else if (r.field === 'circle') of.push(`${upperFirst(t.field.circle)} ⌀ ${v}`);
      else if (r.field === 'count') of.push(s.repeat.skip.length ? t.countOf(places(s), s.repeat.count) : `${v}×`);
      else of.push(`${fieldName(r)} ${v}${unit(r.field) === '°' ? '°' : ''}`);
    }
    return [...lines].sort((a, b) => a[0] - b[0]).map(([i, of]) => `${shapeName(i)}: ${of.join(', ')}`);
  }
  const lists = $derived([[t.fromText, sizes(p.said)], [t.follows, sizes(p.follows)]] as const);

  function light(i: number) {
    lit = i;
    picked = null;
    describe.light(words(p.items[i]!).shapes);
  }

  /** A size read from the photo: shows on the canvas where it went, a second tap lets go. */
  function pick(r: Read) {
    lit = null;
    picked = picked === r.raw ? null : r.raw;
    describe.find(picked ? r : null);
  }

  function take() {
    if (describe.left === 0) return describe.take();
    // Leads to the first one open.
    const i = p.items.findIndex((x) => !x.ticked);
    list?.querySelectorAll('.row')[i]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    light(i);
  }

  function send() {
    if (!change.trim()) return;
    describe.change(change);
    changing = false;
    change = '';
  }
</script>

{#snippet wrong(raw: string)}
  <span class="wrong"><Button variant="text" label={raw in fixes ? t.photo.rightLabel(raw) : t.photo.wrongLabel(raw)} onclick={() => toggleFix(raw)}>{raw in fixes ? t.photo.right : t.photo.wrong}</Button></span>
{/snippet}
{#snippet fix(raw: string)}
  <form class="fix" onsubmit={(e) => (e.preventDefault(), sendFixes())}>
    <input bind:value={fixes[raw]} maxlength="40" aria-label={t.photo.really(raw)} placeholder={t.photo.really(raw)} autocomplete="off" use:focus />
  </form>
{/snippet}

<section class="panel" aria-labelledby="proposal-title">
  <header>
    <h2 id="proposal-title">{t.proposal}</h2>
    <span class="err">{t.mayErr}</span>
  </header>
  <!-- Above the list and not in it: the sizes are compared with it. -->
  {#if p.photo}<PhotoBox photo={p.photo} />{/if}
  <ScrollArea>
    {#if p.text}<p class="quote">{p.text}</p>{/if}
    {#if p.items.length}
      <h3>{t.check}</h3>
      <ul class="rows" bind:this={list}>
        {#each p.items as item, i (i)}
          {@const w = words(item)}
          <!-- Touching a row, its size too, shows on the canvas what it is about. -->
          <li class="row" class:lit={lit === i} onfocusin={() => light(i)}>
            <button
              type="button"
              class="tick"
              role="checkbox"
              aria-checked={item.ticked}
              onclick={() => {
                describe.tick(i);
                light(i);
              }}
            >
              <span class="box" class:on={item.ticked} aria-hidden="true">{item.ticked ? '✓' : ''}</span>
              <span class="what"><strong>{w.title}</strong>{#if w.why}<small>{w.why}</small>{/if}</span>
            </button>
            {#if w.ref}
              {@const [min, max] = range(w.ref.field)}
              <span class="size"><NumberField compact label={w.title} sign={w.ref.field === 'diameter' || w.ref.field === 'circle' ? '⌀' : ''} unit={unit(w.ref.field)} int={COUNTS.includes(w.ref.field)} value={value(w.ref)} {min} {max} onchange={(v) => (describe.set(i, v), light(i))} /></span>
            {/if}
            {#if item.row.kind === 'read'}
              {@render wrong(item.row.raw)}
              {#if item.row.raw in fixes}{@render fix(item.row.raw)}{/if}
            {/if}
            {#if describe.refused === i}<p class="refused" role="status">{t.refused}</p>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      {#if !p.read.length}<p class="hint">{t.nothingToCheck}</p>{/if}
    {/if}
    {#if p.read.length}
      <div class="ask">
        <h3 id="read-title">{t.photo.read}</h3>
        <p class="hint">{t.photo.readHint}</p>
      </div>
      <div class="read" role="group" aria-labelledby="read-title" bind:this={numbers}>
        {#each p.read as r (r.raw)}
          <button type="button" class:off={r.raw in fixes} aria-pressed={picked === r.raw} onclick={() => pick(r)}><span>{r.raw}</span></button>
        {/each}
      </div>
      {#each opened as one (one.raw)}
        <div class="row one" use:reveal>
          <span class="what" role="status"><strong>{one.raw}</strong><small>{whereOf(one.refs, one.shapes) || t.photo.drawn}</small></span>
          {@render wrong(one.raw)}
          {#if one.raw in fixes}{@render fix(one.raw)}{/if}
        </div>
      {/each}
    {/if}
    {#each lists as [title, lines] (title)}
      {#if lines.length}
        <h3>{title}</h3>
        <div class="from">{#each lines as line (line)}<p>{line}</p>{/each}</div>
      {/if}
    {/each}
  </ScrollArea>
  <div class="foot">
    {#if fixing}
      <p class="hint">{t.photo.fixHint}</p>
      <div class="pair">
        <Button size="l" onclick={stopFixing}>{m().common.cancel}</Button>
        <Button variant="primary" size="l" disabled={!fixed} onclick={sendFixes}>{t.changeSend}</Button>
      </div>
    {:else if changing}
      <form onsubmit={(e) => (e.preventDefault(), send())}>
        <Dictate>
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={change} maxlength="500" aria-label={t.changeTitle} placeholder={t.changeExample} autocomplete="off" autofocus />
        </Dictate>
        <div class="pair">
          <Button onclick={() => ((changing = false), (describe.changing = null))}>{m().common.cancel}</Button>
          <Button type="submit" variant="primary" disabled={!change.trim()}>{t.changeSend}</Button>
        </div>
      </form>
    {:else}
      <button type="button" class="more" onclick={() => (changing = true)}><strong>{t.changeEntry}</strong><span aria-hidden="true">›</span></button>
      {#if sketch.s.ents.length}<p class="hint">{t.replaces}</p>{/if}
      <div class="pair">
        <Button size="l" onclick={() => describe.drop()}>{t.discard}</Button>
        <Button variant="primary" size="l" stacked state={describe.left ? 'open' : 'ready'} why={describe.left ? t.toCheck(describe.left) : null} onclick={take}>{m().common.apply}</Button>
      </div>
    {/if}
  </div>
</section>

<style>
  .panel {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
  }
  h2,
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .err {
    font-size: 13px;
    color: var(--text-muted);
  }
  .quote {
    margin: 0;
    padding-left: var(--space-3);
    border-left: 3px solid var(--border-strong);
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    border-bottom: 1px solid var(--border);
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 0 var(--space-2);
    border-top: 1px solid var(--border);
  }
  .row.lit {
    background: var(--hover);
  }
  .tick {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 58px;
    padding: var(--space-1) 0;
    background: none;
    border: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .box {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 1.5px solid var(--text-muted);
    border-radius: 6px;
    font-size: 15px;
  }
  .box.on {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .what {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    line-height: 1.3;
  }
  .what strong {
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .what small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .size {
    width: 104px;
  }
  .wrong > :global(.btn) {
    padding: 0 var(--space-2);
    color: var(--text);
    font-size: 14px;
  }
  .fix {
    grid-column: 1 / -1;
    padding: 0 0 var(--space-2) 36px;
  }
  /* The sizes read, close together: 48 px to tap, a line of numbers to see. */
  .read {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    margin: 0 calc(-1 * var(--space-1));
  }
  .read button {
    display: grid;
    place-items: center;
    min-width: var(--touch);
    max-width: 100%;
    min-height: var(--touch);
    padding: 0 var(--space-1);
    background: none;
    border: none;
    color: var(--text);
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .read span {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-m);
    overflow-wrap: anywhere;
  }
  .read button[aria-pressed='true'] span {
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--accent);
  }
  .read .off span {
    color: var(--text-muted);
    text-decoration: line-through;
  }
  .ask {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .one {
    flex: none;
    /* Clear of the edge that fades out. */
    scroll-margin-bottom: 32px;
    min-height: 58px;
    border-top: none;
  }
  .one .fix {
    padding-left: 0;
  }
  .refused {
    grid-column: 1 / -1;
    margin: 0;
    padding: 0 0 var(--space-2) 36px;
    color: var(--warn);
    font-size: 14px;
  }
  .from,
  .hint {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .from p {
    margin: 0 0 var(--space-1);
  }
  .hint {
    color: var(--text-muted);
  }
  .foot,
  form {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  input {
    width: 100%;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--field-border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-size: 15px;
    outline: none;
    user-select: text;
  }
  input::placeholder {
    color: var(--text-muted);
    opacity: 1;
  }
  input:focus {
    border-color: var(--accent);
  }
  .more {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: var(--touch);
    padding: 0;
    background: none;
    border: none;
    color: var(--text);
    font: inherit;
    font-size: 15px;
    cursor: pointer;
  }
  .more strong {
    font-weight: 600;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .pair > :global(.btn) {
    min-width: 0;
    padding: 0 var(--space-2);
  }
  .pair > :global(.btn.open) {
    align-items: center;
  }
</style>
