<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import JobPreview from '../lib/components/JobPreview.svelte';
  import { headAt, moveAt } from '../lib/job/draw';
  import { job } from '../lib/job/job.svelte';
  import { minutesText } from '../lib/job/preflight';
  import { errorLine, previewNext, reachedEnd, resumeOffer, watchHint, watchStep } from '../lib/job/preview';
  import type { Program } from '../lib/job/program';
  import { formatMm } from '../lib/machine-format';
  import { ring } from '../lib/spot.svelte';

  /**
   * `from`: where the preview was opened; from Schneiden the way back leads to the sheet.
   * `onmachine` goes on to (or back to) the machine view, `onsheet` to Schneiden.
   */
  let { from, onmachine, onsheet }: { from: 'cut' | 'machine'; onmachine: () => void; onsheet: () => void } = $props();

  const SPEEDS = [1, 5, 10, 25, 50];
  let speed = $state(10);
  let playing = $state(false);
  let highlight = $state<number | null>(null);

  const p = $derived(job.program);
  // Never past the end (a shorter program after a turn): the time and the Z marker stay on the chart.
  const t = $derived(p ? Math.min(job.playhead, p.duration) : job.playhead);
  const head = $derived(p ? headAt(p, t) : null);
  const move = $derived(p ? moveAt(p, t) : undefined);
  const contour = $derived(p?.contours.findLast((c) => c.t0 <= t + 1e-9));
  const phase = $derived.by(() => {
    if (!p) return '';
    if (t >= p.duration) return 'Fertig';
    if (!move) return 'Durchstechen (Verweilzeit)';
    if (job.resumedAt && job.fileLine(move.line) === 0) return 'Anfahrt für die Fortsetzung';
    switch (move.kind) {
      case 'rapid':
        return 'Eilgang, Brenner aus';
      case 'probe':
        return 'Antasten';
      case 'travel':
        return 'Fahren, Brenner aus';
      case 'cut':
        return move.arc || move.from[0] !== move.to[0] || move.from[1] !== move.to[1] ? 'Schneiden' : 'Auf Schnitthöhe';
    }
  });

  /** Z over time for the strip above the timeline (viewBox 1000 × 40). */
  const zPath = $derived.by(() => {
    if (!p || !p.zRange || p.duration <= 0) return '';
    const [lo, hi] = p.zRange;
    const span = Math.max(hi - lo, 1e-6);
    const x = (tt: number) => ((1000 * tt) / p.duration).toFixed(1);
    const y = (z: number) => (4 + (32 * (hi - z)) / span).toFixed(1);
    return p.moves.map((mv, i) => `${i ? 'L' : 'M'}${x(mv.t0)} ${y(mv.from[2])} L${x(mv.t1)} ${y(mv.to[2])}`).join(' ');
  });

  const fmtZ = (z: number | undefined) => (z === undefined ? '' : (Math.round(z * 10) / 10).toLocaleString('de-AT'));

  // Seen once the playback, or a drag along the timeline, passed every contour (list "Vor dem
  // Start"). A jump to the end does not count. A new program (another rotation) starts over.
  let watchedOf: Program | null = null;
  let watched = new Set<number>();
  let lastT = 0;
  /** Playing before this step: the step that ends the playback at the end came from it too. */
  let wasPlaying = false;
  let watchedCount = $state(0);
  $effect(() => {
    const now = t;
    if (!p) return;
    if (watchedOf !== p) {
      watchedOf = p;
      watched = new Set();
      lastT = now;
    }
    watched = watchStep(watched, p.contours, lastT, now, playing || wasPlaying);
    lastT = now;
    wasPlaying = playing;
    watchedCount = watched.size;
    if (p.contours.length ? watched.size === p.contours.length : reachedEnd(now, p.duration)) job.markPreviewSeen();
  });
  const hint = $derived(p ? watchHint(watchedCount, p.contours.length, job.stamps.previewSeen) : null);

  /** The findings list; the chips above scroll to it. */
  let checksEl: HTMLElement | undefined = $state();
  function showFindings(level: 'error' | 'hint') {
    checksEl?.querySelector(`.finding.${level}`)?.scrollIntoView({ block: 'nearest' });
  }

  /** Errors decide the main step: a new zero at the machine, or a change on the sheet. */
  const next = $derived(previewNext(job.errors, job.origin?.kind === 'sheet'));

  /** To the machine, with the button for the zero ringed ("Nullpunkt X/Y" or "Z antasten"). */
  function toZero(id: 'zero' | 'zeroZ') {
    ring(id);
    onmachine();
  }

  $effect(() => {
    if (!playing || !p) return;
    let last = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const next = job.playhead + ((now - last) / 1000) * speed;
      last = now;
      if (next >= p.duration) {
        job.playhead = p.duration;
        playing = false;
        return;
      }
      job.playhead = next;
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  });

  function toggle() {
    if (!p) return;
    if (!playing && job.playhead >= p.duration) job.playhead = 0;
    playing = !playing;
  }

  let resumeError = $state<string | null>(null);
  /**
   * Contour shown in "Jetzt"; a rest job can start there (not with the first one of the job, nor
   * at the end). After a stop it comes with its explanation; otherwise it is a plain button.
   */
  const offer = $derived(
    p
      ? resumeOffer({ contour: contour?.index, resumedAt: job.resumedAt, atEnd: t >= p.duration, running: job.run === 'running', stopped: !!job.outcome?.resume })
      : null,
  );

  function resume() {
    if (!contour) return;
    resumeError = job.resumeFrom(contour.index);
    if (!resumeError) onmachine();
  }

  function jumpTo(c: number | undefined) {
    if (!p || c === undefined) return;
    highlight = c;
    playing = false;
    job.playhead = p.contours[c]?.t0 ?? job.playhead;
  }
</script>

{#if !p}
  <div class="none">
    <p>Kein Job geladen.</p>
    <Button variant="primary" onclick={onmachine}>Zur Maschine</Button>
  </div>
{:else}
  <div class="sim">
    <div class="top">
      {#if from === 'cut'}
        <Button onclick={onsheet}>‹ Zur Tafel</Button>
      {:else}
        <Button onclick={onmachine}>‹ Zurück</Button>
      {/if}
      <div class="title">
        <strong title={job.name}>{job.name}</strong>
        <span>
          {[
            job.resumedAt ? `Fortsetzung ab Kontur ${job.resumedAt}` : '',
            p.contours.length === 1 ? '1 Kontur' : `${p.contours.length} Konturen`,
            job.rotation ? `gedreht ${job.rotation.toLocaleString('de-AT', { maximumFractionDigits: 2 })}°` : '',
            'gezeigt wird genau das Programm, das die Maschine bekommt',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <button type="button" class="chip" class:bad={job.errors.length} disabled={!job.errors.length} onclick={() => showFindings('error')}>{job.errors.length} Fehler</button>
      <button type="button" class="chip" class:warn={job.hints.length} disabled={!job.hints.length} onclick={() => showFindings('hint')}>
        {job.hints.length} Hinweis{job.hints.length === 1 ? '' : 'e'}
      </button>
    </div>

    <div class="body">
      <div class="stage">
        <JobPreview program={p} {t} wco={job.wco} head {highlight} ghost={job.fullProgram} label="Vorschau des Jobs" />
        <ul class="legend" aria-label="Legende">
          {#if job.fullProgram}<li><span class="sw before"></span>schon geschnitten</li>{/if}
          <li><span class="sw done"></span>geschnitten</li>
          <li><span class="sw arc"></span>Brenner an</li>
          <li><span class="sw open"></span>offen</li>
          <li><span class="sw rapid"></span>Eilgang</li>
          <li><span class="dot"></span>Zündpunkt</li>
        </ul>
      </div>

      <aside>
        <div class="scroll">
        <section class="now" aria-label="Jetzt">
          <span class="label">Jetzt</span>
          <strong>{contour ? `Kontur ${contour.index + 1} / ${p.contours.length}` : 'Vor der ersten Kontur'}</strong>
          <span class="phase">{phase}</span>
          {#if head}
            <dl class="mono">
              <div><dt>X</dt><dd>{formatMm(head[0])}</dd></div>
              <div><dt>Y</dt><dd>{formatMm(head[1])}</dd></div>
              <div><dt>Z</dt><dd>{formatMm(head[2])}</dd></div>
              <div><dt>THC</dt><dd>{move?.thc ? 'an' : 'aus'}</dd></div>
            </dl>
          {/if}
          {#if offer && contour}
            <Button onclick={resume}>Ab Kontur {contour.index + (job.resumedAt || 1)} fortsetzen</Button>
            {#if offer === 'stop'}<p class="small">Lädt den Job ab dieser Kontur, mit Antasten und Zünden wie im Original.</p>{/if}
          {/if}
          {#if resumeError}<p class="small err">{resumeError}</p>{/if}
        </section>
        <section class="checks" aria-label="Prüfungen" bind:this={checksEl}>
          <span class="label">Prüfungen</span>
          <ul>
            {#each job.checks?.summary ?? [] as s (s.label)}
              <li class:ok={s.ok} class:bad={!s.ok && s.level === 'error'} class:warn={!s.ok && s.level === 'hint'}>
                <span class="mark" aria-hidden="true">{s.ok ? '✓' : s.level === 'error' ? '✕' : '!'}</span>{s.label}
              </li>
            {/each}
          </ul>
          {#each job.findings as f, i (i)}
            <button type="button" class="finding {f.level}" onclick={() => jumpTo(f.contour)} disabled={f.contour === undefined}>
              {f.text}{#if f.line}{' '}<span class="line">(Zeile {f.line})</span>{/if}
            </button>
          {/each}
        </section>
        </div>
        <section class="next" aria-label="Nächster Schritt">
          {#if hint && next === 'go'}<p class="small">{hint}</p>{/if}
          {#if next === 'go'}
            <Button variant="primary" size="l" onclick={onmachine}>Weiter zur Maschine</Button>
          {:else}
            <p class="small err">{errorLine(job.errors)}</p>
            {#if next === 'zero'}
              <Button variant="primary" size="l" onclick={() => toZero('zero')}>Zur Maschine, Nullpunkt X/Y setzen</Button>
            {:else if next === 'zeroZ'}
              <Button variant="primary" size="l" onclick={() => toZero('zeroZ')}>Zur Maschine, Z antasten</Button>
            {:else}
              {#if next === 'sheet'}<Button variant="primary" size="l" onclick={onsheet}>Zurück zur Tafel</Button>{/if}
              <Button size="l" disabled onclick={onmachine}>Weiter zur Maschine</Button>
            {/if}
          {/if}
        </section>
      </aside>
    </div>

    <div class="timeline">
      <Button variant="primary" size="l" label={playing ? 'Vorschau anhalten' : 'Vorschau abspielen'} onclick={toggle}>
        {playing ? '❚❚ Anhalten' : t >= p.duration ? '▶ Nochmal' : '▶ Abspielen'}
      </Button>
      <div class="track">
        {#if zPath}
          <svg class="zprof" viewBox="0 0 1000 40" preserveAspectRatio="none" role="img" aria-label="Z-Verlauf über die Zeit">
            <path d={zPath} />
            <line x1={(1000 * t) / Math.max(p.duration, 1e-9)} x2={(1000 * t) / Math.max(p.duration, 1e-9)} y1="0" y2="40" />
          </svg>
          <span class="zlabel" aria-hidden="true"><span>Höhe Z (mm)</span><span class="mono">{fmtZ(p.zRange?.[1])}</span><span class="mono">{fmtZ(p.zRange?.[0])}</span></span>
        {/if}
        <input
          type="range"
          min="0"
          max={p.duration}
          step="0.01"
          value={t}
          aria-label="Zeitpunkt der Vorschau"
          oninput={(e) => {
            playing = false;
            job.playhead = Number((e.currentTarget as HTMLInputElement).value);
          }}
        />
        <div class="pierces" aria-hidden="true">
          {#each p.contours as c (c.index)}<span style:left="{(100 * c.t0) / Math.max(p.duration, 1e-9)}%"></span>{/each}
        </div>
      </div>
      <span class="mono time">{minutesText(t)} / {minutesText(p.duration)}</span>
      <div class="speeds" role="radiogroup" aria-label="Tempo">
        {#each SPEEDS as s (s)}
          <button type="button" role="radio" aria-checked={s === speed} class:sel={s === speed} onclick={() => (speed = s)}>{s}×</button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .small {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .small.err {
    color: var(--danger);
  }
  .none {
    flex: 1;
    display: grid;
    place-content: center;
    gap: var(--space-3);
    text-align: center;
  }
  .sim {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-6);
  }
  .top {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title strong {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title span {
    font-size: 13px;
    color: var(--text-muted);
  }
  /* Tappable: scrolls to the findings. */
  .chip {
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: none;
    border-radius: 999px;
    background: var(--chip);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-2);
    cursor: pointer;
  }
  .chip:disabled {
    cursor: default;
  }
  .chip.bad {
    color: var(--danger);
  }
  .chip.warn {
    color: var(--warn);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 340px;
    gap: var(--space-4);
  }
  .stage {
    position: relative;
    min-height: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    overflow: hidden;
  }
  .legend {
    position: absolute;
    left: var(--space-3);
    bottom: var(--space-3);
    margin: 0;
    padding: 6px 10px;
    list-style: none;
    display: flex;
    gap: var(--space-3);
    font-size: 13px;
    color: var(--text-2);
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    border-radius: var(--radius-s);
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .sw {
    width: 16px;
    height: 3px;
    border-radius: 2px;
  }
  .sw.done {
    background: var(--accent);
  }
  .sw.before {
    height: 4px;
    background: color-mix(in srgb, var(--text-muted) 30%, transparent);
  }
  .sw.arc {
    background: var(--arc);
  }
  .sw.open {
    background: var(--text-2);
  }
  .sw.rapid {
    background: repeating-linear-gradient(90deg, var(--text-muted) 0 4px, transparent 4px 8px);
  }
  .legend .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--arc);
  }
  /* The checks scroll; the next step stays below them, always in view. */
  aside {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  aside .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  aside section {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-l);
    padding: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  aside section.next {
    flex-shrink: 0;
    padding: var(--space-3);
  }
  /* Low screens (1280 × 720, 1024 × 768): "Jetzt" gets compact (the head's position shows in the
     picture), so the resume button and the top of "Prüfungen" stay in view. */
  @media (max-height: 780px) {
    aside section {
      padding: var(--space-3) var(--space-4);
    }
    aside .now dl,
    aside .now .label {
      display: none;
    }
  }
  .label {
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .now strong {
    font-family: var(--font-display);
    font-size: 20px;
  }
  .phase {
    color: var(--text-2);
  }
  .now dl {
    margin: var(--space-1) 0 0;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: var(--space-2);
  }
  .now dt {
    font-size: 13px;
    color: var(--text-muted);
  }
  .now dd {
    margin: 0;
    font-size: 15px;
  }
  .checks ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: 14px;
  }
  .checks li {
    display: flex;
    gap: var(--space-2);
    color: var(--text-2);
  }
  .mark {
    width: 16px;
    flex-shrink: 0;
    font-weight: 700;
  }
  li.ok .mark {
    color: var(--ok);
  }
  li.bad .mark {
    color: var(--danger);
  }
  li.warn .mark {
    color: var(--warn);
  }
  .finding {
    min-height: var(--touch);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-m);
    border: 1px solid var(--border);
    border-left: 4px solid var(--warn);
    background: var(--surface-2);
    text-align: left;
    font-size: 14px;
    line-height: 1.4;
    cursor: pointer;
  }
  .finding.error {
    border-left-color: var(--danger);
  }
  .finding:disabled {
    cursor: default;
  }
  .line {
    color: var(--text-muted);
  }
  .timeline {
    display: flex;
    align-items: flex-end;
    gap: var(--space-4);
  }
  /* One width for "Abspielen", "Anhalten" and "Nochmal": the slider does not jump. */
  .timeline > :global(.btn:first-child) {
    flex: none;
    width: 150px;
  }
  .track {
    flex: 1;
    position: relative;
  }
  .track input {
    width: 100%;
    height: var(--touch);
    accent-color: var(--accent);
  }
  /* Pierce markers sit on the slider rail (centre of the 44 px input). */
  .zprof {
    display: block;
    width: calc(100% - 16px);
    height: 40px;
    margin: 0 8px 16px;
    overflow: visible;
    border-bottom: 1px solid var(--border);
  }
  .zprof path {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .zprof line {
    stroke: var(--accent);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  /* Left of the strip, in the gap next to the play button. */
  .zlabel {
    position: absolute;
    top: 0;
    right: calc(100% + 4px);
    height: 40px;
    display: grid;
    grid-template-rows: auto 1fr auto;
    justify-items: end;
    font-size: 13px;
    line-height: 1.1;
    color: var(--text-muted);
    white-space: nowrap;
    pointer-events: none;
  }
  .zlabel span:first-child {
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
  }
  .zlabel span:nth-child(3) {
    align-self: end;
  }
  .pierces {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: calc(var(--touch) / 2 - 4px);
    height: 8px;
    pointer-events: none;
  }
  .pierces span {
    position: absolute;
    width: 8px;
    height: 8px;
    margin-left: -4px;
    border-radius: 50%;
    background: var(--arc);
  }
  .time {
    /* Centred on the slider. */
    line-height: var(--touch);
    min-width: 96px;
    text-align: right;
    color: var(--text-2);
  }
  .speeds {
    display: flex;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .speeds button {
    min-width: 48px;
    min-height: var(--touch);
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-weight: 700;
    cursor: pointer;
    outline-offset: -2px;
  }
  .speeds button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
</style>
