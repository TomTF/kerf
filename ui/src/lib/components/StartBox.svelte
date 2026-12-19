<script lang="ts">
  import { thc } from '../thc.svelte';
  import { formatVolts, jobThcTarget, sameVolts, thcFaults, thcPhase } from '../thc-format';
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import RunResult from './RunResult.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { isTauri } from '../backend';
  import { job } from '../job/job.svelte';
  import { confirmText, thcStartLabels } from '../job/preflight';
  import { StartConfirm } from '../job/start-confirm.svelte';
  import { formatSeconds } from '../machine-format';
  import { machine } from '../machine.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { startButton } from '../setup';
  import { setup } from '../setup-state.svelte';
  import { tourMissing } from '../holes-setup';
  import { holeSetup } from '../hole-setup.svelte';
  import { phase } from '../phase-state.svelte';

  /**
   * Start at the end of "Einrichten", its confirmation, and how the last run ended. Start has the
   * three looks of rule 1 (startButton): green once every step is done; open ("noch 2 Schritte ›")
   * while steps are open, a tap leads there (`onopen`); locked with the reason while the file has
   * an error or the machine cannot take the job. `confirming` is bound: the card hides its steps
   * while the confirmation is open. `button`: false shows only the confirmation, opened by `ask`
   * (the card "Unterbrochen" has its own button for going on).
   */
  let {
    confirming = $bindable(false),
    button = true,
    onopen = () => {},
  }: { confirming?: boolean; button?: boolean; onopen?: () => void } = $props();

  // Browser preview only: `?confirm` opens the start confirmation (screenshots).
  const previewConfirm = !isTauri && new URLSearchParams(location.search).has('confirm');
  const confirm = new StartConfirm(previewConfirm);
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
  const targetDiffers = $derived(jobTarget !== null && !!thc.status && !sameVolts(thc.status.target, jobTarget));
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
  const connected = $derived(machine.link === 'connected');
  const canStart = $derived(idle && !running && !!p && job.errors.length === 0 && job.wco !== null && !machine.offsetPending);
  // An alarm, a hold or a lost link closes the confirmation (and a start waiting for the THC).
  $effect(() => confirm.follow(canStart));
  /**
   * Start in its three looks (rule 1). A hole pattern names its open steps ("noch offen: Teil,
   * Schneidspannung ›"): on a low screen the step list may not show them all.
   */
  const look = $derived.by(() => {
    const b = startButton({
      machine: setup.startBlock,
      offline: machine.link !== 'connected',
      fileBad: setup.fileErrors > 0,
      open: setup.current.open.length,
    });
    return b.state === 'open' && setup.holeTour !== null ? { ...b, why: m().machine.part.openSteps(setup.current.open.join(', ')) } : b;
  });
  const confirmation = $derived(
    p
      ? confirmText({
          simulated,
          name: job.name ?? '',
          pierces: p.contours.length,
          duration: p.duration,
          wco: job.wco,
          zero: setup.zeroFacts.zero,
          cutAt: setup.zeroFacts.cutAt,
          resumedAt: job.resumedAt,
          doneAt: setup.rest.doneAt,
          restAfter: setup.rest.restAfter,
          now: Date.now(),
          items: setup.items ?? [],
        })
      : null,
  );
  /**
   * A hole pattern whose holes were not traced (6b): only the laser shows whether they all lie on
   * the part, so the dialog says so in amber and Start says it goes on without (rule 7).
   */
  const tour = $derived(setup.holeTour);
  const untoured = $derived(tour !== null && tourMissing(tour));
  const pt = $derived(m().machine.part);
  /** "Nächstes Teil" was tapped: the run before belongs to the last part, not to this one. */
  const nextPart = $derived(holeSetup.active && phase.choice?.way === 'new');
  const startLabel = $derived(confirmation ? (untoured && !simulated ? pt.startAnyway : confirmation.start) : '');

  // A hole pattern started without its tour: both start buttons say so (rule 7).
  const thcLabels = $derived(
    jobTarget !== null && thc.status
      ? untoured && !simulated
        ? { set: pt.setWithout(formatVolts(jobTarget)), keep: pt.keepWithout(formatVolts(thc.status.target)) }
        : thcStartLabels(simulated, formatVolts(jobTarget), formatVolts(thc.status.target))
      : null,
  );

  function start() {
    confirm.start(() => void job.start());
  }
  /** Opens the confirmation (Start, "Ab Kontur N fortsetzen"); only while the machine can start. */
  export function ask() {
    if (!canStart) return;
    confirm.ask();
    if (thc.link === 'connected') void thc.loadSettings();
  }
  /** Every step done and nothing in the way: the one green button. */
  const green = $derived(look.state === 'ready' && canStart);
  // Preview: a job or zero that arrives after the start (a hole pattern's reference) closes the
  // confirmation opened at once; it opens again, once, when Start is green.
  let reasked = false;
  $effect(() => {
    if (!previewConfirm || reasked || confirm.open || !green) return;
    reasked = true;
    ask();
  });
</script>

<div class="startbox">
  {#if confirm.open && confirmation}
    <ConfirmBox label={t.confirmLabel} tone={simulated ? 'sim' : 'ok'} oncancel={() => confirm.cancel()}>
      <p class="ctitle">{confirmation.title}</p>
      <p>{confirmation.note}</p>
      <ul class="values">
        {#each confirmation.facts as f, i (i)}<li>{f}</li>{/each}
      </ul>
      {#if confirmation.again}<p class="openline">{confirmation.again}</p>{/if}
      {#if untoured}
        <p class="openline strong">{pt.notToured}</p>
        <p class="muted">{pt.notTouredNote}</p>
      {:else if tour === 'first'}
        <p class="thcline">{pt.firstPart}</p>
      {/if}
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
      {#if machine.feedOverride !== 100}
        <!-- Still off 100 % from the last run: the job would run slower or faster than made. -->
        <div class="feedline">
          <p class="thcline warn">{m().machine.nextSheet.feedOff(machine.feedOverride)}</p>
          <Button disabled={!connected} onclick={() => machine.realtime('feedReset')}>{m().machine.nextSheet.feedReset}</Button>
        </div>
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
          <Button variant={simulated ? 'sim' : 'ok'} disabled={!canStart} onclick={start}>{startLabel}</Button>
        </div>
      {/if}
    </ConfirmBox>
  {:else if button}
    <!-- How the last run ended stays in view next to Start. -->
    {#if job.outcome && !job.busy && !nextPart}<RunResult outcome={job.outcome} />{/if}
    <SpotTarget id="start">
      <Button
        variant={green ? 'ok' : 'secondary'}
        size="l"
        state={look.state}
        why={look.why}
        disabled={look.state === 'ready' && !canStart}
        onclick={look.state === 'open' ? onopen : ask}
      >
        {job.resumedAt ? t.startFrom(job.resumedAt) : t.start}
      </Button>
    </SpotTarget>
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
  .openline.strong {
    font-weight: 600;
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
  .feedline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
</style>
