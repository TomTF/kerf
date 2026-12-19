<script lang="ts">
  import Button from './Button.svelte';
  import HolePicture from './HolePicture.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { edgeErrorText } from '../job/transform';
  import { num } from '../i18n/format';
  import { holeSetup } from '../hole-setup.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import { sheetMatch } from '../job/sheet-job';
  import type { SheetPart, SheetStep } from '../setup';
  import { setup as live } from '../setup-state.svelte';
  import { zeroing } from '../zeroing.svelte';

  /**
   * The body of the step "Teil" for a hole pattern (Design-Konzept 6b, M10, M10b). Until the
   * reference is set: how to find it and "Bezug hier", with what follows in one line. Then the
   * reference as a done line ("Neu setzen"), the tour of the holes as the thing to do ("Löcher mit
   * dem Laser abfahren", or "Ohne Abfahren weiter", "Ausrichten" beside it) and the surface. `sheet`
   * comes from setupSteps: its corner is the reference, its outline the tour.
   */
  let { sheet }: { sheet: SheetStep } = $props();

  const t = $derived(m().machine.part);
  const s = $derived(m().machine.setup);
  const corner = $derived(sheet.parts[0]!);
  const surface = $derived(sheet.parts[1]!);
  const tour = $derived(sheet.parts[2]!);
  const how = $derived(holeSetup.how ?? 'corner');
  const where = $derived(t.where[how]);
  const refName = $derived(m().draw.sketch.holes.refName[how]);
  /** A small picture of the part beside the words, so "wie im Bild" holds where the Job tab is not in view. */
  const pattern = $derived(plate.holes && sheetMatch(job.origin, plate.fingerprint) === 'current' ? plate.holes : null);
  const variant = (p: SheetPart) => (p.primary ? 'primary' : 'secondary');
  const undoRef = $derived(corner.done || corner.set ? zeroing.inlineUndo(['x', 'y']) : null);
  const undoZ = $derived(surface.done ? zeroing.inlineUndo(['z']) : null);
  const align = $derived(holeSetup.align);
</script>

<div class="part">
  {#if !corner.set}
    <!-- M10: the reference is the one thing to do. -->
    <div class="intro">
      <p class="how">{t.how(where)} {t.lies}</p>
      {#if pattern}<div class="mini"><HolePicture {pattern} target /></div>{/if}
    </div>
    <SpotTarget id="zero">
      <Button variant={variant(corner)} size="l" state={corner.reason || holeSetup.refBlock ? 'locked' : 'ready'} why={corner.reason ?? holeSetup.refBlock} onclick={() => void holeSetup.setRef()}>{t.refHere}</Button>
    </SpotTarget>
    {#if corner.state && corner.warn}<p class="warnline">{corner.state}</p>{/if}
    <p class="later"><span class="ring" aria-hidden="true">○</span><span>{t.later}&nbsp;· <span class="rec">{t.laterRec}</span>, {t.laterSurface}</span></p>
  {:else}
    <ul class="rows">
      <li class="row set">
        <span class="mark" aria-hidden="true">✓</span>
        <span class="text"
          ><span class="name">{t.ref}: {refName}</span>{#if corner.state}<span class="state" class:warn={corner.warn}>&nbsp;· {corner.state}</span>{/if}{#if undoRef}<span class="state"
              >&nbsp;·&nbsp;<button type="button" class="undo" disabled={!undoRef.ready} onclick={undoRef.run}>{m().common.undo}</button></span
            >{/if}</span
        >
        <Button variant="quiet" state={holeSetup.refBlock ? 'locked' : 'ready'} why={holeSetup.refBlock} onclick={() => void holeSetup.setRef()}>{t.again}</Button>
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
          <div class="intro">
            <p class="how">{t.unknown} {t.lies}</p>
            {#if pattern}<div class="mini"><HolePicture {pattern} /></div>{/if}
          </div>
          <SpotTarget id="frame">
            <Button
              variant={variant(tour)}
              size="l"
              state={tour.reason || holeSetup.tourBlock ? 'locked' : 'ready'}
              why={tour.busy ? null : (tour.reason ?? holeSetup.tourBlock)}
              disabled={tour.busy}
              onclick={() => void holeSetup.tour()}><span class="moves-dot"></span>{tour.busy ? t.touring : t.tour}</Button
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
          <p class="later"><span class="ring" aria-hidden="true">○</span><span>{t.laterOnly}</span></p>
        </li>
      {:else}
        <li class="row" class:set={tour.set} class:optional={!tour.set}>
          <span class="mark" aria-hidden="true">{tour.set ? '✓' : '•'}</span>
          <span class="text"><span class="name">{t.tourName}</span><span class="state" class:warn={!tour.set}>&nbsp;· {tour.state}</span></span>
          <Button variant="quiet" state={holeSetup.tourBlock ? 'locked' : 'ready'} why={holeSetup.tourBlock} onclick={() => void holeSetup.tour()}
            ><span class="moves-dot"></span>{tour.set ? t.tourAgain : t.tourName}</Button
          >
        </li>
        <li class="row" class:now={surface.now} class:set={surface.set}>
          <span class="mark" aria-hidden="true">{surface.set ? '✓' : '•'}</span>
          <span class="text"
            ><span class="name">{s.parts.surface}</span>{#if surface.state}<span class="state" class:warn={surface.warn}>&nbsp;· {surface.state}</span>{/if}{#if undoZ}<span
                class="state">&nbsp;·&nbsp;<button type="button" class="undo" disabled={!undoZ.ready} onclick={undoZ.run}>{m().common.undo}</button></span
              >{/if}
            {#if surface.now && !surface.busy}<span class="sub">{t.surfaceWhere}</span>{/if}</span
          >
          <!-- Probed over the first hole: after the tour the torch may stand beside the part. -->
          {#if surface.now}
            <SpotTarget id="zeroZ">
              <Button
                variant={variant(surface)}
                state={surface.reason || holeSetup.probeBlock ? 'locked' : 'ready'}
                why={surface.busy ? null : (surface.reason ?? holeSetup.probeBlock)}
                disabled={surface.busy}
                onclick={() => void holeSetup.probe()}><span class="moves-dot"></span>{t.probeAtHole}</Button
              >
            </SpotTarget>
          {:else if surface.done}
            <Button variant="quiet" state={surface.reason || holeSetup.probeBlock ? 'locked' : 'ready'} why={surface.reason ?? holeSetup.probeBlock} onclick={() => void holeSetup.probe()}
              ><span class="moves-dot"></span>{s.again}</Button
            >
          {/if}
        </li>
        {#if holeSetup.alignable}
          <li class="row optional">
            <span class="mark" aria-hidden="true">•</span>
            <span class="text"><span class="name">{t.align}</span></span>
            <Button variant="quiet" state={holeSetup.refBlock ? 'locked' : 'ready'} why={holeSetup.refBlock} onclick={() => holeSetup.alignOpen()}>{t.align}</Button>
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
  }
  .intro {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
  }
  .intro .how {
    flex: 1;
    min-width: 0;
  }
  /* The part in small, with its reference: the words refer to it. */
  .mini {
    flex: none;
    width: 104px;
    height: 72px;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-s);
  }
  .how {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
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
  .ring {
    flex: none;
    width: 14px;
    color: var(--text-muted);
    text-align: center;
  }
  .rec {
    color: var(--accent);
    font-weight: 600;
  }
  .warnline {
    margin: 0;
    font-size: 13px;
    line-height: 1.35;
    font-weight: 600;
    color: var(--warn);
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
  }
  .row {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--space-2);
    min-height: var(--touch);
    padding: 2px 0;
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
    white-space: nowrap;
  }
  .undo {
    position: relative;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-weight: 600;
    color: var(--text-2);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .undo::after {
    content: '';
    position: absolute;
    inset: -14px -10px;
  }
  .undo:disabled {
    color: var(--text-muted);
    text-decoration: none;
    cursor: default;
  }
</style>
