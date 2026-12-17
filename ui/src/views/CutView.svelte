<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import SheetView from '../lib/components/SheetView.svelte';
  import { templateSize } from '../lib/cam/catalog';
  import type { Box } from '../lib/cam/layout';
  import { plate, type Part } from '../lib/cam/plate.svelte';
  import { job } from '../lib/job/job.svelte';

  let { onsimulate, ondraw }: { onsimulate: () => void; ondraw: () => void } = $props();

  let showPaths = $state(true);
  let note = $state<string | null>(null);
  let removed = $state<{ part: Part; index: number } | null>(null);
  let confirmClear = $state(false);
  let materialOpen = $state(false);
  let sheetCard: HTMLElement | undefined = $state();

  /** Show the area with the parts (default) or the whole sheet. */
  let whole = $state(false);
  /** Bumped when the view should fit the parts again (not after every drag, so it holds still). */
  let refit = $state(0);
  let focus = $state<Box | null>(null);
  $effect(() => {
    void [whole, refit, plate.parts.length, plate.sheet.w, plate.sheet.h, plate.ready];
    untrack(() => {
      if (whole || plate.boxes.size === 0) {
        focus = null;
        return;
      }
      // The parts and the zero corner, with room to drag a part further out.
      let b = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
      for (const x of plate.boxes.values()) {
        b = { minX: 0, minY: 0, maxX: Math.max(b.maxX, x.maxX), maxY: Math.max(b.maxY, x.maxY) };
      }
      const m = Math.max(b.maxX, b.maxY) * 0.25;
      focus = { minX: 0, minY: 0, maxX: Math.min(plate.sheet.w, b.maxX + m), maxY: Math.min(plate.sheet.h, b.maxY + m) };
    });
  });

  const planned = $derived(plate.planned && !('error' in plate.planned) ? plate.planned : null);
  const planError = $derived(plate.planned && 'error' in plate.planned ? plate.planned.error : null);
  const sel = $derived(plate.parts.find((p) => p.id === plate.selected) ?? null);
  const cut = $derived(plate.cut);
  const torches = $derived([...new Set(plate.table.map((c) => c.torch))]);

  /** "(Zündungen: 7, Schnittlänge: 1234 mm, Zeit ca. 2:05)" from the program head. */
  const summary = $derived.by(() => {
    const m = planned?.gcode.match(/\(Zündungen: (\d+), Schnittlänge: ([\d.]+) mm, Zeit ca\. ([\d:]+)\)/);
    return m ? { pierces: m[1], length: (Number(m[2]) / 1000).toFixed(2).replace('.', ','), time: m[3] } : null;
  });

  /** Warnings must be seen once before the job goes on (a hole left out, for example). */
  const warnText = $derived(planned?.warnings.join(' · ') ?? '');
  let seen = $state('');
  const needsAck = $derived(warnText !== '' && seen !== warnText);

  const startReason = $derived(
    job.busy
      ? 'An der Maschine läuft gerade ein Job'
      : (plate.blocker ?? planError ?? (needsAck ? 'Hinweise erst bestätigen' : null)),
  );

  function simulate() {
    if (!planned || startReason) return;
    job.load(`${plate.jobName}.nc`, planned.gcode);
    onsimulate();
  }

  function say(text: string | null) {
    note = text;
    removed = null;
  }

  function arrange() {
    try {
      const left = plate.arrange();
      refit++;
      say(left ? `${left} ${left === 1 ? 'Teil passt' : 'Teile passen'} nicht mehr auf die Tafel.` : null);
    } catch (e) {
      say(`Anordnen nicht möglich: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function moveBy(id: number, dx: number, dy: number) {
    const p = plate.parts.find((q) => q.id === id);
    if (p) plate.move(id, p.x + dx, p.y + dy);
  }

  function remove(id: number) {
    const r = plate.remove(id);
    note = r ? `${r.part.name} entfernt.` : null;
    removed = r;
  }

  function undo() {
    if (removed) plate.restore(removed);
    note = null;
    removed = null;
  }

  const n = (v: number) => String(v).replace('.', ',');
</script>

<div class="grid">
  <section class="board" aria-label="Tafel">
    <div class="bar">
      <div class="seg" role="group" aria-label="Ausschnitt">
        <button type="button" class:sel={!whole} aria-pressed={!whole} onclick={() => (whole = false)}>Teile</button>
        <button type="button" class:sel={whole} aria-pressed={whole} onclick={() => (whole = true)}>Ganze Tafel</button>
      </div>
      <button type="button" class="dims" aria-label="Tafelmaße ändern" onclick={() => sheetCard?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
        Tafel {n(plate.sheet.w)} × {n(plate.sheet.h)} mm
      </button>
      <span class="spacer"></span>
      <button type="button" class="toggle" aria-pressed={showPaths} aria-label="Schneidbahnen zeigen" onclick={() => (showPaths = !showPaths)}>
        <span class="box" aria-hidden="true">{showPaths ? '✓' : ''}</span>Bahnen
      </button>
      <Button disabled={!plate.ready || plate.parts.length === 0} label="Automatisch anordnen" onclick={arrange}>Anordnen</Button>
    </div>
    <div class="canvas">
      <SheetView
        sheet={plate.sheet}
        parts={plate.placed}
        selected={plate.selected}
        clashes={plate.clashes}
        paths={showPaths ? (planned?.toolpaths ?? null) : null}
        {focus}
        disabled={job.busy}
        onselect={(id) => (plate.selected = id)}
        onmove={moveBy}
      />
      {#if plate.ready && plate.parts.length === 0}
        <div class="empty">
          <p>Noch keine Teile auf der Tafel.</p>
          <Button variant="primary" onclick={ondraw}>Teil zeichnen</Button>
        </div>
      {/if}
    </div>
    {#if sel}
      <div class="selbar">
        <span class="selname">{sel.name} <small>{templateSize(sel.template)}{sel.rot ? ` · ${sel.rot}°` : ''}</small></span>
        <Button onclick={() => plate.rotate(sel.id)}>Drehen 90°</Button>
        <Button onclick={() => say(plate.duplicate(sel.id) ? null : 'Für die Kopie ist kein Platz frei.')}>Kopie</Button>
        <Button onclick={() => remove(sel.id)}>Entfernen</Button>
      </div>
    {/if}
    {#if note}
      <p class="note" role="status">
        {note}
        {#if removed}<button type="button" class="link" onclick={undo}>Rückgängig</button>{/if}
      </p>
    {/if}
  </section>

  <aside class="side">
    <Card title="Material">
      {#if cut && !materialOpen}
        <button type="button" class="summary" aria-expanded="false" onclick={() => (materialOpen = true)}>
          <span><strong>{cut.material} {n(cut.thickness)} mm</strong> <span class="nowrap">· {cut.torch}</span></span>
          <span class="mono">{n(cut.feed)} mm/min · {n(cut.volts)} V · Fuge {n(cut.kerf)}</span>
          <span class="change">Ändern</span>
        </button>
      {:else}
        {#if torches.length > 1}
          <div class="seg" role="group" aria-label="Brenner">
            {#each torches as t (t)}
              <button type="button" class:sel={plate.torch === t} aria-pressed={plate.torch === t} onclick={() => plate.setCut(t, plate.material, plate.thickness)}>{t}</button>
            {/each}
          </div>
        {/if}
        <div class="seg" role="group" aria-label="Material">
          {#each plate.materials as m (m)}
            <button type="button" class:sel={plate.material === m} aria-pressed={plate.material === m} onclick={() => plate.setCut(plate.torch, m, plate.thickness)}>{m}</button>
          {/each}
        </div>
        <span class="label">Dicke (mm)</span>
        <div class="chips" role="group" aria-label="Blechdicke in mm">
          {#each plate.thicknesses as t (t)}
            <button type="button" class:sel={plate.thickness === t} aria-pressed={plate.thickness === t} onclick={() => plate.setCut(plate.torch, plate.material, t)}>{n(t)}</button>
          {/each}
        </div>
        {#if cut}
          <dl>
            <dt>Strom</dt><dd>{n(cut.current)} A</dd>
            <dt>Vorschub</dt><dd>{n(cut.feed)} mm/min</dd>
            <dt>Sollspannung</dt><dd>{n(cut.volts)} V</dd>
            <dt>Fuge</dt><dd>{n(cut.kerf)} mm</dd>
            <dt>Zündhöhe / Schnitthöhe</dt><dd>{n(cut.pierceHeight)} / {n(cut.cutHeight)} mm</dd>
            <dt>Einstechzeit</dt><dd>{n(cut.pierceDelay)} s</dd>
          </dl>
          <Button onclick={() => (materialOpen = false)}>Fertig</Button>
        {/if}
      {/if}
      {#if cut && !cut.checked}
        <p class="guide"><strong>Richtwerte.</strong> Vor dem ersten Schnitt mit dem Handbuch des Powermax 45 SYNC abgleichen.</p>
      {/if}
    </Card>

    <Card title="Teile ({plate.parts.length})">
      {#if plate.parts.length === 0}
        <p class="muted">Noch keine Teile.</p>
      {:else}
        <ul class="parts">
          {#each plate.parts as p (p.id)}
            <li>
              <button type="button" class:sel={p.id === plate.selected} class:clash={plate.clashes.has(p.id) || plate.broken.has(p.id)} aria-pressed={p.id === plate.selected} onclick={() => (plate.selected = p.id)}>
                <span class="pname">{p.name}</span>
                <span class="psize">{plate.broken.has(p.id) ? 'nicht berechenbar' : `${templateSize(p.template)}${p.rot ? ` · ${p.rot}°` : ''}`}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        <Button onclick={ondraw}>Teil zeichnen</Button>
        {#if plate.parts.length}
          {#if confirmClear}
            <Button variant="danger" onclick={() => { plate.clear(); confirmClear = false; say(null); }}>Wirklich alle entfernen</Button>
          {:else}
            <Button onclick={() => (confirmClear = true)}>Alle entfernen</Button>
          {/if}
        {/if}
      </div>
    </Card>

    <div bind:this={sheetCard}>
      <Card title="Tafel">
        <div class="two">
          <NumberField label="Breite (X)" value={plate.sheet.w} min={50} max={1000} onchange={(v) => plate.setSheet({ w: v })} />
          <NumberField label="Höhe (Y)" value={plate.sheet.h} min={50} max={1500} onchange={(v) => plate.setSheet({ h: v })} />
          <NumberField label="Rand" value={plate.sheet.margin} min={0} max={100} onchange={(v) => plate.setSheet({ margin: v })} />
          <NumberField label="Abstand" value={plate.sheet.gap} min={2} max={100} onchange={(v) => plate.setSheet({ gap: v })} />
        </div>
        {#if plate.sheet.margin < plate.clearance || plate.sheet.gap < plate.clearance}
          <p class="muted">Rand und Abstand gelten mit mindestens {n(plate.clearance)} mm: so weit reicht der Anschnitt mit Fuge über das Teil hinaus.</p>
        {/if}
        <p class="muted">Nullpunkt ist die Ecke links vorne. Beim Einrichten X und Y dort nullen.</p>
      </Card>
    </div>

    <details class="more">
      <summary>Anschnitte und kleine Löcher</summary>
      <div class="two">
        <NumberField label="Anschnitt Radius" value={plate.options.leadIn} min={0.5} max={20} onchange={(v) => plate.setOptions({ leadIn: v })} />
        <NumberField label="Abfahrt Radius" value={plate.options.leadOut} min={0} max={20} onchange={(v) => plate.setOptions({ leadOut: v })} />
        <NumberField label="Kleines Loch unter × Dicke" value={plate.options.holeFactor} unit="" min={0} max={10} onchange={(v) => plate.setOptions({ holeFactor: v })} />
        <NumberField label="Vorschub kleine Löcher" value={plate.options.holeFeedPct} unit="%" min={20} max={100} onchange={(v) => plate.setOptions({ holeFeedPct: v })} />
        <NumberField label="Overburn" value={plate.options.overburn} min={0} max={10} onchange={(v) => plate.setOptions({ overburn: v })} />
        <NumberField label="Schaltweg Antasten" value={plate.options.probeOffset} min={0} max={10} onchange={(v) => plate.setOptions({ probeOffset: v })} />
      </div>
    </details>
  </aside>

  <footer class="go">
    {#if summary}
      <span class="sum"><strong>{summary.pierces}</strong> Zündungen · <strong>{summary.length}</strong> m Schnitt · ca. <strong>{summary.time}</strong> min</span>
    {/if}
    {#if warnText}
      <span class="warn">{warnText}</span>
      {#if needsAck}<Button onclick={() => (seen = warnText)}>Gesehen</Button>{/if}
    {/if}
    <span class="reason">{startReason ?? ''}</span>
    <Button variant="primary" size="l" disabled={!!startReason || !planned} onclick={simulate}>Zur Simulation</Button>
  </footer>
</div>

<style>
  .grid {
    flex: 1;
    min-height: 0;
    padding: var(--space-5) var(--space-6) var(--space-4);
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    grid-template-rows: minmax(0, 1fr) auto;
    gap: var(--space-4) var(--space-5);
  }
  .board {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
    min-width: 0;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-3);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: minmax(0, 1fr) 320px;
      padding: var(--space-4) var(--space-5) var(--space-4);
    }
  }
  .spacer {
    flex: 1;
  }
  .dims {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    font-family: var(--font-mono);
    font-size: 14px;
    white-space: nowrap;
    cursor: pointer;
  }
  .canvas {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .empty {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    pointer-events: none;
  }
  .empty > :global(*) {
    pointer-events: auto;
  }
  .empty p {
    margin: 0;
    color: var(--text-2);
    font-size: 16px;
  }
  .selbar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
  }
  .selname {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
    font-weight: 600;
  }
  .selname small {
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-weight: 400;
    font-size: 13px;
  }
  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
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
  .side {
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    scrollbar-gutter: stable;
  }
  .seg,
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .seg button,
  .chips button {
    flex: 1;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .bar .seg {
    flex: 0 0 auto;
    flex-wrap: nowrap;
  }
  .bar .seg button {
    flex: 0 0 auto;
  }
  .toggle {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .toggle .box {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--border-strong);
    border-radius: 5px;
    color: var(--accent);
  }
  .chips button {
    flex: 0 0 auto;
    min-width: 52px;
    font-family: var(--font-mono);
  }
  .seg button.sel,
  .chips button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
  .label {
    font-size: 13px;
    color: var(--text-muted);
  }
  .summary {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
    min-height: var(--touch);
    padding: var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .summary strong {
    color: var(--text);
  }
  .summary .mono {
    font-family: var(--font-mono);
    font-size: 13px;
  }
  /* Looks like a button: the whole summary is the touch target. */
  .change {
    margin-top: var(--space-1);
    padding: 6px var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-s);
    color: var(--text);
    font-size: 14px;
    font-weight: 600;
  }
  .nowrap {
    white-space: nowrap;
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    font-size: 14px;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    font-family: var(--font-mono);
    text-align: right;
  }
  .guide {
    margin: 0;
    font-size: 13px;
    color: var(--text-2);
    border-left: 3px solid var(--warn);
    padding-left: var(--space-2);
  }
  .muted {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .parts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .parts button {
    width: 100%;
    min-height: var(--touch);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid transparent;
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    cursor: pointer;
  }
  .parts button.sel {
    border-color: var(--accent);
    color: var(--text);
  }
  .parts button.clash {
    border-left: 3px solid var(--danger);
  }
  .pname {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .psize {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
    white-space: nowrap;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .actions > :global(*) {
    flex: 1;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-2);
  }
  .more {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-3) var(--space-4);
  }
  .more summary {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    font-weight: 600;
    cursor: pointer;
  }
  .go {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  .sum {
    color: var(--text-2);
    font-size: 15px;
    white-space: nowrap;
  }
  .sum strong {
    color: var(--text);
    font-family: var(--font-mono);
  }
  .warn {
    color: var(--warn);
    font-size: 14px;
  }
  .reason {
    flex: 1;
    text-align: right;
    color: var(--text-muted);
    font-size: 14px;
  }
</style>
