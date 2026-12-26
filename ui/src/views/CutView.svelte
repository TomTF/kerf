<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import MaterialSwatch from '../lib/components/MaterialSwatch.svelte';
  import { dataName, m, own } from '../lib/i18n/i18n.svelte';
  import { num } from '../lib/i18n/format';
  import ConfirmBox from '../lib/components/ConfirmBox.svelte';
  import Icon from '../lib/components/Icon.svelte';
  import NumberField from '../lib/components/NumberField.svelte';
  import SheetDialog from '../lib/components/SheetDialog.svelte';
  import NewSheetDialog from '../lib/components/NewSheetDialog.svelte';
  import SheetOverview from '../lib/components/SheetOverview.svelte';
  import SheetView from '../lib/components/SheetView.svelte';
  import { viewBox } from '../lib/sheet-view-box';
  import CutDataPage from '../lib/components/CutDataPage.svelte';
  import HolePicture from '../lib/components/HolePicture.svelte';
  import { templateSize } from '../lib/cam/catalog';
  import { checkedText, consumables, kindOf, partNo as partOf, standardKey } from '../lib/cam/cut-overrides';
  import CutRowDialog from '../lib/components/CutRowDialog.svelte';
  import { hasThc, maxXyRate, tooFast } from '../lib/machine-limits';
  import { OWN_TORCH } from '../lib/profile/profile';
  import { sourceOf } from '../lib/profile/sources';
  import { profiles } from '../lib/profile/profile.svelte';
  import { fitting, sourceName } from '../lib/profile/words';
  import { groupParts, lastPlaced, nextInGroup, type PartGroup } from '../lib/cam/groups';
  import type { Box } from '../lib/cam/layout';
  import { DRILL_DIAMETER } from '../lib/cam/types';
  import { plate, type Removed } from '../lib/cam/plate.svelte';
  import { notice, undoAction } from '../lib/notice.svelte';
  import { job } from '../lib/job/job.svelte';
  import { durationText } from '../lib/job/preflight';
  import { planSummary, sheetMatch } from '../lib/job/sheet-job';
  import { sheetPlan, sheetReason, sheetStep, takeSheet } from '../lib/job/take-sheet';
  import { nav } from '../lib/nav.svelte';
  import { clockTime } from '../lib/job/preflight';
  import { freeAllWithUndo, placeAgain } from '../lib/finish-state.svelte';
  import { phase } from '../lib/phase-state.svelte';
  import { sheetForm } from '../lib/sheet-form.svelte';
  import { fadeBelow } from '../lib/fade-below';

  /** `onsimulate` opens the preview of the job just taken; `onmachine` only goes to Maschine. */
  let { onsimulate, onmachine, ondraw }: { onsimulate: () => void; onmachine: () => void; ondraw: () => void } = $props();

  const t = $derived(m().cut);

  let showPaths = $state(true);
  let materialOpen = $state(false);
  /** The cut data page (S2) in place of the sheet; `?cutdata` opens it in the browser preview. */
  /** The list of start holes to drill (thick sheet), folded by default. */
  let drillsOpen = $state(false);
  let dataOpen = $state(typeof location !== 'undefined' && new URLSearchParams(location.search).has('cutdata'));
  // A cut rated in Fertig (nav.cutHelp): the cut data open, with what was seen. Fertig sends it
  // only when the job's material is the one chosen here: nothing is switched unasked.
  $effect(() => {
    if (!nav.cutHelp || !plate.ready) return;
    untrack(() => (dataOpen = true));
  });
  /** Closes the material choice. */
  /** Thicknesses of this material that only start at the edge (chart: "Edge Start"). */
  const edgeOnly = $derived(new Set(plate.table.filter((c) => c.edgeStart && c.torch === plate.torch && c.material === plate.material).map((c) => c.thickness)));
  function closeMaterial() {
    materialOpen = false;
  }
  /** Back from the cut data to the sheet; what was seen in Fertig is dealt with then. */
  function closeData() {
    dataOpen = false;
    materialOpen = false;
    nav.cutHelp = null;
  }
  let sheetOpen = $state(false);
  /** The right column scrolls on a low screen: it fades out at the bottom while more lies below. */
  let sideEl: HTMLElement | undefined = $state();
  let sideBelow = $state(false);
  function sideEdge() {
    if (sideEl) sideBelow = sideEl.scrollTop + sideEl.clientHeight < sideEl.scrollHeight - 1;
  }
  $effect(() => {
    if (!sideEl) return;
    const ro = new ResizeObserver(sideEdge);
    ro.observe(sideEl);
    for (const c of sideEl.children) ro.observe(c);
    return () => ro.disconnect();
  });
  /** "Neues Blech …" (S4); `?newsheet` opens it in the browser preview (screenshots). */
  let newOpen = $state(typeof location !== 'undefined' && new URLSearchParams(location.search).has('newsheet'));
  /**
   * Why "Neues Blech …" is locked: while a job runs, pauses or is interrupted (4a, Sperren), and
   * while a rest job holds the zero (a new shape would move it).
   */
  const newBlock = $derived(
    phase.current === 'running' || phase.current === 'paused'
      ? t.newSheet.running
      : phase.current === 'interrupted'
        ? t.newSheet.interrupted
        : (sheetForm.againBlock ?? null),
  );
  /** The same in a few words, for the bar; the whole reason stands under the sheet then. */
  const newBlockShort = $derived(newBlock && newBlock === sheetForm.againBlock ? t.newSheet.restLoaded : newBlock);
  /** A free shape measured at the machine is the sheet (S3): when, for the bar. */
  const shapeAt = $derived(plate.sheet.outline && sheetForm.taken ? clockTime(sheetForm.taken.at) : null);
  /** Height of the bar above the sheet: the sheet dialog opens below it. */
  let barHeight = $state(48);

  /**
   * The locked area selected (S1): a tap selects it, "Fläche freigeben" below the sheet frees it
   * ("Rückgängig" locks it again). A part selected takes its place, and the other way round.
   */
  let usedSel = $state<number | null>(null);
  const selArea = $derived(usedSel !== null ? (plate.used[usedSel] ?? null) : null);
  function pickArea(i: number) {
    plate.selected = null;
    usedSel = i;
  }
  $effect(() => {
    if (plate.selected !== null) untrack(() => (usedSel = null));
  });
  function freeArea() {
    const a = usedSel !== null ? plate.freeUsed(usedSel) : null;
    usedSel = null;
    if (a) notice.show(t.used.freed, undoAction(() => plate.restoreUsed([a])));
  }
  function freeAllAreas() {
    usedSel = null;
    freeAllWithUndo();
  }

  /** Show the area with the parts (default) or the whole sheet. */
  let whole = $state(false);
  /** Bumped when the view should fit the parts again (not after every drag, so it holds still). */
  let refit = $state(0);
  let focus = $state<Box | null>(null);
  /**
   * The sheet sides where a way from the sheet edge starts (thick sheet), as `left,bottom`: the
   * view fits again when that changes, not on every drag (Nachreview Kanten-Anschnitt, Sollte 3).
   */
  const edgeSides = $derived.by(() => {
    const p = plate.planned;
    if (!p || 'error' in p) return '';
    const { w, h } = plate.sheet;
    const side = ([x, y]: [number, number]) => (x < 1 ? 'left' : x > w - 1 ? 'right' : y < 1 ? 'bottom' : y > h - 1 ? 'top' : 'inside');
    return [...new Set(p.toolpaths.filter((tp) => tp.start === 'edge').map((tp) => side(tp.pierce)))].sort().join(',');
  });
  /** Hand zoom of the large picture (11.4): "+" and "−" in the strip, "Alles" shows the whole sheet. */
  let zoom = $state(1);
  $effect(() => {
    void [whole, zoom, refit, plate.parts.length, plate.used.length, plate.sheet.w, plate.sheet.h, plate.ready, plate.thickness, edgeSides];
    untrack(() => {
      // The rule of 11.4: the whole sheet, or only the used area plus 50 mm when that is under a third.
      // A thick sheet: also the edge where a way from the sheet edge starts, so the picture never
      // shows it ending at a break line (Nachreview Kanten-Anschnitt, Sollte 3).
      const p = plate.planned;
      const edges: Box[] =
        p && !('error' in p) ? p.toolpaths.filter((tp) => tp.start === 'edge').map(({ pierce: [x, y] }) => ({ minX: x, minY: y, maxX: x, maxY: y })) : [];
      const v = viewBox({ sheet: plate.sheet, used: [...plate.boxes.values(), ...plate.used, ...edges], whole, zoom });
      focus = v.zoomed ? v.area : null;
    });
  });
  const zoomBy = (f: number) => {
    whole = false;
    zoom = Math.min(8, Math.max(0.25, zoom * f));
  };
  function showAll() {
    whole = true;
    zoom = 1;
  }

  const planned = $derived(sheetPlan());
  const sel = $derived(plate.parts.find((p) => p.id === plate.selected) ?? null);
  const cut = $derived(plate.cut);
  /** The preset of the plasma source, with its chart; null: cut values of the operator's own. */
  const chart = $derived(sourceOf(profiles.active.plasma.source));
  /** Every thickness is cut with the first cartridge unless another one is wanted (Powermax45 SYNC). */
  const oneForAll = $derived(chart?.keepCartridge === true);
  const nozzles = $derived(profiles.active.plasma.consumable === 'nozzle');
  /** Charts of a cartridge or nozzle the table has for this torch, material and thickness (FineCut: fast, slow). */
  const chartsOf = (k: string) => plate.cartridges.filter((c) => kindOf(c) === k);
  const fineCharts = $derived(plate.cartridges.filter((k) => kindOf(k) !== standardKey()));
  /** The table has FineCut rows, but not for this material or thickness: the switch says why it is off. */
  const cartridgeLocked = $derived(oneForAll && plate.table.some((c) => c.cartridge !== standardKey()) && fineCharts.length === 0);
  const kind = $derived(kindOf(plate.cartridge));
  const slow = $derived(consumables().find((c) => c.key === kind)?.slow);
  /** With only one cartridge or nozzle nothing asks for it. */
  const showKinds = $derived(consumables().length > 1 && (oneForAll ? fineCharts.length > 0 || cartridgeLocked : plate.table.length > 0));
  /** What the cartridge is for, or why the switch is off. */
  const kindHint = $derived.by(() => {
    const c = consumables().find((k) => k.key === kind && k.hint) ?? consumables().find((k) => k.hint);
    const text = chartsOf(c?.key ?? '').length ? c?.hint : (c?.limit ?? c?.hint);
    return text && own(text);
  });
  /** The first cartridge goes without saying only where it cuts everything. */
  const named = (k: string | undefined) => k !== standardKey() || (chart !== null && !oneForAll);
  /** Hypertherm part number: 428925 / 428926 are the machine torch cartridges (Nutzer 21.12.). */
  const partNo = (k: string) => (plate.torch === OWN_TORCH ? partOf(k) : '');
  /** Another cartridge or nozzle means a swap at the torch and often another current. */
  function pickKind(k: string) {
    if (k === kind) return;
    plate.setCut(plate.torch, plate.material, plate.thickness, chartsOf(k)[0]);
  }
  /** The form for a row of the cut table: a new one, or the own one chosen now. */
  let rowForm = $state<'new' | 'edit' | null>(null);
  /**
   * Whatever changed the cartridge (this switch, a material without FineCut, a loaded sheet): it is
   * swapped at the torch and the current set on the Powermax, so say so every time. With several
   * cartridges or own rows the current may change with the thickness alone.
   */
  let shownKind = untrack(() => kindOf(plate.cartridge));
  let shownAmps = untrack(() => plate.cut?.current);
  $effect(() => {
    const k = kind;
    const amps = oneForAll ? undefined : plate.cut?.current;
    const swapped = k !== shownKind;
    const set = amps !== undefined && shownAmps !== undefined && amps !== shownAmps;
    shownKind = k;
    shownAmps = amps ?? shownAmps;
    if (!swapped && !set) return;
    untrack(() => {
      if (!plate.cut) return;
      const now = num(plate.cut.current, 0);
      notice.show(swapped ? t.material.cartridgeSet({ ...fitting(k), part: partNo(k) }, now, sourceName()) : t.material.speedSet(now, sourceName()));
    });
  });
  /** The two FineCut charts differ for this sheet; at 3 and 4 mm Hypertherm gives the same values. */
  const chartsDiffer = $derived.by(() => {
    const row = (k: string) => plate.table.find((c) => c.torch === plate.torch && c.cartridge === k && c.material === plate.material && c.thickness === plate.thickness);
    const a = row(kind);
    const b = slow ? row(slow) : undefined;
    if (!a || !b) return false;
    return a.feed !== b.feed || a.current !== b.current || a.volts !== b.volts || a.cutHeight !== b.cutHeight || a.pierceHeight !== b.pierceHeight || a.pierceDelay !== b.pierceDelay || a.kerf !== b.kerf;
  });
  /** Fast or slow FineCut chart: same cartridge, only the current may differ. */
  function pickChart(k: string) {
    if (k === plate.cartridge) return;
    const before = plate.cut?.current;
    plate.setCut(plate.torch, plate.material, plate.thickness, k);
    if (plate.cut && plate.cut.current !== before) notice.show(t.material.speedSet(num(plate.cut.current, 0), sourceName()));
  }
  const torches = $derived([...new Set(plate.table.map((c) => c.torch))]);
  const groups = $derived(groupParts(plate.parts));
  /** Parts of a kind whose web is too thin for this sheet: marked in the list like a layout fault. */
  const thinIds = $derived(new Set(plate.thinWebs.flatMap((k) => k.ids)));
  /** The operator changed values of this entry (not only marked it checked). */
  const ownValues = $derived(!!plate.cutOverride && Object.keys(plate.cutOverride.values).length > 0);

  const summary = $derived(planned ? planSummary(planned.gcode) : null);
  const startReason = $derived(sheetReason());
  /** The job at the machine against this sheet, for the line under the button. */
  const match = $derived(sheetMatch(job.origin, plate.fingerprint));
  /** What the button does: only go there (this sheet is the job), ask first, or load. */
  const step = $derived(sheetStep());
  /** The question shown before an interrupted job, a rest job or a job from a file is replaced. */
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

  /** `confirmed`: after the question (it may end an interrupted job). */
  function replace(confirmed = false) {
    question = null;
    if (takeSheet(confirmed)) onsimulate();
  }

  /** Re-arranges all parts; "Rückgängig" puts them back where they stood. */
  function arrange() {
    try {
      const before = plate.spots();
      const left = plate.arrange();
      refit++;
      const undo = undoAction(() => plate.placeAt(before));
      if (left) notice.show(t.notice.notFit(left), undo, 'warn');
      else notice.show(t.notice.arranged, undo);
    } catch (e) {
      notice.show(t.notice.arrangeFailed(e instanceof Error ? e.message : String(e)), null, 'warn');
    }
  }

  function moveBy(id: number, dx: number, dy: number) {
    const p = plate.parts.find((q) => q.id === id);
    if (p) plate.move(id, p.x + dx, p.y + dy);
  }

  /** Takes parts off the sheet; no question first, "Rückgängig" puts them back. */
  function offerUndo(text: string, removed: Removed | Removed[]) {
    notice.show(text, undoAction(() => plate.restore(removed)));
  }

  function remove(id: number) {
    const r = plate.remove(id);
    if (r) offerUndo(t.notice.removed(r.part.name), r);
  }

  function clearAll() {
    const r = plate.clear();
    if (r.length) offerUndo(t.notice.removedAll(r.length), r);
  }

  function copy(id: number) {
    if (!plate.duplicate(id)) notice.show(t.notice.noRoom, null, 'warn');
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

  /** "Nur Löcher" (6b): the hole pattern is the job, shown instead of the sheet. */
  const holes = $derived(plate.holes);
  const th = $derived(t.holes);
  const refName = $derived(holes ? m().draw.sketch.holes.refName[holes.how] : '');

  /** "Zurück zum Blech": the sheet with its parts is the job again; "Rückgängig" brings the pattern back. */
  function backToSheet() {
    const p = plate.holes;
    if (!p) return;
    const kept = $state.snapshot(p);
    plate.setHoles(null);
    notice.show(th.removed, undoAction(() => plate.setHoles(kept)));
  }

  /** A cut value or size as the table has it (up to 3 decimals), in the UI's number format. */
  const n = (v: number) => num(v, 3);
</script>

{#if dataOpen && cut}
  <CutDataPage onclose={closeData} />
{:else}
<div class="grid">
  {#if holes}
  <!-- A hole pattern: its own job, no sheet, no nesting, no margin, no rest sheet (6b). -->
  <section class="board" aria-label={th.label(holes.name)}>
    <div class="bar">
      <span class="htitle"><strong>{holes.name}</strong></span>
      <span class="spacer"></span>
      <Button onclick={backToSheet}>{th.back}</Button>
    </div>
    <div class="canvas holes">
      <HolePicture pattern={holes} labels />
    </div>
    <p class="hnote">{th.note}</p>
  </section>
  {:else}
  <section class="board" aria-label={t.board.label} style:--bar-h="{barHeight}px">
    <div class="bar" bind:clientHeight={barHeight}>
      <div class="seg" role="group" aria-label={t.board.view}>
        <button type="button" class:sel={!whole} aria-pressed={!whole} onclick={() => ((whole = false), (zoom = 1))}>{t.board.parts}</button>
        <button type="button" class:sel={whole} aria-pressed={whole} onclick={showAll}>{t.board.whole}</button>
      </div>
      {#if plate.sheet.outline}
        <!-- The shape's name opens "Neues Blech …" too: on a narrow screen it stands for that button. -->
        <button type="button" class="shape" title={t.newSheet.note} aria-haspopup="dialog" disabled={!!newBlock} onclick={() => (newOpen = true)}
          ><strong>{t.newSheet.shape}</strong>{#if shapeAt}<span class="long">&nbsp;· {t.newSheet.measured(shapeAt)}</span>{/if}</button
        >
      {:else}
        <!-- A rest sheet names itself in the picture; the button keeps to the size (X × Y). -->
        <button type="button" class="dims" class:rest={plate.used.length > 0} aria-label={t.board.changeSize} aria-haspopup="dialog" aria-expanded={sheetOpen} onclick={() => (sheetOpen = !sheetOpen)}>
          <span class="long">{(plate.used.length ? t.board.restSize : t.board.size)(n(plate.sheet.w), n(plate.sheet.h))}</span><span class="short">{n(plate.sheet.w)} × {n(plate.sheet.h)}</span><span class="sign" aria-hidden="true">▾</span>
        </button>
      {/if}
      <span class="newsheet" title={newBlock ?? undefined}><Button variant="text" state={newBlock ? 'locked' : 'ready'} why={newBlockShort} onclick={() => (newOpen = true)}>{t.newSheet.open}</Button></span>
      <span class="spacer"></span>
      <button type="button" class="toggle" aria-pressed={showPaths} aria-label={t.board.showPaths} onclick={() => (showPaths = !showPaths)}>
        <span class="box" aria-hidden="true">{showPaths ? '✓' : ''}</span>{t.board.paths}
      </button>
      <Button disabled={!plate.ready || plate.parts.length === 0} label={t.board.arrangeLabel} onclick={arrange}>{t.board.arrange}</Button>
    </div>
    <div class="canvas">
      <SheetView
        sheet={plate.sheet}
        parts={plate.placed}
        selected={plate.selected}
        clashes={plate.clashes}
        paths={showPaths ? (planned?.toolpaths ?? null) : null}
        dots={plate.holes ? [] : [...plate.markPoints, ...plate.bendPoints]}
        {focus}
        disabled={job.busy}
        used={plate.used}
        {usedSel}
        label={plate.used.length && !plate.sheet.outline ? t.board.restSize(n(plate.sheet.w), n(plate.sheet.h)) : null}
        onusedselect={pickArea}
        onselect={(id) => {
          plate.selected = id;
          usedSel = null;
        }}
        onmove={moveBy}
      />
      {#if focus}<div class="overview"><SheetOverview sheet={plate.sheet} area={focus} label={t.board.overview} /></div>{/if}
      <!-- Zoom only in the large picture: a narrow strip at the right. "Ganzes Blech" above the
           picture shows the whole sheet, so the strip has no "Alles" of its own (Review-D1 12). -->
      <div class="zoomstrip" role="group" aria-label={t.board.view}>
        <button type="button" aria-label={t.board.zoomIn} onclick={() => zoomBy(1.5)}>+</button>
        <button type="button" aria-label={t.board.zoomOut} onclick={() => zoomBy(1 / 1.5)}>−</button>
      </div>
      {#if plate.sheet.outline}<p class="ontable">{t.newSheet.asOnTable}</p>{/if}
      <!-- On a rest sheet the part list says it (with "Dieselben noch einmal"): nothing over the areas. -->
      {#if plate.ready && plate.parts.length === 0 && !plate.used.length}
        <div class="empty">
          <p>{t.board.empty}</p>
          <Button variant="primary" onclick={ondraw}>{t.board.drawPart}</Button>
        </div>
      {/if}
    </div>
    {#if sel}
      <div class="selbar">
        <span class="selname">{sel.name} <small>{templateSize(sel.template)}{sel.rot ? ` · ${sel.rot}°` : ''}</small></span>
        <Button onclick={() => plate.rotate(sel.id)}>{t.board.rotate}</Button>
        <Button onclick={() => copy(sel.id)}>{t.board.copy}</Button>
        <Button onclick={() => remove(sel.id)}>{t.board.remove}</Button>
      </div>
    {:else if selArea}
      <div class="selbar">
        <span class="selname">{t.used.area(clockTime(selArea.at))}</span>
        <Button disabled={job.busy} onclick={freeArea}>{t.used.free}</Button>
        <Button disabled={job.busy} label={t.used.freeAllLabel} onclick={freeAllAreas}>{t.used.freeAll}</Button>
      </div>
    {:else if newBlock && newBlock !== newBlockShort}
      <!-- Why "Neues Blech …" is locked, in full (the bar says it in a few words). -->
      <div class="selbar">
        <span class="selnote"><Icon name="lock" size={16} /> {newBlock}</span>
      </div>
    {:else if plate.used.length}
      <!-- S1: what the locked areas mean, and the way to free them all. -->
      <div class="selbar">
        <span class="selnote">{t.used.note}</span>
        <Button disabled={job.busy} label={t.used.freeAllLabel} onclick={freeAllAreas}>{t.used.freeAll}</Button>
      </div>
    {/if}
    {#if sheetOpen}
      <SheetDialog
        onclose={() => (sheetOpen = false)}
        {newBlock}
        onnew={() => {
          sheetOpen = false;
          newOpen = true;
        }}
      />
    {/if}
    {#if newOpen}<NewSheetDialog onclose={() => (newOpen = false)} {onmachine} />{/if}
  </section>
  {/if}
  {#if rowForm}<CutRowDialog was={rowForm === 'edit' ? plate.ownRow : null} onclose={() => (rowForm = null)} />{/if}

  <aside class="side" class:below={sideBelow} bind:this={sideEl} onscroll={sideEdge}>
    <!-- Closed, the surface with the sheet in cross-section is its own heading (Nutzer 21.12.);
         the word "Material" only heads the choice. -->
    {#snippet materialDone()}
      {#if cut && materialOpen}<Button variant="text" onclick={closeMaterial}>{t.material.done} ›</Button>{/if}
    {/snippet}
    <Card title={cut && !materialOpen ? undefined : t.material.title} aside={cut && materialOpen ? materialDone : undefined}>
      {#if cut && !materialOpen}
        <!-- The material is chosen here and everything is cut for it: a surface with the sheet in
             cross-section, so it is not overlooked (Nutzer 21.12.). -->
        <button type="button" class="summary" aria-expanded="false" aria-label={`${t.material.title}: ${dataName(cut.material)} ${n(cut.thickness)} mm, ${t.material.change}`} onclick={() => (materialOpen = true)}>
          <MaterialSwatch material={cut.material} thickness={cut.thickness} />
          <span class="mtext">
            <span class="mname"><strong>{dataName(cut.material)} {n(cut.thickness)}&nbsp;mm</strong></span>
            <span class="mdata">{dataName(cut.torch)}{#if named(cut.cartridge)}&nbsp;· {dataName(cut.cartridge)}{/if}</span>
            <!-- Non-breaking before each dot, so a wrapped line never starts with one. -->
            <span class="mdata mono"><span class="nw">{n(cut.feed)}&nbsp;mm/min&nbsp;·</span> {#if hasThc()}<span class="nw">{n(cut.volts)}&nbsp;V&nbsp;·</span>{/if} <span class="nw">{t.material.kerfShort}&nbsp;{n(cut.kerf)}</span></span>
          </span>
          <span class="change">{t.material.change}&nbsp;›</span>
        </button>
      {:else}
        <!-- The choice in the order it is made (Nutzer 21.12.): material with its cross-section,
             thickness, the values; the torch and its cartridge seldom change and come last. -->
        <div class="mats" role="group" aria-label={t.material.title}>
          {#each plate.materials as mat (mat)}
            <button type="button" class="mat" class:sel={plate.material === mat} aria-pressed={plate.material === mat} onclick={() => plate.setCut(plate.torch, mat, plate.thickness)}>
              <MaterialSwatch material={mat} thickness={plate.thickness} />
              <span>{dataName(mat)}</span>
            </button>
          {/each}
        </div>
        {#if plate.thicknesses.length}<span class="label">{t.material.thickness}</span>{/if}
        <div class="chips seg mono" role="group" aria-label={t.material.thicknessLabel}>
          {#each plate.thicknesses.filter((th) => !edgeOnly.has(th)) as th (th)}
            <button type="button" class:sel={plate.thickness === th} aria-pressed={plate.thickness === th} onclick={() => plate.setCut(plate.torch, plate.material, th)}>{n(th)}</button>
          {/each}
        </div>
        {#if plate.thicknesses.some((th) => edgeOnly.has(th))}
          <span class="label">{t.material.edgeOnly}</span>
          <div class="chips seg mono" role="group" aria-label={t.material.edgeOnly}>
            {#each plate.thicknesses.filter((th) => edgeOnly.has(th)) as th (th)}
              <button type="button" class:sel={plate.thickness === th} aria-pressed={plate.thickness === th} onclick={() => plate.setCut(plate.torch, plate.material, th)}>{n(th)}</button>
            {/each}
          </div>
        {/if}
        {#if cut}
          <!-- The values as a grid of figures: the number large on top, what it is below (column-reverse). -->
          <dl class="vals">
            <div><dt>{t.material.feed}</dt><dd>{n(cut.feed)}<small>&nbsp;mm/min</small></dd></div>
            {#if hasThc()}<div><dt>{t.material.volts}</dt><dd>{n(cut.volts)}<small>&nbsp;V</small></dd></div>{/if}
            <div><dt>{t.material.kerf}</dt><dd>{n(cut.kerf)}<small>&nbsp;mm</small></dd></div>
            <div><dt>{t.material.current}{#if !chart || named(cut.cartridge)}<small class="cur-hint">{t.material.currentHint(sourceName())}</small>{/if}</dt><dd>{n(cut.current)}<small>&nbsp;A</small></dd></div>
            {#if cut.edgeStart}
              <!-- No pierce: the torch fires at cut height over the edge and waits there. -->
              <div><dt>{t.material.cutHeight}</dt><dd>{n(cut.cutHeight)}<small>&nbsp;mm</small></dd></div>
              <div><dt>{t.material.edgeWait}</dt><dd>{n(cut.pierceDelay)}<small>&nbsp;s</small></dd></div>
            {:else}
              <div><dt>{t.material.heights}</dt><dd>{n(cut.pierceHeight)} / {n(cut.cutHeight)}<small>&nbsp;mm</small></dd></div>
              <div><dt>{t.material.pierceDelay}</dt><dd>{n(cut.pierceDelay)}<small>&nbsp;s</small></dd></div>
            {/if}
          </dl>
          <div class="adjust"><Button variant="text" onclick={() => (dataOpen = true)}>{t.material.adjust} ›</Button></div>
        {/if}
        {#if torches.length > 1}
          <span class="label rule">{t.material.torch}</span>
          <div class="seg" role="group" aria-label={t.material.torch}>
            {#each torches as torch (torch)}
              <button type="button" class:sel={plate.torch === torch} aria-pressed={plate.torch === torch} onclick={() => plate.setCut(torch, plate.material, plate.thickness)}>{dataName(torch)}</button>
            {/each}
          </div>
        {/if}
        {#if showKinds}
          <span class="label">{nozzles ? t.material.nozzle : t.material.cartridge}</span>
          <div class="seg cartridge" role="group" aria-label={nozzles ? t.material.nozzle : t.material.cartridge}>
            {#each consumables().map((c) => c.key) as k (k)}
              <button type="button" class:sel={kind === k} aria-pressed={kind === k} disabled={chartsOf(k).length === 0} onclick={() => pickKind(k)}>{dataName(k)}{#if partNo(k)}<small>{partNo(k)}</small>{/if}</button>
            {/each}
          </div>
          {#if slow && chartsDiffer}
            <span class="label">{t.material.speed}</span>
            <div class="seg" role="group" aria-label={t.material.speed}>
              {#each [[kind, t.material.speedFast], [slow, t.material.speedSlow]] as const as [k, label] (k)}
                <button type="button" class:sel={plate.cartridge === k} aria-pressed={plate.cartridge === k} disabled={!fineCharts.includes(k)} onclick={() => pickChart(k)}>{label}</button>
              {/each}
            </div>
          {/if}
          {#if slow && chartsDiffer}<p class="muted">{t.material.speedHelp}</p>{:else if kindHint}<p class="muted">{kindHint}</p>{/if}
        {/if}
        {#if plate.ready}
          <div class="adjust">
            {#if plate.ownRow}<Button variant="text" onclick={() => (rowForm = 'edit')}>{t.material.rowEdit} ›</Button>{/if}
            <Button variant="text" onclick={() => (rowForm = 'new')}>{t.material.rowNew} ›</Button>
          </div>
        {/if}
      {/if}
      {#if cut?.checked && plate.cutOverride?.checkedAt}
        <p class="muted">{ownValues ? t.material.ownPrefix : ''}{checkedText(plate.cutOverride.checkedAt)}</p>
      {:else if cut && ownValues}
        <p class="guide"><strong>{t.material.ownTitle}</strong> {t.material.ownHint}</p>
      {:else if cut}
        <p class="guide">
          {#if plate.ownRow}<strong>{t.material.rowTitle}</strong> {t.material.ownHint}{:else if chart}<strong>{t.material.guideTitle(chart.maker)}</strong> {t.material.guideHint(chart.chart)}{:else}<strong>{t.material.estimateTitle}</strong> {t.material.estimateHint}{/if}
        </p>
      {/if}
      {#if cut && tooFast(cut.feed)}
        <p class="guide"><strong>{t.material.tooFastTitle}</strong> {t.material.tooFast(n(maxXyRate()))}</p>
      {/if}
      {#if cut?.edgeStart}
        <!-- Hypertherm "Edge Start" (Entwurf Kanten-Anschnitt): outlines from the sheet edge,
             holes from drilled start holes or left. -->
        <p class="guide"><strong>{t.material.edgeTitle}</strong> {plate.ownRow || !chart ? t.material.edgeHintOwn : t.material.edgeHint(chart.maker)}</p>
        {#if !holes && plate.partsHaveHoles}
          <span class="label">{t.material.edgeHoles}</span>
          <div class="seg" role="group" aria-label={t.material.edgeHoles}>
            {#each [['drill', t.material.edgeDrill], ['skip', t.material.edgeSkip]] as const as [k, label] (k)}
              <button type="button" class:sel={plate.edgeHoles === k} aria-pressed={plate.edgeHoles === k} onclick={() => plate.setEdgeHoles(k)}>{label}</button>
            {/each}
          </div>
          {#if plate.edgeHoles === 'skip'}<p class="muted">{t.material.edgeSkipHint}</p>{/if}
        {/if}
        {#if plate.drills.length}
          <p class="muted">{t.material.drillHint(plate.drills.length, n(DRILL_DIAMETER))}</p>
          <div class="adjust"><Button variant="text" onclick={() => (drillsOpen = !drillsOpen)}>{t.material.drillList} {drillsOpen ? '▴' : '▾'}</Button></div>
          {#if drillsOpen}
            <ol class="drills mono">
              {#each plate.drills as [x, y], i (i)}
                <li><span>B{i + 1}</span><span>{t.material.drillAt(num(x, 1), num(y, 1))}</span></li>
              {/each}
            </ol>
          {/if}
        {/if}
      {/if}
      {#if !plate.holes && plate.markPoints.length}<p class="muted">{t.material.markHint(plate.markPoints.length)}</p>{/if}
      {#if !plate.holes && plate.bendPoints.length}<p class="muted">{t.material.bendHint(plate.bendPoints.length)}</p>{/if}
    </Card>

    {#if holes}
      <Card title={th.title}>
        <dl>
          <dt>{th.ref}</dt><dd class="ref">{refName}</dd>
          <dt>{m().library.holes}</dt><dd>{holes.shape.holes.length}</dd>
        </dl>
        <div class="actions">
          <Button onclick={ondraw}>{th.edit}</Button>
        </div>
        {#if plate.parts.length}<p class="muted">{th.backNote(plate.parts.length)}</p>{/if}
      </Card>
    {:else}
    <!-- The list scrolls inside its card, the buttons below it stay in reach (S3). -->
    <div class="partsbox">
    <Card title={t.parts.title(plate.parts.length)}>
      {#if plate.parts.length === 0}
        <p class="muted">{t.parts.none}</p>
        {#if plate.used.length && plate.again.length}
          <!-- After "Weitere Teile" (S1): the parts cut last, once more beside the locked areas. -->
          <Button variant="primary" onclick={placeAgain}>{m().machine.finished.again}</Button>
        {/if}
      {:else}
        <!-- A web too thin for this sheet holds the job back: on top, where it is seen without scrolling. -->
        {#each plate.thinWebs as k (k.ids[0])}
          {@const text = m().cut.blocker.thinWeb(num(k.w, 1), num(plate.thickness, 1), k.name)}
          <div class="webbox" role="alert">
            <p>{text}</p>
            <Button onclick={ondraw}>{t.parts.toDraw}</Button>
          </div>
        {/each}
        <ul class="parts" use:fadeBelow>
          {#each groups as g (g.key)}
            {@const on = plate.selected !== null && g.ids.includes(plate.selected)}
            {@const broken = g.ids.some((id) => plate.broken.has(id))}
            <li>
              <button
                type="button"
                class="pick"
                class:sel={on}
                class:clash={broken || g.ids.some((id) => plate.clashes.has(id))}
                class:thin={g.ids.some((id) => thinIds.has(id))}
                aria-pressed={on}
                onclick={() => pickGroup(g)}
              >
                <span class="ptext">
                  <span class="pname">{g.name}</span>
                  <span class="psize">{g.variant ? t.parts.variant(g.variant) : ''}{broken ? t.parts.broken : templateSize(g.template)}</span>
                </span>
              </button>
              <!-- − ×2 + (D1): the count between its keys, the keys apart enough for a glove. -->
              <button type="button" class="step" aria-label={t.parts.less(g.name)} onclick={() => less(g)}><Icon name="minus" size={22} /></button>
              <span class="pcount">×{g.ids.length}</span>
              <button type="button" class="step" aria-label={t.parts.more(g.name)} disabled={broken} onclick={() => more(g)}><Icon name="plus" size={22} /></button>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="actions">
        <Button variant="text" onclick={ondraw}>+ {t.board.drawPart}</Button>
        {#if plate.parts.length}<Button variant="quiet" onclick={clearAll}>{t.parts.removeAll}</Button>{/if}
      </div>
    </Card>
    </div>
    {/if}

    {#if plate.sheet.outline && !holes}
      <!-- S3: the shape from the machine; what it means for arranging and what is still to do there. -->
      <p class="shapenote">{t.newSheet.note}</p>
    {/if}
    <details class="more">
      <summary>{t.options.title}</summary>
      <div class="two">
        <NumberField label={t.options.leadIn} value={plate.options.leadIn} min={0.5} max={20} onchange={(v) => plate.setOptions({ leadIn: v })} />
        <NumberField label={t.options.leadOut} value={plate.options.leadOut} min={0} max={20} onchange={(v) => plate.setOptions({ leadOut: v })} />
        <NumberField label={t.options.holeFactor} value={plate.options.holeFactor} unit="" min={0} max={10} onchange={(v) => plate.setOptions({ holeFactor: v })} />
        <NumberField label={t.options.holeFeed} value={plate.options.holeFeedPct} unit="%" min={20} max={100} onchange={(v) => plate.setOptions({ holeFeedPct: v })} />
        <NumberField label={t.options.overburn} value={plate.options.overburn} min={0} max={10} onchange={(v) => plate.setOptions({ overburn: v })} />
        <NumberField label={t.options.probeStart} value={plate.options.probeStart} min={3} max={plate.options.safeZ} onchange={(v) => plate.setOptions({ probeStart: v })} />
        <!-- Measured as a diameter in the workshop; the CAM keeps the radius. -->
        <NumberField label={t.options.torchDiameter} value={plate.options.torchRadius * 2} min={10} max={200} onchange={(v) => plate.setOptions({ torchRadius: v / 2 })} />
        <NumberField label={t.options.slatSpacing} value={plate.options.slatSpacing} min={0} max={500} onchange={(v) => plate.setOptions({ slatSpacing: v })} />
        <NumberField label={t.options.rapidClearance} value={plate.options.rapidClearance} min={0} max={100} onchange={(v) => plate.setOptions({ rapidClearance: v })} />
      </div>
      <p class="optnote">{t.options.rapidNote}</p>
    </details>
  </aside>

  <footer class="go">
    {#if question}
      <ConfirmBox label={t.go.replaceLabel} row oncancel={() => (question = null)}>
        <p>{question}</p>
        <Button autofocus onclick={() => (question = null)}>{m().common.cancel}</Button>
        <Button variant="primary" disabled={!!startReason} onclick={() => replace(true)}>{t.go.replace}</Button>
      </ConfirmBox>
    {:else}
      {#if summary && holes}
        <span class="sum"><strong>{summary.pierces}</strong> {th.holeWord(summary.pierces)} · <strong>{summary.length}</strong> {t.go.metres} · <strong>{durationText(summary.duration)}</strong></span>
      {:else if summary}
        <span class="sum"><strong>{plate.placed.size}</strong> {t.go.parts(plate.placed.size)} · <strong>{summary.pierces}</strong> {t.go.contours(summary.pierces)} · <strong>{summary.length}</strong> {t.go.metres} · <strong>{durationText(summary.duration)}</strong></span>
      {/if}
      {#if plate.warnText}
        <!-- A mark before the yellow text: the colour alone does not carry it (11.2), next to orange leads. -->
        <span class="warn"><span class="mark" aria-hidden="true">!</span>{plate.warnText}</span>
        {#if plate.needsAck}<Button onclick={() => plate.ackWarnings()}>{t.go.seen}</Button>{/if}
      {/if}
      <span class="reason">{step?.kind === 'open' ? '' : (startReason ?? '')}</span>
      {#if step?.kind !== 'open' && plate.arrangeHelps && startReason === plate.blocker}<Button onclick={arrange}>{t.board.arrange}</Button>{/if}
      <!-- What the machine holds, beside the button: a line under it would move it (rule 6). -->
      {#if match === 'current'}
        <span class="at">{t.go.atMachine}</span>
      {:else if match === 'stale'}
        <span class="at stale">{t.go.atMachineOld}</span>
      {/if}
      {#if step?.kind === 'open'}
        <Button variant="primary" size="l" onclick={toMachine}>{t.go.toMachine}</Button>
      {:else}
        <Button variant="primary" size="l" disabled={!!startReason || !planned} onclick={toMachine}>{t.go.checkAndSend}</Button>
      {/if}
    {/if}
  </footer>
</div>
{/if}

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
  }
  /* One row (S3): the sheet's name gives way first, Arrange never wraps. */
  .bar {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  .bar > :global(*) {
    flex: none;
  }
  .bar > .shape {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dims .short {
    display: none;
  }
  .dims.rest .long {
    display: none;
  }
  .dims.rest .short {
    display: inline;
  }
  /* The free shape in the bar: its name and when it was measured, as text (it opens "Neues Blech …"). */
  .shape {
    min-height: var(--touch);
    padding: 0 var(--space-1);
    border: none;
    background: none;
    font: inherit;
    font-size: 14px;
    color: var(--text-muted);
    white-space: nowrap;
    cursor: pointer;
  }
  /* A low screen keeps the part list: the note gives way (its text is the shape name's title too). */
  @media (max-height: 780px) {
    .shapenote {
      display: none;
    }
  }
  .ontable {
    position: absolute;
    top: var(--space-2);
    right: var(--space-3);
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    pointer-events: none;
  }
  .shape strong {
    color: var(--text);
  }
  /* What the rapid values do, under the options: quiet text, no frame. */
  .optnote {
    margin: var(--space-2) 0 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .shapenote {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-l);
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  /* Below 1400 px the size button says only the numbers ("1500 × 1000"), never cut off. */
  @media (max-width: 1400px) {
    .dims .long {
      display: none;
    }
    /* A locked "Neues Blech …" keeps its lock, the reason is in the dialog and the tooltip. */
    /* Only the lock: the reason is the tooltip (no room beside the size). */
    .newsheet :global(.why) {
      font-size: 0;
      gap: 0;
    }
    .newsheet :global(.btn) {
      padding-inline: var(--space-2);
    }
    .bar {
      column-gap: var(--space-2);
    }
    .dims .short {
      display: inline;
    }
  }
  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: minmax(0, 1fr) 320px;
      padding: var(--space-4) var(--space-5) var(--space-4);
    }
    /* 1024 px: the bar stays one row, Arrange included; the size button says only the numbers. */
    .bar {
      column-gap: var(--space-2);
    }
    .bar .seg button {
      padding: 0 var(--space-2);
    }
    .dims .long,
    .shape .long,
    .newsheet {
      display: none;
    }
    .dims .short {
      display: inline;
    }
  }
  /* A locked "Neues Blech …" keeps to a few words in the bar and gives way first: the bar never
     reaches into the side column (Review-D1 1). */
  .bar > .newsheet {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
  }
  .newsheet :global(.btn) {
    max-width: 100%;
    min-width: 0;
  }
  .newsheet :global(.why) {
    flex: 0 1 auto;
    /* The lock always stays, the reason shortens. */
    min-width: 22px;
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .spacer {
    flex: 1;
  }
  /* A text button carries its sign (12.2 rule 3): ▾ opens size and "Neues Blech …". */
  .dims .sign {
    margin-left: var(--space-2);
    font-family: var(--font-ui);
    font-size: 14px;
    color: var(--text-2);
  }
  /* The sheet's size is the board's heading (D1), a tap changes it. */
  .dims {
    min-height: var(--touch);
    padding: 0 var(--space-2);
    background: none;
    border: none;
    border-radius: var(--radius-s);
    color: var(--text);
    font: inherit;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }
  .canvas {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .overview {
    position: absolute;
    top: var(--space-2);
    right: calc(var(--space-2) + 56px + var(--space-2));
  }
  .zoomstrip {
    position: absolute;
    top: var(--space-2);
    right: var(--space-2);
    width: 56px;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .zoomstrip button {
    min-height: var(--touch);
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: var(--button);
    color: var(--text);
    font: inherit;
    font-size: 20px;
    font-weight: 700;
    cursor: pointer;
  }
  .canvas.holes {
    padding: var(--space-4);
  }
  .htitle {
    line-height: var(--touch);
    padding: 0 var(--space-2);
    color: var(--text-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar > .htitle {
    flex: 0 1 auto;
    min-width: 0;
  }
  .htitle strong {
    color: var(--text);
  }
  .hnote {
    margin: 0;
    padding: var(--space-2) var(--space-2) 0;
    border-top: 1px solid var(--border);
    font-size: 14px;
    color: var(--text-2);
  }
  dd.ref {
    font-family: inherit;
    font-weight: 700;
    color: var(--laser);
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
  /* The rest sheet's note (S1): two lines at most, the button keeps its place. */
  .selnote {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-2);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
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
  .side > :global(*) {
    flex-shrink: 0;
  }
  .side.below {
    mask-image: linear-gradient(to bottom, #000 calc(100% - 40px), transparent);
  }
  /* The part card gives way, never below a row and its buttons (its min-content height). */
  .side > .partsbox {
    flex: 0 1 auto;
    display: flex;
    flex-direction: column;
  }
  .partsbox > :global(.card) {
    flex: 1 1 auto;
  }
  .partsbox .parts {
    flex: 0 1 auto;
    min-height: 52px;
    overflow-y: auto;
  }
  /* More parts below the edge: the list fades out there (fadeBelow), so a cut row reads as "scrolls". */
  .partsbox .parts:global(.below) {
    mask-image: linear-gradient(to bottom, #000 calc(100% - 32px), transparent);
  }
  .partsbox .actions {
    flex: none;
  }
  /* A web too thin for this sheet: a finding (amber) with the way back to the drawing. */
  .webbox {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
    border: 1px solid var(--warn);
    border-radius: var(--radius-m);
    font-size: 14px;
    color: var(--text-2);
  }
  .webbox p {
    margin: 0;
  }
  .webbox :global(.btn) {
    flex: none;
    white-space: nowrap;
  }
  .chips {
    flex-wrap: wrap;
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
    border: none;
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
    border: 1.5px solid var(--rim);
    border-radius: 5px;
    color: var(--accent);
  }
  .chips button {
    flex: 0 0 auto;
    min-width: 52px;
    font-family: var(--font-mono);
  }
  .label {
    font-size: 13px;
    color: var(--text-muted);
  }
  .summary {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: var(--space-3);
    background: var(--surface-2);
    border: none;
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .summary:active {
    background: var(--surface-3);
  }
  .mtext {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .mname {
    font-size: 19px;
    line-height: 1.2;
    color: var(--text);
  }
  .mname strong {
    font-weight: 700;
  }
  .mdata {
    font-size: 13px;
    line-height: 1.35;
  }
  .mdata.mono {
    font-family: var(--font-mono);
  }
  .nw {
    white-space: nowrap;
  }
  /* Looks like a button, 48 px high at the right (S1): the whole summary is the touch target. */
  .change {
    flex: none;
    align-self: center;
    display: inline-flex;
    align-items: center;
    min-height: var(--touch);
    padding: 0 var(--space-2);
    color: var(--accent);
    font-size: 15px;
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
  /* Below the amps, so the narrow column never scrolls sideways. */
  .cur-hint {
    display: block;
    font-size: 12px;
  }
  /* Material tiles: the sheet's cross-section above its name, no rim; the chosen one a surface. */
  .mats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
  }
  .mat {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--touch);
    padding: var(--space-2) var(--space-1);
    border: none;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .mat.sel {
    background: var(--chosen);
    color: var(--text);
  }
  .mat :global(.swatch) {
    width: 68px;
    height: auto;
  }
  .label.rule {
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  /* Figures: value large above, its name small below; two columns. */
  .drills {
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 13px;
  }
  .drills li {
    display: grid;
    grid-template-columns: 2.5em 1fr;
    padding: 2px 0;
  }
  .drills li > span:first-child {
    font-weight: 600;
  }
  .vals {
    margin: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-3) var(--space-4);
  }
  .vals > div {
    display: flex;
    flex-direction: column-reverse;
    justify-content: flex-end;
    gap: 2px;
  }
  .vals dd {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 17px;
    font-weight: 700;
    text-align: left;
    color: var(--text);
  }
  .vals dd small {
    font-size: 13px;
    font-weight: 400;
    color: var(--text-2);
  }
  .vals dt {
    font-size: 12px;
    color: var(--text-muted);
  }
  .adjust {
    display: flex;
    justify-content: flex-start;
    margin-left: calc(-1 * var(--space-3));
  }
  /* Two cartridges, each with its Hypertherm part number under the name. */
  .cartridge button {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    white-space: normal;
    line-height: 1.15;
  }
  .cartridge small {
    font-size: 11px;
    font-weight: 400;
    color: var(--text-muted);
  }
  .guide {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-muted);
  }
  .guide strong {
    font-weight: 600;
    color: var(--text-2);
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
  }
  /* One row per kind, a line between rows (D1): the name selects a piece on the sheet, [−] and [+]
     change the count. */
  .parts li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border);
  }
  .parts li:first-child {
    border-top: none;
  }
  .pick {
    flex: 1;
    min-width: 0;
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius-s);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  /* Chosen: a surface without a rim (Design-Konzept 12.2). No negative margin: the list scrolls
     and would cut the surface off at its left edge (Nutzer 21.12.). */
  /* The chosen part: the surface lies under the whole row, − ×2 + included (Review Kanten-Anschnitt, Kann 3). */
  .parts li:has(> .pick.sel) {
    background: var(--chosen);
  }
  .pick.clash {
    border-left: 3px solid var(--danger);
  }
  .pick.thin:not(.clash) {
    border-left: 3px solid var(--warn);
  }
  .step {
    flex: none;
    width: var(--touch);
    min-height: var(--touch);
    display: grid;
    place-items: center;
    background: var(--button);
    border: none;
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
    min-width: 3ch;
    text-align: center;
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text);
  }
  .pname {
    font-weight: 600;
  }
  .pname,
  /* The sizes may take a second line where the column is narrow: never "⌀ 220, 8 × ⌀ …". */
  .psize {
    max-width: 100%;
    overflow-wrap: break-word;
  }
  .psize {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--text-muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  /* Side by side while both labels fit on one line; where they do not, one under the other
     (a label never wraps inside its button, "Alle / entfernen"). */
  .actions {
    justify-content: space-between;
  }
  .actions > :global(*) {
    flex: 0 1 auto;
    white-space: nowrap;
    padding-inline: var(--space-2);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr;
    gap: var(--space-2);
  }
  .more {
    border-top: 1px solid var(--border);
  }
  /* A text button with its sign (Design-Konzept 12.2 rule 3): ▾ opens, ▴ closes. */
  .more summary {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-weight: 600;
    cursor: pointer;
    list-style: none;
  }
  .more summary::-webkit-details-marker {
    display: none;
  }
  .more summary::after {
    content: '▾';
    color: var(--text-2);
  }
  .more[open] summary::after {
    content: '▴';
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
    color: var(--text);
    font-size: 14px;
  }
  .warn .mark {
    display: inline-grid;
    place-items: center;
    width: 16px;
    height: 16px;
    margin-right: 6px;
    border-radius: 50%;
    background: var(--warn-fill);
    color: var(--on-warn);
    font-weight: 700;
    font-size: 11px;
    vertical-align: 1px;
  }
  .reason {
    flex: 1;
    text-align: right;
    color: var(--text-muted);
    font-size: 14px;
  }
  .at {
    flex: none;
    max-width: 22ch;
    font-size: 13px;
    line-height: 1.3;
    text-align: right;
    color: var(--text-muted);
  }
  .at.stale {
    color: var(--warn);
  }
  /* Up to five cartridges (Powermax105 SYNC): on to a second row. */
  .cartridge {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
  }
</style>
