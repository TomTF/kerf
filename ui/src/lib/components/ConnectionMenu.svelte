<script lang="ts">
  import Button from './Button.svelte';
  import DisconnectButton from './DisconnectButton.svelte';
  import LinkState from './LinkState.svelte';
  import { chipLabel, hostOf, lossNote, menuActions, menuJobNote, runAction, type MenuAction } from '../connection';
  import { m } from '../i18n/i18n.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { hasThc } from '../machine-limits';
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
  /** The disconnect question is open. */
  let asking = $state(false);
  const note = $derived(menuJobNote({ detached: job.run === 'detached', adopted: job.adopted, asking, block }));
  const detail = $derived(
    machine.target?.kind === 'simulator'
      ? m().connection.simDetail
      : machine.failure
        ? machine.failure.text
        : !open && machine.savedUrl
          ? m().connection.lastAt(hostOf(machine.savedUrl))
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

<button type="button" class="backdrop k-fade" aria-label={m().connection.closeMenu} onclick={onclose}></button>
<div class="menu k-pop" role="dialog" aria-label={m().connection.dialog}>
  <p class="state"><LinkState text={label.text} tone={label.tone} /></p>
  {#if detail}<p class="detail">{detail}</p>{/if}
  {#if machine.reconnect && machine.targetKind === 'controller'}<p class="detail">{lossNote()}</p>{/if}
  {#if note.head}<p class="detail">{note.head}</p>{/if}
  {#if hasThc()}<p class="thc">{thcSummary(thc)}</p>{/if}
  <div class="actions">
    {#each actions as a (a.label)}
      {#if a.kind === 'disconnect'}
        <DisconnectButton label={a.label} ondone={onclose} bind:asking />
      {:else}
        <Button variant={a.tone} disabled={a.block !== null} onclick={() => run(a)}>{a.label}</Button>
      {/if}
    {/each}
  </div>
  {#if note.foot}<p class="detail">{note.foot}</p>{/if}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0 0 var(--statusbar-h) 0;
    z-index: 50;
    border: none;
    background: transparent;
    cursor: default;
  }
  /* Opens above the state in the status bar, at the left (the rail is 84 px wide). */
  .menu {
    position: fixed;
    bottom: calc(var(--statusbar-h) + var(--space-2));
    left: calc(84px + var(--space-4));
    z-index: 51;
    width: min(380px, calc(100vw - 2 * var(--space-6)));
    padding: var(--space-4);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    box-shadow: 0 12px 32px rgb(0 0 0 / 45%);
    /* It grows out of the chip it opens from. */
    transform-origin: top right;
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
