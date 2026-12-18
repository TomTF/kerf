<script lang="ts">
  import { tick } from 'svelte';
  import AddBar from '../../lib/components/AddBar.svelte';
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SaveChoice from '../../lib/components/SaveChoice.svelte';
  import SketchCanvas from '../../lib/components/SketchCanvas.svelte';
  import TextField from '../../lib/components/TextField.svelte';
  import { fmt, origin, placedNote, showPlaced, sketchOut } from '../../lib/cam/draw.svelte';
  import { notice } from '../../lib/notice.svelte';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import { cam } from '../../lib/cam/wasm';
  import { tooClose } from '../../lib/cam/layout';
  import { between, entity, gap, legs, length, possible, radius, slope, sweep, toSegments, type Con, type ConKind, type Ent, type GapKind, type Sketch } from '../../lib/sketch/model';
  import { sketch, type SizeField, type SizeTap, type Tool } from '../../lib/sketch/sketch.svelte';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let canvas: SketchCanvas | undefined = $state();
  /** Saving asks first when it would overwrite a library entry. */
  let asking = $state<Question | null>(null);
  /** The size fields, to open one when its size is tapped on the canvas. */
  const fields = $state<Partial<Record<SizeField, NumberField>>>({});

  async function tapSize(t: SizeTap) {
    sketch.pick(t.ids);
    await tick();
    fields[t.field]?.open();
  }

  /** A new start: saving no longer offers to overwrite the library entry. */
  function clear() {
    sketch.clear();
    origin.sketch = null;
  }

  let side: HTMLDivElement | undefined = $state();

  /** Selects the next entity that is not fully defined, with its fields in view. */
  function showFree() {
    const at = sketch.sel.length === 1 ? sketch.free.indexOf(sketch.sel[0]!) : -1;
    const next = sketch.free[(at + 1) % sketch.free.length];
    if (next === undefined) return;
    sketch.tool = 'select';
    sketch.pick([next]);
    side?.scrollTo({ top: 0 });
  }

  const TOOLS: { tool: Tool; name: string }[] = [
    { tool: 'select', name: 'Auswählen' },
    { tool: 'line', name: 'Linie' },
    { tool: 'rect', name: 'Rechteck' },
    { tool: 'circle', name: 'Kreis' },
    { tool: 'arc', name: 'Bogen' },
  ];

  const made = $derived.by(() => {
    if (!plate.ready || sketch.s.ents.length === 0) return null;
    try {
      return { result: cam.sketch(toSegments(sketch.s)) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
  const result = $derived(made && 'result' in made ? made.result : null);
  const why = $derived(made && 'error' in made ? made.error : null);
  const name = $derived((sketchOut.name || 'Skizze').trim());

  $effect(() => {
    void sketch.s;
    asking = null;
  });

  const sel = $derived(sketch.sel.map((id) => entity(sketch.s, id)).filter((e): e is Ent => !!e));
  const one = $derived(sel.length === 1 ? sel[0] : undefined);
  /** Two lines: the angle between them, at their corner when they meet. */
  const pair = $derived.by(() => {
    const [e, f] = sel;
    if (sel.length !== 2 || e?.kind !== 'line' || f?.kind !== 'line') return null;
    const [p, , r] = legs(e, f);
    return { e, f, corner: p === r, ...between(sketch.s, e, f) };
  });
  /** Two elements: the distance between them, where there is one. */
  const dist = $derived.by(() => {
    const [e, f] = sel;
    const g = sel.length === 2 && e && f ? gap(sketch.s, e, f) : null;
    return g && e && f ? { e, f, ...g } : null;
  });
  const GAP_NAME: Record<GapKind, string> = { centres: 'Abstand der Mitten', 'centre-line': 'Abstand Mitte–Linie', lines: 'Abstand' };
  /** What a distance condition measures, by the kinds of its elements. */
  function gapName(c: Con): string {
    const e = entity(sketch.s, c.e);
    const f = 'f' in c ? entity(sketch.s, c.f) : undefined;
    const lines = (e?.kind === 'line' ? 1 : 0) + (f?.kind === 'line' ? 1 : 0);
    return GAP_NAME[lines === 0 ? 'centres' : lines === 1 ? 'centre-line' : 'lines'];
  }
  const deg = (v: number) => `${fmt(v)}°`;
  /** Two lines meeting at a corner can only be parallel by folding onto each other: not offered. */
  const can = $derived(possible(sketch.s, sketch.sel).filter((k) => !(k === 'parallel' && pair?.corner)));
  const rounds = $derived(sel.length > 0 && sel.every((e) => e.kind !== 'line'));

  const conName = (k: ConKind): string =>
    ({
      horizontal: 'Waagrecht',
      vertical: 'Senkrecht',
      length: 'Länge',
      radius: 'Radius',
      angle: 'Winkel',
      between: 'Winkel',
      equal: rounds ? 'Gleich groß' : 'Gleich lang',
      parallel: 'Parallel',
      perpendicular: 'Rechtwinklig',
      tangent: 'Berührend',
      distance: 'Abstand',
    })[k];

  /** Conditions on the selected elements. */
  const onSel = $derived(sketch.s.cons.filter((c) => sketch.sel.includes(c.e) || ('f' in c && sketch.sel.includes(c.f))));
  /** Those not already shown as a pressed button. */
  /** With two elements chosen, only what is between them; the single-line ones show when one is chosen. */
  const listed = $derived(onSel.filter((c) => !(can.includes(c.kind) && covered(c)) && (sel.length < 2 || ('f' in c && covered(c)))));
  const covered = (c: Con) => sketch.sel.includes(c.e) && (!('f' in c) || sketch.sel.includes(c.f));

  function describe(c: Con): string {
    if (c.kind === 'length') return `Länge ${fmt(c.value)} mm`;
    if (c.kind === 'radius') {
      const e = entity(sketch.s, c.e);
      return e?.kind === 'circle' ? `Durchmesser ${fmt(c.value * 2)} mm` : `Radius ${fmt(c.value)} mm`;
    }
    if (c.kind === 'angle') return entity(sketch.s, c.e)?.kind === 'arc' ? `Öffnungswinkel ${deg(c.value)}` : `Winkel ${deg(c.value)} zur Waagrechten`;
    if (c.kind === 'between') return `Winkel ${deg(c.value)}`;
    if (c.kind === 'distance') return `${gapName(c)} ${fmt(c.value)} mm`;
    return conName(c.kind);
  }

  const has = (k: ConKind) => !!sketch.find(k);

  function add() {
    if (!result) return;
    const parts = result.parts;
    // Parts closer than the room the lead-ins need are placed one by one instead of as drawn.
    const apart = parts.length > 1 && tooClose(parts, plate.clearance);
    if (apart) {
      let placed = 0;
      parts.forEach((p, i) => (placed += sketchOut.count - plate.add({ kind: 'custom', shape: p.shape }, `${name} ${i + 1}`, sketchOut.count)));
      const wanted = parts.length * sketchOut.count;
      showPlaced(`${placedNote(placed, wanted)} Einzeln angeordnet: in der Skizze liegen sie enger als ${fmt(plate.clearance)} mm.`, placed === wanted, onopensheet);
      return;
    }
    const missing =
      parts.length === 1
        ? plate.add({ kind: 'custom', shape: parts[0]!.shape }, name, sketchOut.count)
        : plate.addGroup(
            parts.map((p, i) => ({ template: { kind: 'custom', shape: p.shape }, name: `${name} ${i + 1}`, x: p.x, y: p.y })),
            sketchOut.count,
          );
    const text =
      parts.length === 1
        ? placedNote(sketchOut.count - missing, sketchOut.count)
        : placedNote(sketchOut.count - missing, sketchOut.count, 'Satz', 'Sätze', 'Sätzen');
    showPlaced(text, missing === 0, onopensheet);
  }

  /**
   * What goes to the library: one part with the sketch it was made from, or several parts
   * without it (one sketch cannot be split between them).
   */
  function pieces(): Piece[] {
    if (!result) return [];
    if (result.parts.length !== 1) return result.parts.map((p, i) => ({ name: `${name} ${i + 1}`, template: { kind: 'custom', shape: $state.snapshot(p.shape) } }));
    return [{ name, template: { kind: 'custom', shape: $state.snapshot(result.parts[0]!.shape) }, source: { kind: 'sketch', sketch: $state.snapshot(sketch.s) as Sketch } }];
  }

  function keep() {
    const ps = pieces();
    if (!ps.length) return;
    asking = question(ps, origin.sketch?.id ?? null);
    if (!asking) save('replace');
  }

  /** Saves after the answer: overwrite what was asked about, or save a new part. */
  function save(how: 'replace' | 'new') {
    const r = keepParts(pieces(), asking, how);
    asking = null;
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
    if (!r.item) return;
    origin.sketch = { id: r.item.id, name: r.item.name };
    sketchOut.name = r.item.name;
  }

  function key(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.closest('[role="dialog"]'))) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sketch.sel.length) {
      e.preventDefault();
      sketch.removeSelected();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) sketch.redo();
      else sketch.undo();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      sketch.redo();
    }
  }
</script>

<svelte:window onkeydown={key} />

<div class="draw-grid sketch">
  <section class="board" aria-label="Skizze">
    <div class="bar">
      <div class="draw-seg tools" role="group" aria-label="Werkzeug">
        {#each TOOLS as t (t.tool)}
          <button type="button" class:sel={sketch.tool === t.tool} aria-pressed={sketch.tool === t.tool} onclick={() => (sketch.tool = t.tool)}>{t.name}</button>
        {/each}
      </div>
      <div class="actions">
        <Button label="Rückgängig" disabled={!sketch.canUndo} onclick={() => sketch.undo()}><Icon name="undo" size={22} /></Button>
        <Button label="Wiederholen" disabled={!sketch.canRedo} onclick={() => sketch.redo()}><Icon name="redo" size={22} /></Button>
        <Button onclick={() => canvas?.fit()}>Einpassen</Button>
      </div>
    </div>
    <SketchCanvas bind:this={canvas} parts={result?.parts ?? []} onsize={tapSize} />
  </section>

  <div class="side" bind:this={side}>
  <div class="scroll">
  <Card title={sel.length === 0 ? 'Längen und Bedingungen' : sel.length === 1 ? 'Ein Element gewählt' : 'Zwei Elemente gewählt'}>
    {#if sel.length === 0}
      <p class="hint">
        Mit „Auswählen“ eine Linie antippen für Länge und Winkel, einen Kreis für den Durchmesser. Zwei Elemente antippen für Winkel oder Abstand dazwischen.
      </p>
      {#if sketch.s.ents.length}<Button onclick={clear}>Alles löschen</Button>{/if}
    {:else}
      <div class="draw-stack">
        {#if one?.kind === 'line'}
          <NumberField bind:this={fields.length} label="Länge" value={length(sketch.s, one)} min={0.1} max={5000} onchange={(v) => sketch.setSize(one.id, 'length', v)} />
          <NumberField bind:this={fields.slope} label="Winkel zur Waagrechten" unit="°" value={slope(sketch.s, one).value} min={0} max={90} onchange={(v) => sketch.setAngle(one.id, undefined, v)} />
        {:else if one?.kind === 'circle'}
          <NumberField bind:this={fields.diameter} label="Durchmesser" value={radius(sketch.s, one) * 2} min={0.2} max={5000} onchange={(v) => sketch.setSize(one.id, 'radius', v / 2)} />
        {:else if one?.kind === 'arc'}
          <NumberField bind:this={fields.radius} label="Radius" value={radius(sketch.s, one)} min={0.1} max={2500} onchange={(v) => sketch.setSize(one.id, 'radius', v)} />
          <NumberField bind:this={fields.sweep} label="Öffnungswinkel" unit="°" value={sweep(sketch.s, one) / (Math.PI / 180)} min={1} max={359} onchange={(v) => sketch.setAngle(one.id, undefined, v)} />
        {:else if pair}
          <NumberField
            bind:this={fields.between}
            label={pair.corner ? 'Winkel an der Ecke' : 'Winkel dazwischen'}
            unit="°"
            value={pair.value}
            min={0}
            max={180}
            onchange={(v) => sketch.setAngle(pair.e.id, pair.f.id, v)}
          />
        {/if}
        {#if dist}
          <NumberField
            bind:this={fields.distance}
            label={GAP_NAME[dist.kind]}
            value={dist.value}
            min={dist.kind === 'centre-line' ? 0 : 0.1}
            max={5000}
            onchange={(v) => sketch.setDistance(dist.e.id, dist.f.id, v)}
          />
        {/if}
        {#if can.length}
          <div class="conds">
            {#each can as k (k)}
              <button type="button" class="cond" class:on={has(k)} aria-pressed={has(k)} onclick={() => sketch.toggle(k)}>{conName(k)}</button>
            {/each}
          </div>
        {/if}
        {#if sketch.message}<p class="draw-why" role="status">{sketch.message}</p>{/if}
        {#if listed.length}
          <ul class="list" aria-label="Gesetzt">
            {#each listed as c (c.id)}
              <li>
                <span>{describe(c)}</span>
                <button type="button" class="x" aria-label="{describe(c)} lösen" onclick={() => sketch.removeCon(c.id)}>Lösen</button>
              </li>
            {/each}
          </ul>
        {/if}
        <Button onclick={() => sketch.removeSelected()}>{sel.length === 1 ? 'Element löschen' : 'Elemente löschen'}</Button>
      </div>
    {/if}
    <div class="state">
      {#if sketch.s.ents.length === 0}
        <p>Noch nichts gezeichnet.</p>
      {:else if sketch.open === 0}
        <p>Alle Maße festgelegt.</p>
      {:else}
        <p>Noch {sketch.open === 1 ? 'ein Maß' : `${sketch.open} Maße`} offen.</p>
        {#if sketch.free.length}<Button onclick={showFree}>Zeigen</Button>{/if}
      {/if}
    </div>
  </Card>
  </div>
  <Card title={result && result.parts.length > 1 ? `${result.parts.length} Teile aus der Skizze` : 'Teil aus der Skizze'}>
    <AddBar sticky={false}>
      {#if result}
        {#if result.warnings.length}
          <ul class="draw-warnings">{#each result.warnings as w (w)}<li>{w}</li>{/each}</ul>
        {/if}
      {:else if why}
        <p class="draw-why">{why}</p>
      {/if}
      <TextField label="Name" bind:value={sketchOut.name} placeholder="Skizze" />
      <NumberField label="Anzahl" value={sketchOut.count} unit="" min={1} max={200} int onchange={(v) => (sketchOut.count = v)} />
    </AddBar>
  </Card>
  <!-- Stays at the bottom of the column while the cards above scroll (low screens). -->
  <div class="foot">
    <Button variant="primary" size="l" disabled={!result} onclick={add}>Auf die Tafel</Button>
    {#if asking}
      <SaveChoice question={asking} many={(result?.parts.length ?? 0) > 1} onreplace={() => save('replace')} onnew={() => save('new')} oncancel={() => (asking = null)} />
    {:else}
      <Button disabled={!result} onclick={keep}>In Bibliothek speichern</Button>
    {/if}
  </div>
  </div>
</div>

<style>
  .sketch {
    grid-template-columns: minmax(0, 1fr) var(--draw-side);
    grid-template-rows: minmax(0, 1fr);
    align-items: stretch;
    overflow: hidden;
  }
  /* The column scrolls as a whole on low screens; the cards keep their height. */
  .side {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    scrollbar-width: auto;
    scrollbar-color: var(--border-strong) transparent;
  }
  .side > :global(*) {
    flex: none;
  }
  .foot {
    position: sticky;
    bottom: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: var(--space-2);
    background: var(--bg);
  }
  .board {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 420px;
    min-width: 0;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }
  .tools button {
    flex: 0 0 auto;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin-left: auto;
  }
  .hint,
  .state {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
  }
  .state {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: var(--touch);
    color: var(--text);
    font-size: 15px;
  }
  .state p {
    margin: 0;
  }
  .conds {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .cond {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .cond.on {
    background: var(--accent-bg-strong);
    border-color: var(--accent);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding-left: var(--space-3);
    background: var(--surface-2);
    border-radius: var(--radius-s);
    color: var(--text);
    font-size: 15px;
  }
  .x {
    min-height: var(--touch);
    min-width: var(--touch);
    padding: 0 var(--space-3);
    background: none;
    border: none;
    color: var(--text-2);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
</style>
