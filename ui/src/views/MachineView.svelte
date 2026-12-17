<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import Icon from '../lib/components/Icon.svelte';
  import { machine } from '../lib/machine.svelte';
  import { formatMm } from '../lib/machine-format';

  const DEFAULT_URL = 'ws://192.168.0.190/';

  let mode = $state<'simulator' | 'controller'>('simulator');
  let url = $state(DEFAULT_URL);
  let command = $state('');
  let logEl: HTMLElement | undefined = $state();

  const st = $derived(machine.status);
  const connected = $derived(machine.link === 'connected');
  const locked = $derived(st?.state.kind === 'alarm');
  const axes = $derived(
    (['x', 'y', 'z'] as const).map((a) => ({ name: a.toUpperCase(), work: st?.wpos?.[a], mach: st?.mpos?.[a] })),
  );
  const inputs = $derived([
    { label: 'Endschalter X', on: st?.pins.limitX },
    { label: 'Endschalter Y', on: st?.pins.limitY },
    { label: 'Endschalter Z', on: st?.pins.limitZ },
    { label: 'Schwimmer (Probe)', on: st?.pins.probe },
  ]);

  function connect() {
    machine.connect(mode === 'simulator' ? { kind: 'simulator' } : { kind: 'controller', url: url.trim() });
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    machine.send(command);
    command = '';
  }

  $effect(() => {
    // Keep the newest console line in view.
    void machine.log.length;
    logEl?.scrollTo({ top: logEl.scrollHeight });
  });
</script>

{#if machine.alarm || locked}
  <div class="banner" role="alert">
    <strong>{machine.alarm ?? 'Steuerung gesperrt'}</strong>
    <span>Erst Referenzfahrt oder entsperren, dann weiterarbeiten.</span>
  </div>
{/if}
<div class="grid">
  <div class="col">
    <Card title="Werkstück (G54)">
      {#snippet aside()}<span class="hint">Maschine</span>{/snippet}
      {#each axes as ax (ax.name)}
        <div class="axis">
          <span class="name">{ax.name}</span>
          <span class="mono work" class:none={ax.work === undefined || machine.stale}>{formatMm(ax.work)}</span>
          <span class="mono mach" class:none={ax.mach === undefined || machine.stale}>{formatMm(ax.mach)}</span>
        </div>
      {/each}
    </Card>
    <Card title="Eingänge">
      <ul class="inputs">
        {#each inputs as i (i.label)}
          <li class:on={i.on}><span class="led"></span>{i.label}<span class="val">{i.on ? 'aktiv' : '–'}</span></li>
        {/each}
      </ul>
    </Card>
  </div>

  <div class="col">
    <Card title="Verbindung">
      <div class="seg" role="radiogroup" aria-label="Ziel">
        <button type="button" role="radio" aria-checked={mode === 'simulator'} class:sel={mode === 'simulator'} onclick={() => (mode = 'simulator')}>Simulator</button>
        <button type="button" role="radio" aria-checked={mode === 'controller'} class:sel={mode === 'controller'} onclick={() => (mode = 'controller')}>Corgi</button>
      </div>
      {#if mode === 'controller'}
        <label class="field">
          <span>Adresse</span>
          <input class="mono" bind:value={url} spellcheck="false" autocomplete="off" />
        </label>
      {/if}
      <div class="row">
        {#if connected}
          <Button onclick={() => machine.disconnect()}>Trennen</Button>
          <span class="hint mono">{machine.url}</span>
        {:else}
          <Button variant="primary" disabled={machine.link === 'connecting'} onclick={connect}>
            <Icon name="link" size={18} />{machine.link === 'connecting' ? 'Verbindung wird aufgebaut …' : 'Verbinden'}
          </Button>
        {/if}
      </div>
      {#if machine.error}<p class="error" role="alert">{machine.error}</p>{/if}
    </Card>
    <Card title="Maschine">
      <div class="row">
        <Button disabled={!connected} onclick={() => machine.send('$H')}>Referenzfahrt</Button>
        <Button variant={locked ? 'primary' : 'secondary'} disabled={!connected || !locked} onclick={() => machine.send('$X')}>Entsperren</Button>
      </div>
    </Card>
  </div>

  <div class="console"><Card title="Konsole">
    <ol class="log mono" bind:this={logEl} aria-live="polite">
      {#each machine.log as line, i (i)}
        <li class={line.dir}>{line.dir === 'out' ? '› ' : ''}{line.text}</li>
      {:else}
        <li class="empty">Noch keine Meldungen</li>
      {/each}
    </ol>
    <form class="cmd" onsubmit={submit}>
      <label class="sr" for="cmd">Befehl</label>
      <input id="cmd" class="mono" bind:value={command} placeholder="G-Code oder $-Befehl" disabled={!connected} spellcheck="false" autocomplete="off" />
      <Button variant="primary" label="Senden" disabled={!connected || !command.trim()}><Icon name="send" size={18} /></Button>
    </form>
  </Card></div>
</div>

<style>
  .banner {
    margin: var(--space-4) var(--space-6) 0;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-m);
    background: var(--danger-bg);
    border: 1px solid var(--danger);
    display: flex;
    gap: var(--space-3);
    align-items: baseline;
    flex-wrap: wrap;
    font-size: 15px;
  }
  .banner strong {
    color: var(--danger);
    font-size: 17px;
  }
  .grid {
    flex: 1;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(300px, 1fr) minmax(280px, 1fr) minmax(320px, 1.3fr);
    grid-template-rows: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-5);
    min-height: 0;
  }
  .console {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .console > :global(.card) {
    flex: 1;
    min-height: 0;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }
  .hint {
    font-size: 13px;
    color: var(--text-muted);
  }
  .axis {
    display: grid;
    grid-template-columns: 28px 1fr auto;
    align-items: baseline;
    gap: var(--space-3);
  }
  .name {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    color: var(--accent);
  }
  .work {
    font-size: 34px;
    font-weight: 700;
    text-align: right;
  }
  .none {
    color: var(--text-muted);
  }
  .mach {
    font-size: 16px;
    color: var(--text-2);
    min-width: 84px;
    text-align: right;
  }
  .inputs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: 15px;
  }
  .inputs li.on {
    color: var(--warn);
    font-weight: 700;
  }
  .inputs li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .led {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--border-strong);
  }
  .on .led {
    background: var(--warn);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--warn) 35%, transparent);
  }
  .val {
    margin-left: auto;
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
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: wrap;
  }
  .error {
    margin: 0;
    color: var(--danger);
    font-size: 13px;
  }
  .log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    margin: 0;
    padding: var(--space-3);
    list-style: none;
    background: var(--canvas);
    border-radius: var(--radius-m);
    font-size: 13px;
    line-height: 1.6;
    user-select: text;
  }
  .log .out {
    color: var(--accent-strong);
  }
  .log .in {
    color: var(--text-2);
  }
  .log .empty {
    color: var(--text-muted);
  }
  .cmd {
    display: flex;
    gap: var(--space-2);
  }
  .cmd input {
    flex: 1;
    min-width: 0;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
</style>
