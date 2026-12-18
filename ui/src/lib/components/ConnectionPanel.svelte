<script lang="ts">
  import Button from './Button.svelte';
  import DisconnectButton from './DisconnectButton.svelte';
  import Icon from './Icon.svelte';
  import { backend } from '../backend';
  import type { Device, Target } from '../backend/types';
  import { connectBlock, DEFAULT_URL, LOSS_NOTE } from '../connection';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';

  /** `start`: the side to show first (the start card asks for an address); else the one that failed or was used last. */
  let { start }: { start?: 'simulator' | 'controller' } = $props();

  // Only the first side comes from `start`; the operator switches after that.
  // svelte-ignore state_referenced_locally
  let mode = $state<'simulator' | 'controller'>(start ?? machine.failure?.target.kind ?? machine.lastTarget?.kind ?? 'controller');
  let url = $state(machine.savedUrl || DEFAULT_URL);
  const connected = $derived(machine.link === 'connected');
  const busy = $derived(machine.link === 'connecting' || machine.reconnect !== null);

  let scanning = $state(false);
  let found = $state<Device[] | null>(null);
  let scanError = $state<string | null>(null);

  const wanted = $derived<Target>(mode === 'simulator' ? { kind: 'simulator' } : { kind: 'controller', url: url.trim() });
  /** Why "Verbinden" is held back (a detached SD job, a connect already running); null when it may. */
  const block = $derived(
    connectBlock(wanted, {
      link: machine.link,
      reconnect: machine.reconnect,
      target: machine.target,
      jobBusy: job.busy,
      detachedOn: job.run === 'detached' ? job.ranOn : null,
      state: machine.status?.state.kind,
    }),
  );

  function connect() {
    void machine.connect(wanted);
  }

  async function scan() {
    scanning = true;
    scanError = null;
    found = null;
    try {
      found = await backend.scan();
    } catch (e) {
      scanError = String(e);
    } finally {
      scanning = false;
    }
  }

  function pick(d: Device) {
    url = d.url;
    found = null;
  }
</script>

<div class="conn">
  <div class="seg" role="radiogroup" aria-label="Ziel">
    <button type="button" role="radio" aria-checked={mode === 'simulator'} class:sel={mode === 'simulator'} disabled={connected || !!machine.reconnect} onclick={() => (mode = 'simulator')}>Simulator</button>
    <button type="button" role="radio" aria-checked={mode === 'controller'} class:sel={mode === 'controller'} disabled={connected || !!machine.reconnect} onclick={() => (mode = 'controller')}>Corgi</button>
  </div>
  {#if mode === 'controller'}
    <label class="field">
      <span>Adresse</span>
      <input class="mono" bind:value={url} disabled={connected || busy} spellcheck="false" autocomplete="off" />
    </label>
    {#if !connected && !busy}
      <div class="row">
        <Button disabled={scanning} onclick={scan}>{scanning ? 'Suche läuft …' : 'Im Netz suchen'}</Button>
        {#if found && !found.length}<span class="hint">Keine Steuerung gefunden.</span>{/if}
      </div>
      {#if found?.length}
        <ul class="found" aria-label="Gefundene Steuerungen">
          {#each found as d (d.url)}
            <li>
              <button type="button" class:sel={d.url === url} onclick={() => pick(d)}>
                <strong>{d.hostName || 'FluidNC'}</strong>
                <span class="mono">{d.url.replace(/^ws:\/\/|\/$/g, '')}</span>
                <span>FluidNC {d.version}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if scanError}<p class="error">{scanError}</p>{/if}
    {/if}
  {/if}
  <div class="row">
    {#if connected}
      <DisconnectButton label="Trennen" />
      <span class="hint mono">{machine.url}</span>
    {:else if machine.reconnect}
      <!-- Shown below the message. -->
    {:else}
      <div class="wide">
        <Button variant="primary" size="l" disabled={block !== null} onclick={connect}>
          <Icon name="link" size={20} />{machine.link === 'connecting' ? 'Verbindung wird aufgebaut …' : 'Verbinden'}
        </Button>
      </div>
      {#if block && machine.link !== 'connecting'}<span class="hint">{block}</span>{/if}
    {/if}
  </div>
  {#if machine.reconnect}
    <div class="retry" role="status">
      <p>
        <strong>Verbindung verloren.</strong>
        {machine.reconnect.inSeconds ? `Neuer Versuch in ${machine.reconnect.inSeconds} s` : 'Verbinde neu …'} (Versuch {machine.reconnect.attempt})
      </p>
      {#if machine.targetKind === 'controller'}<p>{LOSS_NOTE}</p>{/if}
      <div class="row">
        <Button variant="primary" disabled={machine.reconnect.inSeconds === 0} onclick={() => machine.retryNow()}>Jetzt verbinden</Button>
        <DisconnectButton label="Nicht mehr versuchen" />
      </div>
    </div>
  {:else if machine.failure}
    <!-- Not a fault of the machine: amber, with the backend's own words behind "Details". -->
    <p class="failure" role="alert">{machine.failure.text}</p>
    {#if machine.error}
      <details class="hint">
        <summary>Details</summary>
        <span class="mono">{machine.error}</span>
      </details>
    {/if}
  {:else if machine.error}<p class="error" role="alert">{machine.error}</p>{/if}
  <!-- The simulator has no SD card and no WLAN: nothing to say about either. -->
  {#if connected && machine.targetKind === 'controller' && machine.sd !== 'unknown'}
    <p class="hint">
      {machine.sd === 'ready'
        ? 'Jobs laufen von der SD-Karte: ein WLAN-Aussetzer unterbricht den Schnitt nicht.'
        : 'SD-Karte nicht lesbar: Jobs gehen Zeile für Zeile über WLAN. Ein Aussetzer stoppt den Job.'}
    </p>
  {/if}
  {#if mode === 'simulator'}
    <p class="hint">Der Simulator verhält sich wie der Corgi und fährt nichts. Damit lassen sich Jobs gefahrlos ausprobieren.</p>
  {/if}
</div>

<style>
  .conn {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .hint {
    font-size: 13px;
    color: var(--text-muted);
  }
  .seg {
    display: flex;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .seg button {
    flex: 1;
    min-height: var(--touch);
    outline-offset: -2px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font-weight: 600;
    cursor: pointer;
  }
  .seg button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 13px;
    color: var(--text-muted);
  }
  input {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: 10px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    user-select: text;
  }
  .wide {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: wrap;
  }
  .retry {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--warn);
    border-radius: var(--radius-m);
  }
  .retry p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
  }
  .retry strong {
    color: var(--warn);
  }
  .found {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .found button {
    width: 100%;
    min-height: var(--touch);
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    column-gap: var(--space-3);
    padding: 6px var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    background: var(--surface-2);
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .found button.sel {
    border-color: var(--accent);
  }
  .found span {
    font-size: 13px;
    color: var(--text-muted);
  }
  .found span.mono {
    grid-row: 1 / 3;
    grid-column: 2;
    color: var(--text-2);
  }
  .failure {
    margin: 0;
    color: var(--warn);
    font-size: 14px;
    line-height: 1.45;
  }
  details summary {
    padding: var(--space-3) 0; /* a touch target */
    cursor: pointer;
  }
  .error {
    margin: 0;
    color: var(--danger);
    font-size: 13px;
  }
</style>
