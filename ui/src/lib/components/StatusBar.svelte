<script lang="ts">
  import Button from './Button.svelte';
  import { machine } from '../machine.svelte';
  import { describeState, formatMm } from '../machine-format';

  const st = $derived(machine.status);
  const state = $derived(
    machine.reconnect
      ? { label: 'Verbindung verloren', tone: 'warn' as const }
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
</script>

<footer class:alarmed>
  <span class="state {state.tone}" role="status">
    <span class="dot"></span>{state.label}
  </span>
  {#if st?.wpos && !machine.stale}
    <span class="mono pos">
      X {formatMm(st.wpos.x)} &nbsp; Y {formatMm(st.wpos.y)} &nbsp; Z {formatMm(st.wpos.z)}
    </span>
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
