<script lang="ts">
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { motion } from '../motion';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import Icon from './Icon.svelte';
  import PartStep from './PartStep.svelte';
  import SheetStep from './SheetStep.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import StartBox from './StartBox.svelte';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { planSummary, sheetSubtitle } from '../job/sheet-job';
  import { sheetPlan, sheetReason, takeSheet } from '../job/take-sheet';
  import { num } from '../i18n/format';
  import { dataName, m } from '../i18n/i18n.svelte';
  import { nextStep, stepName, type Setup, type SetupStep, type StepId } from '../setup';
  import { holeSetup } from '../hole-setup.svelte';
  import { setup as live } from '../setup-state.svelte';
  import { ring, spot } from '../spot.svelte';
  import { drillMarks, drillText } from '../drill-marks.svelte';

  /**
   * "Einrichten" (Design-Konzept M1, M4, M5, M6): four numbered steps from the homing to Start.
   * Only the step to do now is open, with what it does and the one accent button; a done step is
   * one line with "Nochmal" (the job: "Anderer"), a later one a line with its state. The cut
   * voltage is always one line with its button ("Auf 127 V") and what it does. Start sits at the
   * bottom and stays in view: the steps scroll above it. A later step in red or amber sits right
   * above Start, so a low screen never hides it.
   * When the steps do not fit, the done steps before the open one fold into one line
   * ("Referenzfahrt, Job ✓ · Öffnen", Design-Konzept 4a "Platz"), then what the steps do gives way
   * (the cut voltage keeps it while it is the step to do now), then the steps waiting after the
   * open one fold into one line too ("Danach: Schneidspannung ›"): nothing is cut off.
   * `setup` comes from setupSteps (the view passes the live state). `tight`: a banner takes room
   * above. `head`: false leaves the title out (the tab "Ablauf" names it). `onsimulate` opens the
   * preview, `onsheet` Schneiden. `start`: false leaves Start out (render tests).
   */
  let {
    setup,
    tight = false,
    head = true,
    onsimulate = () => {},
    onsheet = () => {},
    start = true,
  }: {
    setup: Setup;
    tight?: boolean;
    head?: boolean;
    onsimulate?: () => void;
    onsheet?: () => void;
    start?: boolean;
  } = $props();

  const mt = $derived(m().machine);
  const t = $derived(mt.setup);
  /** A step's name: "Teil" in place of "Blech" for a hole pattern (6b). */
  const name = (id: StepId) => stepName(id, holeSetup.active);
  const next = $derived(nextStep(setup));
  let confirming = $state(false);

  /** Steps the operator opened besides the next one; they fold again when the next step changes. */
  let opened = $state<StepId[]>([]);
  /** "Anderer": the job step shows the ways to load another job. */
  let choosing = $state(false);
  /** "Ohne Verbindung schneiden" asks first. */
  let askWithout = $state(false);
  /**
   * How much gives way so the steps fit (see the comment above): 0 nothing, 1 the done steps fold,
   * 2 what the steps do goes too, 3 the waiting steps fold. `unfold`, `unfoldLater`: the operator
   * opened the folded line.
   */
  let squeeze = $state(0);
  let unfold = $state(false);
  let unfoldLater = $state(false);
  /** The list's height when it last had to give way: more room tries again. */
  let squeezedAt = 0;
  let lastNext: StepId | null | undefined;
  $effect(() => {
    const id = next?.id ?? null;
    if (lastNext !== undefined && id !== lastNext) {
      opened = [];
      unfold = false;
      unfoldLater = false;
      squeeze = 0;
    }
    lastNext = id;
  });
  // Another job loaded: the choice is made.
  $effect(() => {
    void job.program;
    choosing = false;
  });
  // A place pointed to a point of the sheet (the preview's next step, a ring): open the step once,
  // so its button shows. Only a new ring opens it: a step folded again stays folded.
  $effect(() => {
    const id = spot.id;
    const step: StepId | null = id === 'home' ? 'home' : id === 'zero' || id === 'zeroZ' || id === 'frame' ? 'sheet' : null;
    if (!step) return;
    untrack(() => {
      if (step !== next?.id && !opened.includes(step)) opened = [...opened, step];
    });
  });
  /** The list scrolls inside on a low screen: the step to do now is kept in view there. */
  let list: HTMLOListElement | undefined = $state();
  function keepNext() {
    const el = list?.querySelector<HTMLElement>('.step.next');
    if (!list || !el) return;
    // The folded done line stays at the top (sticky): the step's head goes below it.
    const stuck = list.querySelector<HTMLElement>('.step.fold')?.offsetHeight ?? 0;
    const top = el.offsetTop - list.offsetTop - stuck;
    // Its head first: when the step is higher than the list, the head stays in view.
    if (top < list.scrollTop || el.offsetHeight > list.clientHeight) list.scrollTop = top;
    else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + el.offsetHeight - list.clientHeight;
  }
  $effect(() => {
    void next?.id;
    void opened.length;
    keepNext();
  });
  /** The list is higher than its room (it scrolls): only then the shade at its edges. */
  let overflows = $state(false);
  /** More steps lie below the list's edge: it fades out there, so a cut row reads as "scrolls". */
  let below = $state(false);
  function edge() {
    if (list) below = list.scrollTop + list.clientHeight < list.scrollHeight - 1;
  }
  /** Measured after each change of the steps: gives way one more level while the list overflows. */
  function fit() {
    if (!list) return;
    const over = list.scrollHeight > list.clientHeight + 1;
    overflows = over;
    edge();
    if (squeeze < 3 && over) {
      squeeze += 1;
      squeezedAt = list.clientHeight;
    } else if (squeeze > 0 && list.clientHeight > squeezedAt + 40) squeeze = 0;
  }
  $effect(() => {
    void setup;
    void squeeze;
    void unfold;
    void unfoldLater;
    void opened.length;
    void choosing;
    fit();
  });
  // The list gets lower (a banner above) or higher, or a step in it grows or shrinks (its text
  // comes late, a box opens): the step stays in view, it fits again, and the fade below is right.
  $effect(() => {
    const el = list;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      fit();
      keepNext();
    });
    const watch = (changes: MutationRecord[] = []) => {
      for (const ch of changes) ch.removedNodes.forEach((n) => n instanceof Element && ro.unobserve(n));
      for (const c of el.children) ro.observe(c);
    };
    ro.observe(el);
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(el, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  });

  /** Start in its open look was tapped: to the first open step, its button ringed where it has one. */
  function toOpen() {
    const id = next?.id;
    if (!id) return;
    keepNext();
    if (id === 'home') ring('home');
    else if (id === 'sheet') {
      const now = setup.sheet.parts.find((p) => p.now);
      if (now?.id === 'corner') ring('zero');
      else if (now?.id === 'surface') ring('zeroZ');
      else if (now?.id === 'outline') ring('frame');
    }
  }

  const isOpen = (id: StepId) => id !== 'thc' && (id === next?.id || opened.includes(id));
  /** The done steps before the open one, folded into one line while there is no room. */
  const folded$ = $derived.by(() => {
    // With every step done, a step opened by hand ("Neu setzen", "Bohrpunkte markieren ›") takes the next one's place.
    const anchor = next ?? setup.steps.find((st) => opened.includes(st.id));
    if (squeeze === 0 || unfold || !anchor) return [];
    const at = setup.steps.indexOf(anchor);
    const before = setup.steps.slice(0, at);
    return before.length > 1 && before.every((st) => st.done && !opened.includes(st.id)) ? before.map((st) => st.id) : [];
  });
  /**
   * Folded later steps in red or amber sit above Start instead of in the list, with the folded
   * steps after them (the cut voltage with its button), so the numbers stay in order.
   */
  const flagged = (st: SetupStep) => st.id !== 'thc' && !st.done && !isOpen(st.id) && (st.bad || st.warn);
  const firstFlag = $derived(setup.steps.findIndex((st) => flagged(st)));
  const isPinned = (st: SetupStep, i: number) => firstFlag >= 0 && i >= firstFlag && !st.done && !isOpen(st.id);
  const pinned = $derived(setup.steps.map((st, i) => ({ st, n: i + 1, i })).filter(({ st, i }) => isPinned(st, i)));
  /** The steps waiting after the open one, folded into one line while there is still no room. */
  const later$ = $derived.by(() => {
    if (squeeze < 3 || unfoldLater || !next) return [];
    const at = setup.steps.indexOf(next);
    return setup.steps
      .map((st, i) => ({ st, i }))
      // The cut voltage keeps its line with its button ("Auf 127 V", rule 3): it does not fold.
      .filter(({ st, i }) => i > at && st.id !== 'thc' && !st.done && !isOpen(st.id) && !isPinned(st, i))
      .map(({ st }) => st.id);
  });
  /**
   * A step with something half done that must stay in view (Design-Konzept 12.7): a drill tour
   * standing at a point, the marking run, the edge flow.
   */
  const busy = (id: StepId) =>
    id === 'sheet' && (drillMarks.at !== null || drillMarks.going !== null || drillMarks.marking || live.aligning);
  /** While the machine moves for a step, the other heads stay as they are. */
  const headsLocked = $derived(job.run === 'running' || drillMarks.going !== null);
  /**
   * Opens or closes a step by hand. Only one done step is open at a time: opening one folds the
   * other done ones, except one with something half done (12.7). The step to do now stays open.
   */
  function toggle(id: StepId) {
    if (opened.includes(id)) {
      opened = opened.filter((o) => o !== id);
      return;
    }
    const doneIds = new Set(setup.steps.filter((st) => st.done && !st.next).map((st) => st.id));
    opened = [...opened.filter((o) => !doneIds.has(o) || busy(o)), id];
  }
  // The drill area belongs to the open Blech step: folded, its marks leave the picture too.
  $effect(() => {
    if (drillMarks.open && !isOpen('sheet') && !busy('sheet')) untrack(() => (drillMarks.open = false));
  });

  function showInputs() {
    live.inputsOpen = true;
    ring('inputs');
  }

  /** The sheet in Schneiden, offered while no job is loaded. */
  const sheetSummary = $derived.by(() => {
    const plan = sheetPlan();
    return sheetSubtitle(dataName(plate.material), plate.thickness, plate.parts.length, plan ? planSummary(plan.gcode) : null);
  });
  const takeBlock = $derived(sheetReason());
  function take() {
    if (takeSheet()) onsimulate();
  }
  /** The first error of the file itself, for the job step (the preview shows where it is). */
  const firstError = $derived(job.errors.find((f) => (f.fix ?? 'sheet') === 'sheet' && !f.unprobed)?.text ?? null);
  const volts = (v: number) => num(v, 1);
</script>

<!-- A later step, folded: number, name and state (red or amber when so). -->
{#snippet folded(step: SetupStep, n: number)}
  <li class="step line later" aria-label={t.stepLabel(n, setup.steps.length, name(step.id), step.state)}>
    <span class="badge" aria-hidden="true">{n}</span>
    <span class="name">{name(step.id)}</span>
    <span class="state" class:warn={step.warn} class:bad={step.bad}>{step.state}</span>
  </li>
{/snippet}

<!--
  The cut voltage: one line, its button and what it does, also while a step before it is open.
  Without the THC a job that uses it asks before it cuts without the link (a THC that is on keeps its last set point).
-->
{#snippet thcLine(step: SetupStep, n: number)}
  {@const v = setup.thc}
  <!--
    Locked (THC on, a job on the machine): dashed with a lock (rule 1), never the blue "jetzt dran".
    It stays `next`, so the list scrolls to it and Start ("noch offen: Schneidspannung ›") leads there.
  -->
  <li
    class="step line thc"
    class:done={step.done}
    class:next={step.next}
    class:locked={!!step.reason}
    aria-label={t.stepLabel(n, setup.steps.length, t.steps.thc, step.reason ?? step.state)}
  >
    <span class="badge" aria-hidden="true">{step.done ? '✓' : n}</span>
    <span class="two">
      <span class="name">{t.steps.thc}</span>
      <span class="state" class:warn={step.warn}>{step.state}</span>
      <!-- The reason once, in the text column, so it never runs under the button (the state says what the THC has). -->
      {#if v?.offerSet && v.job !== null && (step.reason || squeeze < 2 || step.next)}<span class="why">{step.reason ?? t.thcWhy(volts(v.job))}</span>{/if}
    </span>
    {#if v?.offerSet && v.job !== null}
      <!-- Before its turn a quiet button (Review-D1 5): the step that is open has the one strong one. -->
      <Button variant={step.primary ? 'primary' : step.next ? 'secondary' : 'quiet'} size="s" state={step.reason ? 'locked' : 'ready'} onclick={() => void live.setThc()}
        >{t.thcSet(volts(v.job))}</Button
      >
    {:else if v?.offerWithout && !askWithout}
      <Button variant="quiet" onclick={() => (askWithout = true)}>{t.withoutThc}</Button>
    {/if}
    {#if v?.offerWithout && askWithout}
      <div class="ask">
        <ConfirmBox label={t.withoutThc} oncancel={() => (askWithout = false)}>
          <p>{t.withoutAsk}</p>
          <div class="pair even">
            <Button autofocus onclick={() => (askWithout = false)}>{m().common.cancel}</Button>
            <Button
              variant="warn"
              onclick={() => {
                askWithout = false;
                live.cutWithoutThc();
              }}>{t.withoutYes}</Button
            >
          </div>
        </ConfirmBox>
      </div>
    {/if}
  </li>
{/snippet}

<!-- The job step's body: the ways to load one, or the loaded job with its check and preview. -->
<!--
  A done step's state. The loaded job says "Name · Vorschau ✓ · 3 Hinweise": only the hints are amber,
  the name and the preview stay grey (Review M12 gebaut 4).
-->
{#snippet stateText(step: SetupStep)}
  {@const parts = step.id === 'job' && step.warn && !step.bad ? step.state.split(' · ') : []}
  {#if parts.length > 1}
    <span class="state">{parts.slice(0, -1).join(' · ')} · <span class="warn">{parts.at(-1)}</span></span>
  {:else}
    <span class="state" class:warn={step.warn} class:bad={step.bad}>{step.state}</span>
  {/if}
{/snippet}

{#snippet jobBody(step: SetupStep, variant: 'primary' | 'secondary' | 'quiet')}
  {#if setup.job.name === null || choosing}
    <p class="sub">{plate.parts.length ? sheetSummary : t.sub.job}</p>
    <!-- From the sheet in Schneiden when it has parts, else a file; the other way beside it. -->
    <div class="pair">
      {#if plate.parts.length}
        <Button {variant} disabled={!!takeBlock || !!step.reason} onclick={take}>{m().jobPanel.fromSheet}</Button>
        <Button variant="quiet" disabled={!!step.reason} onclick={() => live.pickFile()}>{t.openFile}</Button>
      {:else}
        <Button {variant} disabled={!!step.reason} onclick={() => live.pickFile()}>{t.openFile}</Button>
        <Button variant="quiet" disabled={!!step.reason} onclick={onsheet}>{t.arrange}</Button>
      {/if}
    </div>
    {#if takeBlock && plate.parts.length}<p class="why">{takeBlock}</p>{/if}
    <p class="why">{t.fileHint}</p>
    {#if plate.needsAck}
      <div class="ack">
        <span>{plate.warnText}</span>
        <Button variant="quiet" onclick={() => plate.ackWarnings()}>{m().jobPanel.seen}</Button>
      </div>
    {/if}
  {:else if step.done && !step.next}
    <!-- Done, opened by hand: the ways to another job as text (12.7); the loaded one is in the head. -->
    <div class="textacts">
      {#if plate.parts.length}
        <Button variant="text" size="s" disabled={!!takeBlock || !!step.reason} onclick={take}>{m().jobPanel.fromSheet} ›</Button>
      {:else}
        <Button variant="text" size="s" disabled={!!step.reason} onclick={onsheet}>{t.arrange} ›</Button>
      {/if}
      <Button variant="text" size="s" disabled={!!step.reason} onclick={() => live.pickFile()}>{t.openFile} ›</Button>
    </div>
    {#if takeBlock && plate.parts.length}<p class="why">{takeBlock}</p>{/if}
  {:else}
    <div class="jobrow">
      <strong class="jobname" title={setup.job.name}>{setup.job.name}</strong>
      <Button variant="quiet" disabled={!!step.reason} onclick={() => (choosing = true)}>{t.other}</Button>
    </div>
    {#if setup.job.cutAgain}
      <!-- "Weitere Teile aus diesem Blech": the job just cut would cut the same place again (rule 3). -->
      <div class="box" role="group" aria-label={m().machine.setup.cutAgain}>
        <p class="boxtext">{m().machine.setup.cutAgainBox}</p>
        <Button variant="primary" onclick={onsheet}>{m().machine.setup.cutAgainFix}</Button>
      </div>
    {:else if setup.job.onUsed}
      <!-- The job cuts into a locked area, or the corner moved since the areas were cut (S1). -->
      {@const moved = setup.job.onUsed === 'moved'}
      <div class="box" role="group" aria-label={moved ? m().machine.setup.usedMoved : m().machine.setup.onUsed}>
        <p class="boxtext">{moved ? m().machine.setup.usedMovedBox : m().machine.setup.onUsedBox}</p>
        <Button variant="primary" onclick={onsheet}>{m().machine.setup.usedFix}</Button>
      </div>
    {:else if setup.job.unprobed}
      <!-- The finding and its fix in one box (rule 3). -->
      <div class="box" role="group" aria-label={t.probeBox.what}>
        <p class="boxhead"><span class="warn-t">{t.probeBox.title}</span> {t.probeBox.what}</p>
        <p class="boxtext">{t.probeBox.text(setup.job.unprobed)}</p>
        <Button variant="primary" disabled={!!step.reason} onclick={() => live.addProbes()}>{t.probeBox.fix}</Button>
        <p class="boxor">{t.probeBox.or}</p>
      </div>
    {:else if step.bad && firstError}
      <!-- Another error of the file: the preview shows where it is. -->
      <p class="err">{firstError}</p>
      <Button {variant} onclick={onsimulate}>{t.view}</Button>
    {:else}
      <p class="sub">{t.sub.preview}</p>
      <Button {variant} disabled={!!step.reason} onclick={onsimulate}>{t.viewPreview}</Button>
    {/if}
  {/if}
{/snippet}

{#snippet count()}
  {#if confirming}
    {#if machine.targetKind === 'simulator'}<span class="count sim">{t.simAside}</span>{/if}
  {:else}
    <span class="count">{t.count(setup.done, setup.steps.length)}</span>
  {/if}
{/snippet}

<div class="workflow" class:tight class:squeeze2={squeeze >= 2}>
  <Card title={head ? (confirming ? t.startTitle : t.title) : undefined} aside={head ? count : undefined}>
    {#if !confirming}
      <ol class="steps" class:overflows class:below bind:this={list} onscroll={edge} in:fade={{ duration: motion(160) }}>
        {#each setup.steps as step, i (step.id)}
          {@const label = t.stepLabel(i + 1, setup.steps.length, name(step.id), step.state)}
          {@const variant = step.primary ? 'primary' : step.done && !step.next ? 'quiet' : 'secondary'}
          {#if folded$.includes(step.id)}
            {#if step.id === folded$[0]}
              <!-- No room: the done steps before the open one in one line (Design-Konzept 4a "Platz"). -->
              <li class="step line done fold" aria-label={folded$.map((id) => name(id)).join(', ')}>
                <span class="badge" aria-hidden="true">✓</span>
                <button type="button" class="toggle" aria-expanded="false" aria-label={t.showDone} onclick={() => (unfold = true)}>
                  <span class="name fold">{t.doneList(folded$.map((id) => name(id)).join(', '))}</span>
                  <span class="chev" aria-hidden="true"><Icon name="chevron-down" size={18} /></span>
                </button>
              </li>
            {/if}
          {:else if later$.includes(step.id)}
            {#if step.id === later$[0]}
              <!-- Still no room: the steps waiting after the open one in one line, a tap shows them. -->
              <li class="step line laterfold">
                <span class="badge" aria-hidden="true">{i + 1}</span>
                <Button variant="text" onclick={() => (unfoldLater = true)}>{t.laterList(later$.map((id) => name(id)).join(', '))} ›</Button>
              </li>
            {/if}
          {:else if step.id === 'thc'}
            <!-- Pinned above Start with the flagged steps before it, so the numbers stay in order. -->
            {#if !isPinned(step, i)}{@render thcLine(step, i + 1)}{/if}
          {:else if isOpen(step.id)}
            <li class="step" class:done={step.done} class:next={step.next} aria-label={label}>
              <span class="badge" aria-hidden="true">{step.done ? '✓' : i + 1}</span>
              {#if step.next}
                <div class="head">
                  <span class="name">{name(step.id)}</span>
                  <!-- The step to do now is the one surface: "jetzt dran" need not say it (Design-Konzept 12). -->
                  <span class="state" class:warn={step.warn} class:bad={step.bad}>{step.warn || step.bad ? step.state : ''}</span>
                </div>
              {:else}
                <!-- Opened by hand: the head is the switch, a chevron at the end (12.7). -->
                <button type="button" class="head toggle" aria-expanded="true" disabled={headsLocked} onclick={() => toggle(step.id)}>
                  <span class="two">
                    <span class="name">{name(step.id)}</span>
                    {@render stateText(step)}
                  </span>
                  <span class="chev" aria-hidden="true"><Icon name="chevron-up" size={18} /></span>
                </button>
              {/if}
              <div class="body" class:full={step.id !== 'home'}>
                {#if step.id === 'home'}
                  {#if step.note}
                    <p class="note">{step.note}</p>
                    <!-- The wiring comes first: showing the inputs is the step to do now. -->
                    <div class="showinputs"><Button variant="primary" onclick={showInputs}>{t.showInputs}</Button></div>
                  {:else if setup.unlock !== 'hidden' && machine.alarm === null}
                    <!-- Locked after power-on: what the start lock means, in place of a banner (an alarm has its own). -->
                    <p class="lock">{mt.startLockText}</p>
                  {:else}
                    <p class="sub">{step.done ? t.sub.home : t.sub.homeFirst}</p>
                  {/if}
                  <div class="pair" class:solo={setup.unlock === 'hidden'} class:again={step.done && !step.next}>
                    <SpotTarget id="home">
                      <Button {variant} size={step.done && !step.next ? 's' : 'm'} disabled={!!step.reason} onclick={() => live.home()}>
                        <span class="moves-dot"></span>{mt.home}
                      </Button>
                    </SpotTarget>
                    {#if setup.unlock !== 'hidden'}
                      <Button variant="quiet" disabled={setup.unlock === 'off'} onclick={() => live.unlock()}>{mt.unlock}</Button>
                    {/if}
                  </div>
                {:else if step.id === 'job'}
                  {@render jobBody(step, variant)}
                {:else if holeSetup.active}
                  <PartStep sheet={setup.sheet} />
                {:else}
                  <SheetStep sheet={setup.sheet} {onsheet} />
                {/if}
              </div>
            </li>
          {:else if step.done}
            <!-- Done: one line; the whole line opens it, a chevron at the end (12.7). -->
            <li class="step line" class:done={step.done} aria-label={label}>
              <span class="badge" aria-hidden="true">✓</span>
              <button type="button" class="toggle" aria-expanded="false" disabled={headsLocked} onclick={() => toggle(step.id)}>
                <span class="two">
                  <span class="name">{name(step.id)}</span>
                  {@render stateText(step)}
                </span>
                <span class="chev" aria-hidden="true"><Icon name="chevron-down" size={18} /></span>
              </button>
              {#if step.id === 'sheet' && drillMarks.offered}
                <!-- Optional help for start holes (M11): opens the step with the drill row open. -->
                {@const dt = drillText()}
                <button
                  type="button"
                  class="drills-link"
                  disabled={headsLocked}
                  onclick={() => {
                    drillMarks.open = true;
                    toggle(step.id);
                  }}
                  >{#if drillMarks.at !== null}<span class="go">{dt.name}: {dt.where(drillMarks.at + 1, drillMarks.points.length)} ›</span
                    >{:else}{#if !drillMarks.marked}<span class="q">{dt.closedAsk}</span>{' '}{/if}<span class="go"
                      >{drillMarks.marked ? dt.closedDone : dt.closedGo}</span
                    >{/if}</button
                >
              {/if}
            </li>
          {:else if !isPinned(step, i)}
            {@render folded(step, i + 1)}
          {/if}
        {/each}
      </ol>
    {/if}
    {#if (!confirming && pinned.length) || start}
      <!-- The start question takes the list's place at the top, not a box at the foot of an empty card. -->
      <div class="start" class:asking={confirming}>
        {#if !confirming && pinned.length}
          <!-- Later steps in red or amber: always in view, right above Start. -->
          <ol class="pinned">
            {#each pinned as { st, n } (st.id)}
              {#if st.id === 'thc'}{@render thcLine(st, n)}{:else}{@render folded(st, n)}{/if}
            {/each}
          </ol>
        {/if}
        {#if start}<StartBox bind:confirming flat onopen={toOpen} />{/if}
      </div>
    {/if}
  </Card>
</div>

<style>
  /* A head that opens or closes its step (12.7): the whole line, a chevron at the end, no button look. */
  .toggle {
    min-height: var(--touch);
    margin: 0;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .toggle:disabled {
    cursor: not-allowed;
  }
  .step.line > .toggle {
    grid-column: 2 / -1;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    column-gap: var(--space-2);
    padding-inline: 0;
  }
  .head.toggle {
    width: 100%;
    min-height: var(--touch);
    padding-inline: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
  }
  /* Name over state, as in the folded line, so opening a step does not move its words. */
  .toggle .two .state {
    text-align: left;
  }
  .head.toggle .name {
    font-size: 15px;
  }
  /* What a done step offers stands under its name, not under the badge. */
  .textacts,
  .textacts + .why {
    margin-left: calc(28px + var(--space-3));
  }
  .pair.again {
    justify-items: start;
  }
  .chev {
    flex: none;
    display: grid;
    place-items: center;
    width: 32px;
    color: var(--text-2);
  }
  /* Locked while the machine moves: the chevron fades, so the head does not look tappable. */
  .toggle:disabled .chev {
    color: var(--text-muted);
    opacity: 0.45;
  }
  .state .warn {
    color: var(--warn);
    font-weight: 600;
  }
  .toggle:active:not(:disabled) .chev {
    color: var(--text);
  }
  /* The ways to another job, as text under the opened done step. */
  .textacts {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-4);
  }
  .body .textacts :global(button) {
    padding-inline: 0;
  }
  /* "Startbohrungen? Bohrpunkte markieren ›" under a done Blech: quiet text, no button look (M11). */
  /* .line :global(button) pads every button of a done line; this one is text. */
  .line .drills-link {
    grid-column: 2 / -1;
    display: block;
    min-height: var(--touch);
    margin: 0;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  .drills-link .q {
    color: var(--text-muted);
  }
  .drills-link .go {
    font-weight: 600;
    color: var(--text-2);
  }
  /* Fills its column: the steps scroll inside when a low screen has no room, Start stays at the bottom. */
  .workflow {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .workflow > :global(.card) {
    flex: 1 1 auto;
    min-height: 0;
    gap: var(--space-2);
  }
  .count {
    font-size: 13px;
    color: var(--text-muted);
  }
  .count.sim {
    color: var(--sim);
    font-weight: 600;
  }
  .steps {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    /* Nothing in a step may scroll sideways: long lines wrap, locked buttons end in the cell. */
    overflow-x: hidden;
    scrollbar-color: var(--border-strong) transparent;
  }
  /* A shade at the edge where more steps lie out of view (it scrolls away at the end). */
  .steps.overflows {
    background:
      linear-gradient(var(--bg) 30%, transparent) top / 100% 24px no-repeat local,
      linear-gradient(transparent, var(--bg) 70%) bottom / 100% 24px no-repeat local,
      radial-gradient(farthest-side at 50% 0, var(--scroll-shade), transparent) top / 100% 10px no-repeat scroll,
      radial-gradient(farthest-side at 50% 100%, var(--scroll-shade), transparent) bottom / 100% 10px no-repeat scroll;
  }
  /* The open step's own background hides the shade: the rows fade out at the edge instead. */
  .steps.below {
    mask-image: linear-gradient(to bottom, #000 calc(100% - 40px), transparent);
  }
  /* A row keeps its height: with no room the list scrolls, the rows never squeeze into each other. */
  .steps > li {
    flex: none;
  }
  /* Number on the left; name and state, what it does, then its buttons. */
  .step {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    column-gap: var(--space-3);
    row-gap: 2px;
    padding: var(--space-2) 0;
    border-top: 1px solid var(--border);
  }
  .steps > .step:first-child {
    border-top: none;
  }
  /* The step to do now: framed, as in the mockups. */
  .step.next:not(.line) {
    margin: var(--space-1) 0;
    padding: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
  }
  .step.next:not(.line) + .step {
    border-top: none;
  }
  /* The folded done steps stay in view at the top while the list scrolls ("Öffnen" in reach). */
  .step.fold {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--bg);
  }
  /* A folded step: one line; a done one has its quiet button (48 px) at the end. */
  .step.line {
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: center;
    min-height: var(--touch);
    /* A two-line state must not touch the rule above or below. */
    padding: var(--space-2) 0;
  }
  /* The buttons at the end of the lines are all equally wide (11.5), the current step's too. */
  .step.line > :global(.btn) {
    min-width: 120px;
  }
  /* The folded waiting steps: their names on a quiet button that shows them. */
  .step.line.laterfold {
    grid-template-columns: 28px minmax(0, 1fr);
  }
  .laterfold :global(.btn) {
    justify-self: start;
    max-width: 100%;
  }
  /* A done step may take two lines for its state (a long job name), never "…". */
  .line .two .state {
    white-space: normal;
    overflow: visible;
  }
  /* A later step has no button: a short line, name and state side by side. */
  .step.line.later {
    grid-template-columns: 28px auto minmax(0, 1fr);
    column-gap: var(--space-3);
    min-height: 34px;
  }
  /* The cut voltage: what it does under its line. */
  .step.line.thc {
    row-gap: 0;
  }
  /* Its turn: the same surface as every step that is due (12.2 rule 2), not only a blue button. */
  .step.line.thc.next:not(.locked) {
    margin: var(--space-1) 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
  }
  .thc .why {
    margin-top: 2px;
  }
  .thc .ask {
    grid-column: 2 / -1;
  }
  .thc .ask {
    padding-bottom: var(--space-2);
  }
  .pair.even {
    grid-template-columns: 1fr 1fr;
  }
  /* The folded done steps: their names, "Aufklappen" at the end. Where the column is narrow the
     names take a second line rather than being cut off ("Referenzfahrt, Jo…"). */
  .name.fold {
    white-space: normal;
    overflow-wrap: break-word;
    color: var(--text-2);
  }
  /* No room even folded: what the steps do gives way (the open step's buttons say it). */
  .squeeze2 .body > .sub,
  .squeeze2 .body > .why {
    display: none;
  }
  /* A done step: name over its state, so a time is never cut off by the button. */
  .two {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.25;
  }
  .two .name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .step.line .state {
    text-align: left;
  }
  .step.line.later .name {
    color: var(--text-2);
    font-weight: 500;
  }
  .badge {
    grid-row: 1 / span 2;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid var(--border-strong);
    display: grid;
    place-items: center;
    font-size: 14px;
    font-weight: 700;
    color: var(--text-muted);
  }
  .line .badge {
    grid-row: auto;
    width: 24px;
    height: 24px;
    margin-inline: 2px;
    font-size: 13px;
  }
  .done .badge {
    border-color: var(--ok);
    color: var(--ok);
  }
  .next .badge {
    border-color: var(--accent);
    color: var(--accent);
  }
  /* After .next: a locked next step keeps the quiet look. */
  .step.locked .badge {
    border-style: dashed;
    border-color: var(--border-strong);
    color: var(--text-muted);
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
  }
  .name {
    flex: none;
    font-weight: 600;
    font-size: 16px;
    white-space: nowrap;
  }
  .line .name {
    font-size: 15px;
  }
  /* The open step's state may wrap (it says what to do); a folded line's is cut short. */
  .state {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    line-height: 1.3;
    color: var(--text-muted);
    text-align: right;
  }
  .line .state {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .next .head .state {
    color: var(--accent);
    font-weight: 600;
  }
  /* After the rule above: amber and red stay when it is the next step, too. */
  .step .state.warn {
    color: var(--warn);
    font-weight: 600;
  }
  .step .state.bad {
    color: var(--danger);
    font-weight: 600;
  }
  /* The body under the head; the job and the sheet take the whole width. */
  .body {
    grid-column: 2;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .body.full {
    grid-column: 1 / -1;
  }
  .sub,
  .lock {
    margin: 0;
    font-size: 13px;
    line-height: 1.3;
    color: var(--text-muted);
  }
  .note {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--warn);
  }
  .err {
    margin: 0;
    font-size: 14px;
    line-height: 1.35;
    color: var(--danger);
  }
  .showinputs {
    display: grid;
  }
  .ack {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 13px;
    line-height: 1.3;
    color: var(--warn);
  }
  .ack span {
    flex: 1;
    min-width: 0;
  }
  .why {
    margin: 0;
    font-size: 13px;
    line-height: 1.3;
    color: var(--text-muted);
  }
  .ack :global(button),
  .head :global(button),
  .line :global(button) {
    flex: none;
    padding-inline: 12px;
    white-space: nowrap;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-2);
  }
  .pair.solo {
    grid-template-columns: 1fr;
  }
  .body :global(button) {
    padding-inline: 10px;
    white-space: nowrap;
  }
  .body > :global(.btn),
  .body > :global(.spot) {
    width: 100%;
  }
  /* The loaded job: its name, "Anderer" at the end. */
  .jobrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .jobname {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* A finding with its fix (rule 3): amber frame, the fix as the one accent button. */
  .box {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--warn);
    border-radius: var(--radius-m);
  }
  .box p {
    margin: 0;
  }
  .boxhead {
    font-weight: 600;
  }
  .warn-t {
    color: var(--warn);
  }
  .boxtext {
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .box :global(.btn) {
    width: 100%;
  }
  .boxor {
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  /* Start and the red or amber later steps: never scroll away, at the bottom of the card. */
  .start {
    flex: none;
    margin-top: auto;
    padding-top: var(--space-2);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .start.asking {
    flex: 1 1 auto;
    min-height: 0;
    margin-top: 0;
    padding-top: 0;
  }
  .pinned {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .pinned > .step:first-child {
    border-top: none;
  }
  /* Low screens, or a banner above: closer, so the card fits beside the jog pad. */
  @media (max-height: 780px) {
    .body {
      margin-top: var(--space-1);
    }
    .step.next:not(.line) {
      padding: var(--space-2) var(--space-3);
    }
  }
  /* Low screens: the open step says what it does by its name and button alone. */
  @media (max-height: 760px) {
    .body > .sub {
      display: none;
    }
  }
  .tight .body {
    margin-top: var(--space-1);
  }
</style>
