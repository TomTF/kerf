<script lang="ts">
  import AddBar from '../../lib/components/AddBar.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import Card from '../../lib/components/Card.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import PartsView from '../../lib/components/PartsView.svelte';
  import { drawing, fmt, placedNote, showPlaced } from '../../lib/cam/draw.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { contourBox } from '../../lib/cam/layout';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import { cam } from '../../lib/cam/wasm';
  import { locale, m } from '../../lib/i18n/i18n.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let fileInput: HTMLInputElement | undefined = $state();
  let error = $state<string | null>(null);

  async function open(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = null;
    try {
      const source = await file.text();
      const result = cam.dxf(source);
      drawing.file = file.name.replace(/\.dxf$/i, '');
      drawing.source = source;
      drawing.lang = locale.lang;
      drawing.result = result;
      drawing.on = result.parts.map(() => true);
      drawing.count = 1;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
  }

  // The warnings and the unit come in the language the file was read in: read it again after a switch.
  $effect(() => {
    if (!drawing.source || !plate.ready || drawing.lang === locale.lang) return;
    try {
      drawing.result = cam.dxf(drawing.source);
    } catch {
      // Read before, so it reads again; should it not, the old texts stay.
    }
    drawing.lang = locale.lang;
  });

  /** Name a part of the drawing gets on the sheet and in the list. */
  const partName = (i: number) => {
    const file = drawing.file ?? m().draw.dxf.defaultName;
    return drawing.result && drawing.result.parts.length === 1 ? file : `${file} ${i + 1}`;
  };

  const facts = $derived.by(() => {
    const r = drawing.result;
    if (!r || r.parts.length === 0) return null;
    let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const items = r.parts.map((p, i) => {
      const box = contourBox(p.shape.outer);
      b = { minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y), maxX: Math.max(b.maxX, p.x + box.maxX), maxY: Math.max(b.maxY, p.y + box.maxY) };
      return { i, size: `${fmt(box.maxX)} × ${fmt(box.maxY)}`, holes: p.shape.holes.length };
    });
    return { items, w: b.maxX - b.minX, h: b.maxY - b.minY };
  });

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
    return r.parts.flatMap((p, i) =>
      drawing.on[i] ? [{ name: partName(i), template: { kind: 'custom', shape: $state.snapshot(p.shape) }, source: { kind: 'dxf', file } }] : [],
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
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
  }
</script>

<input bind:this={fileInput} type="file" accept=".dxf" hidden onchange={open} />

{#if drawing.result && facts}
  <div class="draw-grid two">
    <section class="draw-preview" aria-label={m().draw.dxf.drawing(drawing.file ?? '')}>
      <PartsView parts={drawing.result.parts} on={drawing.on} label={m().draw.dxf.drawing(drawing.file ?? '')} />
      <p class="draw-size">{drawing.file} · {fmt(facts.w)} × {fmt(facts.h)} mm · {m().draw.dxf.unit(drawing.result.unit)}</p>
    </section>

    <Card title={m().draw.dxf.fromDrawing}>
      {#if drawing.result.warnings.length}
        <ul class="draw-warnings">
          {#each drawing.result.warnings as w (w)}<li>{w}</li>{/each}
        </ul>
      {/if}
      <ul class="found">
        {#each facts.items as it (it.i)}
          <li>
            <button type="button" class:on={drawing.on[it.i]} aria-pressed={drawing.on[it.i]} onclick={() => (drawing.on[it.i] = !drawing.on[it.i])}>
              <span class="check" aria-hidden="true">{drawing.on[it.i] ? '✓' : ''}</span>
              <span class="pname">{partName(it.i)}</span>
              <span class="psize">{it.size}{it.holes ? ` · ${m().draw.holes(it.holes)}` : ''}</span>
            </button>
          </li>
        {/each}
      </ul>
      <Button onclick={() => fileInput?.click()}>{m().draw.dxf.openOther}</Button>
      {#if error}<p class="draw-why">{error}</p>{/if}
      <AddBar>
        <!-- No name here (the file's): "In Bibliothek" as the library symbol beside the count. -->
        <div class="draw-namerow">
          <NumberField label={m().draw.dxf.countEach} value={drawing.count} unit="" min={1} max={200} int onchange={(v) => (drawing.count = v)} />
          <Button variant="quiet" label={m().draw.saveToLibrary} disabled={!drawing.on.some(Boolean) || !!asking} onclick={keep}><Icon name="library" size={22} /></Button>
        </div>
        {#if asking}
          <SaveChoice question={asking} many={pieces().length > 1} onreplace={() => save('replace')} onnew={() => save('new')} oncancel={() => (asking = null)} />
        {/if}
        <Button variant="primary" size="l" disabled={!drawing.on.some(Boolean)} onclick={add}>{m().draw.toSheet}</Button>
      </AddBar>
    </Card>
  </div>
{:else}
  <div class="empty">
    <p class="lead">{m().draw.dxf.lead}</p>
    <p class="draw-size">{m().draw.dxf.about}</p>
    <span class="gap" aria-hidden="true"></span>
    <Button variant="primary" size="l" disabled={!plate.ready} onclick={() => fileInput?.click()}>{m().draw.dxf.open}</Button>
    {#if error}<p class="draw-why">{error}</p>{/if}
  </div>
{/if}

<style>
  .two {
    grid-template-columns: minmax(300px, 1fr) var(--draw-side);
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
  .lead {
    margin: 0;
    font-size: 18px;
    color: var(--text);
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
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0 var(--space-3);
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
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--border-strong);
    border-radius: 5px;
    color: var(--accent);
  }
  .pname {
    flex: 1;
    text-align: left;
  }
  .psize {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
</style>
