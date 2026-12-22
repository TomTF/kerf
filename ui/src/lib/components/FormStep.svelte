<script lang="ts">
  import Button from './Button.svelte';
  import { formText } from '../profile/words';
  import ConfirmBox from './ConfirmBox.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { job } from '../job/job.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import type { SheetPart } from '../setup';
  import { sheetForm } from '../sheet-form.svelte';
  import { SMALL_MARGIN } from '../sheet-shape';

  /**
   * The free sheet shape in the step "Blech" (Design-Konzept 4a): tracing the points (M9), a
   * crossing with its fix in the same box (M9c), the closed shape to take, the check at point 1
   * for a shape from before, and once taken what does not fit: parts over the margin with
   * "Neu anordnen" (M9b), a G-code file with "Passende Lage suchen" (M9d). `part` is the step's
   * point for the shape (setupSteps' corner: once taken and checked, `set` says the X/Y zero is
   * still the shape's), `onsheet` opens Schneiden. `how`: false when the step shows how to trace
   * beside its picture (wide).
   */
  let { part, onsheet, how = true }: { part: SheetPart; onsheet: () => void; how?: boolean } = $props();

  const t = $derived(formText());
  const f = sheetForm;
  const n = $derived(f.points.length);
  /** "4–5": the line from point a to the next one, numbered from 1. */
  const lineName = (a: number) => `${a + 1}–${((a + 1) % n) + 1}`;
  const fromSheet = $derived(job.origin?.kind === 'sheet');
  const variant = $derived(part.primary ? 'primary' : 'secondary');
</script>

{#snippet shapeLine()}
  <!-- The shape is there: one line, "Neu abfahren" at its end. -->
  <!-- The tick only once the shape counts (taken and checked); before, an open ring. -->
  {@const done = !!f.taken && !f.check}
  <div class="line">
    <span class="mark" class:done aria-hidden="true">{done ? '✓' : '○'}</span>
    <span class="text"><span class="name">{t.shape}</span><span class="state">&nbsp;· {t.shapeLine(n, num(f.margin))}</span></span>
    <Button variant="quiet" state={f.againBlock ? 'locked' : 'ready'} why={f.againBlock} onclick={() => f.again()}>{t.again}</Button>
  </div>
{/snippet}

{#snippet pickedBox(i: number)}
  <!-- 4a: a point tapped in the picture offers "Hinfahren" and "Löschen". -->
  <div class="box plain" role="group" aria-label={t.pointN(i + 1)}>
    <p class="boxhead">{t.pointN(i + 1)}</p>
    <div class="pair">
      <Button state={f.moveBlock ? 'locked' : 'ready'} why={f.moveBlock} onclick={() => void f.goTo(i)}><span class="moves-dot"></span>{t.goThere}</Button>
      <Button variant="primary" onclick={() => f.removeAt(i)}>{t.remove}</Button>
    </div>
  </div>
{/snippet}

<div class="form">
  {#if f.asking}
    <!-- Rule 7: the traced points cost time, so dropping them asks first; "Behalten" is the safe choice. -->
    <ConfirmBox label={t.discardAsk(n)} oncancel={() => f.answer(false)}>
      <p class="ask"><strong>{t.discardAsk(n)}</strong> {t.discardText}</p>
      <div class="pair even">
        <Button autofocus onclick={() => f.answer(false)}>{t.keep}</Button>
        <Button variant="warn" onclick={() => f.answer(true)}>{t.discard}</Button>
      </div>
    </ConfirmBox>
  {:else if f.laserChanged}
    <!-- Points traced with another laser offset do not fit to new ones. -->
    <div class="box" role="group" aria-label={t.laserChanged}>
      <p class="boxtext">{t.laserChangedText}</p>
      <Button variant="primary" state={f.againBlock ? 'locked' : 'ready'} why={f.againBlock} onclick={() => f.again()}>{t.again}</Button>
    </div>
  {:else if f.picked !== null && !f.taken}
    {@render pickedBox(f.picked)}
  {:else if !f.closed || f.crossing}
    {#if f.crossing}
      <!-- M9c: the finding and its fix in one box (rule 3); another point is picked in the picture. -->
      {@const c = f.crossing}
      <div class="box" role="group" aria-label={t.crossing}>
        <p class="boxhead">{t.crosses(lineName(c.a), lineName(c.b))}</p>
        <div class="pair even">
          <Button variant="primary" onclick={() => f.removeLast()}>{t.removePoint(n)}</Button>
          <Button variant={f.picking ? 'primary' : 'secondary'} onclick={() => f.pick()}>{t.pick}</Button>
        </div>
        {#if f.picking}<p class="boxtext">{t.pickHint}</p>{/if}
      </div>
    {:else if how}
      <p class="how">{t.how}</p>
    {/if}
    <SpotTarget id="zero">
      <Button variant={f.crossing ? 'secondary' : variant} state={f.pointBlock ? 'locked' : 'ready'} why={f.pointBlock} onclick={() => f.addPoint()}
        >{t.pointHere(f.closed ? n : n + 1)}</Button
      >
    </SpotTarget>
    {#if !f.crossing}
      <div class="pair even">
        <Button disabled={!n} onclick={() => f.removeLast()}>{t.removeLast}</Button>
        <!-- Half the width: the lock alone, one line like its neighbour; that it needs 3 points the
             hint above says (the crossing hides the pair, so it is the only reason here). -->
        <Button state={f.closeBlock ? 'locked' : 'ready'} onclick={() => f.close()}>{t.close}</Button>
      </div>
    {/if}
  {:else if !f.taken}
    {@render shapeLine()}
    <Button {variant} disabled={!!f.takeBlock || !f.valid} onclick={() => void f.take()}>{t.take}</Button>
    <p class="sub">{f.takeBlock ?? t.takeSub}</p>
  {:else if f.check}
    {@render shapeLine()}
    <!-- Gültigkeit: the motors do not report their place, so point 1 is looked at before the shape counts. -->
    <div class="box" role="group" aria-label={t.checkTitle}>
      <p class="boxhead">{t.checkTitle}</p>
      <p class="boxtext">{t.checkText}</p>
      <div class="pair">
        <Button
          variant={f.onPoint1 ? 'secondary' : 'primary'}
          state={f.moveBlock ? 'locked' : 'ready'}
          why={f.moveBlock}
          onclick={() => void f.goTo(0)}><span class="moves-dot"></span>{t.goPoint1}</Button
        >
        <Button variant="primary" state={f.confirmBlock ? 'locked' : 'ready'} why={f.confirmBlock} onclick={() => void f.confirmPoint1()}
          >{t.onPoint1}</Button
        >
      </div>
    </div>
  {:else}
    {@render shapeLine()}
    {#if !part.set}
      <Button {variant} disabled={!!f.takeBlock} onclick={() => void f.take()}>{t.takeAgain}</Button>
    {:else if f.outsideCount > 0 && fromSheet}
      <!-- M9b: parts of the sheet over the margin; Schneiden arranges them inside the shape. -->
      <div class="box" role="group" aria-label={t.outsideParts(f.outsideCount)}>
        <p class="boxhead">{t.outsideParts(f.outsideCount)}</p>
        <Button variant="primary" onclick={onsheet}>{t.rearrange}</Button>
      </div>
    {:else if f.outsideCount > 0}
      <!-- M9d: a finished file is moved and turned, never re-arranged. -->
      {@const fit = f.fit}
      <div class="box" role="group" aria-label={t.fileOutside}>
        {#if fit?.kind === 'fits'}
          <p class="boxhead">{t.fitFound(fit.rot)}</p>
          <p class="boxtext">{t.fitShown} {t.fitNote}</p>
          <div class="pair even">
            <Button variant="primary" disabled={!!f.takeBlock} onclick={() => void f.applyFit()}>{t.fitApply}</Button>
            <Button state={f.againBlock ? 'locked' : 'ready'} why={f.againBlock} onclick={() => f.again()}>{t.otherSheet}</Button>
          </div>
        {:else if fit?.kind === 'none'}
          <p class="boxhead">{t.noFit(fit.missing)}</p>
          <div class="pair" class:even={fit.small}>
            {#if fit.small && f.margin > SMALL_MARGIN}<Button variant="primary" onclick={() => f.smallMargin()}>{t.smallMargin(SMALL_MARGIN)}</Button>{/if}
            <Button
              variant={fit.small ? 'secondary' : 'primary'}
              state={f.againBlock ? 'locked' : 'ready'}
              why={f.againBlock}
              onclick={() => f.again()}>{t.otherSheet}</Button
            >
          </div>
        {:else}
          <p class="boxhead">{t.fileOutside}</p>
          <div class="pair even">
            <Button variant="primary" onclick={() => f.findFit()}>{t.findFit}</Button>
            <Button state={f.againBlock ? 'locked' : 'ready'} why={f.againBlock} onclick={() => f.again()}>{t.otherSheet}</Button>
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .form :global(.btn) {
    padding-inline: 10px;
    white-space: nowrap;
  }
  .form > :global(.btn),
  .form > :global(.spot) {
    width: 100%;
  }
  .how,
  .sub {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .sub {
    font-size: 13px;
    color: var(--text-muted);
  }
  /* minmax(0, …): a long button wraps inside the box instead of widening it. */
  .pair {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
  }
  .pair.even {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  /* Half-width buttons: a little less room at the sides, so "Form schließen" and its lock fit at 1024 px. */
  .pair.even > :global(.btn) {
    padding-inline: var(--space-3);
  }
  /* The shape's line: mark, name and state, "Neu abfahren" at the end. */
  .line {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--space-2);
    min-height: var(--touch);
  }
  .mark {
    font-size: 13px;
    color: var(--text-muted);
    text-align: center;
  }
  .mark.done {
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
  .state {
    font-size: 13px;
    color: var(--text-muted);
  }
  /* A finding with its fix (rule 3): amber frame, the fix as the one accent button. */
  .box {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--warn);
    border-radius: var(--radius-m);
  }
  /* Not a finding: a point picked in the picture. */
  .box.plain {
    border-color: var(--border-strong);
  }
  /* Two buttons side by side in a narrow box: their words may wrap rather than run out. */
  .box :global(.btn),
  .box :global(.btn.locked:disabled) {
    flex-wrap: wrap;
    row-gap: 2px;
    min-width: 0;
    padding: 6px var(--space-3);
    white-space: normal;
    line-height: 1.2;
  }
  .box p,
  .ask {
    margin: 0;
  }
  .boxhead {
    font-weight: 600;
    line-height: 1.35;
  }
  .boxtext,
  .ask {
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .ask strong {
    color: var(--text);
  }
</style>
