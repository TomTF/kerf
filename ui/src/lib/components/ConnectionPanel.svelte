<script lang="ts">
  import Button from './Button.svelte';
  import DisconnectButton from './DisconnectButton.svelte';
  import Icon from './Icon.svelte';
  import LanguageSwitch from './LanguageSwitch.svelte';
  import NumberField from './NumberField.svelte';
  import { backend } from '../backend';
  import type { Device, Target } from '../backend/types';
  import { connectBlock, DEFAULT_URL, lossNote } from '../connection';
  import { plate } from '../cam/plate.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { nav } from '../nav.svelte';
  import { thicknessDiffers } from '../probe-hole';
  import { dayText, probeHole } from '../probe-hole.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /** `start`: the side to show first (the start card asks for an address); else the one that failed or was used last. */
  let { start }: { start?: 'simulator' | 'controller' } = $props();

  /** "Versatz prüfen": the flow is in the left column, its picture in the job tab. */
  function openProbe() {
    probeHole.open();
    if (probeHole.flow) nav.jobTab = true;
  }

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
  <div class="seg" role="radiogroup" aria-label={m().connection.panel.target}>
    <button type="button" role="radio" aria-checked={mode === 'simulator'} class:sel={mode === 'simulator'} disabled={connected || !!machine.reconnect} onclick={() => (mode = 'simulator')}>Simulator</button>
    <button type="button" role="radio" aria-checked={mode === 'controller'} class:sel={mode === 'controller'} disabled={connected || !!machine.reconnect} onclick={() => (mode = 'controller')}>Corgi</button>
  </div>
  {#if mode === 'controller'}
    <label class="field">
      <span>{m().connection.panel.address}</span>
      <input class="mono" bind:value={url} disabled={connected || busy} spellcheck="false" autocomplete="off" />
    </label>
    {#if !connected && !busy}
      <div class="row">
        <Button disabled={scanning} onclick={scan}>{scanning ? m().common.searching : m().common.searchNetwork}</Button>
        {#if found && !found.length}<span class="hint">{m().connection.panel.noneFound}</span>{/if}
      </div>
      {#if found?.length}
        <ul class="found" aria-label={m().connection.panel.found}>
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
      <DisconnectButton label={m().connection.action.disconnect} />
      <span class="hint mono">{machine.url}</span>
    {:else if machine.reconnect}
      <!-- Shown below the message. -->
    {:else}
      <div class="wide">
        <Button variant="primary" size="l" disabled={block !== null} onclick={connect}>
          <Icon name="link" size={20} />{machine.link === 'connecting' ? m().connection.panel.connecting : m().common.connect}
        </Button>
      </div>
      {#if block && machine.link !== 'connecting'}<span class="hint">{block}</span>{/if}
    {/if}
  </div>
  {#if machine.reconnect}
    <div class="retry" role="status">
      <p>
        <strong>{m().connection.panel.lost}</strong>
        {machine.reconnect.inSeconds ? m().connection.panel.retryIn(machine.reconnect.inSeconds) : m().connection.panel.reconnecting}
        {m().connection.panel.attempt(machine.reconnect.attempt)}
      </p>
      {#if machine.targetKind === 'controller'}<p>{lossNote()}</p>{/if}
      <div class="row">
        <Button variant="primary" disabled={machine.reconnect.inSeconds === 0} onclick={() => machine.retryNow()}>{m().connection.panel.connectNow}</Button>
        <DisconnectButton label={m().connection.action.giveUp} />
      </div>
    </div>
  {:else if machine.failure}
    <!-- Not a fault of the machine: amber, with the backend's own words behind "Details". -->
    <p class="failure" role="alert">{machine.failure.text}</p>
    {#if machine.error}
      <details class="hint">
        <summary>{m().common.details}</summary>
        <span class="mono">{machine.error}</span>
      </details>
    {/if}
  {:else if machine.error}<p class="error" role="alert">{machine.error}</p>{/if}
  <!-- The simulator has no SD card and no WLAN: nothing to say about either. -->
  {#if connected && machine.targetKind === 'controller' && machine.sd !== 'unknown'}
    <p class="hint">
      {machine.sd === 'ready' ? m().connection.panel.sdReady : m().connection.panel.sdNone}
    </p>
  {/if}
  {#if mode === 'simulator'}
    <p class="hint">{m().connection.panel.simHint}</p>
  {/if}
  <!-- Settings-like: the language sits with the connection, the one place Maschine has for such choices. -->
  <div class="setting">
    <span class="hint">{m().lang.label}</span>
    <LanguageSwitch />
  </div>
  <!-- The laser crosshair for tracing a free sheet shape: a point is the torch position plus this offset. -->
  <div class="setting">
    <span class="hint">{m().machine.form.laserSetting}</span>
    <div class="two">
      <NumberField label={m().machine.form.laserX} value={sheetForm.laser.x} min={-300} max={300} onchange={(v) => sheetForm.setLaser(v, sheetForm.laser.y)} />
      <NumberField label={m().machine.form.laserY} value={sheetForm.laser.y} min={-300} max={300} onchange={(v) => sheetForm.setLaser(sheetForm.laser.x, v)} />
    </div>
    <span class="hint">{m().machine.form.laserHow}</span>
    <span class="hint">
      {#if sheetForm.laserMeta.checkedAt !== null}
        {m().machine.probeHole.row.checked(dayText(sheetForm.laserMeta.checkedAt), num(sheetForm.laserMeta.thickness ?? 0))}
        {#if thicknessDiffers(sheetForm.laserMeta.thickness, plate.thickness)}<br /><span class="warn">{m().machine.probeHole.row.thickness(num(plate.thickness))}</span>{/if}
      {:else}
        {m().machine.probeHole.row.entered(sheetForm.laserMeta.at !== null ? dayText(sheetForm.laserMeta.at) : null)}{m().machine.probeHole.row.never}
      {/if}
    </span>
    <Button disabled={!!probeHole.block} onclick={openProbe}>{m().machine.probeHole.row.check}</Button>
    {#if probeHole.block}<span class="hint">{probeHole.block}</span>{/if}
  </div>
</div>

<style>
  .warn {
    color: var(--warn);
  }
  .conn {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .hint {
    font-size: 13px;
    color: var(--text-muted);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .setting {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin-top: var(--space-3);
    padding-top: var(--space-4);
    border-top: 1px solid var(--border);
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
