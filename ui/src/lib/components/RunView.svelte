<script lang="ts">
  import { untrack } from 'svelte';
  import Button from './Button.svelte';
  import JobPreview from './JobPreview.svelte';
  import type { Vec3 } from '../job/program';
  import { job } from '../job/job.svelte';
  import { minutesText } from '../job/preflight';
  import { contourText, openContour } from '../job/run';
  import { machine } from '../machine.svelte';
  import { thc } from '../thc.svelte';
  import { formatOffset, formatVolts, thcFaults, thcPhase } from '../thc-format';
  import { m } from '../i18n/i18n.svelte';
  import { lerp3, snaps, SMOOTH_MS } from '../smooth';

  /**
   * The machine view while a job runs: where the job stands, the arc voltage and the feed
   * override, large enough to read and tap from the machine with gloves. Pause and Stopp stay in
   * the status bar.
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
  const faults = $derived(st ? thcFaults(st) : []);
  const simulated = $derived(machine.targetKind === 'simulator');
  const t = $derived(m().runView);
</script>

{#if p && r}
  <section class="runview" aria-label={t.label}>
    <div class="stage">
      <JobPreview program={p} t={job.sentT} wco={job.wco} ghost={job.fullProgram} {current} {torch} label={t.picture} />
    </div>
    <div class="info">
      <div class="where" role="status">
        <span class="label">
          {#if simulated}<span class="sim">{m().status.simTag}</span>{/if}
          {job.run === 'detached' ? t.fromSd : t.running}
          <span class="name" title={job.name}>{job.name}</span>
        </span>
        <strong class="contour">{contourText(r)}</strong>
        <span class="time">{t.left} <span class="mono">{minutesText(r.remaining)}</span> · {r.percent} %</span>
        <div class="bar" aria-hidden="true"><span style:width="{r.percent}%"></span></div>
      </div>
      <div class="thc" aria-label="THC">
        {#if st}
          <div class="val main">
            <span class="k">{t.arc}</span>
            {#if st.arcOk}<strong class="mono">{formatVolts(st.volts)} V</strong>{:else}<strong class="phase">{thcPhase(st)}</strong>{/if}
          </div>
          <div class="val"><span class="k">{t.target}</span><span class="mono">{formatVolts(st.target)} V</span></div>
          <div class="val"><span class="k">{t.offset}</span><span>{formatOffset(st.offset)}</span></div>
          {#each faults as f (f)}<p class="fault">{f}</p>{/each}
        {:else}
          <p class="muted">{t.thcOff}</p>
        {/if}
      </div>
    </div>
    <div class="feed" role="group" aria-label={t.feed}>
      <span class="k">{t.feed}</span>
      <strong class="mono pct" class:changed={machine.feedOverride !== 100}>{machine.feedOverride} %</strong>
      <div class="three">
        <Button size="l" label={t.feedMinus} disabled={machine.feedOverride <= 10} onclick={() => machine.realtime('feedMinus10')}>−10</Button>
        <Button size="l" label={t.feedReset} disabled={machine.feedOverride === 100} onclick={() => machine.realtime('feedReset')}>100 %</Button>
        <Button size="l" label={t.feedPlus} disabled={machine.feedOverride >= 200} onclick={() => machine.realtime('feedPlus10')}>+10</Button>
      </div>
    </div>
  </section>
{/if}

<style>
  .runview {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-4);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
  }
  .stage {
    flex: 1 1 0;
    min-height: 160px;
  }
  .info {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-5);
  }
  .where {
    flex: 1 1 220px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .label,
  .k {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .label {
    display: flex;
    gap: 6px;
    min-width: 0;
    white-space: nowrap;
  }
  .label .sim {
    color: var(--sim);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
  }
  .name::before {
    content: '· ';
  }
  /* The contour and the arc voltage are the two largest values, the time left right below. */
  .contour {
    font-family: var(--font-display);
    font-size: 34px;
    line-height: 1.15;
  }
  .time {
    font-size: 24px;
    color: var(--text-2);
  }
  .bar {
    margin-top: var(--space-2);
    height: 6px;
    border-radius: 3px;
    background: var(--surface-3);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  /* Arc voltage large on the left, set point and correction beside it. The left column has a
     fixed width so that voltage and phase text (they alternate) do not push the right one. */
  .thc {
    flex: 1 1 300px;
    display: grid;
    grid-template-columns: 11rem minmax(0, 1fr);
    align-content: start;
    gap: var(--space-2) var(--space-5);
  }
  .val {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 20px;
    font-weight: 600;
    white-space: nowrap;
  }
  .val.main {
    grid-row: span 2;
    min-width: 0;
    white-space: normal;
  }
  .val.main strong {
    font-size: 34px;
    line-height: 1.1;
  }
  .val.main .phase {
    font-size: 20px;
    line-height: 1.2;
    color: var(--text-2);
  }
  .fault {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 14px;
    color: var(--warn);
  }
  .muted {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-muted);
  }
  .feed {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: baseline;
    gap: var(--space-2) var(--space-3);
  }
  .pct {
    font-size: 22px;
  }
  .pct.changed {
    color: var(--warn);
  }
  /* Glove size: three wide, tall buttons. */
  .three {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-3);
  }
  .three :global(.btn) {
    min-height: 64px;
    min-width: 0;
    font-size: 20px;
  }
  /* Low screens (1280 × 720): the picture gives way first. */
  @media (max-height: 760px) {
    .runview {
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
    }
    .contour {
      font-size: 30px;
    }
    .time {
      font-size: 21px;
    }
    .val.main strong {
      font-size: 30px;
    }
    .three :global(.btn) {
      min-height: var(--touch-l);
    }
  }
</style>
