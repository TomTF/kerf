<script lang="ts">
  import Button from './Button.svelte';
  import ConfirmBox from './ConfirmBox.svelte';
  import JobPreview from './JobPreview.svelte';
  import LaserRow from './LaserRow.svelte';
  import { hasLaser } from '../machine-limits';
  import { plate } from '../cam/plate.svelte';
  import { job } from '../job/job.svelte';
  import { listFindings } from '../job/checks';
  import { durationText } from '../job/preflight';
  import { adoptedNote, sideRun } from '../job/run';
  import { sheetMatch } from '../job/sheet-job';
  import { sheetReason, sheetStep, takeSheet } from '../job/take-sheet';
  import { machine } from '../machine.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { phase } from '../phase-state.svelte';
  import { setup } from '../setup-state.svelte';
  import { sheetForm } from '../sheet-form.svelte';
  import { drillMarks } from '../drill-marks.svelte';
  import { lockedForJob, sheetForJob } from '../job/locked-areas';

  /**
   * Maschine › Job: the loaded job itself, to look at. Its preview, one line of facts, what the
   * check found (each error and hint with its text), how it gets to the machine. The steps and
   * Start are in "Ablauf" (WorkflowCard); without a job it only points there. `onsimulate` opens
   * the preview.
   */
  let { onsimulate }: { onsimulate: () => void } = $props();

  const p = $derived(job.program);
  /** Fertig (M3): the corner in blue; where the torch stands is the position beside (each value once). */
  const finished = $derived(phase.current === 'finished');
  /** The corner is the point to do now (rectangle): the picture shows it and the torch (rule 9). */
  const cornerOpen = $derived.by(() => {
    if (finished || phase.interruption || sheetForm.free) return false;
    const c = setup.current.sheet.parts.find((x) => x.id === 'corner');
    return !!c?.now && !c.set;
  });
  /**
   * The torch as a ring where the machine reports it, once it knows where it is: after the homing
   * (or while the corner is set) and with a fresh report; also while it probes, traces the outline
   * or cuts: the ring is where the torch really is.
   */
  const torchNow = $derived.by((): [number, number, number] | null => {
    const known = cornerOpen || machine.homed;
    const w = known && !machine.stale ? machine.status?.wpos : null;
    return w ? [w.x, w.y, w.z] : null;
  });
  /**
   * The laser crosshair beside the torch where Optionen use it: on the corner while it is set,
   * else for "Umriss abfahren" (also while that runs); never during a cut.
   */
  const laserNow = $derived.by((): [number, number] | null => {
    const w = torchNow;
    const l = sheetForm.laser;
    // The drill tour (M11) shows the crosshair, the plasma dots the torch.
    const tour = drillMarks.open && drillMarks.way === 'laser';
    const dots = drillMarks.open && drillMarks.way === 'plasma';
    const used = dots ? false : cornerOpen ? sheetForm.cornerWithLaser : tour || (sheetForm.traceWithLaser && (job.run === 'idle' || job.kind === 'frame'));
    return w && used ? [w[0] + l.x, w[1] + l.y] : null;
  });
  /** "Bohrpunkte markieren" open: B1 … in the picture, with the punched ones and the next target. */
  const drills = $derived.by(() => {
    if (!drillMarks.open || !drillMarks.offered) return null;
    const at = drillMarks.going ?? drillMarks.at;
    const next = drillMarks.way !== 'laser' ? null : drillMarks.going !== null ? drillMarks.going : at === null ? 0 : at + 1 < drillMarks.points.length ? at + 1 : null;
    // After the plasma run every point is marked.
    const punched = drillMarks.way === 'plasma' ? (drillMarks.marked ? drillMarks.points.map((_, i) => i) : []) : drillMarks.punched;
    return { at: drillMarks.points, punched, next };
  });
  const running = $derived(job.run === 'running');
  const t = $derived(m().jobPanel);
  const rotationText = (deg: number) => t.facts.rotation(num(Math.abs(deg), 2), deg > 0);
  /** SD job after a reconnect: progress straight from the controller's report. */
  const detachedPct = $derived(job.run === 'detached' ? (machine.status?.sd?.percent ?? null) : null);

  /** Why the sheet cannot be taken again now (a sheet job whose sheet changed). */
  const takeBlock = $derived(sheetReason());
  // Under "Weitere Teile" the sheet in Schneiden changed by itself (the cut parts left it): the box
  // of Einrichten says what to do then, not this strip as well.
  const stale = $derived(sheetMatch(job.origin, plate.fingerprint) === 'stale' && !setup.current.job.cutAgain && !setup.current.job.onUsed);
  /** The question before an interrupted or rest job is dropped for the new state of the sheet. */
  let question = $state<string | null>(null);

  /** Loads the sheet as the job (asking first before a rest job goes) and opens its preview. */
  function fromSheet() {
    const step = sheetStep();
    if (step?.kind === 'ask') {
      question = step.question;
      return;
    }
    take();
  }

  /** `confirmed`: after the question (it may end an interrupted job). */
  function take(confirmed = false) {
    question = null;
    if (takeSheet(confirmed)) onsimulate();
  }

  /** "2 Konturen · 0:13 · 52 × 50 mm". */
  const factLine = $derived.by(() => {
    if (!p) return '';
    const n = job.fullProgram ? t.facts.contoursOf(p.contours.length, job.fullProgram.contours.length) : String(p.contours.length);
    const b = job.fullProgram?.bounds ?? p.bounds;
    const size = b ? `${Math.round(b.maxX - b.minX)} × ${Math.round(b.maxY - b.minY)} mm` : '';
    // Each fact holds together ("52 × 50 mm", "ca. 0:13 min"): the line breaks only at a "·".
    const keep = (part: string) => part.replace(/ /g, '\u00a0');
    return [t.facts.contourCount(n, p.contours.length), durationText(p.duration), size]
      .filter(Boolean)
      .map(keep)
      .join(' · ');
  });
</script>

<!-- A job found running after a reload: Kerf did not start it and only shows that it runs. -->
{#snippet adoptedBox()}
  {#if job.adopted && job.busy}
    <div class="adopted" role="status">
      <strong>{job.result}</strong>
      <span>{adoptedNote(job.adopted, detachedPct)}</span>
    </div>
  {/if}
{/snippet}

{#if !p}
  <div class="empty">
    <div class="mid">
      {@render adoptedBox()}
      {#if job.result && !job.busy}<p class="muted" role="status">{job.result}</p>{/if}
      <!-- A calm placeholder: loading a job is step 2 of "Ablauf". -->
      {#if !job.busy}<p class="placeholder">{t.noJob}</p>{/if}
    </div>
  </div>
{:else}
  <div class="job">
    <!-- The name is in the step "Job" (D1): the picture comes first here. -->
    {#if stale}
      <div class="strip">
        <div>
          <strong>{t.sheetChanged}</strong>
          <span>{takeBlock ?? t.sheetBefore}</span>
        </div>
        <Button disabled={!!takeBlock} onclick={fromSheet}>{t.takeAgain}</Button>
      </div>
      {#if question}
        <ConfirmBox label={t.replace} oncancel={() => (question = null)}>
          <p>{question}</p>
          <div class="pair">
            <Button autofocus onclick={() => (question = null)}>{m().common.cancel}</Button>
            <Button variant="primary" disabled={!!takeBlock} onclick={() => take(true)}>{t.dropAndTake}</Button>
          </div>
        </ConfirmBox>
      {/if}
    {/if}
    {#if job.resumedAt}
      <div class="resumed">
        <div>
          <strong>{t.resumedFrom(job.resumedAt)}</strong>
          <span>{t.resumedNote}</span>
        </div>
        <!-- While interrupted only "Job beenden …" (it asks first) leaves the rest job. -->
        {#if !phase.interruption}<Button disabled={job.busy} onclick={() => job.restoreFull()}>{t.loadWhole}</Button>{/if}
      </div>
    {/if}
    <!-- While the job runs, the run display beside the panel shows it large. A tap plays it. -->
    {#if !job.runDisplay}
      {@const stop = phase.interruption}
      <button type="button" class="preview" aria-label={t.preview} onclick={onsimulate}>
        <JobPreview
          program={job.shown ?? p}
          t={job.sentT}
          wco={job.wco}
          ghost={job.fullProgram}
          current={stop ? (stop.index ?? 0) : null}
          mark={stop ? m().jobPreview.contour(stop.from) : null}
          zeroLocked={!!stop}
          sheet={sheetForJob(plate.sheet, { fromSheet: job.origin?.kind === 'sheet', rotation: job.rotation })}
          locked={finished ? [] : lockedForJob(plate.used, { fromSheet: job.origin?.kind === 'sheet', rotation: job.rotation })}
          corner={finished || cornerOpen}
          torch={torchNow}
          laser={laserNow}
          lead={laserNow ? 'laser' : 'torch'}
          {drills}
        />
      </button>
      {#if stop}<p class="legend">{m().jobPreview.legend}</p>{:else if cornerOpen || torchNow || drills}
        <!-- What the marks in the picture are, each with its own symbol (no colour words to match). -->
        <ul class="legend keys">
          {#if cornerOpen}<li><svg viewBox="0 0 16 16" aria-hidden="true"><path class="k-corner" d="M3 3V13H13" /><circle class="k-corner-dot" cx="3" cy="13" r="2.2" /></svg>{t.keyCorner}</li>{/if}
          {#if laserNow}<li><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="k-laser" cx="8" cy="8" r="3.5" /><path class="k-laser" d="M1 8H15M8 1V15" /></svg>{t.keyLaser}</li>{/if}
          {#if drills}
            <li><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="k-drill" cx="8" cy="8" r="5" /></svg>{m().machine.drills.keyDrill(num(8, 0))}</li>
            {#if drills.punched.length}<li><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="k-drill done" cx="8" cy="8" r="5" /></svg>{drillMarks.way === 'plasma' ? m().machine.drills.keyMarked : m().machine.drills.keyDone}</li>{/if}
            {#if drills.next !== null}<li><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="k-next" cx="8" cy="8" r="6" /></svg>{m().machine.drills.keyNext}</li>{/if}
          {/if}
          {#if torchNow}<li class:faint={!!laserNow}><svg viewBox="0 0 16 16" aria-hidden="true"><circle class="k-torch" cx="8" cy="8" r="4.5" /></svg>{t.keyTorch}</li>{/if}
        </ul>
      {/if}
    {/if}
    <p class="facts mono">{factLine}</p>
    {#if job.rotation}<p class="muted">{t.facts.rotated}: {rotationText(job.rotation)}</p>{/if}

    <!-- What the check found, with its words: faults red, hints and what Kerf fixes itself amber. -->
    {#if job.findings.length}
      <ul class="findings" aria-label={t.facts.check}>
        {#each listFindings(job.findings) as f, i (i)}
          <li class:bad={f.tone === 'bad'} class:warn={f.tone === 'warn'}>
            <span class="lvl">{f.tone === 'bad' ? t.facts.error : t.facts.hint}</span>
            <span>{f.text}{#if f.line}{' '}<span class="line">{m().sim.line(f.line)}</span>{/if}</span>
          </li>
        {/each}
      </ul>
    {/if}
    <!-- A check without findings says nothing here: Start says it is ready (Design-Konzept 12). -->

    <!-- An outline run or probe shows here while it runs. -->
    {@render adoptedBox()}
    {#if !job.adopted && !job.runDisplay && (job.kind !== 'job' || !job.outcome)}
      {@const side = sideRun({ kind: job.kind, running, task: job.task, via: job.via, fileLine: job.currentFileLine, note: job.note, detachedPct })}
      {#if side}
        <div class="run" role="status">
          {#if side.bar}<div class="bar"><span style:width="{detachedPct ?? (job.total ? (100 * job.acked) / job.total : 0)}%"></span></div>{/if}
          <span>{side.text}</span>
        </div>
      {/if}
    {/if}
    <!-- How the job reaches the machine is said in the start dialog, not here (Design-Konzept 12). -->
    <!-- The laser offset only where this job relies on the crosshair (a free shape traced with it);
         otherwise its check is in Optionen (Design-Konzept 12: no amber line that does not matter now). -->
    {#if machine.link === 'connected' && !finished && sheetForm.free && hasLaser()}<LaserRow />{/if}
  </div>
{/if}

<style>
  .empty {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  /* The hint stays centred in the room the laser row leaves. */
  .mid {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    text-align: center;
  }
  .placeholder {
    margin: 0;
    font-size: 15px;
    color: var(--text-muted);
  }
  .muted,
  .empty .muted {
    margin: 0;
    font-size: 14px;
    color: var(--text-muted);
    line-height: 1.45;
  }
  /* A sheet job whose sheet changed since, a rest job: an amber strip. */
  .strip,
  .resumed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 8px 8px 8px 12px;
    border: 1px solid var(--warn);
    border-radius: var(--radius-s);
    font-size: 14px;
  }
  .strip > :global(button),
  .resumed > :global(button) {
    flex-shrink: 0;
    white-space: nowrap;
  }
  .strip div,
  .resumed div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .strip strong {
    color: var(--warn);
  }
  .strip span,
  .resumed span {
    font-size: 13px;
    color: var(--text-2);
  }
  /* Name on top, then the picture as large as the panel allows; the rest below it. */
  .job {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow-y: auto;
  }
  .job > * {
    flex: none;
  }
  /* Takes the room left over, never less than a readable picture. */
  /* No frame: the sheet in the picture is the surface (D1). */
  .job > .preview {
    flex: 1 1 220px;
    min-height: 180px;
    padding: 0;
    border: none;
    border-radius: var(--radius-m);
    background: transparent;
    cursor: pointer;
    overflow: hidden;
  }
  @media (max-height: 780px) {
    .job > .preview {
      min-height: 150px;
    }
  }
  .facts {
    margin: 0;
    font-size: 14px;
    color: var(--text-2);
  }
  .findings {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
    line-height: 1.35;
  }
  .findings li {
    display: flex;
    gap: var(--space-2);
    padding: 6px var(--space-2);
    border-radius: var(--radius-s);
    border-left: 3px solid currentColor;
    background: var(--surface-2);
  }
  .findings li > span:last-child {
    color: var(--text);
  }
  .lvl {
    flex: none;
    font-weight: 600;
  }
  .findings .line {
    color: var(--text-muted);
  }
  .bad {
    color: var(--danger);
  }
  .warn {
    color: var(--warn);
  }
  .keys {
    list-style: none;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
  }
  .keys li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .keys li.faint {
    opacity: 0.6;
  }
  .keys svg {
    width: 16px;
    height: 16px;
    flex: none;
  }
  .k-corner {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.5;
  }
  .k-corner-dot {
    fill: var(--accent);
  }
  .k-laser {
    fill: none;
    stroke: var(--laser);
    stroke-width: 1.8;
    stroke-linecap: round;
  }
  .k-drill {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
    stroke-dasharray: 2.2 1.8;
  }
  .k-drill.done {
    stroke: var(--text-muted);
  }
  .k-next {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  .k-torch {
    fill: var(--arc);
  }
  .legend {
    margin: 0;
    font-size: 13px;
    color: var(--text-2);
  }
  .adopted {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-3);
    border-radius: var(--radius-m);
    border-left: 4px solid var(--warn);
    background: var(--surface-2);
    font-size: 14px;
    color: var(--text-2);
    align-self: stretch;
  }
  .adopted strong {
    font-size: 16px;
    color: var(--text);
  }
  .run {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: 14px;
    color: var(--text-2);
  }
  .bar {
    height: 6px;
    border-radius: 3px;
    background: var(--button);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
