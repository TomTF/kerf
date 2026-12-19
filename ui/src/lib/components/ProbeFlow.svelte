<script lang="ts">
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import { plate } from '../cam/plate.svelte';
  import { holeSetup } from '../hole-setup.svelte';
  import { num } from '../i18n/format';
  import { dataName, m } from '../i18n/i18n.svelte';
  import { clockTime, xyZeroAt } from '../job/preflight';
  import { machine } from '../machine.svelte';
  import { MID_STEP } from '../probe-hole';
  import { probeHole } from '../probe-hole.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * The test hole for the laser offset (Design-Konzept 11.9, E6 to E6c) in the left column, in
   * place of the steps while it is open: pick a spot, cut the hole after the question, move the
   * crosshair onto its middle and take or drop the new offset. The picture is in the job tab
   * (ProbePicture).
   */
  const t = $derived(m().machine.probeHole);
  const f = $derived(probeHole.flow);
  const laser = $derived(sheetForm.laser);
  /** The torch is `left` mm left of and `back` mm behind the crosshair; null for any other offset. */
  const lay = $derived(laser.x >= 0 && laser.y <= 0 ? { left: num(laser.x), back: num(-laser.y) } : null);
  const problem = $derived(probeHole.problem);
  /** The torch target is on the sheet and the way of the crosshair is in the travel. */
  const onSheet = $derived(problem !== 'travel' && problem !== 'offSheet' && problem !== 'noPosition');
  const free = $derived(problem === null);
  const measured = $derived(f?.step === 'result' ? f.measured : null);
  const stale = $derived(holeSetup.refAt !== null || sheetForm.taken !== null);

  /** "0,8 mm weiter rechts und 0,3 mm weiter hinten" from what the offset changed by. */
  function offText(dx: number, dy: number): string {
    const r = t.result;
    const parts = [
      Math.abs(dx) >= 0.05 ? (dx < 0 ? r.right(num(-dx)) : r.left(num(dx))) : null,
      Math.abs(dy) >= 0.05 ? (dy < 0 ? r.back(num(-dy)) : r.front(num(dy))) : null,
    ].filter((p) => p !== null);
    return r.off(parts.join(` ${r.and} `));
  }
  const cutWhat = $derived(`${dataName(plate.material)} ${num(plate.thickness)} mm${plate.cut ? ` · ${plate.cut.current} A` : ''}`);
  const day = (at: number) => clockTime(at);
</script>

{#if f}
  <Card title={t.title}>
    {#snippet aside()}<span class="step">{t.stepOf(probeHole.stepNo)}</span>{/snippet}
    <p class="muted">{t.current(num(laser.x), num(laser.y), null)}</p>

    {#if f.step === 'spot'}
      <h3>1 {t.steps[0]}</h3>
      <p>{lay ? t.spot.text(lay.left, lay.back) : t.spot.textOther}</p>
      <ul class="checks">
        <li class="ok"><span class="mark">✓</span>{t.spot.sheet(day(xyZeroAt(machine.zeroTimes) ?? Date.now()))}</li>
        <li class:ok={onSheet} class:no={!onSheet}><span class="mark">{onSheet ? '✓' : '✗'}</span>{t.spot.onSheet}</li>
        <li class:ok={free} class:no={!free && onSheet}>
          <span class="mark">{free ? '✓' : '✗'}</span>{t.spot.free(probeHole.clear, !probeHole.checked)}
        </li>
      </ul>
      <Button variant="primary" state={probeHole.holeBlock ? 'locked' : 'ready'} onclick={() => probeHole.holeHere()}>{t.spot.hole}</Button>
      {#if probeHole.holeBlock}<p class="reason" role="status">{probeHole.holeBlock}</p>{/if}
      <Button onclick={() => probeHole.cancel()}>{m().common.cancel}</Button>
      <p class="muted">{t.steps[1]} · {t.steps[2]}</p>
    {:else if f.step === 'confirm'}
      <h3>2 {t.steps[1]}</h3>
      <ConfirmBox label={t.confirm.title} oncancel={() => probeHole.back()}>
        <p><strong>{t.confirm.title}</strong></p>
        <dl>
          <dt>{t.confirm.where}</dt>
          <dd>{lay ? t.confirm.whereText(lay.left, lay.back) : t.confirm.whereOther}</dd>
          <dt>{t.confirm.size}</dt>
          <dd>{t.confirm.sizeText(num(f.dia))}</dd>
          <dt>{t.confirm.data}</dt>
          <dd>{t.confirm.dataText(cutWhat)}</dd>
          <dt>{t.confirm.how}</dt>
          <dd>{t.confirm.howText}</dd>
        </dl>
        <label class="tick">
          <input type="checkbox" checked={probeHole.ticked} onchange={(e) => (probeHole.ticked = e.currentTarget.checked)} />
          <span>{t.confirm.tick}</span>
        </label>
        <p class="muted">{t.confirm.ppe}</p>
        <div class="pair">
          <Button onclick={() => probeHole.back()}>{m().common.cancel}</Button>
          <Button variant="primary" state={probeHole.cutBlock ? 'locked' : 'ready'} onclick={() => void probeHole.cut()}>
            <span class="moves-dot"></span>{t.confirm.cut}
          </Button>
        </div>
        {#if probeHole.cutBlock}<p class="reason" role="status">{probeHole.cutBlock}</p>{/if}
      </ConfirmBox>
    {:else if f.step === 'cutting'}
      <h3>2 {t.steps[1]}</h3>
      <p role="status">{f.moving ? t.moving : t.cutting}</p>
    {:else if f.step === 'failed'}
      <h3>2 {t.steps[1]}</h3>
      <p class="strong">{f.moved ? t.failed.titleMove : t.failed.title}</p>
      <p>{f.moved ? t.failed.textMove : t.failed.text}</p>
      <div class="pair">
        <Button onclick={() => probeHole.cancel()}>{m().common.cancel}</Button>
        <Button variant="primary" onclick={() => probeHole.again()}>{t.failed.again}</Button>
      </div>
    {:else if f.step === 'mid'}
      <h3>3 {t.steps[2]}</h3>
      <p class="done"><span class="mark">✓</span>{t.mid.cut(day(f.at))}</p>
      <p>{t.mid.text(num(MID_STEP))}</p>
      <Button variant="primary" state={probeHole.midBlock ? 'locked' : 'ready'} onclick={() => probeHole.midHere()}>{t.mid.here}</Button>
      {#if probeHole.midBlock}<p class="reason" role="status">{probeHole.midBlock}</p>{/if}
      <Button onclick={() => probeHole.cancel()}>{m().common.cancel}</Button>
    {:else if measured}
      <h3>3 {t.steps[2]}</h3>
      {#if !f.asked}
        <ConfirmBox label={t.result.far(num(measured.dist, 1))} oncancel={() => probeHole.answerFar(false)}>
          <p>{t.result.far(num(measured.dist, 1))}</p>
          <div class="pair">
            <Button autofocus onclick={() => probeHole.answerFar(false)}>{t.result.farNo}</Button>
            <Button variant="primary" onclick={() => probeHole.answerFar(true)}>{t.result.farYes}</Button>
          </div>
        </ConfirmBox>
      {:else if measured.verdict === 'same'}
        <p class="strong ok-text">{t.result.same}</p>
        <p>{t.result.sameText(num(measured.dist, 2))}</p>
        <Button variant="primary" onclick={() => probeHole.apply()}>{t.result.done}</Button>
        <Button onclick={() => probeHole.again()}>{t.result.again}</Button>
      {:else}
        <p>{offText(measured.dx, measured.dy)}</p>
        <table class="offsets">
          <thead><tr><th></th><th>X</th><th>Y</th></tr></thead>
          <tbody>
            <tr><th>{t.result.old}</th><td class="mono">{num(laser.x, 1)}</td><td class="mono">{num(laser.y, 1)}</td></tr>
            <tr class="new"><th>{t.result.next}</th><td class="mono">{num(measured.next.x, 1)}</td><td class="mono">{num(measured.next.y, 1)}</td></tr>
          </tbody>
        </table>
        {#if stale}<p class="muted">{t.result.stale}</p>{/if}
        <Button variant="primary" onclick={() => probeHole.apply()}>{t.result.apply}</Button>
        <div class="pair">
          <Button onclick={() => probeHole.again()}>{t.result.again}</Button>
          <Button onclick={() => probeHole.discard()}>{t.result.discard}</Button>
        </div>
      {/if}
    {/if}
  </Card>
{/if}

<style>
  .step {
    font-size: 13px;
    color: var(--text-muted);
  }
  h3 {
    margin: 0;
    font-size: 16px;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }
  .muted {
    color: var(--text-muted);
  }
  .strong {
    font-weight: 600;
  }
  /* The reason of a locked button, on its own line under it (rule 1). */
  .reason {
    color: var(--text-muted);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .ok-text,
  .done .mark {
    color: var(--ok);
  }
  .checks {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
  }
  .checks li {
    display: flex;
    gap: var(--space-2);
    color: var(--text-2);
  }
  .checks li.ok .mark {
    color: var(--ok);
  }
  .checks li.no {
    color: var(--warn);
  }
  .mark {
    flex: none;
    width: 1.2em;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0;
    font-size: 14px;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
  }
  .tick {
    min-height: var(--touch);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0 var(--space-3);
    border-radius: var(--radius-m);
    border: 1px solid color-mix(in srgb, var(--warn) 55%, transparent);
    font-size: 14px;
    cursor: pointer;
  }
  .tick input {
    flex: none;
    width: 24px;
    height: 24px;
    accent-color: var(--warn);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .offsets {
    border-collapse: collapse;
    font-size: 15px;
  }
  .offsets th,
  .offsets td {
    padding: 4px var(--space-3) 4px 0;
    text-align: left;
    font-weight: 400;
    color: var(--text-2);
  }
  .offsets .new td,
  .offsets .new th {
    color: var(--text);
    font-weight: 600;
  }
</style>
