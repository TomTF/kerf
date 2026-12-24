<script lang="ts">
  import { untrack } from 'svelte';
  import Button from './Button.svelte';
  import JobPreview from './JobPreview.svelte';
  import type { Vec3 } from '../job/program';
  import { job } from '../job/job.svelte';
  import { minutesText } from '../job/preflight';
  import { contourText, missedText, openContour } from '../job/run';
  import { feedButtons, feedSince, pauseTorch } from '../finish';
  import { finish } from '../finish-state.svelte';
  import { machine } from '../machine.svelte';
  import { phase } from '../phase-state.svelte';
  import { hasThc } from '../machine-limits';
  import { thc } from '../thc.svelte';
  import { formatOffset, formatVolts, thcFaults, thcPhase } from '../thc-format';
  import { m } from '../i18n/i18n.svelte';
  import { plate } from '../cam/plate.svelte';
  import { lockedForJob, sheetForJob } from '../job/locked-areas';
  import { lerp3, snaps, SMOOTH_MS } from '../smooth';

  /**
   * The machine view while a job runs or pauses (Design-Konzept M7): the picture, then where the
   * job stands, the arc voltage and the feed override side by side, the override in three buttons
   * a glove can hit. In a pause a large line says what the torch and the axes do. Pause and Stopp
   * stay in the status bar (there Pause becomes "Weiter").
   */

  const p = $derived(job.program);
  const r = $derived(job.progress);
  const current = $derived(p ? openContour(p, job.currentLine) : null);
  const wpos = $derived(machine.stale ? null : machine.status?.wpos);
  const reported = $derived<Vec3 | null>(wpos ? [wpos.x, wpos.y, wpos.z] : null);
  /** The marker glides from where it is shown to each new report (see smooth.ts). */
  let torch = $state<Vec3 | null>(null);
  $effect(() => {
    const to = reported;
    const from = untrack(() => $state.snapshot(torch)) as Vec3 | null;
    if (!to || snaps(from, to)) {
      torch = to;
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      torch = lerp3(from as Vec3, to, (now - start) / SMOOTH_MS);
      if (now - start < SMOOTH_MS) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  });
  const st = $derived(thc.link === 'connected' && !thc.stale ? thc.status : null);
  const missed = $derived(missedText(job.contacts));
  const faults = $derived(st ? thcFaults(st) : []);
  const paused = $derived(phase.current === 'paused');
  /** The torch in the pause, as the THC sees it: a feed hold alone does not switch the plasma off. */
  const arc = $derived(pauseTorch({ connected: thc.link === 'connected', stale: thc.stale, status: thc.status }));
  /** Hold:0: the axes have come to a stop; Hold:1 they still brake. */
  const still = $derived(machine.status?.state.kind === 'hold' && machine.status.state.code === 0);
  const pct = $derived(machine.feedOverride);
  const can = $derived(feedButtons(pct));
  /** `showArc`: off while the THC page stands beside it, which shows the voltage itself (each value once). */
  let { showArc = true }: { showArc?: boolean } = $props();
  const t = $derived(m().runView);
  /** Hand zoom of the picture as in Schneiden: "+" and "−", "Alles" shows the whole sheet. */
  let zoom = $state(1);
  let whole = $state(false);
  const zoomBy = (f: number) => {
    whole = false;
    zoom = Math.min(8, Math.max(0.25, zoom * f));
  };
  const tb = $derived(m().cut.board);
  const locked = $derived(lockedForJob(plate.used, { fromSheet: job.origin?.kind === 'sheet', rotation: job.rotation }));
</script>

{#if p && r}
  <section class="runview" aria-label={t.label}>
    <div class="stage">
      <JobPreview program={job.shown ?? p} t={job.sentT} wco={job.wco} ghost={job.fullProgram} {current} {torch} {locked} sheet={sheetForJob(plate.sheet, { fromSheet: job.origin?.kind === 'sheet', rotation: job.rotation })} mark={current != null ? m().jobPreview.contour(current + 1) : null} corner {zoom} {whole} label={t.picture} />
      <div class="zoomstrip" role="group" aria-label={tb.view}>
        <button type="button" aria-label={tb.zoomIn} onclick={() => zoomBy(1.5)}>+</button>
        <button type="button" aria-label={tb.zoomOut} onclick={() => zoomBy(1 / 1.5)}>−</button>
        <button type="button" class="all" class:sel={whole} onclick={() => ((whole = true), (zoom = 1))}>{tb.zoomAll}</button>
      </div>
    </div>
    {#if paused}
      <div class="pause" class:burns={arc === 'on'} role="status">
        <span class="word">{t.pause.word}</span>
        <span class="what">
          {#if arc === 'off'}
            <strong>{t.pause.torchOff}</strong>
          {:else if arc === 'on'}
            <strong class="danger">{t.pause.torchOn}</strong> ({t.pause.torchOnNote})
          {:else if arc === 'enabled'}
            <strong class="warn">{t.pause.torchEnabled}</strong>
          {:else}
            <strong class="warn">{hasThc() ? t.pause.torchUnknown : t.pause.torchUnseen}</strong>
          {/if}
          · {still ? t.pause.axes : t.pause.axesBraking} · <span class="muted">{t.pause.sheet}</span>
        </span>
      </div>
    {/if}
    <div class="facts" class:noarc={!hasThc()}>
      <div class="fact" role="status">
        <span class="k">{job.run === 'detached' ? t.fromSd : t.progress}</span>
        <strong class="v">{contourText(r)}</strong>
        <span class="sub">{t.left} <span class="mono">{minutesText(r.remaining)}</span> min · {r.percent} %</span>
        <span class="bar" aria-hidden="true"><span style:width="{r.percent}%"></span></span>
      </div>
      {#if showArc && hasThc()}
      <div class="fact" aria-label="THC">
        <span class="k">{t.arc}</span>
        {#if st}
          <strong class="v mono">{st.arcOk ? formatVolts(st.volts) : '–'} V</strong>
          <span class="sub">
            {st.arcOk ? t.targetLine(formatVolts(st.target), formatOffset(st.offset)) : st.code === 0 && !st.enable ? t.arcOff : thcPhase(st)}
          </span>
        {:else}
          <strong class="v mono none">–</strong>
          <span class="sub">{m().status.thcOff}</span>
        {/if}
      </div>
      {/if}
      <!-- The feed with its keys either side (D1). "100 %" keeps its place under the value, shown
           only when the feed differs: a finger that slips off −10 or +10 never lands on it. -->
      <div class="fact feed" role="group" aria-label={t.feed}>
        <span class="k">{t.feed}</span>
        <div class="feedrow">
          <Button label={t.feedMinus} disabled={!can.minus} onclick={() => machine.realtime('feedMinus10')}>{t.feedMinusShort}</Button>
          <strong class="v mono" class:changed={pct !== 100}>{pct} %</strong>
          <Button label={t.feedPlus} disabled={!can.plus} onclick={() => machine.realtime('feedPlus10')}>{t.feedPlusShort}</Button>
          <span class="reset" class:hidden={!can.reset}>
            <Button variant="quiet" label={t.feedReset} disabled={!can.reset} onclick={() => machine.realtime('feedReset')}>100 %</Button>
          </span>
          <span class="sub since">{feedSince(finish.feed)}</span>
        </div>
      </div>
    </div>
    {#each faults as f (f)}<p class="fault">{f}</p>{/each}
    {#if missed}<p class="fault" role="status">{missed} {m().jobRun.ohmic.goesOn}</p>{/if}
    {#if paused && arc !== 'on'}<p class="note">{t.pause.resumeNote(r.contour)}</p>{/if}
  </section>
{/if}

<style>
  /* No frame (D1): the picture over the whole width, the facts below it. */
  .runview {
    container-type: inline-size;
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  /* The picture takes what is left: it gives way first on a low screen. */
  .stage {
    position: relative;
    flex: 1 1 0;
    min-height: 140px;
  }
  /* Along the bottom: the overview of a zoomed picture sits top right. */
  .zoomstrip {
    position: absolute;
    bottom: var(--space-2);
    right: var(--space-2);
    display: flex;
    gap: var(--space-1);
  }
  .zoomstrip button {
    min-width: 56px;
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
  .zoomstrip button.all {
    font-size: 13px;
  }
  .zoomstrip button.sel {
    border-color: var(--accent);
    background: var(--accent-bg-strong);
  }
  .runview > :not(.stage) {
    flex: none;
  }
  /* The pause in large type: amber frame, the torch state first. Red only while the arc burns. */
  .pause {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    padding: var(--space-3) var(--space-4);
    border: 1px solid var(--warn);
    border-radius: 14px;
  }
  .pause.burns {
    border-color: var(--danger);
    background: var(--danger-bg);
  }
  .pause .word {
    font-family: var(--font-display);
    font-size: 30px;
    font-weight: 700;
    line-height: 1.1;
    color: var(--warn);
  }
  .pause .what {
    min-width: 0;
    font-size: 17px;
    line-height: 1.35;
    color: var(--text);
  }
  .pause strong {
    font-weight: 700;
  }
  .pause .danger {
    color: var(--danger);
  }
  .pause .warn {
    color: var(--warn);
  }
  .pause .muted {
    color: var(--text-muted);
  }
  /* Where the job stands, the arc and the feed side by side; the contour gets the most room. */
  .facts {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) auto;
    gap: var(--space-3) var(--space-5);
  }
  .facts.noarc {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .fact {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .k {
    font-size: 14px;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .v {
    font-family: var(--font-display);
    font-size: 34px;
    font-weight: 700;
    line-height: 1.2;
  }
  .v.mono {
    font-family: var(--font-mono);
  }
  .v.none {
    color: var(--text-muted);
  }
  .v.changed {
    color: var(--warn);
  }
  .sub {
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .bar {
    margin-top: var(--space-1);
    height: 4px;
    border-radius: 2px;
    background: var(--button);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .fault {
    margin: 0;
    font-size: 14px;
    color: var(--warn);
  }
  /* Glove size: the keys either side of the value, a full touch target each. */
  .feedrow {
    display: grid;
    grid-template-columns: auto auto auto minmax(0, 1fr);
    align-items: center;
    gap: var(--space-3);
  }
  .reset {
    grid-column: 2;
    display: flex;
    justify-content: center;
  }
  /* Beside "100 %" in its row: the row keeps its height while "100 %" is hidden. */
  .since {
    grid-column: 3 / -1;
    white-space: nowrap;
  }
  .feedrow :global(.btn) {
    min-width: 64px;
    font-size: 16px;
  }
  .feedrow .v {
    min-width: 4.5ch;
    text-align: center;
  }
  .reset.hidden {
    visibility: hidden;
  }
  /* The run display beside the tools page (or at 1024 px): the feed gets its own row. */
  @container (max-width: 860px) {
    .facts {
      grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
    }
    .fact.feed {
      grid-column: 1 / -1;
    }
  }
  .note {
    margin: 0;
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  /* Low screens (1280 × 720): closer together, the picture gives way first. */
  @media (max-height: 760px) {
    .runview {
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
    }
    .pause {
      padding: var(--space-2) var(--space-4);
    }
    .pause .word {
      font-size: 26px;
    }
  }
  /* 1024 px: the run display is one column of two, the values a little smaller. */
  @media (max-width: 1180px) {
    .facts {
      column-gap: var(--space-3);
    }
    .v {
      font-size: 26px;
    }
    .feedrow {
      gap: var(--space-2);
    }
    .feedrow :global(.btn) {
      min-width: 52px;
      padding-inline: var(--space-2);
    }
  }
</style>
