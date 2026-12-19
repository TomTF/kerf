<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../lib/components/Button.svelte';
  import Card from '../lib/components/Card.svelte';
  import ConnectionPanel from '../lib/components/ConnectionPanel.svelte';
  import ConsolePanel from '../lib/components/ConsolePanel.svelte';
  import JobPanel from '../lib/components/JobPanel.svelte';
  import FormPanel from '../lib/components/FormPanel.svelte';
  import HoleJobPanel from '../lib/components/HoleJobPanel.svelte';
  import ThcPanel from '../lib/components/ThcPanel.svelte';
  import WorkflowCard from '../lib/components/WorkflowCard.svelte';
  import InterruptedCard from '../lib/components/InterruptedCard.svelte';
  import FinishedCard from '../lib/components/FinishedCard.svelte';
  import NextSheetDialog from '../lib/components/NextSheetDialog.svelte';
  import Icon from '../lib/components/Icon.svelte';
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
  import { phase } from '../lib/phase-state.svelte';
  import { finish } from '../lib/finish-state.svelte';
  import { sheetForm } from '../lib/sheet-form.svelte';
  import { holeSetup } from '../lib/hole-setup.svelte';

  let { onsimulate, ondraw, onsheet }: { onsimulate: () => void; ondraw: () => void; onsheet: () => void } = $props();

  type Tab = 'flow' | 'job' | 'thc' | 'inputs' | 'console' | 'conn';
  /**
   * Wide screens (M1): the side panel is the right column, "Einrichten" has its own; the inputs are
   * a tab, so they never push the steps down.
   */
  const SIDE_TABS: Tab[] = ['job', 'thc', 'inputs', 'console'];
  /**
   * Narrow screens (1024 × 768, M5): the side panel is the left column, "Ablauf" (or the phase
   * card) first; position and jog pad stay beside it. On both, "Verbindung" shows only when asked
   * for (the chip menu in the header, or no connection yet).
   */
  const SPLIT_TABS: Tab[] = ['flow', 'job', 'thc', 'inputs', 'console'];
  const NARROW = '(max-width: 1180px)';
  const t = $derived(m().machine);
  const narrowAtStart = typeof matchMedia !== 'undefined' && matchMedia(NARROW).matches;
  /** Narrow screens: two columns, see SPLIT_TABS and the media query below. */
  let narrow = $state(narrowAtStart);
  $effect(() => {
    const q = matchMedia(NARROW);
    const on = () => (narrow = q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  });
  // Browser preview only: `?tab=console` opens a tab (screenshots).
  const previewTab = new URLSearchParams(isTauri ? '' : location.search).get('tab') as Tab | null;
  let tab = $state<Tab>(previewTab ?? (machine.link !== 'connected' ? 'conn' : narrowAtStart ? 'flow' : 'job'));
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
      if (tab === 'conn' && !keepPreviewTab) tab = narrow ? 'flow' : 'job';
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
  // "Ändern" beside the laser offset: the connection tab, which holds the settings.
  $effect(() => {
    if (!nav.settingsTab) return;
    nav.settingsTab = false;
    manual = true;
    tab = 'conn';
  });
  // The job progress in the status bar was tapped.
  $effect(() => {
    if (!nav.jobTab) return;
    nav.jobTab = false;
    manual = true;
    tab = 'job';
  });

  /** Narrow and no run display: the side panel with "Ablauf" at the left, position and jog pad at the right. */
  const split = $derived(narrow && !job.runDisplay);
  const tabs = $derived.by<Tab[]>(() => {
    const base = split ? SPLIT_TABS : SIDE_TABS;
    return tab === 'conn' ? [...base, 'conn'] : base;
  });
  /** The tab shown: one the layout has no room for (e.g. "Ablauf" on a wide screen) falls back. */
  const shown = $derived<Tab>(tabs.includes(tab) ? tab : split ? 'flow' : 'job');

  /**
   * The cards beside the side panel reach down to the status bar; the notice line sits under the
   * side panel (see NoticeBar), whose bottom keeps the strip free.
   */
  let sideEl: HTMLElement | undefined = $state();
  let sideWidth = $state(0);
  $effect(() => {
    void sideWidth; // measured again when the panel changes its width (window, run display)
    void split;
    const main = sideEl?.closest('main');
    const s = sideEl?.getBoundingClientRect();
    const box = main?.getBoundingClientRect();
    nav.noticeLeft = s && box ? Math.max(0, Math.round(s.left - box.left)) : 0;
    nav.noticeRight = s && box && split ? Math.max(0, Math.round(box.right - s.right)) : 0;
    return () => {
      nav.noticeLeft = 0;
      nav.noticeRight = 0;
    };
  });

  const st = $derived(machine.status);
  /** A job may run on the controller; a detached SD job goes on after a reconnect, too. */
  const busy = $derived(job.busy);
  const jogReason = $derived(setup.jog);
  const ready = $derived(jogReason === null);
  /** The phase "Unterbrochen" decides the left column (rule 2); null in every other phase. */
  const interrupted = $derived(phase.interruption);
  const isInterrupted = $derived(phase.current === 'interrupted');
  const isFinished = $derived(phase.current === 'finished');
  // A job interrupted or finished on a narrow screen: its card is the first thing to see.
  $effect(() => {
    if ((isInterrupted || isFinished) && untrack(() => narrow)) tab = 'flow';
  });
  // Step 1 shows the inputs for triggered limit switches: they are a tab.
  $effect(() => {
    if (!setup.inputsOpen) return;
    tab = 'inputs';
    setup.inputsOpen = false;
  });
  /**
   * A loaded rest job relies on the zero and rotation of the cut it continues; the edge flow holds
   * it too, and an interrupted job locks it (phase.zeroLock, enforced in the machine store).
   */
  const zeroOk = $derived(ready && !setup.aligning && !phase.zeroLock);
  /** "Von Hand": the per-axis zero, folded away so it is not taken for "Z antasten". */
  let offsets = $state(false);
  // Locked: the per-axis zero folds away, its place says why.
  $effect(() => {
    if (phase.zeroLock) offsets = false;
  });

  const limitsActive = $derived(
    [st?.pins.limitX && 'X', st?.pins.limitY && 'Y', st?.pins.limitZ && 'Z'].filter(Boolean).join(', '),
  );
  /**
   * A real alarm only: the start lock after power-on is the first step of "Ablauf" (it says why,
   * with "Nur entsperren" and triggered limit switches there), and the status bar says "Gesperrt".
   * With a job interrupted its card says the alarm, the homing and the limit switches; the red
   * status bar stays.
   */
  const alarmBanner = $derived(machine.alarm !== null && !interrupted);
  /** A banner takes room above the cards: they get as tight as on a low screen, so they still fit. */
  const bannered = $derived(alarmBanner || machine.reconnect !== null);
  /** No X/Y zero (setup.noXY): Werkstück shows a dash (4a "Fahren", M10). */
  const noXY = $derived(setup.noXY);
  const axes = $derived(
    (['x', 'y', 'z'] as const).map((a) => ({
      id: a as Axis,
      name: a.toUpperCase(),
      work: noXY && a !== 'z' ? undefined : st?.wpos?.[a],
      mach: st?.mpos?.[a],
    })),
  );
  const inputs = $derived([
    { id: 'limitX', label: t.limit('X'), short: 'X', on: st?.pins.limitX },
    { id: 'limitY', label: t.limit('Y'), short: 'Y', on: st?.pins.limitY },
    { id: 'limitZ', label: t.limit('Z'), short: 'Z', on: st?.pins.limitZ },
    { id: 'probe', label: t.probe, short: t.short.probe, on: st?.pins.probe },
    { id: 'hold', label: t.hold, short: t.short.hold, on: st?.pins.hold },
  ]);
  /**
   * A free sheet shape being traced or checked (4a): the Job tab shows the shape large instead of
   * the job, until the step "Blech" is done.
   */
  const formView = $derived(
    !holeSetup.active && sheetForm.free && phase.current === 'setup' && !job.runDisplay && !(setup.current.steps.find((s) => s.id === 'sheet')?.done ?? true),
  );
  /**
   * A hole pattern (6b, M10, M10b): the Job tab shows the part with its reference while it is set
   * up and at Fertig, never a sheet corner.
   */
  const holesView = $derived(holeSetup.active && (phase.current === 'setup' || phase.current === 'finished') && !job.runDisplay);
  /** Inputs that are on: a dot on their tab. */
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
<!-- The phase card ("Einrichten", "Unterbrochen" or "Fertig"), position and jog pad: placed by the layout,
     in columns of their own (wide) or the phase card as a tab beside position and jog (narrow).
     The inputs are a tab on both. -->
{#snippet phaseCard()}
  {#if interrupted}
    <!-- Unterbrochen: where the job stopped and the way on, nothing of the set-up beside it. -->
    <InterruptedCard i={interrupted} {onsimulate} />
  {:else if isFinished}
    <!-- Fertig: the ways on and the cut, nothing of the set-up beside it. -->
    <FinishedCard {onsheet} />
  {:else}
    <WorkflowCard setup={setup.current} tight={bannered} head={!split} {onsimulate} {onsheet} />
  {/if}
{/snippet}
{#snippet inputList()}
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
{/snippet}
{#snippet manualToggle()}
  {#if phase.zeroLock}
    <!-- No zero while a job is interrupted: its rest needs this corner. -->
    <span class="zlock" role="status" aria-label="{t.zeroLocked}: {phase.zeroLock}"><Icon name="lock" size={16} />{t.zeroLocked}</span>
  {:else}
    <button type="button" class="manual" aria-expanded={offsets} onclick={() => (offsets = !offsets)}>
      {t.manual}<span class="chev" aria-hidden="true">{offsets ? '▴' : '▾'}</span>
    </button>
  {/if}
{/snippet}
{#snippet positionAndJog()}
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
          <Button
            variant="quiet"
            disabled={!zeroOk || (ax.id !== 'z' && !!phase.cornerLock)}
            label={t.zeroAxis(ax.name)}
            onclick={() => zeroing.zero([ax.id])}>{t.zero}</Button
          >
        {/if}
      {/each}
    </div>
  </Card>
  <Card title={t.jogCard}>
    <JogPad enabled={ready} reason={jogReason ?? ''} tight={bannered} />
  </Card>
{/snippet}

<div class="grid" class:running={job.runDisplay} class:split class:tight={bannered}>
  {#if job.runDisplay}
    <!-- While the job runs, jogging and zeroing are locked: the run display takes their place. -->
    <div class="runarea"><RunView /></div>
  {:else if !split}
    <!-- The phase card reaches down to the status bar: Start or the way on sits at the bottom. -->
    <div class="col fill">{@render phaseCard()}</div>
    <div class="col">{@render positionAndJog()}</div>
  {/if}

  <!-- `short`: the job tab shrinks to name and facts while the job runs (see JobPanel). -->
  <section
    class="side"
    class:short={job.runDisplay && shown === 'job'}
    aria-label={tabs.map((id) => t.tabs[id]).join(', ')}
    bind:this={sideEl}
    bind:clientWidth={sideWidth}
  >
    <div class="tabs" role="tablist">
      {#each tabs as id (id)}
        <button type="button" role="tab" aria-selected={shown === id} class:sel={shown === id} onclick={() => (tab = id)}>
          {t.tabs[id]}{#if id === 'inputs' && activeInputs.length}<span class="dot" aria-hidden="true"></span>{/if}
        </button>
      {/each}
    </div>
    <div class="panel" role="tabpanel" aria-label={t.tabs[shown]}>
      {#if shown === 'flow'}
        {@render phaseCard()}
      {:else if shown === 'inputs'}
        <SpotTarget id="inputs">{@render inputList()}</SpotTarget>
      {:else if shown === 'job' && formView}
        <FormPanel />
      {:else if shown === 'job' && holesView}
        <HoleJobPanel />
      {:else if shown === 'job'}
        <JobPanel {onsimulate} />
      {:else if shown === 'thc'}
        <ThcPanel />
      {:else if shown === 'console'}
        <ConsolePanel locked={busy} />
      {:else}
        <ConnectionPanel start={wantsAddress ? 'controller' : undefined} />
      {/if}
    </div>
  </section>
  {#if split}
    <!-- Beside the panel, fixed: nothing scrolls under the jog pad. -->
    <div class="col fixed">{@render positionAndJog()}</div>
  {/if}
</div>
<!-- "Nächstes Blech" from Fertig: its start dialog over the Fertig card (M8). -->
{#if finish.view}<NextSheetDialog />{/if}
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
  /* In place of "Achsen einzeln nullen" while a job is interrupted: the lock in amber, the words calm. */
  .zlock {
    min-height: var(--touch);
    margin: calc(-1 * var(--space-3)) 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 14px;
    font-weight: 600;
    color: var(--text-2);
  }
  .zlock :global(svg) {
    color: var(--warn);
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
  /* The phase card reaches down to the status bar: Start or the way on sits at the bottom; its
     steps scroll inside on a low screen. */
  .col.fill {
    align-self: stretch;
  }
  .col > :global(.workflow),
  .col > :global(.interrupted),
  .col > :global(.finished) {
    flex: 1 1 auto;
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
  /* Narrow screens (1024 × 768, M5): the side panel with "Ablauf" first at the left, position and
     jog pad fixed at the right; the notice line lies under the panel only. */
  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: minmax(0, 1fr) 300px;
      padding: var(--space-4) var(--space-5);
      gap: var(--space-4);
    }
    /* The run display needs the room more than the job panel beside it. */
    .grid.running {
      grid-template-columns: minmax(380px, 1.4fr) minmax(340px, 1fr);
    }
    .runarea {
      grid-column: 1;
    }
  }
  /* "Ablauf", "Unterbrochen" or "Fertig" in the panel: the panel is their frame, no second card inside. */
  .panel > :global(.workflow),
  .panel > :global(.interrupted),
  .panel > :global(.finished) {
    flex: 1 1 auto;
  }
  .panel > :global(.workflow > .card),
  .panel > :global(.interrupted > .card),
  .panel > :global(.finished > .card) {
    padding: 0;
    border: none;
    background: transparent;
  }
  .panel > :global(.spot:has(.inputs)) {
    overflow-y: auto;
  }
  .panel .inputs {
    gap: var(--space-2);
    font-size: 15px;
  }
  .panel .inputs li {
    min-height: 36px;
  }
  /* Active inputs: a dot on their tab. */
  .tabs .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-left: var(--space-2);
    border-radius: 50%;
    background: var(--warn);
    vertical-align: middle;
  }
</style>
