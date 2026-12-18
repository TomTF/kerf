<script lang="ts">
  import Button from './Button.svelte';
  import DisconnectButton from './DisconnectButton.svelte';
  import LinkState from './LinkState.svelte';
  import { chipLabel, hostOf, LOSS_NOTE, menuActions, runAction, type MenuAction } from '../connection';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { thc } from '../thc.svelte';
  import { thcSummary } from '../thc-format';

  /** `onaddress`: show the connection tab of Maschine to type an address. */
  let { onclose, onaddress }: { onclose: () => void; onaddress: () => void } = $props();

  const label = $derived(chipLabel(machine)); // reads the store's fields, so it stays reactive
  const actions = $derived(
    menuActions({
      link: machine.link,
      reconnect: machine.reconnect,
      target: machine.target,
      jobBusy: job.busy,
      detachedOn: job.run === 'detached' ? job.ranOn : null,
      state: machine.status?.state.kind,
      savedUrl: machine.savedUrl,
      failure: machine.failure?.target ?? null,
    }),
  );
  const open = $derived(machine.link === 'connected' || machine.reconnect !== null);
  /** The reason shared by the held-back choices (they all wait for the same job or movement). */
  const block = $derived(actions.find((a) => a.block)?.block ?? null);
  const detail = $derived(
    machine.target?.kind === 'simulator'
      ? 'Nichts bewegt sich, kein Brenner. Jobs lassen sich gefahrlos ausprobieren.'
      : machine.failure
        ? machine.failure.text
        : !open && machine.savedUrl
          ? `Maschine zuletzt unter ${hostOf(machine.savedUrl)}`
          : '',
  );

  function run(a: MenuAction) {
    const ran = runAction(a, {
      disconnect: () => void machine.disconnect(),
      connect: (target) => void machine.connect(target),
      address: onaddress,
    });
    if (ran) onclose();
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<button type="button" class="backdrop" aria-label="Menü schließen" onclick={onclose}></button>
<div class="menu" role="dialog" aria-label="Verbindung">
  <p class="state"><LinkState text={label.text} tone={label.tone} /></p>
  {#if detail}<p class="detail">{detail}</p>{/if}
  {#if machine.reconnect && machine.targetKind === 'controller'}<p class="detail">{LOSS_NOTE}</p>{/if}
  {#if job.run === 'detached'}<p class="detail">{job.adopted === 'stream' ? 'Ein Job läuft (von vorher).' : 'Auf der Maschine läuft noch ein Job von der SD-Karte.'}</p>{/if}
  <p class="thc">{thcSummary(thc)}</p>
  <div class="actions">
    {#each actions as a (a.label)}
      {#if a.kind === 'disconnect'}
        <DisconnectButton label={a.label} ondone={onclose} />
      {:else}
        <Button variant={a.tone} disabled={a.block !== null} onclick={() => run(a)}>{a.label}</Button>
      {/if}
    {/each}
  </div>
  {#if block}<p class="detail">{block}</p>{/if}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    border: none;
    background: transparent;
    cursor: default;
  }
  .menu {
    position: fixed;
    top: 68px;
    right: var(--space-6);
    z-index: 51;
    width: min(380px, calc(100vw - 2 * var(--space-6)));
    padding: var(--space-4);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    box-shadow: 0 12px 32px rgb(0 0 0 / 45%);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  p {
    margin: 0;
    line-height: 1.45;
  }
  .state {
    font-size: 17px;
    font-weight: 600;
  }
  .detail,
  .thc {
    font-size: 14px;
    color: var(--text-2);
  }
  .thc {
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
</style>
