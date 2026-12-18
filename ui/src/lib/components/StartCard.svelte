<script lang="ts">
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import LanguageSwitch from './LanguageSwitch.svelte';
  import { backend } from '../backend';
  import type { Device, Target } from '../backend/types';
  import { connectBlock, connectingText, hostOf, scanOffer, scanQuestion, type ScanOffer } from '../connection';
  import { m } from '../i18n/i18n.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';

  /** `onaddress`: show the connection tab to type an address. */
  let { ondraw, onaddress }: { ondraw: () => void; onaddress: () => void } = $props();

  const SIM: Target = { kind: 'simulator' };
  const connecting = $derived(machine.link === 'connecting');
  const failure = $derived(connecting ? null : machine.failure);
  const saved = $derived<Target | null>(machine.savedUrl ? { kind: 'controller', url: machine.savedUrl } : null);
  /** The address a search result is compared with: the one that just failed, else the last used. */
  const known = $derived(failure?.target.kind === 'controller' ? failure.target.url : machine.savedUrl);
  /** An SD job went on without Kerf after "Nicht mehr versuchen": only its own controller may be connected. */
  const detachedOn = $derived(job.run === 'detached' ? job.ranOn : null);
  /** Why connecting to `to` is held back now (null: it may). */
  const blockFor = (to: Target) =>
    connectBlock(to, {
      link: machine.link,
      reconnect: machine.reconnect,
      target: machine.target,
      jobBusy: job.busy,
      detachedOn,
      state: machine.status?.state.kind,
    });
  const simBlock = $derived(blockFor(SIM));

  let scanning = $state(false);
  let offer = $state<ScanOffer | null>(null);
  let scanError = $state<string | null>(null);

  async function scan() {
    scanning = true;
    offer = null;
    scanError = null;
    try {
      const was = known;
      offer = scanOffer(await backend.scan(), was);
    } catch (e) {
      scanError = String(e);
    } finally {
      scanning = false;
    }
  }

  function connect(target: Target) {
    offer = null;
    void machine.connect(target);
  }

  /** A found controller is connected only on this tap, never on its own. */
  function connectFound(d: Device) {
    connect({ kind: 'controller', url: d.url });
  }

  function connectMachine() {
    if (saved) connect(saved);
    else void scan();
  }
</script>

<div class="start">
  <section class="card" aria-labelledby="start-title">
    <!-- The language first thing on the first screen: whoever cannot read this one finds theirs. -->
    <div class="head">
      <h2 id="start-title">{m().start.title}</h2>
      <LanguageSwitch />
    </div>

    {#if detachedOn && !connecting}
      {@const back = detachedOn}
      <div class="fail" role="status">
        <strong>{m().start.detachedTitle}</strong>
        <p class="muted">{m().start.detachedText}</p>
        <div class="row">
          <Button variant="primary" onclick={() => connect(back)}>{m().connection.action.reconnect}</Button>
        </div>
      </div>
    {/if}

    {#if connecting}
      <div class="busy" role="status">
        <span class="pulse"></span>
        <div>
          <strong>{connectingText(machine.pending)}</strong>
          <p>{m().start.readOnly}</p>
        </div>
        <!-- Cancelling a connect never stops a file job there (see machine.disconnect). -->
        <Button onclick={() => machine.disconnect(false)}>{m().common.cancel}</Button>
      </div>
    {:else if failure}
      <div class="fail" role="alert">
        <strong>{failure.text}</strong>
        <div class="row">
          <Button variant={offer?.kind === 'one' ? 'secondary' : 'primary'} disabled={blockFor(failure.target) !== null} onclick={() => connect(failure.target)}>{m().connection.action.retry}</Button>
          {#if failure.target.kind === 'controller'}
            <Button disabled={scanning} onclick={scan}>{scanning ? m().common.searching : m().common.searchNetwork}</Button>
            <Button variant="sim" disabled={simBlock !== null} onclick={() => connect(SIM)}>{m().connection.action.sim}</Button>
          {:else if saved}
            <Button onclick={() => connect(saved)}>{m().connection.action.machine}</Button>
          {/if}
        </div>
        {#if failure.target.kind === 'controller'}
          <button type="button" class="link" onclick={onaddress}>{m().start.changeAddress}</button>
        {/if}
      </div>
    {:else}
      <div class="choices">
        <div class="choice">
          <button type="button" class="tile machine" disabled={scanning} onclick={connectMachine}>
            <span class="title"><Icon name="link" size={22} />{m().connection.action.machine}</span>
            <span class="sub">{saved ? m().start.lastUsed(hostOf(machine.savedUrl)) : scanning ? m().common.searching : m().start.noAddress}</span>
          </button>
          <div class="row">
            <!-- Without an address the tile itself searches; a second search button would repeat it. -->
            {#if saved}<Button disabled={scanning} onclick={scan}>{scanning ? m().common.searching : m().common.searchNetwork}</Button>{/if}
            <Button onclick={onaddress}>{m().start.enterAddress}</Button>
          </div>
        </div>
        <div class="choice">
          <button type="button" class="tile sim" disabled={simBlock !== null} onclick={() => connect(SIM)}>
            <span class="title">{m().connection.action.sim}</span>
            <span class="sub">{simBlock ?? m().start.simSub}</span>
          </button>
        </div>
      </div>
    {/if}

    {#if offer && !connecting}
      <div class="found" role="status">
        {#if offer.kind === 'none'}
          <p>{m().start.noneFound}</p>
        {:else if offer.kind === 'one'}
          {@const d = offer.device}
          <p>
            <strong>{scanQuestion(d)}</strong>
            {#if offer.moved}<span class="muted">{m().start.before(hostOf(known))}</span>{/if}
          </p>
          <Button variant="primary" disabled={blockFor({ kind: 'controller', url: d.url }) !== null} onclick={() => connectFound(d)}>{m().common.connect}</Button>
        {:else}
          <p><strong>{m().start.several}</strong></p>
          <ul>
            {#each offer.devices as d (d.url)}
              <li>
                <span><strong>{d.hostName || 'FluidNC'}</strong> <span class="mono muted">{hostOf(d.url)}</span></span>
                <Button disabled={blockFor({ kind: 'controller', url: d.url }) !== null} onclick={() => connectFound(d)}>{m().common.connect}</Button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
    {#if scanError}<p class="error">{scanError}</p>{/if}

    <button type="button" class="link draw" onclick={ondraw}>{m().start.drawFirst}</button>
  </section>
</div>

<style>
  .start {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: grid;
    /* Top-anchored, not centred: a line that appears (a found controller, an error) grows the
       card downwards instead of moving its buttons up under the finger. */
    justify-items: center;
    align-items: start;
    padding: max(var(--space-6), 12vh) var(--space-6) var(--space-6);
  }
  .card {
    width: min(820px, 100%);
    padding: var(--space-6);
    border-radius: var(--radius-l);
    border: 1px solid var(--border);
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
  }
  p {
    margin: 0;
    line-height: 1.45;
  }
  .choices {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: var(--space-4);
  }
  .choice {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .tile {
    min-height: 132px;
    padding: var(--space-5);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text);
    text-align: left;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: var(--space-2);
    cursor: pointer;
  }
  .tile:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .tile:active:not(:disabled) {
    filter: brightness(1.15);
  }
  .tile.machine {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .tile.sim {
    border-color: color-mix(in srgb, var(--sim) 55%, transparent);
    background: var(--sim-bg);
  }
  .title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 20px;
    font-weight: 700;
  }
  .tile.machine .title {
    color: var(--accent-strong);
  }
  .tile.sim .title {
    color: var(--sim);
  }
  .sub {
    font-size: 15px;
    color: var(--text-2);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .row > :global(.btn) {
    flex: 1 1 auto;
    white-space: nowrap;
  }
  .busy {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-4);
    border-radius: var(--radius-m);
    background: var(--surface-2);
  }
  .busy div {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .busy strong {
    font-size: 18px;
  }
  .busy p {
    font-size: 14px;
    color: var(--text-muted);
  }
  .pulse {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--accent);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      opacity: 0.25;
    }
  }
  .fail {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-m);
    border: 1px solid var(--border-strong);
    border-left: 4px solid var(--warn);
    background: var(--surface-2);
  }
  .fail strong {
    font-size: 17px;
    line-height: 1.4;
  }
  .found {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--space-3);
    padding: var(--space-4);
    border-radius: var(--radius-m);
    border: 1px solid var(--border-strong);
  }
  .found p {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .found ul {
    flex-basis: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .found li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .muted {
    font-size: 14px;
    color: var(--text-muted);
  }
  .link {
    align-self: flex-start;
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: none;
    background: none;
    color: var(--accent);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .link.draw {
    align-self: center;
    font-size: 16px;
  }
  .error {
    color: var(--danger);
    font-size: 14px;
  }
  /* Wide screens: the choices grow with the room. */
  @media (min-width: 1600px) {
    .card {
      width: min(960px, 100%);
    }
    .tile {
      min-height: 160px;
    }
  }
</style>
