<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import CommandPicker from '../lib/components/CommandPicker.svelte';
  import Icon from '../lib/components/Icon.svelte';
  import RiskTag from '../lib/components/RiskTag.svelte';
  import { isTauri } from '../lib/backend';
  import { explain, suggest, type Command } from '../lib/gcode-help';
  import { machine } from '../lib/machine.svelte';
  import { formatMm } from '../lib/machine-format';

  const DEFAULT_URL = 'ws://192.168.0.190/';

  let mode = $state<'simulator' | 'controller'>('simulator');
  let url = $state(DEFAULT_URL);
  // Browser preview only: `?commands` opens the picker, `?cmd=G0 X10` prefills the input (screenshots).
  const preview = new URLSearchParams(isTauri ? '' : location.search);
  let command = $state(preview.get('cmd') ?? '');
  let picking = $state(preview.has('commands'));
  let logEl: HTMLElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();
  const suggestions = $derived(suggest(command));
  // While the text is only part of a German word, the suggestions speak; no "unknown format" warning.
  const explanation = $derived(suggestions.length && !/^[gm$]/i.test(command.trim()) ? null : explain(command));

  function pick(c: Command) {
    command = c.code;
    picking = false;
    inputEl?.focus();
  }

  const st = $derived(machine.status);
  const connected = $derived(machine.link === 'connected');
  const locked = $derived(st?.state.kind === 'alarm');
  const limitsActive = $derived(
    [st?.pins.limitX && 'X', st?.pins.limitY && 'Y', st?.pins.limitZ && 'Z'].filter(Boolean).join(', '),
  );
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
  <div class="banner" class:severe={machine.alarm} role={machine.alarm ? 'alert' : 'status'}>
    {#if machine.alarm}
      <strong>{machine.alarm}</strong>
      <span>Erst Referenzfahrt oder entsperren, dann weiterarbeiten.</span>
    {:else}
      <strong>Start-Sperre</strong>
      <span>Nach dem Einschalten erwartet die Steuerung eine Referenzfahrt (Homing). Entsperren gibt sie ohne frei.</span>
    {/if}
    {#if limitsActive}
      <span class="limits">Endschalter {limitsActive} melden „ausgelöst“: Referenzfahrt so nicht möglich, Verdrahtung prüfen.</span>
    {/if}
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
      <div class="pair">
        <Button variant={locked ? 'primary' : 'secondary'} disabled={!connected || !locked} onclick={() => machine.send('$X')}>Entsperren</Button>
        <Button disabled={!connected} onclick={() => machine.send('$H')}>Referenzfahrt</Button>
      </div>
    </Card>
  </div>

  <div class="console"><Card title="Konsole">
    {#snippet aside()}
      <Button onclick={() => (picking = !picking)}>
        <Icon name={picking ? 'close' : 'list'} size={18} />{picking ? 'Schließen' : 'Befehle'}
      </Button>
    {/snippet}
    {#if picking}
      <CommandPicker onpick={pick} />
    {:else}
      <ol class="log mono" bind:this={logEl} aria-live="polite">
        {#each machine.log as line, i (i)}
          <li class={line.dir}>{line.dir === 'out' ? '› ' : ''}{line.text}</li>
        {:else}
          <li class="empty">Noch keine Meldungen. Unter „Befehle“ stehen die häufigsten Befehle mit Erklärung.</li>
        {/each}
      </ol>
    {/if}
    {#if suggestions.length && !picking}
      <div class="suggest" aria-label="Vorschläge">
        {#each suggestions as s (s.code)}
          <button type="button" onclick={() => pick(s)}>
            <span class="dot" class:moves={s.risk === 'moves'}></span>
            {#if s.risk === 'moves'}<span class="sr">Maschine bewegt sich:</span>{/if}
            <span class="label">{s.label}</span>
            <span class="mono">{s.code}</span>
          </button>
        {/each}
      </div>
    {/if}
    <p class="explain" aria-live="polite">
      {#if explanation}<RiskTag risk={explanation.risk} />{explanation.text}{/if}
    </p>
    <form class="cmd" onsubmit={submit}>
      <label class="sr" for="cmd">Befehl</label>
      <input id="cmd" class="mono" bind:this={inputEl} bind:value={command} placeholder="Tippen oder unter „Befehle“ wählen" disabled={!connected} spellcheck="false" autocomplete="off" />
      <Button type="submit" variant="primary" label="Senden" disabled={!connected || !command.trim()}><Icon name="send" size={18} /></Button>
    </form>
  </Card></div>
</div>

<style>
  /* Calm by default (start lock is a normal state); red only for a real alarm. */
  .banner {
    margin: var(--space-4) var(--space-6) 0;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-m);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-left: 4px solid var(--warn);
    display: flex;
    gap: var(--space-2) var(--space-3);
    align-items: baseline;
    flex-wrap: wrap;
    font-size: 15px;
    color: var(--text-2);
  }
  .banner strong {
    color: var(--text);
    font-size: 17px;
  }
  .banner.severe {
    background: var(--danger-bg);
    border-color: var(--danger);
  }
  .banner.severe strong {
    color: var(--danger);
  }
  .banner .limits {
    flex-basis: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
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
  /* Colour only on the LED and the word, so the rows don't outshout the banner. */
  .inputs li.on {
    color: var(--text);
    font-weight: 600;
  }
  .inputs li.on .val {
    color: var(--warn);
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
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
    white-space: nowrap;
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
  .suggest {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .suggest button {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: 10px;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    text-align: left;
    cursor: pointer;
  }
  .suggest .label {
    font-weight: 600;
    margin-right: auto;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Every row reserves the dot, so the labels line up. */
  .suggest .dot {
    flex-shrink: 0;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .suggest .dot.moves {
    background: var(--warn);
  }
  .suggest .mono {
    flex-shrink: 0;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text-muted);
  }
  /* Always one line high, so the input does not jump when an explanation appears. */
  .explain {
    margin: 0;
    min-height: 22px;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: var(--space-2);
    font-size: 15px;
    color: var(--text-2);
    line-height: 1.4;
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
