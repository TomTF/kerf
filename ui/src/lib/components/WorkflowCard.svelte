<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import EdgeAlign from './EdgeAlign.svelte';
  import SpotTarget from './SpotTarget.svelte';
  import StartBox from './StartBox.svelte';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { planSummary, sheetSubtitle } from '../job/sheet-job';
  import { sheetPlan, sheetReason, takeSheet } from '../job/take-sheet';
  import { dataName, m } from '../i18n/i18n.svelte';
  import { nextStep, type Setup, type SetupStep, type StepId } from '../setup';
  import { setup as live } from '../setup-state.svelte';
  import { ring, spot } from '../spot.svelte';
  import { zeroing } from '../zeroing.svelte';

  /**
   * "Ablauf": every step from the homing to Start, in one numbered list (setupSteps). Only the step
   * to do now is open, with what it does and the one accent button; a done step is one line with
   * "Nochmal" (the job: "Anderer Job"), a later one a line with its state. Start sits below the list
   * and stays in view: the steps scroll above it. A later step in red or amber sits right above
   * Start, so a low screen never hides it.
   * `setup` comes from setupSteps (the view passes the live state). `tight`: a banner takes room
   * above. `jog`: the jog pad, shown under the open X/Y or Z step where the screen has no room for
   * it beside the card. `onsimulate` opens the preview, `onsheet` Schneiden, `onthc` the THC tab.
   * `start`: false leaves Start out (render tests).
   */
  let {
    setup,
    tight = false,
    jog,
    onsimulate = () => {},
    onsheet = () => {},
    onthc = () => {},
    start = true,
  }: {
    setup: Setup;
    tight?: boolean;
    jog?: Snippet;
    onsimulate?: () => void;
    onsheet?: () => void;
    onthc?: () => void;
    start?: boolean;
  } = $props();

  const mt = $derived(m().machine);
  const t = $derived(mt.setup);
  /** The sheet-edge flow keeps its points while open, so it stays ready then. */
  const zeroReady = $derived(live.jog === null && !job.resumedAt);
  const next = $derived(nextStep(setup));
  let confirming = $state(false);

  /**
   * Steps the operator opened besides the next one; they fold again when the next step changes.
   * The inputs close then too: the new step needs the room.
   */
  let opened = $state<StepId[]>([]);
  let lastNext: StepId | null | undefined;
  $effect(() => {
    const id = next?.id ?? null;
    if (lastNext !== undefined && id !== lastNext) {
      opened = [];
      live.inputsOpen = false;
    }
    lastNext = id;
  });
  // A place pointed to a folded step (the preview's next step, a ring): open it once, so its
  // button shows. Only a new ring opens it: a step folded again stays folded. An optional step
  // has its button on its line.
  $effect(() => {
    const id = spot.id;
    if (id !== 'home' && id !== 'zero' && id !== 'zeroZ' && id !== 'frame') return;
    untrack(() => {
      const st = setup.steps.find((s) => s.id === id);
      if (st && !(st.optional && !st.done) && id !== next?.id && !opened.includes(id)) opened = [...opened, id];
    });
  });
  /** The list scrolls inside on a low screen: the step to do now is kept in view there. */
  let list: HTMLOListElement | undefined = $state();
  function keepNext() {
    const el = list?.querySelector<HTMLElement>('.step.next');
    if (!list || !el) return;
    const top = el.offsetTop - list.offsetTop;
    // Its head first: when the step is higher than the list, the head stays in view.
    if (top < list.scrollTop || el.offsetHeight > list.clientHeight) list.scrollTop = top;
    else if (top + el.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + el.offsetHeight - list.clientHeight;
  }
  $effect(() => {
    void next?.id;
    void opened.length;
    keepNext();
  });
  // The list gets lower (the inputs open below, a banner above): the step stays in view.
  $effect(() => {
    if (!list) return;
    const ro = new ResizeObserver(() => keepNext());
    ro.observe(list);
    return () => ro.disconnect();
  });
  const isOpen = (id: StepId) => id === next?.id || opened.includes(id);
  /**
   * Folded later steps in red or amber sit above Start instead of in the list, with the folded
   * steps after them, so the numbers stay in order.
   */
  const flagged = (st: SetupStep) => !st.done && !isOpen(st.id) && (st.bad || st.warn);
  const firstFlag = $derived(setup.steps.findIndex((st) => flagged(st)));
  const isPinned = (st: SetupStep, i: number) => firstFlag >= 0 && i >= firstFlag && !st.done && !isOpen(st.id);
  const pinned = $derived(setup.steps.map((st, i) => ({ st, n: i + 1, i })).filter(({ st, i }) => isPinned(st, i)));
  /** The undo of a zero set here, on its done line while it can still be done. */
  const undoOf = (id: StepId) => (id === 'zero' ? zeroing.inlineUndo(['x', 'y']) : id === 'zeroZ' ? zeroing.inlineUndo(['z']) : null);
  const toggle = (id: StepId) => (opened = opened.includes(id) ? opened.filter((o) => o !== id) : [...opened, id]);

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
</script>

<!-- A later step, folded: number, name and state (red or amber when so); an optional one has its own quiet button. -->
{#snippet folded(step: SetupStep, n: number)}
  {@const label = t.stepLabel(n, setup.steps.length, t.steps[step.id], step.state)}
  {#if step.optional}
    <!-- Offered, never waited for ("Umriss abfahren"). -->
    <li class="step line optional" aria-label={label}>
      <span class="badge" aria-hidden="true">{n}</span>
      <span class="two">
        <span class="name">{t.steps[step.id]}</span>
        <span class="state">{step.state}</span>
      </span>
      <SpotTarget id="frame">
        <Button variant="quiet" disabled={!!step.reason} onclick={() => job.frame()}><span class="moves-dot"></span>{t.trace}</Button>
      </SpotTarget>
    </li>
  {:else}
    <!-- It opens when it is next. -->
    <li class="step line later" aria-label={label}>
      <span class="badge" aria-hidden="true">{n}</span>
      <span class="name">{t.steps[step.id]}</span>
      <span class="state" class:warn={step.warn} class:bad={step.bad}>{step.brief}</span>
    </li>
  {/if}
{/snippet}

{#snippet legend()}
  <span class="legend"><span class="moves-dot"></span>{mt.moves}</span>
{/snippet}

<div class="workflow" class:tight>
  <Card title={t.title} aside={legend}>
    {#if !confirming}
      <ol class="steps" bind:this={list}>
        {#each setup.steps as step, i (step.id)}
          {@const label = t.stepLabel(i + 1, setup.steps.length, t.steps[step.id], step.state)}
          {@const variant = step.primary ? 'primary' : 'secondary'}
          {#if isOpen(step.id)}
            <li class="step" class:done={step.done} class:next={step.next} aria-label={label}>
              <span class="badge" aria-hidden="true">{step.done ? '✓' : i + 1}</span>
              <div class="head">
                <span class="name">{t.steps[step.id]}</span>
                <span class="state" class:warn={step.warn} class:bad={step.bad} class:busy={step.busy}>{step.state}</span>
                {#if !step.next}
                  <Button variant="quiet" onclick={() => toggle(step.id)}>{t.hide}</Button>
                {/if}
              </div>
              {#if step.note}
                <p class="note">{step.note}</p>
              {:else if step.id === 'home' && setup.unlock !== 'hidden' && machine.alarm === null}
                <!-- Locked after power-on: what the start lock means, in place of a banner (an alarm has its own). -->
                <p class="lock">{mt.startLockText}</p>
              {:else if step.id === 'job' && plate.parts.length}
                <p class="sub">{sheetSummary}</p>
              {:else}
                <p class="sub">{t.sub[step.id]}</p>
              {/if}
              <div class="acts">
                {#if step.id === 'home'}
                  {#if step.note}
                    <!-- The wiring comes first: showing the inputs is the step to do now. -->
                    <div class="showinputs"><Button variant="primary" onclick={showInputs}>{t.showInputs}</Button></div>
                  {/if}
                  <div class="pair" class:solo={setup.unlock === 'hidden'}>
                    <SpotTarget id="home">
                      <Button {variant} disabled={!!step.reason} onclick={() => live.home()}>
                        <span class="moves-dot"></span>{mt.home}
                      </Button>
                    </SpotTarget>
                    {#if setup.unlock !== 'hidden'}
                      <Button variant="quiet" disabled={setup.unlock === 'off'} onclick={() => live.unlock()}>{mt.unlock}</Button>
                    {/if}
                  </div>
                {:else if step.id === 'job'}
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
                {:else if step.id === 'zero'}
                  <EdgeAlign ready={zeroReady && !step.reason} primary={step.primary} bind:active={live.aligning} onzero={() => live.zeroXY()} />
                {:else if step.id === 'zeroZ'}
                  <SpotTarget id="zeroZ">
                    <Button {variant} disabled={!!step.reason || step.busy} onclick={() => live.probeZ()}>
                      <span class="moves-dot"></span>{mt.probeZ}
                    </Button>
                  </SpotTarget>
                {:else if step.id === 'preview'}
                  <Button {variant} disabled={!!step.reason} onclick={onsimulate}>{t.view}</Button>
                {:else if step.id === 'frame'}
                  <SpotTarget id="frame">
                    <Button variant={step.optional ? 'quiet' : variant} disabled={!!step.reason} onclick={() => job.frame()}
                      ><span class="moves-dot"></span>{t.trace}</Button
                    >
                  </SpotTarget>
                {:else}
                  <Button {variant} onclick={onthc}>{t.thcTab}</Button>
                {/if}
                {#if jog && (step.id === 'zero' || step.id === 'zeroZ') && step.next}
                  <div class="jog">{@render jog()}</div>
                {/if}
              </div>
            </li>
          {:else if step.done}
            {@const undo = undoOf(step.id)}
            <!-- Done: one line, its quiet button at the end; a zero set here offers its undo while it can. -->
            <li class="step line" class:done={step.done} aria-label={label}>
              <span class="badge" aria-hidden="true">✓</span>
              <span class="two">
                <span class="name">{t.steps[step.id]}</span>
                <span class="state" class:warn={step.warn}
                  >{step.state}{#if undo}&nbsp;·&nbsp;<button type="button" class="undo" disabled={!undo.ready} onclick={undo.run}
                      >{m().common.undo}</button
                    >{/if}</span
                >
              </span>
              {#if step.id === 'job'}
                <Button variant="quiet" disabled={!!step.reason} onclick={() => live.pickFile()}>{m().jobPanel.otherJob}</Button>
              {:else}
                <Button variant="quiet" onclick={() => toggle(step.id)}>{t.again}</Button>
              {/if}
            </li>
          {:else if !isPinned(step, i)}
            {@render folded(step, i + 1)}
          {/if}
        {/each}
      </ol>
      {#if live.jog === null && job.resumedAt}
        <p class="sub">{mt.resumedLock}</p>
      {/if}
    {/if}
    {#if (!confirming && pinned.length) || start}
      <div class="start">
        {#if !confirming && pinned.length}
          <!-- Later steps in red or amber: always in view, right above Start. -->
          <ol class="pinned">
            {#each pinned as { st, n } (st.id)}
              {@render folded(st, n)}
            {/each}
          </ol>
        {/if}
        {#if start}<StartBox {onsimulate} bind:confirming />{/if}
      </div>
    {/if}
  </Card>
</div>

<style>
  /* Fills its column: the steps scroll inside when a low screen has no room, Start stays. */
  .workflow {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .workflow > :global(.card) {
    flex: 0 1 auto;
    min-height: 0;
    gap: var(--space-2);
  }
  .legend {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 13px;
    color: var(--text-muted);
  }
  .steps {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    scrollbar-color: var(--border-strong) transparent;
    /* A shade at the edge where more steps lie out of view (it scrolls away at the end). */
    background:
      linear-gradient(var(--surface) 30%, transparent) top / 100% 24px no-repeat local,
      linear-gradient(transparent, var(--surface) 70%) bottom / 100% 24px no-repeat local,
      radial-gradient(farthest-side at 50% 0, rgb(0 0 0 / 0.5), transparent) top / 100% 10px no-repeat scroll,
      radial-gradient(farthest-side at 50% 100%, rgb(0 0 0 / 0.5), transparent) bottom / 100% 10px no-repeat scroll;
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
  /* A folded step: one line; a done one has its quiet button (48 px) at the end. */
  .step.line {
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: center;
    min-height: var(--touch);
    padding: 0;
  }
  /* A later step has no button: a short line, name and state side by side. */
  .step.line.later {
    grid-template-columns: 28px auto minmax(0, 1fr);
    column-gap: var(--space-3);
    min-height: 34px;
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
  /* The buttons of the lines are plain text, dimmed, so the list stays calm; they keep their 48 px. */
  .line :global(.btn.quiet) {
    border-color: transparent;
    color: var(--text-muted);
    font-weight: 600;
  }
  /* The optional step's own button: quiet, but readable as an action. */
  .optional :global(.btn.quiet:not(:disabled)) {
    color: var(--text-2);
  }
  .optional .name {
    color: var(--text-2);
    font-weight: 500;
  }
  /* "Rückgängig" in the state line of a done zero: a quiet word, its touch area larger than the text. */
  .undo {
    position: relative;
    padding: 0;
    border: none;
    background: none;
    font: inherit;
    font-weight: 600;
    color: var(--text-2);
    text-decoration: underline;
    text-underline-offset: 2px;
    cursor: pointer;
  }
  .undo::after {
    content: '';
    position: absolute;
    inset: -14px -10px;
  }
  .undo:disabled {
    color: var(--text-muted);
    text-decoration: none;
    cursor: default;
  }
  .step.line .state {
    text-align: left;
  }
  .step.line.later .name {
    color: var(--text-2);
    font-weight: 500;
  }
  .badge {
    grid-row: 1 / span 3;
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
  .state.busy,
  .next .state {
    color: var(--text);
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
  .showinputs {
    display: grid;
    margin-bottom: var(--space-2);
  }
  .ack {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-size: 13px;
    line-height: 1.3;
    color: var(--warn);
  }
  .ack {
    margin-top: var(--space-2);
  }
  .ack span {
    flex: 1;
    min-width: 0;
  }
  .why {
    margin: var(--space-1) 0 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .ack :global(button),
  .head :global(button),
  .line :global(button) {
    flex: none;
    padding-inline: 12px;
    white-space: nowrap;
  }
  .acts {
    grid-column: 2;
    margin-top: var(--space-2);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-2);
  }
  .pair.solo {
    grid-template-columns: 1fr;
  }
  .acts :global(button) {
    padding-inline: 10px;
    white-space: nowrap;
  }
  .acts > :global(.btn),
  .acts > :global(.spot) {
    width: 100%;
  }
  .jog {
    margin-top: var(--space-3);
  }
  /* Start and the red or amber later steps: never scroll away. */
  .start {
    flex: none;
    padding-top: var(--space-1);
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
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
    .acts {
      margin-top: var(--space-1);
    }
    .jog {
      margin-top: var(--space-2);
    }
  }
  /* Low screens: the open step says what it does by its name and button alone. */
  @media (max-height: 760px) {
    .step .sub {
      display: none;
    }
  }
  .tight .acts {
    margin-top: var(--space-1);
  }
</style>
