<script lang="ts">
  import Button from './Button.svelte';
  import { machine } from '../machine.svelte';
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
</script>

<footer class:alarmed class:sim={simulated}>
  <span class="state {state.tone}" role="status">
    <span class="dot"></span>{#if simulated}<span class="simtag">Simulator ·</span>{/if}{state.label}
  </span>
  {#if st?.wpos && !machine.stale}
    <span class="mono pos">
      X {formatMm(st.wpos.x)} &nbsp; Y {formatMm(st.wpos.y)} &nbsp; Z {formatMm(st.wpos.z)}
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
    font-size: 16px;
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
  }
  /* Keep Stopp distinct from the red alarm background. */
  footer.alarmed :global(.btn.danger:not(:disabled)) {
    box-shadow: 0 0 0 2px var(--text);
  }
  .spacer {
    flex: 1;
  }
</style>
