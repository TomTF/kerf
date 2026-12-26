<script lang="ts">
  import { fade, fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { motion } from '../motion';
  import { hasThc } from '../machine-limits';
  import { thc } from '../thc.svelte';
  import { formatVolts, jobThcTarget, sameVolts, thcFaults, thcPhase } from '../thc-format';
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import RunResult from './RunResult.svelte';
  import SheetPicture from './SheetPicture.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import { plate } from '../cam/plate.svelte';
  import { lockedForJob } from '../job/locked-areas';
  import { smallView } from '../sheet-view-box';
  import { isTauri } from '../backend';
  import { job } from '../job/job.svelte';
  import { confirmText, thcStartLabels, type ConfirmShape } from '../job/preflight';
  import { StartConfirm } from '../job/start-confirm.svelte';
  import { formatSeconds } from '../machine-format';
  import { machine } from '../machine.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { startButton } from '../setup';
  import { setup } from '../setup-state.svelte';
  import { tourMissing } from '../holes-setup';
  import { startHoles } from '../job/start-holes';
  import { sourceName } from '../profile/words';
  import { holeSetup } from '../hole-setup.svelte';
  import { sheetForm } from '../sheet-form.svelte';
  import { phase } from '../phase-state.svelte';
  import { drillMarks } from '../drill-marks.svelte';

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
    flat = false,
    button = true,
    onopen = () => {},
  }: { confirming?: boolean; button?: boolean; onopen?: () => void; flat?: boolean } = $props();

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
  /** The job switches the THC on (M62/M64), and there is one. */
  const usesThc = $derived(hasThc() && !!job.program?.moves.some((mv) => mv.thc));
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
  /** Start in its three looks (rule 1), naming the open steps ("noch offen: Blech, Schneidspannung ›"). */
  const look = $derived(
    startButton({
      machine: setup.startBlock,
      offline: machine.link !== 'connected',
      fileBad: setup.fileErrors > 0,
      open: setup.current.open,
    }),
  );
  /** What lies on the table when it is no rectangle (E5): the traced shape, the hole pattern. */
  const shape = $derived.by((): ConfirmShape | undefined => {
    if (holeSetup.how && setup.holeTour) return { kind: 'holes', how: holeSetup.how, tour: setup.holeTour };
    return sheetForm.free && sheetForm.taken ? { kind: 'free', points: sheetForm.points.length, at: sheetForm.taken.at } : undefined;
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
          rotation: job.rotation,
          items: setup.items ?? [],
          shape: shape,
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

  /** The amber tick: a corner or sheet that may not match, or holes not traced (Starten waits for it). */
  const caution = $derived(confirmation?.sheet.caution ?? (untoured && !simulated ? { tick: m().preflight.confirm.sheet.notTouredTick } : null));
  /**
   * Start holes the job needs (thick sheet, Entwurf Kanten-Anschnitt): without them the torch
   * fires over solid 20 mm. The simulator fires nothing and does not ask.
   */
  const drills = $derived(p && !simulated ? startHoles(p.lines).length : 0);
  let cautionOk = $state(false);
  let drillsOk = $state(false);
  /** Drill points were marked with plasma (M11): the FineCut cartridge may still be in, at 9 A. */
  const back = $derived(drillMarks.marked && !simulated);
  let backOk = $state(false);
  const waitsTick = $derived((!!caution || drills > 0 || back) && !confirm.ticked);
  $effect(() => {
    confirm.needTick = !!caution || drills > 0 || back;
  });
  $effect(() => {
    confirm.ticked = (!caution || cautionOk) && (drills === 0 || drillsOk) && (!back || backOk);
  });
  // Another case while the dialog is open, or the dialog closed: the ticks before do not count.
  $effect(() => {
    void caution?.tick;
    void drills;
    void back;
    void confirm.open;
    cautionOk = false;
    drillsOk = false;
    backOk = false;
  });
  /** The job's outline on the small sheet picture; a turned job is drawn by its angle only. */
  const outline = $derived(p?.bounds && !job.rotation ? p.bounds : null);
  const lockedBoxes = $derived(lockedForJob(plate.used, { fromSheet: job.origin?.kind === 'sheet', rotation: job.rotation }));
  const small = $derived(smallView(plate.sheet, outline, lockedBoxes));

  function start() {
    confirm.start(() => {
      // The tick said the standard cartridge is back: the next start does not ask again.
      if (back) drillMarks.cartridgeBack();
      void job.start();
    });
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

<div class="startbox" class:flat={flat && confirm.open}>
  {#if confirm.open && confirmation}
    <!-- As the setup card's own content: the text rises in, the buttons stay where Start was. -->
    <ConfirmBox label={t.confirmLabel} tone={simulated ? 'sim' : 'ok'} {flat} oncancel={() => confirm.cancel()}>
      <div class="cbody" in:fly={{ y: 16, duration: motion(220), easing: cubicOut }}>
      <p class="ctitle">{confirmation.title}</p>
      <p>{confirmation.note}</p>
      <ul class="values">
        {#each confirmation.facts as f, i (i)}<li>{f}</li>{/each}
      </ul>
      <div class="sheetrow" class:caution>
        <!-- A hole pattern has no sheet: an empty sheet corner would say nothing, the words say it all. -->
        {#if tour === null}
          <SheetPicture sheet={plate.sheet} job={outline} rotation={job.rotation} locked={lockedBoxes} view={small.view} width={132} height={small.height} plain />
        {/if}
        <p class="sheettext"><span class="rowname">{confirmation.sheetName}</span>{confirmation.sheet.text}</p>
      </div>
      {#if caution}
        <label class="tick">
          <input type="checkbox" checked={cautionOk} onchange={(e) => (cautionOk = e.currentTarget.checked)} />
          <span>{caution.tick}</span>
        </label>
      {/if}
      {#if drills > 0}
        <label class="tick">
          <input type="checkbox" checked={drillsOk} onchange={(e) => (drillsOk = e.currentTarget.checked)} />
          <span>{m().preflight.confirm.sheet.drillTick(drills)}</span>
        </label>
      {/if}
      {#if back}
        <label class="tick">
          <input type="checkbox" checked={backOk} onchange={(e) => (backOk = e.currentTarget.checked)} />
          <span>{m().preflight.confirm.sheet.cartridgeBack(drillMarks.jobFitting, sourceName())}</span>
        </label>
      {/if}
      {#if drillMarks.marksLeft}<p class="thcline warn">{m().preflight.confirm.sheet.marksLeft(drillMarks.marksLeft)}</p>{/if}
      {#if drillMarks.bendsLeft}<p class="thcline warn">{m().preflight.confirm.sheet.bendsLeft(drillMarks.bendsLeft)}</p>{/if}
      {#if confirmation.again}<p class="openline">{confirmation.again}</p>{/if}
      {#if untoured}
        <!-- Skipping the tour is a choice: said plainly; on the machine the tick above asks for it. -->
        <p class="plainline">{pt.notToured}</p>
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
      </div>
      <div class="cfoot" in:fade={{ duration: motion(160) }}>
      {#if offerSet && thcLabels}
        <Button variant={simulated ? 'sim' : 'ok'} size="l" disabled={confirm.busy || !thc.editable || !canStart || waitsTick} onclick={setAndStart}>
          {confirm.busy ? t.thc.setting : thcLabels.set}
        </Button>
        <div class="pair apart">
          <Button autofocus onclick={() => confirm.cancel()}>{m().common.cancel}</Button>
          <Button disabled={!canStart || waitsTick} onclick={start}>{thcLabels.keep}</Button>
        </div>
      {:else}
        <div class="pair">
          <Button autofocus onclick={() => confirm.cancel()}>{m().common.cancel}</Button>
          <Button variant={simulated ? 'sim' : 'ok'} disabled={!canStart || waitsTick} onclick={start}>{startLabel}</Button>
        </div>
      {/if}
      </div>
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
  /* The start question fills the card: text at the top, its buttons at the foot where Start was. */
  .startbox.flat {
    flex: 1 1 auto;
    min-height: 0;
  }
  .cbody,
  .cfoot {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .flat .cbody {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }
  .cfoot {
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
  /* The row "Blech": a small picture and the corner in words; amber while a tick is needed. */
  .sheetrow {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: 14px;
    color: var(--text-2);
  }
  .sheetrow.caution .sheettext {
    color: var(--warn);
  }
  .sheettext {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    line-height: 1.4;
  }
  .rowname {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-muted);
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
    color: var(--text);
    cursor: pointer;
  }
  .tick input {
    flex: none;
    width: 24px;
    height: 24px;
    accent-color: var(--warn);
  }
  .plainline {
    font-weight: 600;
    color: var(--text);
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
