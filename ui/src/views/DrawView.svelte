<script lang="ts" module>
  import type { DxfImport, Template, TemplateKind } from '../lib/cam/types';

  // Kept while the app runs, so switching views does not lose the numbers typed in.
  const drafts = $state<Partial<Record<TemplateKind, Template>>>({});
  const current = $state<{ kind: TemplateKind; name: string; count: number }>({ kind: 'rect', name: '', count: 1 });
  /** An opened DXF drawing; while set, it replaces the template editor. */
  const drawing = $state<{ file: string | null; result: DxfImport | null; on: boolean[]; count: number }>({ file: null, result: null, on: [], count: 1 });

  /** Opens a saved template for editing (from the library). */
  export function editTemplate(t: Exclude<Template, { kind: 'custom' }>, name: string) {
    drawing.file = null;
    drawing.result = null;
    drafts[t.kind] = t;
    current.kind = t.kind;
    current.name = name;
    current.count = 1;
  }
</script>

<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import { TEMPLATES, templateInfo, templateSize } from '../lib/cam/catalog';
  import { contourBox, shapePath, shapeView } from '../lib/cam/layout';
  import { library } from '../lib/cam/library.svelte';
  import { plate } from '../lib/cam/plate.svelte';
  import { cam } from '../lib/cam/wasm';

  let { onopensheet }: { onopensheet: () => void } = $props();

  const info = $derived(templateInfo(current.kind));
  const template = $derived(drafts[current.kind] ?? info.start);
  const problem = $derived(plate.ready ? plate.check(template) : null);
  const shape = $derived(plate.ready && !problem ? cam.shape(template) : null);
  let added = $state<string | null>(null);
  /** Note after saving to the library. */
  let kept = $state<string | null>(null);
  $effect(() => {
    if (added) kept = null;
  });
  const preview = $derived(shape ? view(template) : null);
  /** The last drawable state of this template, shown dimmed while the numbers do not make a part. */
  let lastGood = $state<{ d: string; box: string } | null>(null);
  let lastKind = current.kind;
  $effect(() => {
    const changed = current.kind !== lastKind;
    lastKind = current.kind;
    if (preview || changed) lastGood = preview;
  });

  let fileInput: HTMLInputElement | undefined = $state();
  let dxfError = $state<string | null>(null);

  async function openDxf(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    dxfError = null;
    added = null;
    kept = null;
    try {
      const result = cam.dxf(await file.text());
      drawing.file = file.name.replace(/\.dxf$/i, '');
      drawing.result = result;
      drawing.on = result.parts.map(() => true);
      drawing.count = 1;
    } catch (err) {
      dxfError = err instanceof Error ? err.message : String(err);
    }
  }

  function closeDxf() {
    drawing.file = null;
    drawing.result = null;
    added = null;
  }

  /** Name a part of the drawing gets on the sheet and in the list. */
  const partName = (i: number) =>
    drawing.result && drawing.result.parts.length === 1 ? (drawing.file ?? 'Form') : `${drawing.file ?? 'Form'} ${i + 1}`;

  /** The whole drawing as one SVG (parts at their places). */
  const drawingView = $derived.by(() => {
    const r = drawing.result;
    if (!r || r.parts.length === 0) return null;
    let b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const items = r.parts.map((p, i) => {
      const box = contourBox(p.shape.outer);
      b = {
        minX: Math.min(b.minX, p.x),
        minY: Math.min(b.minY, p.y),
        maxX: Math.max(b.maxX, p.x + box.maxX),
        maxY: Math.max(b.maxY, p.y + box.maxY),
      };
      return {
        i,
        d: shapePath(p.shape),
        x: p.x,
        y: p.y,
        // Badge just outside the part's upper left corner.
        cx: p.x,
        cy: p.y + box.maxY,
        size: `${fmt(box.maxX)} × ${fmt(box.maxY)}`,
        holes: p.shape.holes.length,
      };
    });
    const m = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.09;
    return {
      items,
      box: `${b.minX - m} ${-b.maxY - m} ${b.maxX - b.minX + 2 * m} ${b.maxY - b.minY + 2 * m}`,
      w: b.maxX - b.minX,
      h: b.maxY - b.minY,
      font: Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.045,
    };
  });

  const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

  function addDrawing() {
    const r = drawing.result;
    if (!r) return;
    let placed = 0;
    let wanted = 0;
    r.parts.forEach((p, i) => {
      if (!drawing.on[i]) return;
      const name = partName(i);
      wanted += drawing.count;
      placed += drawing.count - plate.add({ kind: 'custom', shape: p.shape }, name, drawing.count);
    });
    added =
      placed === wanted
        ? `${placed === 1 ? '1 Teil' : `${placed} Teile`} auf der Tafel.`
        : placed === 0
          ? 'Auf der Tafel ist kein Platz mehr frei. Tafel vergrößern oder Teile entfernen.'
          : `${placed} von ${wanted} Teilen auf der Tafel, für ${wanted - placed} ist kein Platz.`;
  }

  function set(key: string, v: number) {
    drafts[current.kind] = { ...template, [key]: v } as Template;
    added = null;
    kept = null;
  }

  function pick(kind: TemplateKind) {
    closeDxf();
    current.kind = kind;
    current.name = '';
    added = null;
    kept = null;
  }

  function add() {
    if (!shape) return;
    const name = current.name || info.name;
    const missing = plate.add(template, name, current.count);
    const placed = current.count - missing;
    added =
      missing === 0
        ? `${placed === 1 ? '1 Teil' : `${placed} Teile`} auf der Tafel.`
        : placed === 0
          ? 'Auf der Tafel ist kein Platz mehr frei. Tafel vergrößern oder Teile entfernen.'
          : `${placed} von ${current.count} Teilen auf der Tafel, für ${missing} ist kein Platz.`;
  }

  /** Outline for an SVG with Y up; null while the numbers do not make a part. */
  function view(t: Template): { d: string; box: string } | null {
    return plate.check(t) ? null : shapeView(cam.shape(t));
  }

  function keep() {
    if (!shape) return;
    const name = (current.name || info.name).trim();
    added = null;
    kept = library.save(name, $state.snapshot(template)) ? `„${name}“ in der Bibliothek ersetzt.` : `„${name}“ in der Bibliothek gespeichert.`;
  }

  function keepDrawing() {
    const r = drawing.result;
    if (!r) return;
    let n = 0;
    r.parts.forEach((p, i) => {
      if (!drawing.on[i]) return;
      const name = partName(i);
      library.save(name, { kind: 'custom', shape: p.shape });
      n++;
    });
    added = null;
    kept = `${n === 1 ? '1 Teil' : `${n} Teile`} in der Bibliothek gespeichert.`;
  }
</script>

<div class="grid">
  <Card title="Vorlagen">
    <div class="tiles">
      {#each TEMPLATES as t (t.kind)}
        {@const v = plate.ready ? (view(drafts[t.kind] ?? t.start) ?? view(t.start)) : null}
        {@const on = !drawing.result && t.kind === current.kind}
        <button type="button" class="tile" class:sel={on} aria-pressed={on} disabled={!!drawing.result} onclick={() => pick(t.kind)}>
          {#if v}
            <svg viewBox={v.box} aria-hidden="true"><path d={v.d} transform="scale(1 -1)" /></svg>
          {/if}
          <span>{t.name}</span>
        </button>
      {/each}
    </div>
    <input bind:this={fileInput} type="file" accept=".dxf" hidden onchange={openDxf} />
    <Button disabled={!plate.ready} onclick={() => fileInput?.click()}>DXF-Datei öffnen</Button>
    {#if dxfError}<p class="why">{dxfError}</p>{/if}
  </Card>

  <section class="preview" aria-label={drawing.result ? `Zeichnung ${drawing.file}` : `Vorschau ${info.name}`}>
    {#if drawing.result && drawingView}
      <svg viewBox={drawingView.box} role="img" aria-label="Zeichnung {drawing.file}">
        {#each drawingView.items as it (it.i)}
          <path class:off={!drawing.on[it.i]} d={it.d} transform="scale(1 -1) translate({it.x} {it.y})" />
        {/each}
        {#if drawingView.items.length > 1}
          {#each drawingView.items as it (it.i)}
            <circle class="badge" cx={it.cx - drawingView.font * 0.4} cy={-it.cy - drawingView.font * 0.4} r={drawingView.font * 0.75} />
            <text class="partno" x={it.cx - drawingView.font * 0.4} y={-it.cy - drawingView.font * 0.4} font-size={drawingView.font}>{it.i + 1}</text>
          {/each}
        {/if}
      </svg>
      <p class="size">{drawing.file} · {fmt(drawingView.w)} × {fmt(drawingView.h)} mm · Einheit {drawing.result.unit}</p>
    {:else if shape && preview}
      {@const v = preview}
      <svg viewBox={v.box} role="img" aria-label="{info.name} {templateSize(template)} mm"><path d={v.d} transform="scale(1 -1)" /></svg>
      <p class="size">{info.name} · {templateSize(template)} mm{shape.holes.length ? ` · ${shape.holes.length} ${shape.holes.length === 1 ? 'Loch' : 'Löcher'}` : ''}</p>
    {:else if problem}
      {#if lastGood}
        <svg class="stale" viewBox={lastGood.box} aria-hidden="true"><path d={lastGood.d} transform="scale(1 -1)" /></svg>
      {:else}
        <p class="problem">{problem}</p>
      {/if}
    {:else}
      <p class="size">{plate.loadError ?? 'CAM-Kern lädt …'}</p>
    {/if}
  </section>

  {#if drawing.result && drawingView}
  <Card title="Aus der Zeichnung">
    {#if drawing.result.warnings.length}
      <ul class="warnings">
        {#each drawing.result.warnings as w (w)}<li>{w}</li>{/each}
      </ul>
    {/if}
    <ul class="found">
      {#each drawingView.items as it (it.i)}
        <li>
          <button type="button" class:on={drawing.on[it.i]} aria-pressed={drawing.on[it.i]} onclick={() => (drawing.on[it.i] = !drawing.on[it.i])}>
            <span class="check" aria-hidden="true">{drawing.on[it.i] ? '✓' : ''}</span>
            <span class="pname">{partName(it.i)}</span>
            <span class="psize">{it.size}{it.holes ? ` · ${it.holes} ${it.holes === 1 ? 'Loch' : 'Löcher'}` : ''}</span>
          </button>
        </li>
      {/each}
    </ul>
    <div class="add">
      <NumberField label="Anzahl je Teil" value={drawing.count} unit="" min={1} max={200} int onchange={(v) => (drawing.count = v)} />
      <Button variant="primary" size="l" disabled={!drawing.on.some(Boolean)} onclick={addDrawing}>Auf die Tafel</Button>
      <Button disabled={!drawing.on.some(Boolean)} onclick={keepDrawing}>In Bibliothek speichern</Button>
      <Button onclick={closeDxf}>Zurück zu den Vorlagen</Button>
      {#if added}
        <p class="added" role="status">{added} <button type="button" class="link" onclick={onopensheet}>Zur Tafel</button></p>
      {/if}
      {#if kept}<p class="added" role="status">{kept}</p>{/if}
    </div>
  </Card>
  {:else}
  <Card title="Abmessungen">
    <div class="fields">
      {#each info.fields as f (current.kind + f.key)}
        <NumberField
          label={f.label}
          value={(template as unknown as Record<string, number>)[f.key] ?? 0}
          unit={f.int ? '' : 'mm'}
          min={f.min}
          max={f.max}
          int={f.int}
          onchange={(v) => set(f.key, v)}
        />
      {/each}
    </div>
    <div class="add">
      <label class="name">
        <span>Name</span>
        <input bind:value={current.name} placeholder={info.name} maxlength="40" />
      </label>
      <NumberField label="Anzahl" value={current.count} unit="" min={1} max={200} int onchange={(v) => (current.count = v)} />
      {#if problem}<p class="why">{problem}</p>{/if}
      <Button variant="primary" size="l" disabled={!shape} onclick={add}>Auf die Tafel</Button>
      <Button disabled={!shape} onclick={keep}>In Bibliothek speichern</Button>
      {#if added}
        <p class="added" role="status">{added} <button type="button" class="link" onclick={onopensheet}>Zur Tafel</button></p>
      {/if}
      {#if kept}<p class="added" role="status">{kept}</p>{/if}
    </div>
  </Card>
  {/if}
</div>

<style>
  .grid {
    flex: 1;
    min-height: 0;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(260px, 0.8fr) minmax(300px, 1.4fr) minmax(320px, 1fr);
    gap: var(--space-5);
    align-items: start;
    overflow-y: auto;
  }
  .tiles {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2);
    min-height: 96px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    font-size: 14px;
    cursor: pointer;
  }
  .tile.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
    color: var(--text);
  }
  .tile svg {
    width: 64px;
    height: 52px;
  }
  .tile path {
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: currentColor;
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .preview {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    min-height: 320px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-5);
  }
  .preview svg {
    width: 100%;
    flex: 1;
    min-height: 0;
    max-height: 520px;
  }
  .preview path {
    fill: var(--surface-3);
    fill-rule: evenodd;
    stroke: var(--text);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .size {
    margin: 0;
    color: var(--text-2);
    font-size: 15px;
  }
  .problem {
    margin: 0;
    color: var(--warn);
    font-size: 16px;
    text-align: center;
  }
  .preview path.off {
    fill: none;
    stroke: var(--text-muted);
    stroke-dasharray: 4 4;
  }
  .warnings {
    margin: 0;
    padding-left: var(--space-4);
    color: var(--text-2);
    font-size: 13px;
    border-left: 3px solid var(--warn);
    list-style: none;
    padding: 0 0 0 var(--space-2);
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
  .found .pname {
    flex: 1;
    text-align: left;
  }
  .found .psize {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
  .preview svg.stale {
    opacity: 0.3;
  }
  .why {
    margin: 0;
    color: var(--warn);
    font-size: 14px;
  }
  .fields,
  .add {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .add {
    position: sticky;
    bottom: calc(-1 * var(--space-4));
    margin: 0 calc(-1 * var(--space-4)) calc(-1 * var(--space-4));
    padding: var(--space-3) var(--space-4) var(--space-4);
    background: var(--surface);
    border-top: 1px solid var(--border);
    border-radius: 0 0 var(--radius-l) var(--radius-l);
  }
  .name {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text-2);
  }
  .name input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    color: var(--text);
    font: inherit;
    text-align: right;
    outline: none;
  }
  .added {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
  }
  .tile:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .badge {
    fill: var(--accent-bg-strong);
    stroke: none;
  }
  .partno {
    fill: var(--text);
    text-anchor: middle;
    dominant-baseline: central;
    font-weight: 600;
  }
  .link {
    min-height: var(--touch);
    background: none;
    border: none;
    padding: 0 var(--space-2);
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
