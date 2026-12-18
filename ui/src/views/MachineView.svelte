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
  import { jogBlock, probeTest, probeZero, probeZeroBlock, type Axis } from '../lib/jog';
  import { plate } from '../lib/cam/plate.svelte';
  import { machine } from '../lib/machine.svelte';
  import { lossNote, lossText, showStartCard } from '../lib/connection';
  import { nav } from '../lib/nav.svelte';
  import SpotTarget from '../lib/components/SpotTarget.svelte';
  import { formatMm } from '../lib/machine-format';
  import { m } from '../lib/i18n/i18n.svelte';
  import { zeroing } from '../lib/zeroing.svelte';

  let { onsimulate, ondraw, onsheet }: { onsimulate: () => void; ondraw: () => void; onsheet: () => void } = $props();

  type Tab = 'job' | 'thc' | 'console' | 'conn';
  const TABS: Tab[] = ['job', 'thc', 'console', 'conn'];
  const t = $derived(m().machine);
  // Browser preview only: `?tab=console` opens a tab (screenshots).
  const previewTab = new URLSearchParams(isTauri ? '' : location.search).get('tab') as Tab | null;
  let tab = $state<Tab>(previewTab ?? (machine.link === 'connected' ? 'job' : 'conn'));
  /** The operator asked for the page without a connection (to type an address): no start card. */
  let manual = $state(previewTab !== null);
  /** The connection tab opens for a machine address. */
  let wantsAddress = $state(false);
  let wasConnected = machine.link === 'connected';
  /** `?tab=conn&connect`: the preview's own connect keeps the connection tab open. */
  let keepPreviewTab = previewTab === 'conn';
  $effect(() => {
    // After connecting, show the job. A lost link keeps the tab (the banner says it), so whoever
    // watches the progress keeps it in view.
    const now = machine.link === 'connected';
    if (now && !wasConnected) {
      if (tab === 'conn' && !keepPreviewTab) tab = 'job';
      keepPreviewTab = false;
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
  /** Height of the grid below all banners (also the app's arc line): the narrow layout sizes the job panel by it. */
  let gridHeight = $state(0);

  /**
   * The job panel reaches down to the status bar; the notice line covers only the columns left
   * of it (see NoticeBar), whose bottom keeps the strip free.
   */
  let sideEl: HTMLElement | undefined = $state();
  let sideWidth = $state(0);
  $effect(() => {
    void sideWidth; // measured again when the panel changes its width (window, run display)
    const main = sideEl?.closest('main');
    nav.noticeRight = sideEl && main ? Math.max(0, Math.round(main.getBoundingClientRect().right - sideEl.getBoundingClientRect().left)) : 0;
    return () => (nav.noticeRight = 0);
  });

  /** The sheet-edge flow is open: other zero buttons stay locked. */
  let aligning = $state(false);

  const st = $derived(machine.status);
  const connected = $derived(machine.link === 'connected');
  const locked = $derived(st?.state.kind === 'alarm');
  /** A job may run on the controller; a detached SD job goes on after a reconnect, too. */
  const busy = $derived(job.busy);
  const jogReason = $derived(jogBlock({ connected, stale: machine.stale, run: job.run, state: st?.state.kind }));
  const ready = $derived(jogReason === null);
  /** The probe test for where Z is now; none at the bottom of the travel. */
  const probeLines = $derived(probeTest(machine.status?.mpos));
  /** A loaded rest job relies on the zero and rotation of the cut it continues. */
  const zeroOk = $derived(ready && !job.resumedAt);
  /** Why "Z antasten" is locked; the switch travel is the one the jobs probe with. */
  const probeZReason = $derived(
    probeZeroBlock({
      jog: jogReason,
      homed: machine.homed,
      noRoom: !probeZero(machine.status?.mpos, plate.options.probeOffset),
      resumed: !!job.resumedAt,
    }),
  );
  const limitsActive = $derived(
    [st?.pins.limitX && 'X', st?.pins.limitY && 'Y', st?.pins.limitZ && 'Z'].filter(Boolean).join(', '),
  );
  /**
   * The result box of the job the alarm stopped says the same (alarm, "Erst Referenzfahrt" at its
   * locked button): then it says it alone, and the job panel keeps the room. The red status bar stays.
   */
  const alarmInResult = $derived(
    tab === 'job' && machine.alarm !== null && !!job.outcome?.resume && job.outcome.reason === machine.alarm && !limitsActive,
  );
  const alarmBanner = $derived((machine.alarm !== null || locked) && !alarmInResult);
  /** A banner takes room above the cards: they get as tight as on a low screen, so they still fit. */
  const bannered = $derived(alarmBanner || machine.reconnect !== null);
  const axes = $derived(
    (['x', 'y', 'z'] as const).map((a) => ({ id: a as Axis, name: a.toUpperCase(), work: st?.wpos?.[a], mach: st?.mpos?.[a] })),
  );
  const inputs = $derived([
    { id: 'limitX', label: t.limit('X'), on: st?.pins.limitX },
    { id: 'limitY', label: t.limit('Y'), on: st?.pins.limitY },
    { id: 'limitZ', label: t.limit('Z'), on: st?.pins.limitZ },
    { id: 'probe', label: t.probe, on: st?.pins.probe },
    { id: 'hold', label: t.hold, on: st?.pins.hold },
  ]);
</script>

{#if startCard}
  <StartCard {ondraw} onaddress={askAddress} />
{:else}
<div class="banners">
{#if machine.reconnect}
  <!-- One compact line, so the job panel below stays in view. -->
  <div class="banner loss" role="status">
    <strong>{lossText(machine.reconnect)}</strong>
    {#if machine.targetKind === 'controller'}<span class="note">{lossNote()}</span>{/if}
    <span class="banner-actions">
      <Button variant="primary" disabled={machine.reconnect.inSeconds === 0} onclick={() => machine.retryNow()}>{t.connectNow}</Button>
    </span>
  </div>
{/if}
{#if alarmBanner}
  <div class="banner" class:severe={machine.alarm} role={machine.alarm ? 'alert' : 'status'}>
    {#if machine.alarm}
      <strong>{machine.alarm}</strong>
      <span>{t.alarmNext}</span>
    {:else}
      <strong>{t.startLock}</strong>
      <span>{t.startLockText}</span>
    {/if}
    {#if limitsActive}
      <span class="limits">{t.limits(limitsActive)}</span>
    {/if}
  </div>
{/if}
</div>
<div class="grid" class:running={job.runDisplay} class:tight={bannered} bind:clientHeight={gridHeight} style:--grid-h="{gridHeight}px">
  {#if job.runDisplay}
    <!-- While the job runs, jogging and zeroing are locked: the run display takes their place. -->
    <div class="runarea"><RunView /></div>
  {:else}
  <div class="col">
    <Card title={t.position}>
      <!-- One grid for heading and rows, so the columns line up. -->
      <div class="dro">
        <span class="head" aria-hidden="true"></span><span class="head" aria-hidden="true">{t.work}</span><span class="head" aria-hidden="true">{t.mach}</span><span class="head" aria-hidden="true"></span>
        {#each axes as ax (ax.name)}
          <span class="name">{ax.name}</span>
          <span class="mono work" class:none={ax.work === undefined || machine.stale}>{formatMm(ax.work)}</span>
          <span class="mono mach" class:none={ax.mach === undefined || machine.stale}>{formatMm(ax.mach)}</span>
          <Button disabled={!zeroOk || aligning} label={t.zeroAxis(ax.name)} onclick={() => zeroing.zero([ax.id])}>{t.zero}</Button>
        {/each}
      </div>
      <!-- A wrong tap on "Null" loses the sheet's zero: the notice bar offers "Rückgängig". -->
      <!-- The zero buttons as one group, a little closer together than the card's rows. -->
      <div class="zeros">
        <EdgeAlign ready={zeroOk} bind:active={aligning} onzero={() => zeroing.zero(['x', 'y'])} />
        <!-- Z0 on the sheet surface: the job travels and probes relative to it. -->
        <div class="zprobe">
          <SpotTarget id="zeroZ">
            <Button disabled={!!probeZReason || aligning || zeroing.probing} onclick={() => zeroing.probeZ(plate.options.probeOffset)}>
              <span class="moves-dot"></span>{t.probeZ}
            </Button>
          </SpotTarget>
          <span class="zhint" class:busy={zeroing.probing}>
            {zeroing.probing ? t.probingZ : (probeZReason ?? t.probeZHint)}
          </span>
        </div>
      </div>
      {#if ready && job.resumedAt}
        <p class="lock">{t.resumedLock}</p>
      {/if}
    </Card>
    <Card title={t.inputs}>
      <ul class="inputs">
        {#each inputs as i (i.id)}
          <li class:on={i.on}><span class="led"></span>{i.label}<span class="val">{i.on ? t.active : '–'}</span></li>
        {/each}
      </ul>
    </Card>
  </div>

  <div class="col">
    <Card title={t.jogCard}>
      <JogPad enabled={ready} reason={jogReason ?? ''} tight={bannered} />
    </Card>
    <Card title={t.machineCard}>
      <div class="pair">
        <Button variant={locked ? 'primary' : 'secondary'} disabled={!connected || !locked || busy} onclick={() => machine.send('$X')}>{t.unlock}</Button>
        <SpotTarget id="home">
          <Button disabled={!connected || busy} onclick={() => machine.send('$H')}><span class="moves-dot"></span>{t.home}</Button>
        </SpotTarget>
      </div>
      <Button disabled={!ready || !probeLines} onclick={() => probeLines && job.testProbe(probeLines)}><span class="moves-dot"></span>{t.testProbe}</Button>
      <p class="legend" class:off={!connected}><span class="moves-dot"></span>{t.moves}</p>
    </Card>
  </div>
  {/if}

  <!-- `short`: the job tab shrinks to name and facts while the job runs (see JobPanel). -->
  <section class="side" class:short={job.runDisplay && tab === 'job'} aria-label={t.side} bind:this={sideEl} bind:clientWidth={sideWidth}>
    <div class="tabs" role="tablist">
      {#each TABS as id (id)}
        <button type="button" role="tab" aria-selected={tab === id} class:sel={tab === id} onclick={() => (tab = id)}>{t.tabs[id]}</button>
      {/each}
    </div>
    <div class="panel" role="tabpanel" aria-label={t.tabs[tab]}>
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
  /* The strip at the bottom the notice line may cover (see App.svelte main, NoticeBar). */
  .grid {
    --strip: calc(var(--notice-h) - var(--space-2));
    flex: 1;
    padding: var(--space-5) var(--space-6) calc(var(--space-5) + var(--strip));
    display: grid;
    grid-template-columns: minmax(300px, 0.95fr) minmax(290px, 0.9fr) minmax(360px, 1.25fr);
    grid-template-rows: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-5);
    min-height: 0;
    /* Each column scrolls on its own when banners take room: the job panel keeps its full
       height, so its Start button never slides below the status bar. */
    overflow: hidden;
  }
  /* Wide screens: the job panel takes the extra room, the number cards stay compact. */
  @media (min-width: 1600px) {
    .grid {
      grid-template-columns: minmax(300px, 460px) minmax(290px, 440px) minmax(360px, 1fr);
    }
  }
  /* Low screens (1280 × 720), or a banner above: tighter, so the cards fit without scrolling. */
  @media (max-height: 760px) {
    .col > :global(.card) {
      padding: var(--space-3) var(--space-4);
      gap: var(--space-2);
    }
    .grid {
      padding-top: var(--space-3);
      padding-bottom: calc(var(--space-3) + var(--strip));
      row-gap: var(--space-3);
    }
    .col {
      gap: var(--space-3);
    }
  }
  .grid.tight .col > :global(.card) {
    padding: var(--space-3) var(--space-4);
    gap: var(--space-2);
  }
  .grid.tight {
    padding-top: var(--space-3);
    padding-bottom: calc(var(--space-3) + var(--strip));
    row-gap: var(--space-3);
  }
  .grid.tight .col {
    gap: var(--space-3);
  }
  .grid.tight .dro {
    row-gap: var(--space-1);
  }
  .grid.tight .inputs {
    gap: 2px;
  }
  .dro {
    display: grid;
    grid-template-columns: 20px minmax(0, 1fr) 84px auto;
    align-items: center;
    column-gap: var(--space-3);
    row-gap: var(--space-2);
  }
  /* Reaches down into the strip: the notice line stops short of the panel. */
  .side {
    align-self: stretch;
    margin-bottom: calc(-1 * var(--strip));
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
  /* A flex column, so the banners keep their margins. */
  .banners {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
  }
  /* Calm by default (start lock is a normal state); red only for a real alarm. */
  /* Compact: every line here is a line less for the job panel on low screens. */
  .banner {
    margin: var(--space-3) var(--space-6) 0;
    padding: var(--space-2) var(--space-4);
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
    max-height: 100%;
    overflow-y: auto;
    scrollbar-color: var(--border-strong) transparent;
  }
  .col > :global(*) {
    flex: none;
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
  /* While a job runs, the run display takes the room the job panel does not need. */
  .grid.running {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(360px, 0.6fr);
  }
  .side.short {
    align-self: start;
  }
  .runarea {
    grid-column: 1 / span 2;
    align-self: stretch;
    min-height: 0;
  }
  .zeros {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .zprobe {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .zprobe :global(button) {
    white-space: nowrap;
  }
  .zhint {
    min-width: 0;
    font-size: 13px;
    line-height: 1.3;
    color: var(--text-muted);
  }
  .zhint.busy {
    color: var(--text);
    font-weight: 600;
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
      overflow-y: auto; /* the cards scroll as one column, the job panel stays */
      grid-template-columns: minmax(280px, 1fr) minmax(340px, 1.2fr);
      grid-template-rows: none;
      padding: var(--space-4) var(--space-5) calc(var(--space-4) + var(--strip));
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
    /* Stays in view while the cards scroll; the height is the grid's below all banners, less
       its padding at the top and bottom (the strip excepted). The notice line stops short of it. */
    .side {
      grid-column: 2;
      grid-row: 1 / span 4;
      align-self: start;
      position: sticky;
      top: 0;
      margin-bottom: 0;
      height: calc(var(--grid-h) - 2 * var(--space-4));
    }
    /* The run display needs the room more than the job panel beside it. */
    .grid.running {
      grid-template-columns: minmax(380px, 1.4fr) minmax(340px, 1fr);
    }
    .side.short {
      height: auto;
    }
    .runarea {
      grid-column: 1;
      grid-row: 1;
      height: calc(var(--grid-h) - 2 * var(--space-4) - var(--strip));
    }
  }
</style>
