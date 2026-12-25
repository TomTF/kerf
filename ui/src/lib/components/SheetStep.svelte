<script lang="ts">
  import Button from './Button.svelte';
  import DrillMarks from './DrillMarks.svelte';
  import EdgeAlign from './EdgeAlign.svelte';
  import FormStep from './FormStep.svelte';
  import Icon from './Icon.svelte';
  import SheetPicture from './SheetPicture.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import { isEdgeStart } from '../job/start-holes';
  import { lockedForJob } from '../job/locked-areas';
  import { smallView } from '../sheet-view-box';
  import { m } from '../i18n/i18n.svelte';
  import type { SheetPart, SheetStep } from '../setup';
  import { setup as live } from '../setup-state.svelte';
  import { sheetForm } from '../sheet-form.svelte';
  import { zeroing } from '../zeroing.svelte';
  import { drillMarks, drillText } from '../drill-marks.svelte';

  /**
   * The body of the step "Blech" (Design-Konzept M1, M6, 12/D1): the handgrip as one large
   * sentence ("Brenner über die Ecke links vorne fahren."), "Ausrichten" for a sheet that lies
   * askew, and its points: "Ecke links vorne", "Oberfläche antasten", "Umriss abfahren" (offered).
   * The picture of the corner is the large one beside the steps (Maschine's middle zone). The free
   * shape (4a) is offered as a line under the points; it takes the corner's place (FormStep), its
   * picture is the large one too; surface and outline follow once the shape is done. `sheet` comes
   * from setupSteps, `onsheet` opens Schneiden.
   */
  let { sheet, onsheet = () => {} }: { sheet: SheetStep; onsheet?: () => void } = $props();

  const t = $derived(m().machine.setup);
  const corner = $derived(sheet.parts[0]!);
  const ask = $derived(live.align?.step === 'ask' ? live.align : null);
  /** How to find the corner, while it is the point to do now. */
  const how = $derived(corner.now && !corner.set && !live.aligning);
  /** The sentence of the step: with a laser on the torch the corner is found with its crosshair. */
  const say = $derived(sheetForm.cornerWithLaser ? t.howLaser : t.how);
  /** The undo of a corner or surface set here, while it can still be done. */
  const undoOf = (p: SheetPart) =>
    p.id === 'corner' && p.done ? zeroing.inlineUndo(['x', 'y']) : p.id === 'surface' && p.done ? zeroing.inlineUndo(['z']) : null;
  const variant = (p: SheetPart) => (p.primary ? 'primary' : 'secondary');
  const free = $derived(sheetForm.free);
  /** The rows under the shape or the corner: a free shape has its own body for the first point. */
  const rows = $derived(free ? sheet.parts.slice(1) : ask ? sheet.parts.slice(0, 1) : sheet.parts);
  /** Surface on a free shape: the torch goes to the probe spot first when it is not over the sheet. */
  const toProbe = (p: SheetPart) => free && p.id === 'surface' && p.now && !sheetForm.torchInside && !!sheetForm.probeSpot;
  const fm = $derived(m().machine.form);
  /** Whether the row has a button in the button column; without, its text actions take that place too. */
  const hasBtn = (p: SheetPart) =>
    p.id === 'corner' ? p.now && !live.aligning : p.id === 'surface' ? toProbe(p) || p.now || p.done : corner.set && !live.aligning;
  /**
   * Below 1180 px the large picture is behind the tab "Job": the sentence gets a small one beside
   * it, sheet, job and corner (Review-D1 13). Hidden by CSS where the large one stands beside.
   */
  const locked = $derived(lockedForJob(plate.used, { fromSheet: job.origin?.kind === 'sheet' || !job.origin, rotation: job.rotation }));
  /** A job that starts at the sheet edge: the torch fires over the edge, so the corner must sit exactly (Review Kanten-Anschnitt 7). */
  const edge = $derived(!!job.program && isEdgeStart(job.program.lines));
  /** "Bohrpunkte markieren" (M11): offered once the corner is set, for a job with start holes. */
  const dt = $derived(drillText());
  const drillN = $derived(drillMarks.points.length);
  const drillsDone = $derived(drillMarks.marked || (drillN > 0 && drillMarks.punched.length === drillN));
  const drillState = $derived(
    drillMarks.marking
      ? dt.rowRunning
      : drillMarks.marked
        ? dt.rowMarked(drillN)
        : drillMarks.punched.length > 0
          ? dt.rowLaser(drillMarks.punched.length, drillN)
          : dt.rowOffer(drillN),
  );
  const view = $derived(smallView(plate.sheet, live.jobBounds && !job.rotation ? live.jobBounds : null, locked).view);
</script>

{#snippet hint()}
  <div class="how">
    <!-- The handgrip in one large sentence (D1): the picture of the corner is the large one beside the steps. -->
    <div class="words">
      <p class="say">{say.a}<strong>{say.b}</strong>{say.c}</p>
      {#if edge}<p class="edge">{t.edgeCorner}</p>{/if}
    </div>
    <div class="small" aria-hidden="true">
      <SheetPicture sheet={plate.sheet} job={live.jobBounds} {locked} {view} rotation={job.rotation} width={170} height={110} />
    </div>
  </div>
{/snippet}

<div class="sheet">
  <div class="side">
    {#if free}
      <FormStep part={corner} {onsheet} how={true} />
      {#if sheet.note}<p class="note">{sheet.note}</p>{/if}
    {/if}
    {#if how && !free}{@render hint()}{/if}
    {#if free && !corner.done}
      <!-- What follows the shape, in one line while it is not done (M9). -->
      <p class="later">
        <span class="mark" aria-hidden="true">•</span><span class="what">{fm.later}&nbsp;· <span class="rec">{fm.outlineRec}</span></span>
      </p>
    {:else}
    <ul class="parts">
      <!-- While the tilt question is open, only the corner and the question: the rows below come back after it. -->
      {#each rows as p (p.id)}
        {@const undo = undoOf(p)}
        <li class="part" class:now={p.now} class:set={p.set} class:warned={p.warn && p.set} class:optional={p.optional}>
          <span class="mark" aria-hidden="true">{p.warn && p.set ? '!' : p.set ? '✓' : '•'}</span>
          <span class="text">
            <span class="name">{t.parts[p.id]}</span>
            {#if p.state}<span class="state" class:warn={p.warn} class:rec={p.recommended && !p.done}>{p.state}</span>{/if}
            {#if p.id === 'surface' && p.now && !p.busy && !p.warn}<span class="sub">{t.sub.surface}</span>{/if}
          </span>
          <!-- What does not move the machine: text with a sign (Design-Konzept 12.7). -->
          <span class="tacts" class:wide={!hasBtn(p)}>
            {#if undo}<Button variant="text" size="s" disabled={!undo.ready} onclick={undo.run}><Icon name="undo" size={16} />{m().common.undo}</Button>{/if}
            {#if p.id === 'corner' && p.set && !p.now && !live.aligning}
              <Button variant="text" size="s" disabled={!!p.reason} onclick={() => live.alignOpen()}>{t.align} ›</Button>
            {/if}
          </span>
          <!-- What moves the machine or is to do now: one column, so the buttons stand in one width. -->
          {#if hasBtn(p)}
          <span class="btns">
            {#if p.id === 'corner'}
              {#if p.now && !live.aligning}
                <SpotTarget id="zero">
                  <Button variant={variant(p)} size="s" disabled={!!p.reason} onclick={() => live.zeroXY()}>{t.cornerHere}</Button>
                </SpotTarget>
              {/if}
            {:else if p.id === 'surface'}
              {#if toProbe(p)}
                <!-- A free shape: probe on the sheet, inside its margin; the torch goes there first. -->
                <SpotTarget id="zeroZ">
                  <Button
                    variant={variant(p)}
                    size="s"
                    disabled={!!p.reason || p.busy}
                    state={sheetForm.moveBlock ? 'locked' : 'ready'}
                    why={sheetForm.moveBlock}
                    onclick={() => void sheetForm.goToProbe()}
                    ><span class="moves-dot"></span>{fm.toProbe}</Button
                  >
                </SpotTarget>
              {:else if p.now}
                <SpotTarget id="zeroZ">
                  <Button variant={variant(p)} size="s" disabled={!!p.reason || p.busy} onclick={() => void live.probeZ()}><span class="moves-dot"></span>{t.probe}</Button>
                </SpotTarget>
              {:else if p.done}
                <Button variant="quiet" size="s" state={p.reason ? 'locked' : 'ready'} onclick={() => void live.probeZ()}><span class="moves-dot"></span>{t.again}</Button>
              {/if}
            {:else if corner.set && !live.aligning}
              <!-- Offered once the corner is there: the outline runs around the job from it. -->
              <SpotTarget id="frame">
                <Button variant="quiet" size="s" state={p.reason ? 'locked' : 'ready'} onclick={() => job.frame(sheetForm.traceWithLaser ? sheetForm.laser : null)}><span class="moves-dot"></span>{t.trace}</Button>
              </SpotTarget>
            {/if}
          </span>
          {/if}
        </li>
        {#if p.id === 'corner' && (live.aligning || sheet.note)}
          <!-- The edge flow and the travel check belong to the corner: right below it (rule 3). -->
          <li class="below">
            <EdgeAlign ready={!p.reason} picture />
            {#if sheet.note}<p class="note">{sheet.note}</p>{/if}
          </li>
        {/if}
      {/each}
      {#if drillMarks.offered && corner.set && !live.aligning}
        <!-- Optional, locks nothing (M11): the whole row opens and closes it, a chevron at the end. -->
        <li class="part optional" class:set={drillsDone}>
          <button
            type="button"
            class="rowbtn"
            aria-expanded={drillMarks.open}
            disabled={drillMarks.marking || drillMarks.going !== null}
            onclick={() => drillMarks.toggle()}
          >
            <span class="mark" aria-hidden="true">{drillsDone ? '✓' : '•'}</span>
            <span class="text"><span class="name">{dt.name}</span><span class="state">{drillState}</span></span>
            <span class="chev" aria-hidden="true"><Icon name={drillMarks.open ? 'chevron-up' : 'chevron-down'} size={18} /></span>
          </button>
        </li>
        {#if drillMarks.open}<li class="below"><DrillMarks /></li>{/if}
      {/if}
    </ul>
    {/if}
    <!-- Under the points (Review-D1 5): Ausrichten takes the corner as its first point, so it is
         offered after "Ecke hier", not above it. Rechteck is the usual sheet: the free shape is
         offered too (D1, 11.7). Both as quiet text on one line, no buttons (Nutzer 21.12.): the
         whole sentence is the touch target. -->
    {#if (how && !free) || !corner.done || free}
      <div class="more">
        {#if how && !free}
          <button type="button" class="more-link" disabled={!!corner.reason} onclick={() => live.alignOpen()}
            ><span class="q">{t.tilted}</span> <span class="go">{t.alignLink}</span></button
          >
        {/if}
        {#if free}
          <button type="button" class="more-link" disabled={!!live.align || !!corner.reason} onclick={() => sheetForm.setMode('rect')}
            ><span class="go">{fm.toRect}</span></button
          >
        {:else if !corner.done}
          <button type="button" class="more-link" disabled={!!live.align || !!corner.reason} onclick={() => sheetForm.setMode('free')}
            ><span class="q">{fm.toFree}</span> <span class="go">{fm.toFreeLink}</span></button
          >
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .sheet {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  /* Rechteck · Freie Form: a segmented choice, 48 px. */
  .later {
    margin: 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 36px;
    border-top: 1px solid var(--border);
    font-size: 14px;
    color: var(--text-2);
  }
  .later .mark {
    flex: none;
    width: 14px;
  }
  /* One line where it fits; wrapped, the words stay together after the dot. */
  .later .what {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .later .rec {
    color: var(--accent);
    font-weight: 600;
  }
  .side {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .how {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .how p {
    margin: 0;
  }
  /* The small picture beside the sentence, only where the large one is behind a tab. */
  .small {
    display: none;
  }
  @media (max-width: 1180px) {
    .how {
      flex-direction: row;
      align-items: center;
      gap: var(--space-4);
    }
    .how .words {
      flex: 1;
    }
    .small {
      display: block;
      flex: none;
    }
  }
  /* The handgrip: one large sentence (D1). */
  .how .say {
    font-size: 20px;
    line-height: 1.3;
    color: var(--text);
  }
  /* Edge start: why the corner must sit exactly, in the grey of the step's text. */
  .how .edge {
    margin-top: var(--space-1);
  }
  .how strong {
    color: var(--text);
  }
  /* "Liegt das Blech schief? Ausrichten ›" and "Kein Rechteck? Freie Form abfahren ›": one quiet
     line under the points, each sentence a 48 px touch target without a button look. */
  .more {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-5);
    margin-top: calc(-1 * var(--space-1));
  }
  .more-link {
    min-height: var(--touch);
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  .more-link .q {
    color: var(--text-muted);
  }
  .more-link .go {
    font-weight: 600;
    color: var(--text-2);
  }
  .more-link:active:not(:disabled) .go {
    color: var(--text);
  }
  .more-link:disabled {
    cursor: not-allowed;
    opacity: var(--dim);
  }
  /* The rows share one grid: the button column is as wide as the widest button, so "Ecke hier",
     "Nochmal" and "Umriss abfahren" stand one under the other in one width. */
  .parts {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto auto;
  }
  /* One point a line: mark, name and state, its button at the end. */
  .part {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
    column-gap: var(--space-2);
    min-height: 52px;
    padding: var(--space-1) 0;
    border-top: 1px solid var(--border);
  }
  .part:first-child {
    border-top: none;
  }

  /* A plain list mark: a dot, blue for the point to do now, a tick once set. */
  .mark {
    font-size: 16px;
    line-height: 1;
    color: var(--text-muted);
    text-align: center;
  }
  .now .mark {
    color: var(--accent);
  }
  .set .mark {
    font-size: 13px;
    color: var(--ok);
  }
  /* Set, but with an open warning: the amber sign, not the tick. */
  .warned .mark {
    font-size: 15px;
    font-weight: 700;
    color: var(--warn);
  }
  .text {
    min-width: 0;
    font-size: 14px;
    line-height: 1.3;
  }
  .name {
    font-weight: 600;
  }
  .optional .name {
    font-weight: 500;
    color: var(--text-2);
  }
  /* Name above, state below (12.7): the state never squeezes beside the buttons. */
  .name,
  .state {
    display: block;
  }
  .state {
    font-size: 13px;
    color: var(--text-muted);
  }
  .state.warn {
    color: var(--warn);
    font-weight: 600;
  }
  .state.rec {
    color: var(--accent);
    font-weight: 600;
  }
  .sub {
    display: block;
    font-size: 13px;
    color: var(--text-muted);
  }
  .sheet :global(.btn) {
    padding-inline: 12px;
    white-space: nowrap;
  }
  .below {
    grid-column: 1 / -1;
    padding-bottom: var(--space-2);
  }
  .note {
    margin: var(--space-1) 0;
    font-size: 13px;
    line-height: 1.35;
    font-weight: 600;
    color: var(--warn);
  }
  .tacts.wide {
    grid-column: 3 / -1;
  }
  .tacts {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .tacts :global(.btn) {
    padding-inline: var(--space-2);
    gap: var(--space-1);
  }
  .btns {
    display: flex;
    gap: var(--space-1);
  }
  .btns > :global(*) {
    flex: 1 1 auto;
  }
  /* A row that opens something: the whole row is the button, a chevron at the end. */
  .parts .rowbtn {
    grid-column: 1 / -1;
    display: grid;
    /* Mark and text where the other rows have them (measured: the mark 10 px, the text 18 px in). */
    grid-template-columns: 10px minmax(0, 1fr) auto;
    align-items: center;
    min-height: var(--touch);
    column-gap: var(--space-2);
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .rowbtn:disabled {
    cursor: not-allowed;
  }
  .chev {
    justify-self: end;
    display: grid;
    place-items: center;
    width: 32px;
    color: var(--text-2);
  }
</style>
