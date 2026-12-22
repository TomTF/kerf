<script lang="ts">
  import Button from './Button.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { edgeErrorText } from '../job/transform';
  import { num } from '../i18n/format';
  import { holeSetup } from '../hole-setup.svelte';
  import { m } from '../i18n/i18n.svelte';
  import type { SheetPart, SheetStep } from '../setup';
  import { setup as live } from '../setup-state.svelte';
  import { zeroing } from '../zeroing.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { partText } from '../profile/words';

  /**
   * The body of the step "Teil" for a hole pattern (Design-Konzept 6b, M10, M10b). Until the
   * reference is set: how to find it and "Bezug hier", with what follows in one line. Then the
   * reference as a done line ("Neu setzen"), the tour of the holes as the thing to do ("Löcher mit
   * dem Laser abfahren", or "Ohne Abfahren weiter", "Ausrichten" beside it) and the surface. `sheet`
   * comes from setupSteps: its corner is the reference, its outline the tour.
   */
  let { sheet }: { sheet: SheetStep } = $props();

  const t = $derived(partText());
  const s = $derived(m().machine.setup);
  const corner = $derived(sheet.parts[0]!);
  const surface = $derived(sheet.parts[1]!);
  const tour = $derived(sheet.parts[2]!);
  const how = $derived(holeSetup.how ?? 'corner');
  const refName = $derived(m().draw.sketch.holes.refName[how]);
  const lockReason = $derived(corner.reason ?? holeSetup.refBlock);
  const variant = (p: SheetPart) => (p.primary ? 'primary' : 'secondary');
  const undoRef = $derived(corner.done || corner.set ? zeroing.inlineUndo(['x', 'y']) : null);
  const undoZ = $derived(surface.done ? zeroing.inlineUndo(['z']) : null);
  const align = $derived(holeSetup.align);
  /** While the machine runs (probe, tour) the running button only says what runs (no lock); every other row is locked for that one reason: the row says what
   * runs, the buttons show the lock alone. Otherwise the reason goes under the label. */
  // The few seconds the controller takes a new zero: the lock alone, the Bezug line says why.
  const why = (r: string | null | undefined) =>
    job.busy || r === m().jobPanel.hint.zeroPending ? null : (r ?? null);
  /** While the machine runs every button of the step is simply greyed out, none dashed with a lock. */
  const lockOf = (r: string | null | undefined) => (!job.busy && r ? 'locked' : 'ready');
</script>

<div class="part">
  {#if !corner.set}
    <!-- M10: the reference is the one thing to do. -->
    <p class="how">{t.how}</p>
    <SpotTarget id="zero">
      <Button variant={variant(corner)} size="l" state={lockReason ? 'locked' : 'ready'} onclick={() => void holeSetup.setRef()}>{t.refHere}</Button>
    </SpotTarget>
    <!-- Rule 1: the reason of a locked button stands on its own line under it, never cut off. -->
    {#if lockReason}<p class="reason" role="status">{lockReason}</p>{/if}
    <!-- No line for an old zero ("von früher", "vor der Referenzfahrt"): setting the reference is this step anyway. -->
    <p class="later">{t.later}</p>
  {:else}
    <ul class="rows">
      <li class="row set">
        <span class="mark" aria-hidden="true">✓</span>
        <span class="text"
          ><span class="name">{t.ref}: {refName}</span>{#if machine.offsetPending}<span class="state">&nbsp;· {t.zeroWait}</span>{:else if corner.state}<span class="state" class:warn={corner.warn}>&nbsp;· {corner.state}</span>{/if}</span
        >
        <span class="btns">
          <!-- Just set here: undone with a 48 px button beside the row's own (rule 8). -->
          {#if undoRef}<Button variant="quiet" disabled={!undoRef.ready} onclick={undoRef.run}>{m().common.undo}</Button>{/if}
          <Button variant="quiet" state={lockOf(holeSetup.refBlock)} disabled={job.busy} stacked why={why(holeSetup.refBlock)} onclick={() => void holeSetup.setRef()}>{t.again}</Button>
        </span>
      </li>
      {#if sheet.note}<li class="below"><p class="warnline">{sheet.note}</p></li>{/if}
      {#if align && align.ask !== null}
        <!-- Steeper than usual: asked in the same box, with both ways on. -->
        <li class="below box">
          <p class="how"><strong>{t.tilt(num(Math.abs(align.ask), 1), align.ask > 0)}</strong> {t.tiltMore}</p>
          <div class="pair">
            <Button variant="primary" state={holeSetup.alignBlock ? 'locked' : 'ready'} why={holeSetup.alignBlock} onclick={() => holeSetup.alignAccept()}>{m().machine.edge.accept}</Button>
            <Button onclick={() => holeSetup.alignAgain()}>{m().machine.edge.again}</Button>
          </div>
        </li>
      {:else if align}
        <!-- Ausrichten: the reference is point 1, the crosshair on the front edge point 2. -->
        <li class="below box">
          <p class="how">{t.alignHow}</p>
          {#if align.error}<p class="warnline">{edgeErrorText(align.error)}</p>{/if}
          <div class="pair">
            <Button onclick={() => holeSetup.alignCancel()}>{m().common.cancel}</Button>
            <Button variant="primary" state={holeSetup.alignBlock ? 'locked' : 'ready'} why={holeSetup.alignBlock} onclick={() => holeSetup.alignPoint2()}>{t.point2}</Button>
          </div>
        </li>
      {:else if tour.now}
        <!-- M10b: Kerf does not know the outline; the laser shows whether every hole lies on the part. -->
        <li class="below box">
          <p class="how">{t.unknown}</p>
          <SpotTarget id="frame">
            <Button
              variant={variant(tour)}
              size="l"
              state={!tour.busy && (tour.reason || holeSetup.tourBlock) ? 'locked' : 'ready'}
              why={tour.busy ? null : (tour.reason ?? holeSetup.tourBlock)}
              disabled={tour.busy}
              onclick={() => void holeSetup.tour()}><span class="lbl"><span class="moves-dot"></span>{tour.busy ? t.touring : t.tour}</span></Button
            >
          </SpotTarget>
          {#if holeSetup.alignable}
            <div class="pair">
              <Button disabled={tour.busy} onclick={() => holeSetup.alignOpen()}>{t.align}</Button>
              <Button disabled={tour.busy} onclick={() => holeSetup.skip()}>{t.skip}</Button>
            </div>
          {:else}
            <Button disabled={tour.busy} onclick={() => holeSetup.skip()}>{t.skip}</Button>
            <p class="sub">{t.alignCornerOnly}</p>
          {/if}
          <p class="later">{t.laterOnly}</p>
        </li>
      {:else}
        <li class="row" class:set={tour.set} class:optional={!tour.set}>
          <span class="mark" aria-hidden="true">{tour.set ? '✓' : '•'}</span>
          <span class="text"><span class="name">{t.tourName}</span><span class="state">&nbsp;· {tour.state}</span></span>
          <Button variant="quiet" state={lockOf(holeSetup.tourBlock)} disabled={job.busy} stacked why={why(holeSetup.tourBlock)} onclick={() => void holeSetup.tour()}
            ><span class="lbl"><span class="moves-dot"></span>{tour.set ? t.tourAgain : t.tourName}</span></Button
          >
        </li>
        <li class="row" class:now={surface.now} class:set={surface.set}>
          <span class="mark" aria-hidden="true">{surface.set ? '✓' : '•'}</span>
          <span class="text"
            ><span class="name">{s.parts.surface}</span>{#if surface.state}<span class="state" class:warn={surface.warn}>&nbsp;· {surface.state}</span>{/if}
            {#if surface.now && !surface.busy}<span class="sub">{t.surfaceWhere}</span>{/if}</span
          >
          <!-- Probed over the first hole: after the tour the torch may stand beside the part. -->
          {#if surface.now}
            <SpotTarget id="zeroZ">
              <Button
                variant={variant(surface)}
                state={!surface.busy && (surface.reason || holeSetup.probeBlock) ? 'locked' : 'ready'}
                stacked
                why={surface.busy ? null : why(surface.reason ?? holeSetup.probeBlock)}
                disabled={surface.busy}
                onclick={() => void holeSetup.probe()}><span class="lbl"><span class="moves-dot"></span>{t.probeAtHole}</span></Button
              >
            </SpotTarget>
          {:else if surface.done}
            <span class="btns">
              {#if undoZ}<Button variant="quiet" disabled={!undoZ.ready} onclick={undoZ.run}>{m().common.undo}</Button>{/if}
              <Button variant="quiet" state={lockOf(surface.reason ?? holeSetup.probeBlock)} disabled={job.busy} stacked why={why(surface.reason ?? holeSetup.probeBlock)} onclick={() => void holeSetup.probe()}
                ><span class="lbl"><span class="moves-dot"></span>{s.again}</span></Button
              >
            </span>
          {/if}
        </li>
        {#if holeSetup.alignable}
          <li class="row optional">
            <span class="mark" aria-hidden="true">•</span>
            <span class="text"><span class="name">{t.align}</span></span>
            <Button variant="quiet" state={lockOf(holeSetup.refBlock)} disabled={job.busy} stacked why={why(holeSetup.refBlock)} onclick={() => holeSetup.alignOpen()}>{t.align}</Button>
          </li>
        {/if}
      {/if}
    </ul>
  {/if}
</div>

<style>
  .part {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
  }
  /* The reason of a locked button, on its own line under it (rule 1). */
  .reason {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  .how {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .later {
    margin: 0;
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-2);
  }
  .warnline {
    margin: 0;
    font-size: 13px;
    line-height: 1.35;
    font-weight: 600;
    color: var(--warn);
  }
  /* One grid for all rows with a fixed button column, so every button in the step has the
     same width; a long label wraps inside its button. */
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) clamp(8.5rem, 55%, 11.5rem);
    column-gap: var(--space-2);
  }
  .rows > li {
    grid-column: 1 / -1;
  }
  .row {
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
    min-height: var(--touch);
    /* Same space to the rules as the lines of the setup list. */
    padding: var(--space-2) 0;
    border-top: 1px solid var(--border);
  }
  .row:first-child {
    border-top: none;
  }
  .below {
    padding: var(--space-1) 0 var(--space-2);
  }
  .below.box {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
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
  .sub {
    display: block;
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .part :global(.btn) {
    padding-inline: 12px;
  }
  .row :global(.btn),
  .row :global(.btn.stacked) {
    white-space: normal;
    line-height: 1.2;
  }
  .row :global(.stacked .why) {
    white-space: normal;
  }
  /* The ring that marks a moving button stays on the label's first line. */
  .lbl {
    display: inline;
  }
  .lbl :global(.moves-dot) {
    display: inline-block;
    vertical-align: -1px;
    margin-right: 8px;
  }
  .btns {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .row > :global(:nth-child(3)) {
    justify-self: stretch;
  }
  .row > :global(:nth-child(3).btn),
  .row > :global(:nth-child(3) .btn) {
    width: 100%;
  }
  .btns > :global(.btn) {
    width: 100%;
  }
</style>
