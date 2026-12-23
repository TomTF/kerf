<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../lib/components/Button.svelte';
  import ConsolePanel from '../lib/components/ConsolePanel.svelte';
  import JobPanel from '../lib/components/JobPanel.svelte';
  import ProbeFlow from '../lib/components/ProbeFlow.svelte';
  import ProbePanel from '../lib/components/ProbePanel.svelte';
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
  import { hasThc } from '../lib/machine-limits';
  import { nav } from '../lib/nav.svelte';
  import { formatMm } from '../lib/machine-format';
  import SpotTarget from '../lib/components/SpotTarget.svelte';
  import { m } from '../lib/i18n/i18n.svelte';
  import { zeroing } from '../lib/zeroing.svelte';
  import { setup } from '../lib/setup-state.svelte';
  import { profiles } from '../lib/profile/profile.svelte';
  import { phase } from '../lib/phase-state.svelte';
  import { finish } from '../lib/finish-state.svelte';
  import { sheetForm } from '../lib/sheet-form.svelte';
  import { holeSetup } from '../lib/hole-setup.svelte';
  import { probeHole } from '../lib/probe-hole.svelte';

  let { onsimulate, ondraw, onsheet }: { onsimulate: () => void; ondraw: () => void; onsheet: () => void } = $props();

  /**
   * Direction D1 (Design-Konzept 12): wide screens show three zones without frames, the steps (or
   * the phase card), the picture of the step and position with the jog pad. Narrow screens
   * (1024 × 768, M5) show the steps and the picture as two tabs at the left, position and jog pad
   * fixed at the right.
   */
  type Tab = 'flow' | 'job';
  const SPLIT_TABS: Tab[] = ['flow', 'job'];
  /**
   * THC, inputs and console: for checking and fault finding, not part of a normal cut. One quiet
   * button above the position opens them as a page over the steps (over the run display's side
   * while a job runs).
   */
  type Tool = 'thc' | 'inputs' | 'console';
  const TOOLS = $derived<Tool[]>(hasThc() ? ['thc', 'inputs', 'console'] : ['inputs', 'console']);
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
  const previewTab = new URLSearchParams(isTauri ? '' : location.search).get('tab');
  let tab = $state<Tab>(previewTab === 'job' ? 'job' : 'flow');
  /** The tools page, open on one of its tabs, or closed. */
  let tools = $state<Tool | null>(untrack(() => TOOLS).includes(previewTab as Tool) ? (previewTab as Tool) : null);
  /** The operator asked for the page without a connection (a preview tab): no start card. */
  let manual = $state(previewTab !== null);
  let wasConnected = machine.link === 'connected';
  $effect(() => {
    const now = machine.link === 'connected';
    if (now && !wasConnected) manual = false;
    wasConnected = now;
  });
  const startCard = $derived(!manual && showStartCard(machine.link, machine.reconnect));

  /** The start card's "Mit Maschine verbinden …": the address is typed in Einstellungen. */
  const askAddress = () => (nav.settings = 'address');
  // The job progress in the status bar was tapped: the job's picture (always in view on a wide screen).
  $effect(() => {
    if (!nav.jobTab) return;
    nav.jobTab = false;
    manual = true;
    tab = 'job';
    tools = null;
  });

  /** Narrow and no run display: steps and picture as tabs at the left, position and jog pad at the right. */
  const split = $derived(narrow && !job.runDisplay);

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
  // Step 1 shows the inputs for triggered limit switches: the tools page opens on them.
  $effect(() => {
    if (!setup.inputsOpen) return;
    tools = 'inputs';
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
    ...(profiles.active.equipment.ohmic ? [{ id: 'ohmic', label: t.ohmic, short: t.short.ohmic, on: st?.pins.toolsetter }] : []),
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
  /** Inputs that are on: a dot on the tools button and on their tab. */
  const activeInputs = $derived(inputs.filter((i) => i.on).map((i) => i.short));
</script>

{#if startCard}
  <StartCard {ondraw} onaddress={askAddress} />
{:else}
<div class="banners">
{#if machine.reconnect}
  <!-- One compact line, so the job panel below stays in view. -->
  <div class="banner loss k-down" role="status">
    <strong>{lossText(machine.reconnect)}</strong>
    {#if machine.targetKind === 'controller'}<span class="note">{lossNote()}</span>{/if}
    <span class="banner-actions">
      <Button variant="primary" disabled={machine.reconnect.inSeconds === 0} onclick={() => machine.retryNow()}>{t.connectNow}</Button>
    </span>
  </div>
{/if}
{#if alarmBanner}
  <div class="banner severe k-down" role="alert">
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
  {#if probeHole.flow}
    <!-- The test hole for the laser offset (11.9) takes the place of the steps while it is open. -->
    <ProbeFlow />
  {:else if interrupted}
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
      {#if i.id === (profiles.active.equipment.ohmic ? 'ohmic' : 'probe')}
        <!-- A check of the float switch, not a set-up step: it sets nothing. -->
        <li class="test">
          <Button variant="quiet" disabled={!!setup.current.test} onclick={() => setup.testProbe()}><span class="moves-dot"></span>{profiles.active.equipment.ohmic ? m().settings.probe.test : t.testProbe}</Button>
          <span class="testsub">{setup.current.test ?? (profiles.active.equipment.ohmic ? m().settings.probe.testHint : t.testSub)}</span>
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
{#snippet toolsLink()}
  <button
    type="button"
    class="toolslink"
    aria-expanded={!!tools}
    onclick={() => (tools = tools ? null : activeInputs.length ? 'inputs' : TOOLS[0]!)}
  >
    {#if activeInputs.length}<span class="dot" aria-hidden="true"></span>{/if}{hasThc() ? t.tools.open : t.tools.openNoThc}<span aria-hidden="true">›</span>
  </button>
{/snippet}
{#snippet toolsPage(open: Tool)}
  <section class="tools" aria-label={hasThc() ? t.tools.title : t.tools.titleNoThc}>
    <div class="toolshead">
      <div class="tabs seg" role="tablist">
        {#each TOOLS as id (id)}
          <button type="button" role="tab" aria-selected={open === id} class:sel={open === id} onclick={() => (tools = id)}>
            {t.tabs[id]}{#if id === 'inputs' && activeInputs.length}<span class="dot" aria-hidden="true"></span>{/if}
          </button>
        {/each}
      </div>
      <Button variant="quiet" onclick={() => (tools = null)}>{t.tools.close}</Button>
    </div>
    <div class="panel" role="tabpanel" aria-label={t.tabs[open]}>
      {#if open === 'inputs'}
        <SpotTarget id="inputs">{@render inputList()}</SpotTarget>
      {:else if open === 'thc'}
        <ThcPanel />
      {:else}
        <ConsolePanel locked={busy} />
      {/if}
    </div>
  </section>
{/snippet}
<!-- The picture of the step: the job on the sheet, the free shape, the hole pattern or the test hole. -->
{#snippet picture()}
  {#if probeHole.flow}
    <ProbePanel />
  {:else if formView}
    <FormPanel />
  {:else if holesView}
    <HoleJobPanel />
  {:else}
    <JobPanel {onsimulate} />
  {/if}
{/snippet}
{#snippet positionAndJog()}
  <section class="posjog" aria-label={t.position}>
    {@render toolsLink()}
    <!-- Work values large; machine values and the per-axis zero only under "Achsen einzeln nullen". -->
    <div class="dro" class:offsets>
      {#if offsets}
        <span class="head" aria-hidden="true"></span><span class="head" aria-hidden="true">{t.work}</span><span class="head" aria-hidden="true">{t.mach}</span><span class="head" aria-hidden="true"></span>
      {/if}
      {#each axes as ax (ax.name)}
        <span class="name">{ax.name}</span>
        <span class="mono work" class:none={ax.work === undefined || machine.stale}>{formatMm(ax.work)}</span>
        {#if offsets}
          <span class="mono mach" class:none={ax.mach === undefined || machine.stale}>{formatMm(ax.mach)}</span>
          <!-- One axis alone: an expert action. A wrong tap offers "Rückgängig" in the notice bar. -->
          <Button
            variant="secondary"
            disabled={!zeroOk || (ax.id !== 'z' && !!phase.cornerLock)}
            label={t.zeroAxis(ax.name)}
            onclick={() => zeroing.zero([ax.id])}>{t.zero}</Button
          >
        {/if}
      {/each}
    </div>
    <div class="drofoot">
      {#if !offsets}<span class="unit">{t.workUnit}</span>{/if}
      {@render manualToggle()}
    </div>
    <div class="jog"><JogPad enabled={ready} reason={jogReason ?? ''} tight={bannered} /></div>
  </section>
{/snippet}

<div class="grid" class:running={job.runDisplay} class:split class:tight={bannered} class:withtools={!!tools}>
  {#if job.runDisplay}
    <!-- While the job runs, jogging and zeroing are locked: the run display takes the whole width. -->
    <div class="runarea"><RunView showArc={tools !== 'thc'} /></div>
    {#if tools}
      <div class="col">{@render toolsPage(tools)}</div>
    {:else}
      <div class="runlink">{@render toolsLink()}</div>
    {/if}
  {:else if split}
    <section class="side" aria-label={tools ? t.tools.title : SPLIT_TABS.map((id) => t.tabs[id]).join(', ')}>
      {#if tools}
        {@render toolsPage(tools)}
      {:else}
        <div class="tabs seg" role="tablist">
          {#each SPLIT_TABS as id (id)}
            <button type="button" role="tab" aria-selected={tab === id} class:sel={tab === id} onclick={() => (tab = id)}>{t.tabs[id]}</button>
          {/each}
        </div>
        <div class="panel" role="tabpanel" aria-label={t.tabs[tab]}>
          {#if tab === 'flow'}{@render phaseCard()}{:else}{@render picture()}{/if}
        </div>
      {/if}
    </section>
    <!-- Beside the panel, fixed: nothing scrolls under the jog pad. -->
    <div class="col fixed">{@render positionAndJog()}</div>
  {:else}
    <!-- The phase card reaches down to the status bar: Start or the way on sits at the bottom. -->
    <div class="col fill">{#if tools}{@render toolsPage(tools)}{:else}{@render phaseCard()}{/if}</div>
    <section class="picture" aria-label={t.tabs.job}>{@render picture()}</section>
    <div class="col">{@render positionAndJog()}</div>
  {/if}
</div>
<!-- "Nächstes Blech" from Fertig: its start dialog over the Fertig card (M8). -->
{#if finish.view}<NextSheetDialog />{/if}
{/if}

<style>
  /* Three zones without frames (D1): steps, the picture of the step, position and jog pad. */
  .grid {
    position: relative;
    flex: 1;
    padding: var(--space-5) var(--space-6);
    display: grid;
    grid-template-columns: minmax(340px, 1.05fr) minmax(280px, 1fr) minmax(300px, 330px);
    grid-template-rows: minmax(0, 1fr);
    align-items: start;
    gap: var(--space-6);
    min-height: 0;
    /* Each column scrolls on its own when banners take room: Start never slides below the status bar. */
    overflow: hidden;
  }
  @media (min-width: 1600px) {
    .grid {
      grid-template-columns: minmax(420px, 1.1fr) minmax(360px, 1.2fr) minmax(320px, 380px);
    }
  }
  /* Low screens (1280 × 720), or a banner above: tighter, so everything fits without scrolling. */
  @media (max-height: 760px) {
    .grid {
      padding-top: var(--space-3);
      padding-bottom: var(--space-3);
    }
  }
  .grid.tight {
    padding-top: var(--space-3);
    padding-bottom: var(--space-3);
  }
  .grid.tight .dro {
    row-gap: 0;
  }
  .col,
  .picture {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
    min-height: 0;
    max-height: 100%;
    align-self: stretch;
    overflow-x: hidden;
    overflow-y: auto;
    /* Thin, without arrow keys: a column that lacks a few pixels shows no heavy bar (Review-D1 14);
       on the touch screen it scrolls with a swipe. */
    scrollbar-width: thin;
    scrollbar-color: var(--border-strong) transparent;
  }
  /* Room for the tools button, which stands out by its padding: without it the column could be
     pushed sideways, and its left edge was cut off. */
  .col {
    padding-right: var(--space-2);
    margin-right: calc(-1 * var(--space-2));
  }
  .col > :global(*),
  .picture > :global(*) {
    flex: none;
  }
  /* The phase card, the picture and the tools page fill their zone. */
  .col > :global(.workflow),
  .col > :global(.interrupted),
  .col > :global(.finished),
  .col > :global(.tools),
  .picture > :global(*) {
    flex: 1 1 auto;
  }
  /* A tab, another phase card or the tools page appears (concept 11.11). */
  .panel > :global(*),
  .col.fill > :global(*),
  .picture > :global(*) {
    animation: k-enter 220ms var(--ease-out);
  }
  /* Position and jog pad: never scroll, the jog pad keeps its place. */
  .posjog {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  /* "THC · Eingänge · Konsole ›": a text button at the top right, a full touch target. */
  .toolslink {
    align-self: flex-end;
    min-height: var(--touch);
    margin: calc(-1 * var(--space-2)) calc(-1 * var(--space-2)) 0 0;
    padding: 0 var(--space-2);
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--text-2);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .toolslink[aria-expanded='true'],
  .toolslink:active {
    background: var(--button-quiet);
    color: var(--text);
  }
  /* While a job runs: at the top left, over the run display's corner (the overview sits top right). */
  .runlink {
    position: absolute;
    top: var(--space-3);
    left: var(--space-6);
    z-index: 2;
  }
  .runlink .toolslink {
    margin: var(--space-2) 0 0 var(--space-2);
    background: color-mix(in srgb, var(--bg) 80%, transparent);
  }
  .dro {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    align-items: baseline;
    column-gap: var(--space-3);
    row-gap: var(--space-1);
  }
  .dro.offsets {
    grid-template-columns: 20px minmax(0, 1fr) 76px auto;
    align-items: center;
  }
  .drofoot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: calc(-1 * var(--space-2));
  }
  .drofoot .unit {
    font-size: 13px;
    color: var(--text-muted);
  }
  /* "Achsen einzeln nullen": a text button, a full touch target. */
  .manual {
    min-height: var(--touch);
    margin-right: calc(-1 * var(--space-2));
    margin-left: auto;
    padding: 0 var(--space-2);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--text-2);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .manual[aria-expanded='true'] {
    color: var(--text);
  }
  .manual .chev {
    font-size: 16px;
  }
  /* In place of "Achsen einzeln nullen" while a job is interrupted: the lock in amber, the words calm. */
  .zlock {
    min-height: var(--touch);
    margin-left: auto;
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
  .jog {
    margin-top: var(--space-2);
  }
  .name {
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .dro :global(.btn) {
    padding-inline: var(--space-3);
  }
  .dro .head {
    font-size: 13px;
    color: var(--text-muted);
    text-align: right;
  }
  .work {
    font-size: 36px;
    line-height: 1.15;
    font-weight: 700;
    text-align: right;
  }
  @media (max-height: 780px) {
    .work {
      font-size: 30px;
    }
  }
  /* With the per-axis zero open the row has four columns: the work value gets smaller. */
  .dro.offsets .work {
    font-size: 24px;
  }
  .none {
    color: var(--text-muted);
  }
  .mach {
    font-size: 15px;
    color: var(--text-2);
    text-align: right;
  }
  /* The tools page: its tabs and "Schließen" on one line, the tab below. */
  .tools {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-height: 0;
  }
  .toolshead {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .toolshead .tabs {
    flex: 1;
  }
  .panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .panel > :global(.spot:has(.inputs)) {
    overflow-y: auto;
  }
  /* "Schwimmer prüfen" under the float switch line: the button, its note beside it. */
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
  .inputs {
    list-style: none;
    margin: 0;
    /* Room for the ring of an active LED: the scrolling panel clips what reaches past its edge. */
    padding: 0 0 0 3px;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: 15px;
    line-height: 1.35;
  }
  .inputs li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 36px;
  }
  /* Colour only on the LED and the word, so the rows don't outshout the banner. */
  .inputs li.on {
    color: var(--text);
    font-weight: 600;
  }
  .inputs li.on .val {
    color: var(--warn);
  }
  .led {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--rim);
  }
  .on .led {
    background: var(--warn-fill);
    box-shadow: inset 0 0 0 1px var(--warn), 0 0 0 3px color-mix(in srgb, var(--warn) 35%, transparent);
  }
  .val {
    margin-left: auto;
    color: var(--text-muted);
  }
  /* Active inputs: a dot on the tools button and on their tab. */
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--warn-fill);
    box-shadow: inset 0 0 0 1px var(--warn);
    vertical-align: middle;
  }
  .tabs .dot {
    margin-left: var(--space-2);
  }
  /* While a job runs, the run display takes the whole width; the tools page, when open, beside it. */
  .grid.running {
    grid-template-columns: minmax(0, 1fr);
  }
  .grid.running.withtools {
    grid-template-columns: minmax(0, 1fr) minmax(340px, 400px);
  }
  .runarea {
    align-self: stretch;
    min-height: 0;
  }
  /* Narrow screens (1024 × 768, M5): steps and picture as tabs at the left, position and jog pad
     fixed at the right. */
  .side {
    align-self: stretch;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  @media (max-width: 1180px) {
    .grid {
      grid-template-columns: minmax(0, 1fr) 300px;
      padding: var(--space-4) var(--space-5);
      gap: var(--space-5);
    }
    .grid.running.withtools {
      grid-template-columns: minmax(0, 1fr) 340px;
    }
    .work {
      font-size: 30px;
    }
  }
  /* "Ablauf", "Unterbrochen" or "Fertig" in the panel. */
  .panel > :global(.workflow),
  .panel > :global(.interrupted),
  .panel > :global(.finished) {
    flex: 1 1 auto;
  }
  /* A flex column, so the banners keep their margins. */
  .banners {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
  }
  /* Calm by default (start lock is a normal state); red only for a real alarm. */
  .banner {
    margin: var(--space-3) var(--space-6) 0;
    padding: var(--space-2) var(--space-4);
    border-radius: var(--radius-m);
    background: var(--surface);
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
    border-left-color: var(--danger);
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
</style>
