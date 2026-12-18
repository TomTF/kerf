<script lang="ts">
  import Button from './Button.svelte';
  import { ADOPTED_TEXT, job } from '../job/job.svelte';
  import { barText, endWord } from '../job/run';
  import { machine } from '../machine.svelte';
  import { nav } from '../nav.svelte';
  import { notice } from '../notice.svelte';
  import { describeState, formatMm } from '../machine-format';
  import { thc } from '../thc.svelte';
  import { formatVolts, thcFaults, thcPhase } from '../thc-format';

  const st = $derived(machine.status);
  const state = $derived(
    machine.reconnect
      ? { label: 'Verbindung verloren', tone: 'warn' as const }
      : machine.link === 'connecting'
      ? { label: 'Verbinde …', tone: 'neutral' as const } // same as the chip, not "Nicht verbunden"
      : machine.stale
      ? { label: 'Keine Daten von der Steuerung', tone: 'danger' as const }
      : machine.link === 'connected' && !st
      ? { label: 'Warte auf Stand …', tone: 'neutral' as const } // connected, first report not in yet
      : st?.state.kind === 'alarm' && !machine.alarm
        ? { label: 'Gesperrt', tone: 'warn' as const } // start lock: normal, not a fault
        : describeState(st?.state),
  );
  const held = $derived(st?.state.kind === 'hold');
  const moving = $derived(st?.state.kind === 'run' || st?.state.kind === 'jog' || st?.state.kind === 'home');
  const connected = $derived(machine.link === 'connected');
  // Red bar only for real faults: an alarm code or lost data. The start lock stays calm.
  const alarmed = $derived(machine.alarm !== null || machine.stale);
  /** Every state reads "Simulator · …" there, so the simulator is never taken for the machine. */
  const simulated = $derived(machine.targetKind === 'simulator');

  /**
   * The job in every view: its progress while it runs, then how it ended until that is tapped.
   * A tap opens Maschine › Job.
   */
  const jobNote = $derived(
    job.progress
      ? { text: barText(job.progress), tone: 'run' }
      : job.adopted && job.busy
        ? { text: ADOPTED_TEXT + (st?.sd ? ` · ${Math.round(st.sd.percent)} %` : ''), tone: 'warn' }
        : job.kind === 'frame' && job.run === 'running'
        ? { text: 'Umriss läuft', tone: 'frame' }
        : job.outcome && !job.endSeen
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
  <span class="state {state.tone}" role="status">
    <span class="dot"></span>{#if simulated}<span class="simtag">Simulator ·</span>{/if}{state.label}
  </span>
  {#if jobNote}
    <button type="button" class="job {jobNote.tone}" onclick={openJob}>
      {#if jobNote.tone === 'run'}<span class="bar" style:--pct="{job.progress?.percent ?? 0}%"></span>{/if}{jobNote.text}
    </button>
  {/if}
  {#if st?.wpos && !machine.stale}
    <span class="mono pos">
      X <span class="num">{formatMm(st.wpos.x)}</span> Y <span class="num">{formatMm(st.wpos.y)}</span> Z <span class="num">{formatMm(st.wpos.z)}</span>
    </span>
  {/if}
  {#if thc.link === 'connected' && thc.status && !thc.stale}
    <span class="thc" class:warn={thcFaults(thc.status).length > 0 || (thc.status.code === 0 && thc.status.enable)}>
      THC {#if thc.status.arcOk}<span class="mono">{formatVolts(thc.status.volts)} V</span>{:else if thc.status.code === 0 && !thc.status.enable}bereit{:else}{thcPhase(thc.status)}{/if}
      <span class="soll">· Soll <span class="mono">{formatVolts(thc.status.target)} V</span></span>
    </span>
  {:else if machine.link === 'connected'}
    <span class="thc lost"><span class="tdot"></span>THC nicht verbunden</span>
  {/if}
  <span class="spacer"></span>
  {#if held}
    <Button variant="ok" size="l" disabled={!connected} onclick={() => machine.realtime('cycleStart')}>Weiter</Button>
  {:else}
    <Button variant="warn" size="l" disabled={!connected || !moving} onclick={() => machine.realtime('feedHold')}>Pause</Button>
  {/if}
  <Button variant="danger" size="l" disabled={!connected} onclick={() => machine.realtime('reset')}>Stopp</Button>
</footer>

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
    min-height: 76px;
    padding: 10px var(--space-6);
    border-top: 1px solid var(--border);
    background: var(--bg-rail);
    display: flex;
    align-items: center;
    gap: var(--space-4);
    flex-wrap: wrap;
  }
  footer.alarmed {
    background: var(--danger-bg);
    border-top: 3px solid var(--danger);
  }
  .thc {
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    font-size: 15px;
    font-weight: 600;
    padding-left: var(--space-4);
    border-left: 1px solid var(--border);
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
    background: var(--warn);
  }
  .thc.warn {
    color: var(--warn);
  }
  .state {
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
  .danger {
    color: var(--danger);
  }
  .neutral {
    color: var(--text-muted);
  }
  /* Narrow screens: the simulator's set point says nothing about a real cut; it gives way to the tag. */
  @media (max-width: 1180px) {
    footer.sim .soll {
      display: none;
    }
  }
  /* The simulator's dot is violet, so "Bereit" there never looks like the real machine's green. */
  footer.sim .state.ok .dot {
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
  footer.alarmed :global(.btn.danger:not(:disabled)) {
    box-shadow: 0 0 0 2px var(--text);
  }
  .spacer {
    flex: 1;
  }
  /* While a job runs, its line matters more than the coordinates; they give way below 1500 px. */
  @media (max-width: 1500px) {
    footer.withjob .pos {
      display: none;
    }
  }
  /* 1024 px: everything in one line, Pause and Stopp included. */
  @media (max-width: 1180px) {
    footer.withjob {
      padding-left: var(--space-4);
      padding-right: var(--space-4);
      gap: var(--space-3);
    }
    footer.withjob .job {
      padding: 0 var(--space-3);
    }
  }
</style>
