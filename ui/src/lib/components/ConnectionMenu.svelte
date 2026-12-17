<script lang="ts">
  import Button from './Button.svelte';
  import { chipLabel, hostOf, menuActions, switchBlock, type MenuAction } from '../connection';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { thc } from '../thc.svelte';
  import { thcSummary } from '../thc-format';

  let { onclose }: { onclose: () => void } = $props();

  const label = $derived(chipLabel(machine)); // reads the store's fields, so it stays reactive
  const actions = $derived(
    menuActions({ link: machine.link, reconnect: machine.reconnect, targetKind: machine.targetKind, savedUrl: machine.savedUrl }),
  );
  const open = $derived(machine.link === 'connected' || machine.reconnect !== null);
  /** Only switching is held back; disconnecting stays possible (it stops a running job, see machine.rs). */
  const block = $derived(open ? switchBlock(job.busy, machine.status?.state.kind) : null);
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
    onclose();
    if (a.kind === 'disconnect') void machine.disconnect();
    else if (open) void machine.switchTo(a.target, job.busy);
    else void machine.connect(a.target);
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && onclose()} />

<button type="button" class="backdrop" aria-label="Menü schließen" onclick={onclose}></button>
<div class="menu" role="dialog" aria-label="Verbindung">
  <p class="state {label.tone}"><span class="dot"></span>{label.text}</p>
  {#if detail}<p class="detail">{detail}</p>{/if}
  {#if machine.reconnect && machine.targetKind === 'controller'}
    <p class="detail">Läuft ein Job, fährt die Maschine weiter. Anhalten nur mit Not-Aus oder Feed-Hold-Taster an der Maschine.</p>
  {/if}
  <p class="thc">{thcSummary(thc)}</p>
  <div class="actions">
    {#each actions as a, i (a.label)}
      {#if a.kind === 'disconnect'}
        <Button onclick={() => run(a)}>{a.label}</Button>
      {:else}
        <!-- Without a connection the first choice is the main one; switching is never the main one. -->
        <Button variant={!open && i === 0 ? 'primary' : 'secondary'} disabled={open && block !== null} onclick={() => run(a)}>{a.label}</Button>
      {/if}
    {/each}
  </div>
  {#if block && actions.some((a) => a.kind === 'connect')}<p class="detail">{block}</p>{/if}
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
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 17px;
    font-weight: 600;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--text-muted);
  }
  .ok .dot {
    background: var(--ok);
  }
  .sim {
    color: var(--sim);
  }
  .sim .dot {
    background: var(--sim);
  }
  .lost {
    color: var(--warn);
  }
  .lost .dot {
    background: var(--warn);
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
