<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import { dataName } from '../lib/i18n/i18n.svelte';
  import ConfirmBox from '../lib/components/ConfirmBox.svelte';
  import Icon from '../lib/components/Icon.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import SheetDialog from '../lib/components/SheetDialog.svelte';
  import SheetView from '../lib/components/SheetView.svelte';
  import { templateSize } from '../lib/cam/catalog';
  import { checkedText, fieldRange, type CutField } from '../lib/cam/cut-overrides';
  import { groupParts, lastPlaced, nextInGroup, type PartGroup } from '../lib/cam/groups';
  import type { Box } from '../lib/cam/layout';
  import { plate, type Removed } from '../lib/cam/plate.svelte';
  import { notice } from '../lib/notice.svelte';
  import { job } from '../lib/job/job.svelte';
  import { minutesText } from '../lib/job/preflight';
  import { planSummary, sheetMatch } from '../lib/job/sheet-job';
  import { sheetPlan, sheetReason, sheetStep, takeSheet } from '../lib/job/take-sheet';

  /** `onsimulate` opens the preview of the job just taken; `onmachine` only goes to Maschine. */
  let { onsimulate, onmachine, ondraw }: { onsimulate: () => void; onmachine: () => void; ondraw: () => void } = $props();

  let showPaths = $state(true);
  let materialOpen = $state(false);
  /** The cut values as fields to change, instead of the list. */
  let adjusting = $state(false);
  let sheetOpen = $state(false);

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

  const planned = $derived(sheetPlan());
  const sel = $derived(plate.parts.find((p) => p.id === plate.selected) ?? null);
  const cut = $derived(plate.cut);
  const torches = $derived([...new Set(plate.table.map((c) => c.torch))]);
  const groups = $derived(groupParts(plate.parts));
  /** The operator changed values of this entry (not only marked it checked). */
  const ownValues = $derived(!!plate.cutOverride && Object.keys(plate.cutOverride.values).length > 0);

  const summary = $derived(planned ? planSummary(planned.gcode) : null);
  const startReason = $derived(sheetReason());
  /** The job at the machine against this sheet, for the line under the button. */
  const match = $derived(sheetMatch(job.origin, plate.fingerprint));
  /** What the button does: only go there (this sheet is the job), ask first, or load. */
  const step = $derived(sheetStep());
  /** The question shown before a rest job or a job from a file is replaced. */
  let question = $state<string | null>(null);

  function toMachine() {
    if (step?.kind === 'open') return onmachine();
    if (!planned || startReason) return;
    if (step?.kind === 'ask') {
      question = step.question;
      return;
    }
    replace();
  }

  function replace() {
    question = null;
    if (takeSheet()) onsimulate();
  }

  /** Re-arranges all parts; "Rückgängig" puts them back where they stood. */
  function arrange() {
    try {
      const before = plate.spots();
      const left = plate.arrange();
      refit++;
      const undo = { label: 'Rückgängig', run: () => plate.placeAt(before) };
      if (left) notice.show(`${left} ${left === 1 ? 'Teil passt' : 'Teile passen'} nicht mehr auf die Tafel.`, undo, 'warn');
      else notice.show('Teile neu angeordnet.', undo);
    } catch (e) {
      notice.show(`Anordnen nicht möglich: ${e instanceof Error ? e.message : String(e)}`, null, 'warn');
    }
  }

  function moveBy(id: number, dx: number, dy: number) {
    const p = plate.parts.find((q) => q.id === id);
    if (p) plate.move(id, p.x + dx, p.y + dy);
  }

  /** Takes parts off the sheet; no question first, "Rückgängig" puts them back. */
  function offerUndo(text: string, removed: Removed | Removed[]) {
    notice.show(text, { label: 'Rückgängig', run: () => plate.restore(removed) });
  }

  function remove(id: number) {
    const r = plate.remove(id);
    if (r) offerUndo(`${r.part.name} entfernt.`, r);
  }

  function clearAll() {
    const r = plate.clear();
    if (r.length) offerUndo(r.length === 1 ? '1 Teil entfernt.' : `Alle ${r.length} Teile entfernt.`, r);
  }

  function copy(id: number) {
    if (!plate.duplicate(id)) notice.show('Für ein weiteres Teil ist kein Platz frei. Tafel vergrößern oder anordnen.', null, 'warn');
  }

  /** A tap on the row selects a piece of the kind; the next tap the next piece. */
  function pickGroup(g: PartGroup) {
    plate.selected = nextInGroup(g, plate.selected) ?? null;
  }

  function less(g: PartGroup) {
    const id = lastPlaced(g);
    if (id !== undefined) remove(id);
  }

  function more(g: PartGroup) {
    const id = lastPlaced(g);
    if (id !== undefined) copy(id);
  }

  const cutName = () => `${dataName(plate.material)} ${n(plate.thickness)} mm`;

  function setCut(field: CutField, v: number) {
    plate.setCutValue(field, v);
  }

  function checked() {
    const r = plate.markCutChecked();
    if (r) notice.show(`${cutName()}: als geprüft gespeichert.`, { label: 'Rückgängig', run: () => plate.restoreCut(r) });
  }

  function resetCut() {
    const r = plate.resetCut();
    if (r) notice.show(`${cutName()}: zurück auf Richtwerte.`, { label: 'Rückgängig', run: () => plate.restoreCut(r) });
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
      <button type="button" class="dims" aria-label="Tafelmaße ändern" aria-haspopup="dialog" aria-expanded={sheetOpen} onclick={() => (sheetOpen = !sheetOpen)}>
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
        <Button onclick={() => copy(sel.id)}>Kopie</Button>
        <Button onclick={() => remove(sel.id)}>Entfernen</Button>
      </div>
    {/if}
    {#if sheetOpen}<SheetDialog onclose={() => (sheetOpen = false)} />{/if}
  </section>

  <aside class="side">
    <Card title="Material">
      {#if cut && !materialOpen}
        <button type="button" class="summary" aria-expanded="false" onclick={() => (materialOpen = true)}>
          <!-- Non-breaking before each dot, so a wrapped line never starts with one. -->
          <span><strong>{dataName(cut.material)} {n(cut.thickness)}&nbsp;mm</strong>&nbsp;· {dataName(cut.torch)}</span>
          <span class="mono">{n(cut.feed)}&nbsp;mm/min&nbsp;· {n(cut.volts)}&nbsp;V&nbsp;· Fuge&nbsp;{n(cut.kerf)}</span>
          <span class="change">Ändern</span>
        </button>
      {:else if cut && adjusting}
        <!-- While adjusting, only the chosen entry and its values: the choice above would push them out of view. -->
        <p class="entry"><strong>{dataName(cut.material)} {n(cut.thickness)}&nbsp;mm</strong>&nbsp;· {dataName(cut.torch)}</p>
        <div class="fields">
          <NumberField label="Vorschub" unit="mm/min" value={cut.feed} {...fieldRange('feed', cut)} onchange={(v) => setCut('feed', v)} />
          <NumberField label="Sollspannung" unit="V" value={cut.volts} {...fieldRange('volts', cut)} onchange={(v) => setCut('volts', v)} />
          <NumberField label="Fuge" value={cut.kerf} {...fieldRange('kerf', cut)} onchange={(v) => setCut('kerf', v)} />
          <NumberField label="Einstechzeit" unit="s" value={cut.pierceDelay} {...fieldRange('pierceDelay', cut)} onchange={(v) => setCut('pierceDelay', v)} />
          <NumberField label="Zündhöhe" value={cut.pierceHeight} {...fieldRange('pierceHeight', cut)} onchange={(v) => setCut('pierceHeight', v)} />
          <NumberField label="Schnitthöhe" value={cut.cutHeight} {...fieldRange('cutHeight', cut)} onchange={(v) => setCut('cutHeight', v)} />
        </div>
        <p class="muted">Strom {n(cut.current)} A, am Powermax einstellen.</p>
        <!-- Once tapped, "geprüft" turns into a line of the same height: a second tap (gloves) hits
             nothing. The reset sits apart, after "Fertig". -->
        {#if !cut.checked}
          <Button onclick={checked}>Nach Probeschnitt geprüft</Button>
        {:else}
          <p class="checkedline">✓ Geprüft</p>
        {/if}
        <Button onclick={() => ((adjusting = false), (materialOpen = false))}>Fertig</Button>
        {#if plate.cutOverride}<Button onclick={resetCut}>Auf Richtwerte zurücksetzen</Button>{/if}
      {:else}
        {#if torches.length > 1}
          <div class="seg" role="group" aria-label="Brenner">
            {#each torches as t (t)}
              <button type="button" class:sel={plate.torch === t} aria-pressed={plate.torch === t} onclick={() => plate.setCut(t, plate.material, plate.thickness)}>{dataName(t)}</button>
            {/each}
          </div>
        {/if}
        <div class="seg" role="group" aria-label="Material">
          {#each plate.materials as mat (mat)}
            <button type="button" class:sel={plate.material === mat} aria-pressed={plate.material === mat} onclick={() => plate.setCut(plate.torch, mat, plate.thickness)}>{dataName(mat)}</button>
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
          <div class="pair">
            <Button onclick={() => (adjusting = true)}>Werte anpassen</Button>
            <Button onclick={() => (materialOpen = false)}>Fertig</Button>
          </div>
        {/if}
      {/if}
      {#if cut?.checked}
        <p class="muted">{ownValues ? 'Eigene Werte · ' : ''}{plate.cutOverride?.checkedAt ? checkedText(plate.cutOverride.checkedAt) : 'Geprüft'}</p>
      {:else if cut && ownValues}
        <p class="guide"><strong>Eigene Werte.</strong> Nach einem Probeschnitt als geprüft markieren.</p>
      {:else if cut}
        <p class="guide"><strong>Richtwerte.</strong> Vor dem ersten Schnitt mit dem Handbuch des Powermax 45 SYNC abgleichen.</p>
      {/if}
    </Card>

    <Card title="Teile ({plate.parts.length})">
      {#if plate.parts.length === 0}
        <p class="muted">Noch keine Teile.</p>
      {:else}
        <ul class="parts">
          {#each groups as g (g.key)}
            {@const on = plate.selected !== null && g.ids.includes(plate.selected)}
            {@const broken = g.ids.some((id) => plate.broken.has(id))}
            <li>
              <button
                type="button"
                class="pick"
                class:sel={on}
                class:clash={broken || g.ids.some((id) => plate.clashes.has(id))}
                aria-pressed={on}
                onclick={() => pickGroup(g)}
              >
                <span class="ptext">
                  <span class="pname">{g.name}</span>
                  <span class="psize">{g.variant ? `Variante ${g.variant} · ` : ''}{broken ? 'nicht berechenbar' : templateSize(g.template)}</span>
                </span>
                <span class="pcount">×{g.ids.length}</span>
              </button>
              <button type="button" class="step" aria-label="{g.name}: eins weniger" onclick={() => less(g)}><Icon name="minus" size={22} /></button>
              <button type="button" class="step" aria-label="{g.name}: eins mehr" disabled={broken} onclick={() => more(g)}><Icon name="plus" size={22} /></button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        <Button onclick={ondraw}>Teil zeichnen</Button>
        {#if plate.parts.length}<Button onclick={clearAll}>Alle entfernen</Button>{/if}
      </div>
    </Card>

    <details class="more">
      <summary>Anschnitte und kleine Löcher</summary>
      <div class="two">
        <NumberField label="Anschnitt Radius" value={plate.options.leadIn} min={0.5} max={20} onchange={(v) => plate.setOptions({ leadIn: v })} />
        <NumberField label="Abfahrt Radius" value={plate.options.leadOut} min={0} max={20} onchange={(v) => plate.setOptions({ leadOut: v })} />
        <NumberField label="Kleines Loch unter × Dicke" value={plate.options.holeFactor} unit="" min={0} max={10} onchange={(v) => plate.setOptions({ holeFactor: v })} />
        <NumberField label="Vorschub kleine Löcher" value={plate.options.holeFeedPct} unit="%" min={20} max={100} onchange={(v) => plate.setOptions({ holeFeedPct: v })} />
        <NumberField label="Overburn" value={plate.options.overburn} min={0} max={10} onchange={(v) => plate.setOptions({ overburn: v })} />
        <NumberField label="Schaltweg Antasten" value={plate.options.probeOffset} min={0} max={10} onchange={(v) => plate.setOptions({ probeOffset: v })} />
        <NumberField label="Antasten ab" value={plate.options.probeStart} min={3} max={plate.options.safeZ} onchange={(v) => plate.setOptions({ probeStart: v })} />
      </div>
    </details>
  </aside>

  <footer class="go">
    {#if question}
      <ConfirmBox label="Job ersetzen" row oncancel={() => (question = null)}>
        <p>{question}</p>
        <Button autofocus onclick={() => (question = null)}>Abbrechen</Button>
        <Button variant="primary" disabled={!!startReason} onclick={replace}>Ersetzen</Button>
      </ConfirmBox>
    {:else}
      {#if summary}
        <span class="sum"><strong>{summary.pierces}</strong> Zündungen · <strong>{summary.length}</strong> m Schnitt · ca. <strong>{minutesText(summary.duration)}</strong> min</span>
      {/if}
      {#if plate.warnText}
        <span class="warn">{plate.warnText}</span>
        {#if plate.needsAck}<Button onclick={() => plate.ackWarnings()}>Gesehen</Button>{/if}
      {/if}
      <span class="reason">{step?.kind === 'open' ? '' : (startReason ?? '')}</span>
      {#if step?.kind !== 'open' && plate.arrangeHelps && startReason === plate.blocker}<Button onclick={arrange}>Anordnen</Button>{/if}
      <div class="goal">
        {#if step?.kind === 'open'}
          <Button variant="primary" size="l" onclick={toMachine}>Zur Maschine</Button>
        {:else}
          <Button variant="primary" size="l" disabled={!!startReason || !planned} onclick={toMachine}>Prüfen und an die Maschine</Button>
        {/if}
        {#if match === 'current'}
          <span class="at">An der Maschine: dieser Stand</span>
        {:else if match === 'stale'}
          <span class="at stale">An der Maschine liegt ein älterer Stand</span>
        {/if}
      </div>
    {/if}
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
    position: relative;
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
  .checkedline {
    margin: 0;
    min-height: var(--touch);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    color: var(--ok);
  }
  .parts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  /* One row per kind: the name selects a piece on the sheet, [−] and [+] change the count. */
  .parts li {
    display: flex;
    gap: var(--space-1);
  }
  .pick {
    flex: 1;
    min-width: 0;
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    background: var(--surface-2);
    border: 1px solid transparent;
    border-radius: var(--radius-s);
    color: var(--text-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .pick.sel {
    border-color: var(--accent);
    color: var(--text);
  }
  .pick.clash {
    border-left: 3px solid var(--danger);
  }
  .step {
    flex: none;
    width: var(--touch);
    min-height: var(--touch);
    display: grid;
    place-items: center;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
    color: var(--text);
    cursor: pointer;
  }
  .step:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .ptext {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .pcount {
    flex: none;
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text);
  }
  .pname,
  .psize {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .psize {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
  .entry {
    margin: 0;
    color: var(--text-2);
  }
  .entry strong {
    color: var(--text);
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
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
  .goal {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-1);
  }
  .at {
    font-size: 13px;
    text-align: center;
    color: var(--text-muted);
  }
  .at.stale {
    color: var(--warn);
  }
</style>
