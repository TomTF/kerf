<script lang="ts">
  import Button from './Button.svelte';
  import ConnectionMenu from './ConnectionMenu.svelte';
  import NoticeBar from './NoticeBar.svelte';
  import { chipLabel } from '../connection';
  import { job } from '../job/job.svelte';
  import { barShort, barText, endWord } from '../job/run';
  import { machine } from '../machine.svelte';
  import { nav } from '../nav.svelte';
  import { notice } from '../notice.svelte';
  import { phase } from '../phase-state.svelte';
  import { barAlarmed, barState, formatMm, stopLook, type BarFacts } from '../machine-format';
  import { hasThc } from '../machine-limits';
  import { thc } from '../thc.svelte';
  import { formatVolts, thcFaults, thcPhase } from '../thc-format';
  import { m } from '../i18n/i18n.svelte';
  import { num } from '../i18n/format';
  import { setup } from '../setup-state.svelte';

  /**
   * `inMachine`: Maschine is open. It shows the position large beside the jog pad, and while a job
   * runs the progress and the arc voltage large: the bar leaves them out ("each value once", D1).
   * `onaddress`: the connection menu's "Adresse ändern".
   */
  let { inMachine = false, onaddress = () => {} }: { inMachine?: boolean; onaddress?: () => void } = $props();
  const runShown = $derived(inMachine && job.runDisplay);
  /* Maschine shows the run, and how the job ended, in its own left column. */
  const noteShown = $derived(!inMachine || (!job.runDisplay && !(job.outcome && !job.progress)));
  /** The state opens the connection menu (there is no head line with a chip any more, D1). */
  let menuOpen = $state(false);
  /** Who is connected, for the state's name: the machine's name or "Simulator". */
  const chip = $derived(chipLabel(machine));
  const st = $derived(machine.status);
  /** No X/Y zero yet (setup.noXY): X and Y read "–,––". */
  const noXY = $derived(setup.noXY);
  /** A job interrupted: "Unterbrochen" (amber), or "Alarm" (red) while the controller is in alarm; never "Bereit". */
  const interrupted = $derived(phase.interruption !== null);
  const bar = $derived<BarFacts>({
    link: machine.link,
    reconnecting: machine.reconnect !== null,
    state: st?.state ?? null,
    silentMs: machine.silentMs,
    alarm: machine.alarm,
    interrupted,
  });
  const shown = $derived(barState(bar));
  /**
   * Green "Bereit" only once Start can go (Review-D1 15): while steps of the setup are open the
   * machine is at rest, said in the text colour, so green never reads as "ready to cut".
   */
  const tone = $derived(shown.tone === 'ok' && setup.current.steps.some((s) => !s.done) ? 'text' : shown.tone);
  const held = $derived(st?.state.kind === 'hold');
  const moving = $derived(st?.state.kind === 'run' || st?.state.kind === 'jog' || st?.state.kind === 'home');
  const connected = $derived(machine.link === 'connected');
  /** Stopp is filled only while something moves (11.1); at rest it keeps a red rim and stays tappable. */
  const stop = $derived(stopLook(connected, st?.state, job.busy));
  // Red bar only for real faults: an alarm code or reports lost. The start lock stays calm.
  const alarmed = $derived(barAlarmed(bar));
  /** Every state reads "Simulator · …" there, so the simulator is never taken for the machine. */
  const simulated = $derived(machine.targetKind === 'simulator');

  /**
   * The job in every view: its progress while it runs, then how it ended until that is tapped.
   * A tap opens Maschine › Job. While a job is interrupted the state ("Unterbrochen", "Alarm")
   * says it already: no second word for its end.
   */
  const jobNote = $derived(
    job.progress
      ? {
          text: barText(job.progress),
          short: barShort(job.progress),
          tiny: job.progress.total ? `${job.progress.contour}/${job.progress.total}` : `${job.progress.percent} %`,
          tone: 'run',
        }
      : job.adopted && job.busy
        ? { text: m().run.adopted + (st?.sd ? ` · ${Math.round(st.sd.percent)} %` : ''), tone: 'warn' }
        : job.task && job.run === 'running'
        ? { text: job.task, tone: 'frame' }
        : job.outcome && !job.endSeen && !phase.interruption
          ? { text: endWord(job.outcome.kind), tone: job.outcome.kind === 'done' ? 'ok' : 'warn' }
          : null,
  );
  function openJob() {
    if (!job.busy) job.markEndSeen();
    // Like a tap on the rail: a notice belongs to the view it came from.
    notice.dismiss();
    nav.jobTab = true;
  }
</script>

<footer class:alarmed class:sim={simulated} class:withjob={!!jobNote}>
  <!-- One row: what does not fit is left out (see .info), so Pause and Stopp never wrap. -->
  <div class="info" class:noticed={!!notice.current}>
    <button
      type="button"
      class="state {tone}"
      aria-live="polite"
      aria-haspopup="dialog"
      aria-expanded={menuOpen}
      aria-label="{chip.text} · {shown.label}"
      onclick={() => (menuOpen = !menuOpen)}
    >
      <span class="dot"></span>{#if simulated}<span class="simtag">{m().status.simTag}</span>{/if}{shown.label}
    </button>
    {#if jobNote && noteShown}
      <button type="button" class="job {jobNote.tone}" onclick={openJob}>
        {#if jobNote.tone === 'run'}<span class="bar" style:--pct="{job.progress?.percent ?? 0}%"></span>{/if}
        {#if 'short' in jobNote}<span class="long">{jobNote.text}</span><span class="short">{jobNote.short}</span><span class="tiny">{jobNote.tiny}</span>{:else}{jobNote.text}{/if}
      </button>
    {/if}
    {#if runShown}
      <!-- The run display shows the arc voltage large. -->
    {:else if inMachine && thc.status && !thc.stale && !thc.status.arcOk && thc.status.code === 0 && !thc.status.enable && thcFaults(thc.status).length === 0}
      <!-- At rest in Maschine the step "Schneidspannung" says the set point: not twice. -->
    {:else if thc.link === 'connected' && thc.status && !thc.stale}
      <span class="thc" class:warn={thcFaults(thc.status).length > 0 || (thc.status.code === 0 && thc.status.enable)}>
        {#if thc.status.arcOk}
          <!-- Cutting: what the THC measures, then its set point: `Schneidspannung 127,4 V · soll 127 V`. -->
          {m().status.cutVoltage} <span class="mono">{formatVolts(thc.status.volts)} V</span>
          <span class="soll">· {m().status.setPoint} {num(thc.status.target, 1)} V</span>
        {:else}
          <!-- At rest only the set point, in plain words (rule 4): `Schneidspannung soll 127 V`. -->
          {#if thc.status.code !== 0 || thc.status.enable}THC {thcPhase(thc.status)} ·{/if}
          <span class="soll">{m().status.cutVoltage} {m().status.setPoint} {num(thc.status.target, 1)} V</span>
        {/if}
      </span>
    {:else if machine.link === 'connected' && hasThc()}
      <span class="thc lost"><span class="tdot"></span>{m().status.thcOff}</span>
    {/if}
    {#if !inMachine && st?.wpos && !machine.stale}
      <span class="mono pos">
        X <span class="num">{formatMm(noXY ? undefined : st.wpos.x)}</span> Y <span class="num">{formatMm(noXY ? undefined : st.wpos.y)}</span> Z <span class="num">{formatMm(st.wpos.z)}</span>
      </span>
    {/if}
    <NoticeBar />
  </div>
  <div class="actions">
    {#if held}
      <Button variant="ok" size="l" disabled={!connected} onclick={() => machine.realtime('cycleStart')}>{m().status.resume}</Button>
    {:else}
      <Button variant="secondary" size="l" disabled={!connected || !moving} onclick={() => machine.realtime('feedHold')}>{m().status.pause}</Button>
    {/if}
    <Button variant={stop === 'full' ? 'danger' : 'danger-rim'} size="l" disabled={stop === 'off'} onclick={() => machine.realtime('reset')}>{m().status.stop}</Button>
  </div>
</footer>
{#if menuOpen}<ConnectionMenu onclose={() => (menuOpen = false)} {onaddress} />{/if}

<style>
  /* Tappable, so it needs the full touch height; the line under it fills with the progress. */
  .job {
    position: relative;
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--text);
    font-size: 15px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    cursor: pointer;
  }
  .job .bar {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 3px;
    width: var(--pct);
    background: var(--accent);
  }
  .job.ok {
    color: var(--ok);
  }
  .job.warn {
    color: var(--warn);
    border-color: color-mix(in srgb, var(--warn) 55%, transparent);
  }
  footer {
    box-sizing: border-box;
    height: var(--statusbar-h);
    padding: 10px var(--space-6);
    border-top: 1px solid var(--border);
    background: var(--bg-rail);
    display: flex;
    align-items: center;
    gap: var(--space-4);
  }
  /*
   * State, job, THC and position in one row of fixed height. An item that does not fit wraps into
   * a second row, which is cut off: the position goes first, then THC, never Stopp. The padding
   * keeps a focus ring inside the clip.
   */
  .info {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    height: calc(var(--touch) + 2 * var(--space-1));
    margin: calc(-1 * var(--space-1));
    padding: var(--space-1);
    overflow: hidden;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: flex-start;
    gap: var(--touch) var(--space-4);
  }
  /* A notice takes the room between the state and Pause/Stopp: job, THC and position give way
     (the bar keeps its size). The state and the buttons stay. */
  .info.noticed > :global(:not(.state, .slot)) {
    display: none;
  }
  .actions {
    flex: none;
    display: flex;
    gap: var(--space-4);
  }
  footer.alarmed {
    background: var(--danger-bg);
    border-top: 3px solid var(--danger);
  }
  .thc,
  .pos {
    white-space: nowrap;
    padding-left: var(--space-4);
    border-left: 1px solid var(--border);
  }
  .thc {
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    font-size: 15px;
    font-weight: 600;
  }
  .thc .mono {
    display: inline-block;
    min-width: 5ch;
    text-align: right;
    font-size: 16px;
    font-variant-numeric: tabular-nums;
  }
  .soll {
    font-weight: 400;
    color: var(--text-2);
  }
  .thc.lost {
    align-items: center;
    font-weight: 400;
    color: var(--warn);
  }
  .tdot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--warn-fill);
    box-shadow: inset 0 0 0 1px var(--warn);
  }
  .thc.warn {
    color: var(--warn);
  }
  /* Always there and a touch high: the row's height, so the others centre on it. A tap opens the
     connection menu above it. */
  .state[aria-expanded='true'] {
    background: var(--button-quiet);
  }
  .state {
    min-height: var(--touch);
    margin-left: calc(-1 * var(--space-2));
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    cursor: pointer;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-weight: 700;
    font-size: 18px;
  }
  .dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: currentColor;
  }
  .ok {
    color: var(--ok);
  }
  .warn {
    color: var(--warn);
  }
  .warn .dot {
    background: var(--warn-fill);
    box-shadow: inset 0 0 0 1px var(--warn);
  }
  .danger {
    color: var(--danger);
  }
  .text {
    color: var(--text);
  }
  .neutral {
    color: var(--text-muted);
  }
  /* Narrow screens: the coordinates a little closer, so all fits one row. */
  @media (max-width: 1180px) {
    footer {
      padding-left: var(--space-4);
      padding-right: var(--space-4);
    }
    .info {
      column-gap: var(--space-3);
    }
    .thc,
    .pos {
      padding-left: var(--space-3);
    }
    .pos .num {
      min-width: 0;
    }
    .state {
      font-size: 16px;
    }
    .actions :global(.btn.l) {
      min-width: 104px;
    }
  }
  /* The simulator's dot is violet, so "Bereit" there never looks like the real machine's green. */
  footer.sim .state.ok .dot,
  footer.sim .state.text .dot {
    background: var(--sim);
  }
  .simtag {
    color: var(--sim);
  }
  .pos {
    color: var(--text-2);
    font-size: 15px;
    font-variant-numeric: tabular-nums;
  }
  /* Fixed width: "0,00" after "446,15" does not pull the rest of the bar left. */
  .pos .num {
    display: inline-block;
    min-width: 7ch;
    margin-right: 1ch;
  }
  .pos .num:last-child {
    margin-right: 0;
  }
  /* Keep Stopp distinct from the red alarm background. */
  footer.alarmed :global(.btn.danger:not(:disabled)),
  footer.alarmed :global(.btn.danger-rim:not(:disabled)) {
    box-shadow: 0 0 0 2px var(--text);
  }
  /*
   * While a job runs the position stays in its place (rule 7), right after the state: below
   * 1500 px the job's line drops the time left, below 1180 px it is only `7/27` (the run display
   * shows the rest), and the job line and the THC give way before the position.
   */
  .job .short,
  .job .tiny {
    display: none;
  }
  footer.withjob .pos {
    order: 1;
  }
  footer.withjob .job {
    order: 2;
  }
  footer.withjob .thc {
    order: 3;
  }
  @media (max-width: 1500px) {
    .job .long {
      display: none;
    }
    .job .short {
      display: inline;
    }
  }
  @media (max-width: 1180px) {
    .job .short {
      display: none;
    }
    .job .tiny {
      display: inline;
    }
  }
  /* 1024 px: everything in one line, Pause and Stopp included. */
  @media (max-width: 1180px) {
    footer.withjob,
    footer.withjob .info,
    footer.withjob .actions {
      column-gap: var(--space-3);
    }
    footer.withjob {
      padding-left: var(--space-4);
      padding-right: var(--space-4);
    }
    footer.withjob .job {
      padding: 0 var(--space-3);
    }
  }
</style>
