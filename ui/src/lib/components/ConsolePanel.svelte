<script lang="ts">
  import Button from './Button.svelte';
  import CommandPicker from './CommandPicker.svelte';
  import Icon from './Icon.svelte';
  import RiskTag from './RiskTag.svelte';
  import { isTauri } from '../backend';
  import { explain, suggest, type Command } from '../gcode-help';
  import { machine } from '../machine.svelte';

  let { locked = false }: { /** A job is running: the console only shows. */ locked?: boolean } = $props();

  // Browser preview only: `?commands` opens the picker, `?cmd=G0 X10` prefills the input (screenshots).
  const preview = new URLSearchParams(isTauri ? '' : location.search);
  let command = $state(preview.get('cmd') ?? '');
  let picking = $state(preview.has('commands'));
  let logEl: HTMLElement | undefined = $state();
  let inputEl: HTMLInputElement | undefined = $state();
  const suggestions = $derived(suggest(command));
  // While the text is only part of a German word, the suggestions speak; no "unknown format" warning.
  const explanation = $derived(suggestions.length && !/^[gm$]/i.test(command.trim()) ? null : explain(command));
  const enabled = $derived(machine.link === 'connected' && !locked);

  function pick(c: Command) {
    command = c.code;
    picking = false;
    inputEl?.focus();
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

<div class="console">
  <div class="bar">
    {#if locked}<span class="note">Während der Job läuft, ist die Eingabe gesperrt.</span>{/if}
    <Button onclick={() => (picking = !picking)}>
      <Icon name={picking ? 'close' : 'list'} size={18} />{picking ? 'Schließen' : 'Befehle'}
    </Button>
  </div>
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
    <input id="cmd" class="mono" bind:this={inputEl} bind:value={command} placeholder="Tippen oder unter „Befehle“ wählen" disabled={!enabled} spellcheck="false" autocomplete="off" />
    <Button type="submit" variant="primary" label="Senden" disabled={!enabled || !command.trim()}><Icon name="send" size={18} /></Button>
  </form>
</div>

<style>
  .console {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
  }
  .note {
    margin-right: auto;
    font-size: 14px;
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
