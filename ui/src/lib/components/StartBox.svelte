<script lang="ts">
  import { thc } from '../thc.svelte';
  import { formatVolts, jobThcTarget, thcFaults, thcPhase } from '../thc-format';
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import RunResult from './RunResult.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { isTauri } from '../backend';
  import { job } from '../job/job.svelte';
  import { confirmText, thcStartLabels } from '../job/preflight';
  import { resumeBlock } from '../job/run';
  import { StartConfirm } from '../job/start-confirm.svelte';
  import { formatSeconds } from '../machine-format';
  import { machine } from '../machine.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { setup } from '../setup-state.svelte';

  /**
   * Start at the end of "Ablauf", its confirmation, and how the last run ended. Start is green
   * only once every step is done; before that it is a quiet button (thin border, muted text) with
   * the open steps under it (it stays possible: the confirmation lists them). `confirming` is bound: the card hides its
   * steps while the confirmation is open. `onsimulate` opens the preview at a contour of the result.
   */
  let { onsimulate, confirming = $bindable(false) }: { onsimulate: () => void; confirming?: boolean } = $props();

  // Browser preview only: `?confirm` opens the start confirmation (screenshots).
  const confirm = new StartConfirm(!isTauri && new URLSearchParams(location.search).has('confirm'));
  // Leaving the view takes back a start that still waits for the THC.
  $effect(() => () => confirm.cancel());
  $effect(() => {
    confirming = confirm.open;
  });
  // Another job loaded: the confirmation was for the one before.
  let shown = job.program;
  $effect(() => {
    const p = job.program;
    if (p !== shown) confirm.cancel();
    shown = p;
  });

  const t = $derived(m().jobPanel);
  const p = $derived(job.program);
  const idle = $derived(machine.link === 'connected' && machine.status?.state.kind === 'idle' && !machine.stale);
  const running = $derived(job.run === 'running');
  /** Connected to the simulator: the confirmation says so, so it is never taken for a real cut. */
  const simulated = $derived(machine.targetKind === 'simulator');
  /** The job switches the THC on (M62/M64 P0). */
  const usesThc = $derived(!!job.program?.moves.some((mv) => mv.thc));
  const thcFaultList = $derived(thc.status && !thc.stale ? thcFaults(thc.status) : []);
  /** Set point the job was made for (Kerf jobs only). */
  const jobTarget = $derived(jobThcTarget(job.text));
  const targetDiffers = $derived(jobTarget !== null && !!thc.status && Math.abs(thc.status.target - jobTarget) > 0.05);
  /** The THC is fine apart from its set point: offer to set the job's one before the start. */
  const offerSet = $derived(
    usesThc &&
      targetDiffers &&
      thc.link === 'connected' &&
      !thc.stale &&
      !!thc.status &&
      !thcFaultList.length &&
      thc.status.code === 0 &&
      !thc.status.enable,
  );

  /** Sets the job's THC set point, checks the THC took it, then starts (unless cancelled meanwhile). */
  function setAndStart() {
    const target = jobTarget;
    if (target === null) return;
    void confirm.setThenStart({
      target,
      set: () => thc.set({ targetVolts: target }),
      readBack: () => thc.settings?.targetVolts,
      start: () => void job.start(),
    });
  }
  const canStart = $derived(idle && !running && !!p && job.errors.length === 0 && job.wco !== null && !machine.offsetPending);
  // An alarm, a hold or a lost link closes the confirmation (and a start waiting for the THC).
  $effect(() => confirm.follow(canStart));
  /** The result box says why going on is locked; the line under Start does not say it again. */
  const resumeSaysWhy = $derived(
    !!job.outcome?.resume && resumeBlock({ connected: machine.link === 'connected', alarm: machine.status?.state.kind === 'alarm' }) !== null,
  );
  /** The open steps by name, or how many when more than two (the list above names them). */
  const openLine = $derived.by(() => {
    const open = setup.current.open;
    const s = m().machine.setup;
    return open.length > 2 ? s.openCount(open.length) : open.length ? s.openLeft(open.join(', ')) : '';
  });
  /** Why Start is locked; else what is still open. One line. */
  const startHint = $derived(
    job.busy || resumeSaysWhy
      ? ''
      : !p
        ? openLine
        : job.errors.length
          ? t.hint.errors(job.errors.length)
          : machine.link !== 'connected'
            ? t.hint.offline
            : !idle
              ? t.hint.notReady
              : machine.offsetPending
                ? t.hint.zeroPending
                : !job.wco
                  ? t.noWco
                  : openLine,
  );
  const confirmation = $derived(
    p
      ? confirmText({
          simulated,
          name: job.name ?? '',
          pierces: p.contours.length,
          duration: p.duration,
          wco: job.wco,
          zero: machine.zeroTimes,
          cutAt: setup.zeroFacts.cutAt,
          resumedAt: job.resumedAt,
          doneAt: setup.rest.doneAt,
          restAfter: setup.rest.restAfter,
          now: Date.now(),
          items: setup.items ?? [],
        })
      : null,
  );
  const thcLabels = $derived(
    jobTarget !== null && thc.status ? thcStartLabels(simulated, formatVolts(jobTarget), formatVolts(thc.status.target)) : null,
  );

  function start() {
    confirm.start(() => void job.start());
  }
  /** Every step done and nothing in the way: the one green button. */
  const green = $derived(!job.outcome?.resume && setup.current.ready && canStart);
</script>

<div class="startbox" class:quiet={!green}>
  {#if confirm.open && confirmation}
    <ConfirmBox label={t.confirmLabel} tone={simulated ? 'sim' : 'ok'} oncancel={() => confirm.cancel()}>
      <p class="ctitle">{confirmation.title}</p>
      <p>{confirmation.note}</p>
      <ul class="values">
        {#each confirmation.facts as f, i (i)}<li>{f}</li>{/each}
      </ul>
      {#if confirmation.again}<p class="openline">{confirmation.again}</p>{/if}
      {#if confirmation.open}<p class="openline">{confirmation.open}</p>{/if}
      {#if usesThc}
        {#if thc.link !== 'connected' || thc.stale || !thc.status}
          <p class="thcline warn">{t.thc.off}</p>
        {:else if thcFaultList.length || (thc.status.code === 0 && thc.status.enable)}
          <p class="thcline warn">{t.thc.reports(thcFaultList.join(' ') || thcPhase(thc.status))}</p>
        {:else if thc.status.code !== 0}
          <p class="thcline warn">{t.thc.notOff(thcPhase(thc.status))}</p>
        {:else if offerSet && jobTarget !== null}
          <p class="thcline warn">{t.thc.differs(formatVolts(jobTarget), formatVolts(thc.status.target))}</p>
          {#if !thc.editable}<p class="muted">{t.thc.locked}</p>{/if}
          {#if confirm.error}<p class="muted">{t.thc.notSet(confirm.error)}</p>{/if}
        {:else}
          {@const wait = thc.settings?.pierceDelayMs}
          <p class="thcline">{t.thc.ready(formatVolts(thc.status.target), jobTarget !== null, wait !== undefined ? formatSeconds(wait) : null)}</p>
        {/if}
      {/if}
      {#if offerSet && thcLabels}
        <Button variant={simulated ? 'sim' : 'ok'} size="l" disabled={confirm.busy || !thc.editable || !canStart} onclick={setAndStart}>
          {confirm.busy ? t.thc.setting : thcLabels.set}
        </Button>
        <div class="pair apart">
          <Button autofocus onclick={() => confirm.cancel()}>{m().common.cancel}</Button>
          <Button disabled={!canStart} onclick={start}>{thcLabels.keep}</Button>
        </div>
      {:else}
        <div class="pair">
          <Button autofocus onclick={() => confirm.cancel()}>{m().common.cancel}</Button>
          <Button variant={simulated ? 'sim' : 'ok'} disabled={!canStart} onclick={start}>{confirmation.start}</Button>
        </div>
      {/if}
    </ConfirmBox>
  {:else}
    <!-- How the last run ended stays in view next to Start: going on is the next step. -->
    {#if job.outcome && !job.busy}<RunResult outcome={job.outcome} onpick={onsimulate} />{/if}
    <SpotTarget id="start">
      <!-- With a resume point, going on is the main step; starting over is the quiet button. -->
      <Button
        variant={green ? 'ok' : 'secondary'}
        size="l"
        disabled={!canStart}
        onclick={() => {
          confirm.ask();
          if (thc.link === 'connected') void thc.loadSettings();
        }}
      >
        {job.resumedAt ? t.startFrom(job.resumedAt) : (job.outcome?.resume?.number ?? 1) > 1 ? t.startOver : t.start}
      </Button>
    </SpotTarget>
    {#if startHint}<p class="hint">{startHint}</p>{/if}
  {/if}
</div>

<style>
  .startbox {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .startbox > :global(.spot),
  .startbox :global(.btn.l) {
    width: 100%;
  }
  /* Until every step is done, Start reads as secondary: thin border, muted text. */
  .quiet > :global(.spot > .btn.l.secondary:not(:disabled)) {
    background: transparent;
    border-color: var(--border-strong);
    color: var(--text-muted);
    font-weight: 600;
  }
  .hint {
    margin: 0;
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .muted {
    margin: 0;
    font-size: 14px;
    color: var(--text-muted);
    line-height: 1.45;
  }
  .ctitle {
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
  }
  .values {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
    color: var(--text-2);
  }
  .values li:first-child {
    color: var(--text);
    font-weight: 600;
  }
  .openline {
    color: var(--warn);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .pair.apart {
    grid-template-columns: 1fr 1.5fr;
    gap: var(--space-6);
  }
  /* Running text: the normal font, figures of equal width. */
  .thcline {
    font-size: 14px;
    color: var(--text-2);
    font-variant-numeric: tabular-nums;
  }
  .thcline.warn {
    color: var(--warn);
  }
</style>
