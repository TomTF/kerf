<script lang="ts">
  import { tick } from 'svelte';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import Icon from './Icon.svelte';
  import StartBox from './StartBox.svelte';
  import { job } from '../job/job.svelte';
  import { clockTime } from '../job/preflight';
  import { blockText } from '../job/run';
  import { hostOf } from '../connection';
  import { m } from '../i18n/i18n.svelte';
  import { machine } from '../machine.svelte';
  import { nextButton } from '../next-state';
  import type { Interruption } from '../phase';
  import { setup } from '../setup-state.svelte';

  /**
   * The phase "Unterbrochen" (M2 after Stopp, M2b after an alarm): where the job stopped, what stays
   * for going on (sheet and corner locked, job and cut data), and the way on. When the homing has to
   * come first (an alarm, or the position lost since the run) it is the main button and going on is
   * locked with that reason; while the controller is locked "Entsperren" sends `$X` on a tap, only
   * to move off a limit switch. "Ab Kontur N fortsetzen" loads the rest job and opens the start
   * confirmation; "Andere Kontur wählen" opens the preview at that contour, where another one can
   * be picked. "Job beenden …" (it asks first) ends the phase; it stays in view as the footer, the
   * facts above it scroll on a low screen. Stopped on another machine than the one connected now,
   * the card says where, and the footer discards the record instead (it asks first, too).
   * `i` comes from the phase (phase-state); `onsimulate` opens the preview.
   */
  let { i, onsimulate }: { i: Interruption; onsimulate: () => void } = $props();

  const t = $derived(m().machine.interrupted);
  const mt = $derived(m().machine);
  let box: ReturnType<typeof StartBox> | undefined = $state();
  /** The start confirmation is open: the card shows only it. */
  let confirming = $state(false);
  /** The question of "Job beenden …" is open. */
  let ending = $state(false);
  /** Why the rest job could not be loaded. */
  let error = $state<string | null>(null);

  /** Every contour probes before it ignites: the rest job does it too. */
  const probes = $derived(!!(job.fullProgram ?? job.program)?.contours.every((c) => c.probed));
  /** Ohmic sensing: no contact after a probe. The height is not known there, so the test is the main button until it found a contact. */
  const noContact = $derived(job.stopPoint?.note?.kind === 'noContact' && !i.home);
  const time = $derived(i.at !== null ? clockTime(i.at) : null);
  const locked = $derived(machine.status?.state.kind === 'alarm');
  /**
   * Locked with a limit switch still triggered: the homing cannot start from there, so
   * "Entsperren" is the main button (to move off the switch) and the homing waits beside it.
   */
  const unlockFirst = $derived(locked && setup.limits !== '');
  const resumeButton = $derived(nextButton({ lock: i.lock ? blockText(i.lock) : null, open: 0 }));
  /** Where the run stopped, when that is not the machine connected now. */
  const elsewhere = $derived(i.elsewhere ? (i.elsewhere.kind === 'simulator' ? t.onSimulator : t.onController(hostOf(i.elsewhere.url))) : null);

  async function resume() {
    error = null;
    // The rest job is loaded once. From the first contour of the whole job, the job itself goes on.
    if (i.index) {
      error = job.resumeFrom(i.index);
      if (error) return;
      // The start box drops a confirmation made for the job before: let it see the rest job first.
      await tick();
    }
    box?.ask();
  }

  /** The preview at the contour to go on with; another one can be picked there. */
  function pick() {
    const c = job.program?.contours[i.index ?? 0];
    if (c) job.playhead = c.t0;
    onsimulate();
  }

  function end() {
    ending = false;
    job.endInterrupted();
  }
</script>

{#snippet when()}
  {#if time}<span class="time">{i.alarm ? t.alarmAt(time) : i.stopped ? t.stoppedAt(time) : time}</span>{/if}
{/snippet}

<div class="interrupted" class:alarm={i.alarm}>
  <Card title={i.alarm ? t.alarmLabel : t.label} aside={when}>
    <div class="body">
      <div class="where">
        <p class="title">{t.at(i.contour, i.total)}</p>
        {#if noContact}
          <p class="sub main">{t.noContact}</p>
          <p class="sub" class:only={job.tested === 'float'} role="status">{#if job.tested === 'ohmic'}<span class="tick" aria-hidden="true">✓</span>{/if}{job.tested ? t.tested[job.tested] : t.noContactNow}</p>
        {:else}
          <p class="sub">{i.reason ?? t.progress(i.contour - 1, i.total - i.contour + 1)}</p>
        {/if}
      </div>
      {#if !confirming}
        {#if i.alarm}
          <!-- One line after an alarm: the homing needs the room. -->
          <p class="keeps one"><Icon name="lock" size={16} /><span><strong>{t.keeps}:</strong> {t.keepsShort}</span></p>
        {:else}
          <div class="keeps">
            <span class="klabel">{t.keeps}</span>
            <div class="row">
              <Icon name="lock" size={16} />
              <span><strong>{t.sheet}</strong><span class="rsub">{t.sheetNote}</span></span>
            </div>
            <div class="row">
              <Icon name="lock" size={16} />
              <span><strong>{t.jobData}</strong><span class="rsub">{probes ? t.probes : t.noProbe}</span></span>
            </div>
          </div>
        {/if}
        {#if elsewhere}
          <!-- The homing here would not help: the rest can only go on on that machine. -->
          <div class="elsewhere">
            <p class="ename">{elsewhere}</p>
            <p class="hsub">{t.elsewhereNote}</p>
          </div>
        {:else if i.home}
          <!-- The step to do now: the homing, as the open step of "Ablauf" looks. -->
          <div class="home">
            <span class="badge now" aria-hidden="true">1</span>
            <div class="hhead"><span class="name">{mt.home}</span><span class="state">{t.homeNow}</span></div>
            <!-- The reason stands at the top of the card; here only what to do next. -->
            <p class="hsub">{unlockFirst ? t.unlockFirst : t.homeNote}</p>
            <div class="hbtn" class:two={locked}>
              {#if unlockFirst}
                <!-- `$X` only on this tap: it frees the axes to move off a switch, the position stays unknown. -->
                <Button variant="primary" disabled={machine.link !== 'connected'} onclick={() => setup.unlock()}>{t.unlock}</Button>
                <Button variant="quiet" disabled={machine.link !== 'connected'} onclick={() => setup.home()}>
                  <span class="moves-dot"></span>{mt.home}
                </Button>
              {:else}
                <Button variant="primary" disabled={machine.link !== 'connected'} onclick={() => setup.home()}>
                  <span class="moves-dot"></span>{mt.home}
                </Button>
                {#if locked}
                  <Button variant="quiet" disabled={machine.link !== 'connected'} onclick={() => setup.unlock()}>{t.unlock}</Button>
                {/if}
              {/if}
            </div>
            {#if locked}<p class="hsub unlock">{t.unlockNote}</p>{/if}
          </div>
        {:else if machine.homed}
          <div class="homed">
            <span class="badge done" aria-hidden="true">✓</span>
            <span class="name">{mt.home}</span><span class="state">· {i.homedAfter !== null ? t.homeAfter(clockTime(i.homedAfter)) : t.homeDone}</span>
          </div>
        {/if}
        <div class="grow"></div>
      {/if}
      <div class="acts">
        <StartBox button={false} bind:confirming bind:this={box} />
        {#if !confirming && !ending}
          {#if noContact && !elsewhere}
            <!-- Both keep their place; only the colour tells which one is next. -->
            <Button variant={job.tested ? 'secondary' : 'primary'} size="l" disabled={!!setup.current.test} onclick={() => setup.testProbe()}
              ><span class="moves-dot"></span>{m().settings.probe.test}</Button
            >
          {/if}
          <Button variant={noContact && !elsewhere && !job.tested ? 'secondary' : 'primary'} size="l" state={resumeButton.state} why={resumeButton.why} onclick={() => void resume()}
            >{i.lock ? m().jobRun.resumeLocked(i.from) : m().jobRun.resumeAt(i.from)}</Button
          >
          {#if !i.home && !elsewhere}
            <!-- After the homing: picking another contour and what going on does wait for it. -->
            <Button onclick={pick}>{m().jobRun.pickOther}</Button>
            <p class="note-c">{probes ? t.resumeNote : t.resumeNoteNoProbe}</p>
          {/if}
          {#if error}<p class="err">{error}</p>{/if}
        {/if}
      </div>
    </div>
    {#if ending}
      <ConfirmBox label={elsewhere ? t.discardLabel : t.endLabel} oncancel={() => (ending = false)}>
        <p>{elsewhere ? t.discardQuestion : t.endQuestion}</p>
        <div class="pair">
          <Button autofocus onclick={() => (ending = false)}>{m().common.cancel}</Button>
          <Button variant="primary" onclick={end}>{elsewhere ? t.discardYes : t.endYes}</Button>
        </div>
      </ConfirmBox>
    {:else if !confirming}
      <!-- The footer: always in view, in every variant. -->
      <div class="end">
        <Button variant="link" onclick={() => (ending = true)}>{elsewhere ? t.discard : t.end}</Button>
        <span>{elsewhere ? t.discardNote : t.endNote}</span>
      </div>
    {/if}
  </Card>
</div>

<style>
  /* Fills its column: the facts and the homing at the top, the way on at the bottom, the footer below. */
  .interrupted {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .interrupted > :global(.card) {
    flex: 1 1 auto;
    min-height: 0;
  }
  /* Amber after Stopp, red only after an alarm. */
  .interrupted > :global(.card > header h2) {
    color: var(--warn);
    font-weight: 700;
  }
  .interrupted.alarm > :global(.card > header h2) {
    color: var(--danger);
  }
  /* Scrolls on its own on a low screen; the footer below it stays. */
  .body {
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
    scrollbar-color: var(--border-strong) transparent;
  }
  .time {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-2);
  }
  .where p {
    margin: 0;
  }
  .title {
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.25;
  }
  .sub {
    margin-top: 2px;
    font-size: 15px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .sub.main {
    color: var(--text);
  }
  .sub.only {
    color: var(--warn);
  }
  .tick {
    margin-right: 6px;
    font-weight: 700;
    color: var(--ok);
  }
  .alarm .sub {
    color: var(--text-2);
  }
  .keeps {
    display: flex;
    flex-direction: column;
    /* No frame (Design-Konzept 12): the lock icons and the lines between the rows carry it. */
    padding: 0;
  }
  .keeps.one {
    margin: 0;
    flex-direction: row;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) 0;
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .keeps.one strong {
    font-weight: 600;
    color: var(--text);
  }
  .keeps.one :global(svg) {
    flex: none;
  }
  .klabel {
    margin-bottom: var(--space-1);
    font-size: 13px;
    font-weight: 700;
    color: var(--text-muted);
  }
  .row {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr);
    align-items: start;
    gap: var(--space-3);
    padding: var(--space-2) 0;
    border-top: 1px solid var(--border);
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .row :global(svg) {
    margin-top: 2px;
  }
  .row strong {
    display: block;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .rsub {
    display: block;
  }
  .badge {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid var(--border-strong);
    display: grid;
    place-items: center;
    font-size: 14px;
    font-weight: 700;
  }
  .badge.now {
    border-color: var(--accent);
    color: var(--accent);
  }
  .badge.done {
    border-color: var(--ok);
    color: var(--ok);
  }
  .name {
    font-size: 16px;
    font-weight: 600;
  }
  .state {
    font-size: 13px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .homed {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
  }
  .home {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr);
    column-gap: var(--space-3);
    row-gap: var(--space-1);
    padding: 14px;
    border: 1px solid var(--border-strong);
    border-radius: 14px;
    background: var(--surface-2);
  }
  .hhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 28px;
  }
  .hhead .state {
    color: var(--text);
  }
  /* Amber like the title: nothing broke, it is just not this machine. */
  .elsewhere {
    display: grid;
    row-gap: var(--space-1);
    padding: 14px;
    border: 1px solid var(--warn);
    border-radius: 14px;
    background: var(--surface-2);
  }
  .elsewhere .hsub {
    grid-column: 1;
  }
  .ename {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    color: var(--warn);
  }
  .hsub {
    grid-column: 2;
    margin: 0;
    font-size: 14px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .hbtn {
    grid-column: 2;
    display: grid;
    margin-top: var(--space-2);
  }
  /* The homing and, quieter beside it, "Entsperren"; what unlocking is for below them. */
  .hbtn.two {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-2);
  }
  .unlock {
    font-size: 13px;
  }
  .grow {
    flex: 1;
  }
  .acts {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .acts > :global(.btn) {
    width: 100%;
  }
  /* Holds only the start confirmation: no gap while that is closed. */
  .acts > :global(.startbox:empty) {
    display: none;
  }
  .note-c,
  .err {
    margin: 0;
    font-size: 13px;
    line-height: 1.35;
    text-align: center;
    color: var(--text-muted);
  }
  .err {
    color: var(--warn);
  }
  .end {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    column-gap: var(--space-1);
    padding-top: var(--space-2);
    border-top: 1px solid var(--border);
    font-size: 13px;
    color: var(--text-muted);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  /* Low screens: the facts closer together, so the way on stays in view without scrolling. */
  @media (max-height: 760px) {
    .rsub {
      display: none;
    }
    .title {
      font-size: 21px;
    }
  }
  /* 1024 × 768 (two columns, M5): the card is a tab under the tabs. Closer still, without the sub
     lines. */
  @media (max-width: 1180px) and (max-height: 820px) {
    .interrupted > :global(.card) {
      gap: var(--space-2);
    }
    .body {
      gap: 10px;
    }
    .title {
      font-size: 21px;
    }
    .rsub,
    .note-c {
      display: none;
    }
    .row {
      padding: 6px 0;
    }
    .home {
      padding: 10px 12px;
    }
    .homed {
      min-height: 32px;
    }
    .acts {
      gap: var(--space-2);
    }
  }
</style>
