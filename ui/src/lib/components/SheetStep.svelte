<script lang="ts">
  import Button from './Button.svelte';
  import EdgeAlign from './EdgeAlign.svelte';
  import FormStep from './FormStep.svelte';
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
  /**
   * Below 1180 px the large picture is behind the tab "Job": the sentence gets a small one beside
   * it, sheet, job and corner (Review-D1 13). Hidden by CSS where the large one stands beside.
   */
  const locked = $derived(lockedForJob(plate.used, { fromSheet: job.origin?.kind === 'sheet' || !job.origin, rotation: job.rotation }));
  /** A job that starts at the sheet edge: the torch fires over the edge, so the corner must sit exactly (Review Kanten-Anschnitt 7). */
  const edge = $derived(!!job.program && isEdgeStart(job.program.lines));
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
            <span class="name">{t.parts[p.id]}</span>{#if p.state}<span class="state" class:warn={p.warn} class:rec={p.recommended && !p.done}
                >&nbsp;· {p.state}</span
              >{/if}
            {#if p.id === 'surface' && p.now && !p.busy && !p.warn}<span class="sub">{t.sub.surface}</span>{/if}
          </span>
          <span class="btns">
            <!-- Just set here: undone with a 48 px button beside the row's own (rule 8). -->
            {#if undo}<Button variant="quiet" disabled={!undo.ready} onclick={undo.run}>{m().common.undo}</Button>{/if}
            {#if p.id === 'corner'}
              {#if p.now && !live.aligning}
                <SpotTarget id="zero">
                  <Button variant={variant(p)} disabled={!!p.reason} onclick={() => live.zeroXY()}>{t.cornerHere}</Button>
                </SpotTarget>
              {:else if p.set && !live.aligning}
                <Button variant="quiet" disabled={!!p.reason} onclick={() => live.alignOpen()}>{t.align}</Button>
              {/if}
            {:else if p.id === 'surface'}
              {#if toProbe(p)}
                <!-- A free shape: probe on the sheet, inside its margin; the torch goes there first. -->
                <SpotTarget id="zeroZ">
                  <Button
                    variant={variant(p)}
                    disabled={!!p.reason || p.busy}
                    state={sheetForm.moveBlock ? 'locked' : 'ready'}
                    why={sheetForm.moveBlock}
                    onclick={() => void sheetForm.goToProbe()}
                    ><span class="moves-dot"></span>{fm.toProbe}</Button
                  >
                </SpotTarget>
              {:else if p.now}
                <SpotTarget id="zeroZ">
                  <Button variant={variant(p)} disabled={!!p.reason || p.busy} onclick={() => void live.probeZ()}><span class="moves-dot"></span>{t.probe}</Button>
                </SpotTarget>
              {:else if p.done}
                <Button variant="quiet" disabled={!!p.reason} onclick={() => void live.probeZ()}><span class="moves-dot"></span>{t.again}</Button>
              {/if}
            {:else if corner.set && !live.aligning}
              <!-- Offered once the corner is there: the outline runs around the job from it. -->
              <SpotTarget id="frame">
                <Button variant="quiet" disabled={!!p.reason} onclick={() => job.frame(sheetForm.traceWithLaser ? sheetForm.laser : null)}><span class="moves-dot"></span>{t.trace}</Button>
              </SpotTarget>
            {/if}
          </span>
        </li>
        {#if p.id === 'corner' && (live.aligning || sheet.note)}
          <!-- The edge flow and the travel check belong to the corner: right below it (rule 3). -->
          <li class="below">
            <EdgeAlign ready={!p.reason} picture />
            {#if sheet.note}<p class="note">{sheet.note}</p>{/if}
          </li>
        {/if}
      {/each}
    </ul>
    {/if}
    <!-- Rechteck is the usual sheet: the free shape is offered as a line (D1, changes 11.7 here). -->
    {#if how && !free}
      <!-- Under the points (Review-D1 5): Ausrichten takes the corner as its first point, so it is
           offered after "Ecke hier", not above it. -->
      <div class="tilted">
        <span class="muted">{t.tilted}</span>
        <Button variant="text" disabled={!!corner.reason} onclick={() => live.alignOpen()}>{t.alignLink}</Button>
      </div>
    {/if}
    {#if !corner.done || free}
      <div class="mode">
        {#if free}
          <Button variant="text" disabled={!!live.align || !!corner.reason} onclick={() => sheetForm.setMode('rect')}>{fm.toRect}</Button>
        {:else}
          <span class="muted">{fm.toFree}</span>
          <Button variant="text" disabled={!!live.align || !!corner.reason} onclick={() => sheetForm.setMode('free')}>{fm.toFreeLink}</Button>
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
  /* "Kein Rechteck? Freie Form abfahren ›" under the points. */
  .mode {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-2);
    font-size: 13px;
  }
  .how strong {
    color: var(--text);
  }
  /* "Liegt das Blech schief?" with its button: a real one, 48 px, framed. */
  .tilted {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: var(--space-2);
    font-size: 13px;
  }
  .muted {
    color: var(--text-muted);
  }
  /* The rows share one grid: the button column is as wide as the widest button, so "Ecke hier",
     "Nochmal" and "Umriss abfahren" stand one under the other in one width. */
  .parts {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto;
  }
  /* One point a line: mark, name and state, its button at the end. */
  .part {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
    column-gap: var(--space-2);
    min-height: 36px;
    padding: 2px 0;
    border-top: 1px solid var(--border);
  }
  .part:first-child {
    border-top: none;
  }
  .part:has(:global(.btn)) {
    min-height: var(--touch);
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
  .btns {
    display: flex;
    gap: var(--space-1);
  }
  .btns > :global(*) {
    flex: 1 1 auto;
  }
</style>
