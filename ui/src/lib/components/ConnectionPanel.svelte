<script lang="ts">
  import Button from './Button.svelte';
  import Icon from './Icon.svelte';
  import { machine } from '../machine.svelte';

  const DEFAULT_URL = 'ws://192.168.0.190/';

  let mode = $state<'simulator' | 'controller'>('simulator');
  let url = $state(DEFAULT_URL);
  const connected = $derived(machine.link === 'connected');

  function connect() {
    machine.connect(mode === 'simulator' ? { kind: 'simulator' } : { kind: 'controller', url: url.trim() });
  }
</script>

<div class="conn">
  <div class="seg" role="radiogroup" aria-label="Ziel">
    <button type="button" role="radio" aria-checked={mode === 'simulator'} class:sel={mode === 'simulator'} disabled={connected} onclick={() => (mode = 'simulator')}>Simulator</button>
    <button type="button" role="radio" aria-checked={mode === 'controller'} class:sel={mode === 'controller'} disabled={connected} onclick={() => (mode = 'controller')}>Corgi</button>
  </div>
  {#if mode === 'controller'}
    <label class="field">
      <span>Adresse</span>
      <input class="mono" bind:value={url} disabled={connected} spellcheck="false" autocomplete="off" />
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
  <p class="hint">Der Simulator verhält sich wie der Corgi und fährt nichts. Damit lassen sich Jobs gefahrlos ausprobieren.</p>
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
</style>
