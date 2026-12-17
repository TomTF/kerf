<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import ConnectionPanel from '../lib/components/ConnectionPanel.svelte';
  import ConsolePanel from '../lib/components/ConsolePanel.svelte';
  import EdgeAlign from '../lib/components/EdgeAlign.svelte';
  import JobPanel from '../lib/components/JobPanel.svelte';
  import ThcPanel from '../lib/components/ThcPanel.svelte';
  import JogPad from '../lib/components/JogPad.svelte';
  import RunView from '../lib/components/RunView.svelte';
  import StartCard from '../lib/components/StartCard.svelte';
  import { isTauri } from '../lib/backend';
  import { job } from '../lib/job/job.svelte';
  import { PROBE_TEST, zeroHere, type Axis } from '../lib/jog';
  import { machine } from '../lib/machine.svelte';
  import { LOSS_NOTE, lossText, showStartCard } from '../lib/connection';
  import { nav } from '../lib/nav.svelte';
  import SpotTarget from '../lib/components/SpotTarget.svelte';
  import { formatMm } from '../lib/machine-format';
  import { settle, takeUndo, UNDO_MS, undoFits, undoLine, undoText, type ZeroUndo } from '../lib/zero-undo';

  let { onsimulate, ondraw, onsheet }: { onsimulate: () => void; ondraw: () => void; onsheet: () => void } = $props();

  type Tab = 'job' | 'thc' | 'console' | 'conn';
  const TABS: { id: Tab; label: string }[] = [
    { id: 'job', label: 'Job' },
    { id: 'thc', label: 'THC' },
    { id: 'console', label: 'Konsole' },
    { id: 'conn', label: 'Verbindung' },
  ];
  // Browser preview only: `?tab=console` opens a tab (screenshots).
  const previewTab = new URLSearchParams(isTauri ? '' : location.search).get('tab') as Tab | null;
  let tab = $state<Tab>(previewTab ?? (machine.link === 'connected' ? 'job' : 'conn'));
  /** The operator asked for the page without a connection (to type an address): no start card. */
  let manual = $state(previewTab !== null);
  /** The connection tab opens for a machine address. */
  let wantsAddress = $state(false);
  let wasConnected = machine.link === 'connected';
  $effect(() => {
    // After connecting, show the job. A lost link keeps the tab (the banner says it), so whoever
    // watches the progress keeps it in view.
    const now = machine.link === 'connected';
    if (now && !wasConnected) {
      if (tab === 'conn') tab = 'job';
      manual = false;
      wantsAddress = false;
    }
    wasConnected = now;
  });
  const startCard = $derived(!manual && showStartCard(machine.link, machine.reconnect));

  /** Shows the connection tab for a machine address (from the start card or the chip menu). */
  function askAddress() {
    manual = true;
    wantsAddress = true;
    tab = 'conn';
  }
  $effect(() => {
    if (!nav.connectionTab) return;
    nav.connectionTab = false;
    askAddress();
  });
  // The job progress in the status bar was tapped.
  $effect(() => {
    if (!nav.jobTab) return;
    nav.jobTab = false;
    manual = true;
    tab = 'job';
  });

  /** Height of the banners above the cards: the sticky job panel (narrow screens) leaves room for them. */
  let bannersHeight = $state(0);

  /** The sheet-edge flow is open: other zero buttons stay locked. */
  let aligning = $state(false);

  const st = $derived(machine.status);
  const connected = $derived(machine.link === 'connected');
  const locked = $derived(st?.state.kind === 'alarm');
  const busy = $derived(job.run === 'running');
  const ready = $derived(connected && !machine.stale && !busy && (st?.state.kind === 'idle' || st?.state.kind === 'jog'));
  /** A loaded rest job relies on the zero and rotation of the cut it continues. */
  const zeroOk = $derived(ready && !job.resumedAt);
  const jogReason = $derived(
    !connected
      ? 'Nicht verbunden'
      : busy
        ? 'Ein Job läuft'
        : locked
          ? 'Erst entsperren oder Referenzfahrt'
          : machine.stale
            ? 'Keine Daten von der Steuerung'
            : 'Maschine ist nicht bereit',
  );
  const limitsActive = $derived(
    [st?.pins.limitX && 'X', st?.pins.limitY && 'Y', st?.pins.limitZ && 'Z'].filter(Boolean).join(', '),
  );
  const axes = $derived(
    (['x', 'y', 'z'] as const).map((a) => ({ id: a as Axis, name: a.toUpperCase(), work: st?.wpos?.[a], mach: st?.mpos?.[a] })),
  );
  const inputs = $derived([
    { label: 'Endschalter X', on: st?.pins.limitX },
    { label: 'Endschalter Y', on: st?.pins.limitY },
    { label: 'Endschalter Z', on: st?.pins.limitZ },
    { label: 'Höhenfühler (Schwimmer)', on: st?.pins.probe },
    { label: 'Feed-Hold-Taster', on: st?.pins.hold },
  ]);

  /** The last zero, for "Rückgängig" (see zero-undo.ts); gone after UNDO_MS. */
  let undo = $state<ZeroUndo | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Sets the work zero of `which` axes here, with an undo. X and Y together are a new sheet
   * corner: the rotation of the old sheet no longer applies.
   */
  function zero(which: Axis[]) {
    const wco = st?.wco;
    const corner = which.includes('x') && which.includes('y');
    const sheet = corner ? { rotation: job.rotation, stamps: $state.snapshot(job.stamps) } : null;
    undo = wco ? takeUndo(which, wco, $state.snapshot(machine.zero), sheet) : null;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (undo = null), UNDO_MS);
    if (corner) job.setRotation(0);
    void machine.setOffset(zeroHere(which));
  }
  $effect(() => {
    // The offset the zero left, once the controller shows it.
    const wco = st?.wco;
    if (undo && !undo.after && !machine.offsetPending && wco) undo = settle(undo, wco);
  });
  const undoReady = $derived(!!undo && undoFits(undo, st?.wco) && !machine.offsetPending);

  /** Puts the old zero (and sheet rotation) back. Sends G10 L2 only: nothing moves. */
  function undoZero() {
    const u = undo;
    if (!u || !undoReady) return;
    undo = null;
    clearTimeout(undoTimer);
    if (u.sheet) job.restoreRotation(u.sheet.rotation, u.sheet.stamps);
    void machine.restoreOffset(undoLine(u), u.stamp);
  }
</script>

{#if startCard}
  <StartCard {ondraw} onaddress={askAddress} />
{:else}
<div class="banners" bind:clientHeight={bannersHeight}>
{#if machine.reconnect}
  <!-- One compact line, so the job panel below stays in view. -->
  <div class="banner loss" role="status">
    <strong>{lossText(machine.reconnect)}</strong>
    {#if machine.targetKind === 'controller'}<span class="note">{LOSS_NOTE}</span>{/if}
    <span class="banner-actions">
      <Button variant="primary" disabled={machine.reconnect.inSeconds === 0} onclick={() => machine.retryNow()}>Jetzt verbinden</Button>
    </span>
  </div>
{/if}
{#if machine.alarm || locked}
  <div class="banner" class:severe={machine.alarm} role={machine.alarm ? 'alert' : 'status'}>
    {#if machine.alarm}
      <strong>{machine.alarm}</strong>
      <span>Erst Referenzfahrt oder entsperren, dann weiterarbeiten.</span>
    {:else}
      <strong>Start-Sperre</strong>
      <span>Die Maschine kennt ihre Position noch nicht: Referenzfahrt an die Endschalter, oder entsperren ohne.</span>
    {/if}
    {#if limitsActive}
      <span class="limits">Endschalter {limitsActive} melden „ausgelöst“: Referenzfahrt so nicht möglich, Verdrahtung prüfen.</span>
    {/if}
  </div>
{/if}
</div>
<div class="grid" class:running={job.runDisplay} style:--banners="{bannersHeight}px">
  {#if job.runDisplay}
    <!-- While the job runs, jogging and zeroing are locked: the run display takes their place. -->
    <div class="runarea"><RunView /></div>
  {:else}
  <div class="col">
    <Card title="Position">
      <!-- One grid for heading and rows, so the columns line up. -->
      <div class="dro">
        <span class="head" aria-hidden="true"></span><span class="head" aria-hidden="true">Werkstück</span><span class="head" aria-hidden="true">Maschine</span><span class="head" aria-hidden="true"></span>
        {#each axes as ax (ax.name)}
          <span class="name">{ax.name}</span>
          <span class="mono work" class:none={ax.work === undefined || machine.stale}>{formatMm(ax.work)}</span>
          <span class="mono mach" class:none={ax.mach === undefined || machine.stale}>{formatMm(ax.mach)}</span>
          <Button disabled={!zeroOk || aligning} label="{ax.name} hier auf null setzen" onclick={() => zero([ax.id])}>Null</Button>
        {/each}
      </div>
      <!-- A wrong tap on "Null" loses the sheet's zero: it can be taken back for a few seconds. -->
      {#if undo && zeroOk && (!undo.after || undoReady)}
        <div class="undo" role="status">
          <span>{undoText(undo.axes)}</span>
          <Button disabled={!undoReady} onclick={undoZero}>Rückgängig</Button>
        </div>
      {/if}
      <EdgeAlign ready={zeroOk} bind:active={aligning} onzero={() => zero(['x', 'y'])} />
      {#if ready && job.resumedAt}
        <p class="lock">Fortsetzung geladen: Nullpunkt und Drehung bleiben, bis der ganze Job wieder geladen ist.</p>
      {/if}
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
    <Card title="Fahren">
      <JogPad enabled={ready} reason={jogReason} />
    </Card>
    <Card title="Maschine">
      <div class="pair">
        <Button variant={locked ? 'primary' : 'secondary'} disabled={!connected || !locked || busy} onclick={() => machine.send('$X')}>Entsperren</Button>
        <SpotTarget id="home">
          <Button disabled={!connected || busy} onclick={() => machine.send('$H')}><span class="moves-dot"></span>Referenzfahrt</Button>
        </SpotTarget>
      </div>
      <Button disabled={!ready} onclick={() => job.sequence(PROBE_TEST)}><span class="moves-dot"></span>Antasten testen</Button>
      <p class="legend" class:off={!connected}><span class="moves-dot"></span>Maschine bewegt sich</p>
    </Card>
  </div>
  {/if}

  <section class="side" aria-label="Job, THC, Konsole und Verbindung">
    <div class="tabs" role="tablist">
      {#each TABS as t (t.id)}
        <button type="button" role="tab" aria-selected={tab === t.id} class:sel={tab === t.id} onclick={() => (tab = t.id)}>{t.label}</button>
      {/each}
    </div>
    <div class="panel" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)?.label}>
      {#if tab === 'job'}
        <JobPanel {onsimulate} {onsheet} onthc={() => (tab = 'thc')} />
      {:else if tab === 'thc'}
        <ThcPanel />
      {:else if tab === 'console'}
        <ConsolePanel locked={busy} />
      {:else}
        <ConnectionPanel start={wantsAddress ? 'controller' : undefined} />
      {/if}
    </div>
  </section>
</div>
{/if}

<style>
  .grid {
    flex: 1;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(300px, 0.95fr) minmax(290px, 0.9fr) minmax(360px, 1.25fr);
    grid-template-rows: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-5);
    min-height: 0;
    overflow-y: auto; /* a banner may push the cards below the bottom bar */
  }
  /* Wide screens: the job panel takes the extra room, the number cards stay compact. */
  @media (min-width: 1600px) {
    .grid {
      grid-template-columns: minmax(300px, 460px) minmax(290px, 440px) minmax(360px, 1fr);
    }
  }
  /* Low screens (1280 × 720): tighter, so the cards fit without scrolling. */
  @media (max-height: 760px) {
    .col > :global(.card) {
      padding: var(--space-3) var(--space-4);
      gap: var(--space-2);
    }
    .grid {
      padding-top: var(--space-3);
      padding-bottom: var(--space-3);
      row-gap: var(--space-3);
    }
    .col {
      gap: var(--space-3);
    }
  }
  .dro {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr) 84px auto;
    align-items: center;
    column-gap: var(--space-3);
    row-gap: var(--space-2);
  }
  .side {
    align-self: stretch;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-4);
  }
  .tabs {
    display: flex;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .tabs button {
    flex: 1;
    min-height: var(--touch);
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font-weight: 600;
    cursor: pointer;
    outline-offset: -2px;
  }
  .tabs button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
  .panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  /* A flex column, so the banners' margins count in its measured height. */
  .banners {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
  }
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
  .banner.loss {
    align-items: center;
    flex-wrap: nowrap;
    padding-top: var(--space-1);
    padding-bottom: var(--space-1);
  }
  .banner.loss strong {
    flex-shrink: 0;
    font-size: 16px;
  }
  .banner.loss .note {
    min-width: 0;
    font-size: 13px;
    line-height: 1.3;
    color: var(--text-muted);
  }
  .banner-actions {
    margin-left: auto;
  }
  .banner .limits {
    flex-basis: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }
  .name {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    color: var(--accent);
  }
  .dro .head {
    font-size: 14px;
    color: var(--text-muted);
    text-align: right;
  }
  .legend.off .moves-dot {
    border-color: var(--text-muted);
  }
  .legend {
    margin: 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 13px;
    color: var(--text-muted);
  }
  .work {
    font-size: 30px;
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
  .runarea {
    grid-column: 1 / span 2;
    align-self: stretch;
    min-height: 0;
  }
  .undo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 4px 4px 4px 12px;
    border-radius: var(--radius-m);
    background: var(--surface-2);
    font-size: 15px;
    color: var(--text-2);
  }
  .lock {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-2);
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
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
    white-space: nowrap;
  }
  /* Narrow screens: the cards in one column (inputs last), the panel beside them. */
  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: minmax(280px, 1fr) minmax(340px, 1.2fr);
      grid-template-rows: none;
      padding: var(--space-4) var(--space-5);
      gap: var(--space-4);
    }
    .col {
      display: contents;
    }
    .col > :global(*) {
      grid-column: 1;
    }
    .col:first-child > :global(:nth-child(2)) {
      order: 1;
    }
    /* Stays in view while the cards scroll; the height is the screen minus title and status bar. */
    .side {
      grid-column: 2;
      grid-row: 1 / span 4;
      align-self: start;
      position: sticky;
      top: 0;
      height: calc(100dvh - 174px - var(--banners, 0px));
    }
    /* The run display needs the room more than the job panel beside it. */
    .grid.running {
      grid-template-columns: minmax(380px, 1.4fr) minmax(340px, 1fr);
    }
    .runarea {
      grid-column: 1;
      grid-row: 1;
      height: calc(100dvh - 174px - var(--banners, 0px));
    }
  }
</style>
