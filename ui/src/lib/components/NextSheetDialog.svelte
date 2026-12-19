<script lang="ts">
  import Button from './Button.svelte';
  import { finish } from '../finish-state.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { machine } from '../machine.svelte';
  import type { RowAction } from '../next-sheet';
  import { setup } from '../setup-state.svelte';

  /**
   * The start dialog of the next sheet (Design-Konzept M8), over Fertig (the phase changes only
   * with "Starten"): job, corner, height and cut voltage in plain words, no machine coordinates;
   * what the THC reports and a feed override off 100 % in amber, as in the start confirmation. "Starten" stays locked ("erst
   * bestätigen") until "Das neue Blech liegt am selben Anschlag" is ticked, so a wrong tap never
   * cuts into the old sheet. A row that holds the start back offers its fix (rule 3). Only the
   * machine view is covered: Pause and Stopp in the status bar stay within reach.
   */
  const t = $derived(m().machine.nextSheet);
  const v = $derived(finish.view);
  const confirmed = $derived(finish.confirmed);
  const simulated = $derived(machine.targetKind === 'simulator');
  const id = $props.id();

  function act(a: RowAction) {
    if (a.kind === 'probe') void setup.probeZ();
    else if (a.kind === 'feed') void machine.realtime('feedReset');
    else void setup.setThc();
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && !e.defaultPrevented && finish.cancel()} />

{#if v}
  <div class="backdrop k-fade" aria-hidden="true"></div>
  <div class="dialog k-pop" role="dialog" aria-modal="true" aria-labelledby={id}>
    <h2 {id}>{t.title}</h2>
    <dl class="rows">
      {#each v.rows as r (r.id)}
        <div class="row" class:warn={r.warn}>
          <dt>{t.labels[r.id]}</dt>
          <dd>
            <span>{r.text}</span>
            {#if r.action}
              {@const a = r.action}
              <!-- "Auf 100 %" framed: the one strong colour here belongs to "Starten". -->
              <Button variant={a.kind === 'feed' ? 'secondary' : 'primary'} state={a.lock ? 'locked' : 'ready'} why={a.lock} disabled={a.busy} onclick={() => act(a)}>
                {#if a.kind === 'probe'}<span class="moves-dot"></span>{/if}{a.text}
              </Button>
            {/if}
          </dd>
        </div>
      {/each}
    </dl>
    <button type="button" class="same" class:on={confirmed} role="checkbox" aria-checked={confirmed} onclick={() => finish.confirm(!confirmed)}>
      <span class="box" aria-hidden="true">{confirmed ? '✓' : ''}</span>{t.confirm}
    </button>
    <div class="acts">
      <Button size="l" autofocus onclick={() => finish.cancel()}>{m().common.cancel}</Button>
      <!-- Green as on the machine: the simulator is named by the line below and the header (rule 1). -->
      <Button variant="ok" size="l" state={v.start.state} why={v.start.why} onclick={() => finish.start()}>{t.start}</Button>
    </div>
    {#if simulated}<p class="simnote">{t.simNote}</p>{/if}
  </div>
{/if}

<style>
  /* Covers the machine view only (main is its frame), not the status bar with Pause and Stopp. */
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 20;
    background: rgb(0 0 0 / 55%);
  }
  .dialog {
    position: absolute;
    top: 50%;
    left: 50%;
    z-index: 21;
    transform: translate(-50%, -50%);
    width: min(560px, calc(100% - 2 * var(--space-5)));
    max-height: calc(100% - 2 * var(--space-4));
    overflow-y: auto;
    padding: var(--space-5) var(--space-6);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-l);
    background: var(--surface);
    box-shadow: 0 16px 40px rgb(0 0 0 / 50%);
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
  }
  .rows {
    margin: 0;
    display: flex;
    flex-direction: column;
  }
  .row {
    display: grid;
    grid-template-columns: 9.5rem minmax(0, 1fr);
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-bottom: 1px solid var(--border);
    font-size: 15px;
    line-height: 1.4;
  }
  .row:last-child {
    border-bottom: none;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
  }
  .row.warn dd > span {
    color: var(--warn);
  }
  /* The confirmation: a full-width target with a large box, blue while it waits for the tap. */
  .same {
    min-height: 64px;
    padding: var(--space-3) var(--space-4);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    border: 2px solid var(--accent);
    border-radius: 14px;
    background: var(--accent-bg);
    color: var(--text);
    font-size: 16px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .same.on {
    border-color: var(--border-strong);
    background: var(--surface-2);
  }
  .box {
    flex: none;
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border: 2px solid var(--accent);
    border-radius: 6px;
    color: var(--on-accent);
    font-size: 18px;
    font-weight: 700;
  }
  .same.on .box {
    background: var(--accent);
  }
  .acts {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr);
    gap: var(--space-3);
  }
  .acts :global(.btn) {
    min-width: 0;
  }
  .simnote {
    margin: 0;
    font-size: 13px;
    color: var(--sim);
  }
  /* Low screens: closer together, so it fits without scrolling. */
  @media (max-height: 760px) {
    .dialog {
      padding: var(--space-4) var(--space-5);
      gap: var(--space-3);
    }
    .row {
      padding: 6px 0;
    }
    .same {
      min-height: 56px;
    }
  }
</style>
