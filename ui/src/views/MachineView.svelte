<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import ConnectionPanel from '../lib/components/ConnectionPanel.svelte';
  import ConsolePanel from '../lib/components/ConsolePanel.svelte';
  import JobPanel from '../lib/components/JobPanel.svelte';
  import ThcPanel from '../lib/components/ThcPanel.svelte';
  import WorkflowCard from '../lib/components/WorkflowCard.svelte';
  import JogPad from '../lib/components/JogPad.svelte';
  import RunView from '../lib/components/RunView.svelte';
  import StartCard from '../lib/components/StartCard.svelte';
  import { isTauri } from '../lib/backend';
  import { job } from '../lib/job/job.svelte';
  import type { Axis } from '../lib/jog';
  import { machine } from '../lib/machine.svelte';
  import { lossNote, lossText, showStartCard } from '../lib/connection';
  import { nav } from '../lib/nav.svelte';
  import { formatMm } from '../lib/machine-format';
  import SpotTarget from '../lib/components/SpotTarget.svelte';
  import { m } from '../lib/i18n/i18n.svelte';
  import { zeroing } from '../lib/zeroing.svelte';
  import { setup } from '../lib/setup-state.svelte';
  import { nextStep } from '../lib/setup';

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
   * "Ablauf" and the jog pad reach down to the status bar; the notice line sits under the job
   * panel at the right (see NoticeBar), whose bottom keeps the strip free.
   */
  let sideEl: HTMLElement | undefined = $state();
  let sideWidth = $state(0);
  $effect(() => {
    void sideWidth; // measured again when the panel changes its width (window, run display)
    const main = sideEl?.closest('main');
    nav.noticeLeft = sideEl && main ? Math.max(0, Math.round(sideEl.getBoundingClientRect().left - main.getBoundingClientRect().left)) : 0;
    return () => (nav.noticeLeft = 0);
  });

  const st = $derived(machine.status);
  /** A job may run on the controller; a detached SD job goes on after a reconnect, too. */
  const busy = $derived(job.busy);
  const jogReason = $derived(setup.jog);
  const ready = $derived(jogReason === null);
  /** A loaded rest job relies on the zero and rotation of the cut it continues; the edge flow holds it too. */
  const zeroOk = $derived(ready && !job.resumedAt && !setup.aligning);
  /** "Von Hand": the per-axis zero, folded away so it is not taken for "Z antasten". */
  let offsets = $state(false);

  /** Narrow screens stack the cards in one column (see the media query below). */
  let narrow = $state(false);
  $effect(() => {
    const q = matchMedia('(max-width: 1180px)');
    const on = () => (narrow = q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  });
  /**
   * One column has no room for the jog pad below the card while X/Y or Z is the step to do now:
   * then the pad sits inside that step, so jogging and its button stay in view together.
   */
  const jogInSetup = $derived(narrow && ['zero', 'zeroZ'].includes(nextStep(setup.current)?.id ?? ''));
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
  /**
   * A real alarm only: the start lock after power-on is the first step of "Ablauf" (it says why,
   * with "Nur entsperren" and triggered limit switches there), and the status bar says "Gesperrt".
   */
  const alarmBanner = $derived(machine.alarm !== null && !alarmInResult);
  /** A banner takes room above the cards: they get as tight as on a low screen, so they still fit. */
  const bannered = $derived(alarmBanner || machine.reconnect !== null);
  const axes = $derived(
    (['x', 'y', 'z'] as const).map((a) => ({ id: a as Axis, name: a.toUpperCase(), work: st?.wpos?.[a], mach: st?.mpos?.[a] })),
  );
  const inputs = $derived([
    { id: 'limitX', label: t.limit('X'), short: 'X', on: st?.pins.limitX },
    { id: 'limitY', label: t.limit('Y'), short: 'Y', on: st?.pins.limitY },
    { id: 'limitZ', label: t.limit('Z'), short: 'Z', on: st?.pins.limitZ },
    { id: 'probe', label: t.probe, short: t.short.probe, on: st?.pins.probe },
    { id: 'hold', label: t.hold, short: t.short.hold, on: st?.pins.hold },
  ]);
  /** The folded line: `X, Y aktiv`. */
  const activeInputs = $derived(inputs.filter((i) => i.on).map((i) => i.short));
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
  <div class="banner severe" role="alert">
    <strong>{machine.alarm}</strong>
    <span>{t.alarmNext}</span>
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
    {#snippet jogPad()}
      <JogPad enabled={ready} reason={jogReason ?? ''} tight />
    {/snippet}
    <WorkflowCard setup={setup.current} tight={bannered} jog={jogInSetup ? jogPad : undefined} {onsimulate} {onsheet} onthc={() => (tab = 'thc')} />
    <!-- Folded: the line names any input that is on (step 1 opens it for triggered limit switches). -->
    <SpotTarget id="inputs">
    <Card>
      <details class="fold" bind:open={setup.inputsOpen}>
        <summary>
          <span class="title">{t.inputs}</span>
          <span class="sum" class:on={activeInputs.length > 0}>{activeInputs.length ? `${activeInputs.join(', ')} ${t.active}` : t.noneActive}</span>
          <span class="chev" aria-hidden="true"></span>
        </summary>
        <ul class="inputs">
          {#each inputs as i (i.id)}
            <li class:on={i.on}><span class="led"></span>{i.label}<span class="val">{i.on ? t.active : '–'}</span></li>
            {#if i.id === 'probe'}
              <!-- A check of the float switch, not a set-up step: it sets nothing. -->
              <li class="test">
                <Button variant="quiet" disabled={!!setup.current.test} onclick={() => setup.testProbe()}><span class="moves-dot"></span>{t.testProbe}</Button>
                <span class="testsub">{setup.current.test ?? t.testSub}</span>
              </li>
            {/if}
          {/each}
        </ul>
      </details>
    </Card>
    </SpotTarget>
  </div>

  <div class="col">
    {#snippet manualToggle()}
      <button type="button" class="manual" aria-expanded={offsets} onclick={() => (offsets = !offsets)}>
        {t.manual}<span class="chev" aria-hidden="true">{offsets ? '▴' : '▾'}</span>
      </button>
    {/snippet}
    <Card title={t.position} aside={manualToggle}>
      <!-- One grid for heading and rows, so the columns line up. -->
      <div class="dro" class:offsets>
        <span class="head" aria-hidden="true"></span><span class="head" aria-hidden="true">{t.work}</span><span class="head" aria-hidden="true">{t.mach}</span>
        {#if offsets}<span class="head" aria-hidden="true"></span>{/if}
        {#each axes as ax (ax.name)}
          <span class="name">{ax.name}</span>
          <span class="mono work" class:none={ax.work === undefined || machine.stale}>{formatMm(ax.work)}</span>
          <span class="mono mach" class:none={ax.mach === undefined || machine.stale}>{formatMm(ax.mach)}</span>
          {#if offsets}
            <!-- One axis alone: an expert action. A wrong tap offers "Rückgängig" in the notice bar. -->
            <Button variant="quiet" disabled={!zeroOk} label={t.zeroAxis(ax.name)} onclick={() => zeroing.zero([ax.id])}>{t.zero}</Button>
          {/if}
        {/each}
      </div>
    </Card>
    {#if !jogInSetup}
      <Card title={t.jogCard}>
        <JogPad enabled={ready} reason={jogReason ?? ''} tight={bannered} />
      </Card>
    {/if}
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
        <JobPanel {onsimulate} />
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
  /* The strip below the job panel the notice line may cover (see App.svelte main, NoticeBar). */
  .grid {
    --strip: calc(var(--notice-h) - var(--space-2));
    flex: 1;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(340px, 1.05fr) minmax(300px, 0.95fr) minmax(360px, 1.1fr);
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
      grid-template-columns: minmax(340px, 500px) minmax(290px, 420px) minmax(360px, 1fr);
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
      padding-bottom: var(--space-3);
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
    padding-bottom: var(--space-3);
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
    grid-template-columns: 20px minmax(0, 1fr) 84px;
    align-items: center;
    column-gap: var(--space-3);
    row-gap: var(--space-2);
  }
  .dro.offsets {
    grid-template-columns: 20px minmax(0, 1fr) 84px auto;
  }
  /* "Von Hand" in the card head: quiet, a full touch target. */
  .manual {
    min-height: var(--touch);
    margin: calc(-1 * var(--space-3)) calc(-1 * var(--space-2)) calc(-1 * var(--space-3)) 0;
    padding: 0 var(--space-2);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--text-muted);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .manual .chev {
    font-size: 16px;
  }
  /* "Schwimmer prüfen" under the float switch line. */
  /* The button, its note below it. */
  .inputs li.test {
    gap: var(--space-3);
    padding-left: calc(14px + var(--space-3));
  }
  .inputs li.test .testsub {
    flex: 1;
    min-width: 0;
  }
  .inputs li.test :global(button) {
    flex: none;
    white-space: nowrap;
  }
  .testsub {
    font-size: 13px;
    line-height: 1.3;
    color: var(--text-muted);
  }
  /* Stops short of the strip: the notice line lies there, below the panel. */
  .side {
    align-self: stretch;
    margin-bottom: var(--strip);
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
  /* "Ablauf" gives way on low screens (its steps scroll inside, Start stays); the inputs below it stay. */
  .col > :global(.workflow) {
    flex: 0 1 auto;
    min-height: 300px;
  }
  .name {
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 700;
    color: var(--accent);
  }
  /* The quiet "Null": narrow, so the large work value keeps its room. */
  .dro :global(.btn) {
    padding-inline: var(--space-3);
  }
  .dro .head {
    font-size: 14px;
    color: var(--text-muted);
    text-align: right;
  }
  .work {
    font-size: 30px;
    line-height: 1.2;
    font-weight: 700;
    text-align: right;
  }
  /* Low screens: the rows a little closer, so the whole jog pad fits below. */
  @media (max-height: 780px) {
    .dro {
      row-gap: 0;
    }
    .work {
      font-size: 28px;
    }
  }
  /* With the per-axis zero open the row has a fourth column: the work value gets smaller. */
  .dro.offsets .work {
    font-size: 24px;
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
  /* The folded inputs: the line reads like a card title, with what is on beside it. */
  /* One line: the card is only as high as its touch target. */
  .col > :global(.spot:has(.fold)) > :global(.card) {
    padding-block: var(--space-1);
  }
  .fold summary {
    min-height: var(--touch);
    margin: 0;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    cursor: pointer;
    list-style: none;
  }
  .fold summary::-webkit-details-marker {
    display: none;
  }
  .fold .title {
    font-size: 14px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .fold .sum {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    color: var(--text-muted);
    text-align: right;
  }
  .fold .sum.on {
    color: var(--warn);
    font-weight: 600;
  }
  .fold .chev::after {
    content: '▾';
    color: var(--text-muted);
    font-size: 18px;
  }
  .fold[open] .chev::after {
    content: '▴';
  }
  /* Compact and capped, so "Ablauf" above keeps its room ("Ablauf" also closes it at its next step). */
  .fold[open] .inputs {
    margin-top: var(--space-2);
    max-height: 40vh;
    overflow-y: auto;
  }
  .inputs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
    line-height: 1.35;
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
  /* Narrow screens: the cards in one column, the panel beside them. Set up first, the jog pad
     right below it (the torch is jogged between its steps), then position and inputs. */
  @media (max-width: 1180px) {
    .grid {
      overflow-y: auto; /* the cards scroll as one column, the job panel stays */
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
    .col:nth-child(2) > :global(:nth-child(2)) {
      order: 1;
    }
    .col:nth-child(2) > :global(:first-child) {
      order: 2;
    }
    .col:first-child > :global(:nth-child(2)) {
      order: 3;
    }
    /* One column scrolls as a whole; "Ablauf" is at most as high as the screen, so Start stays
       in view below its steps (they scroll inside, the open one kept in view). */
    .col > :global(.workflow) {
      min-height: auto;
      max-height: calc(var(--grid-h) - 2 * var(--space-4));
    }
    /* Stays in view while the cards scroll; the height is the grid's below all banners, less
       its padding and the strip at the bottom, where the notice line lies. */
    .side {
      grid-column: 2;
      grid-row: 1 / span 4;
      align-self: start;
      position: sticky;
      top: 0;
      margin-bottom: 0;
      height: calc(var(--grid-h) - 2 * var(--space-4) - var(--strip));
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
      height: calc(var(--grid-h) - 2 * var(--space-4));
    }
  }
</style>
