<script lang="ts">
  import Button from '../lib/components/Button.svelte';
  import JobPreview from '../lib/components/JobPreview.svelte';
  import { headAt, moveAt } from '../lib/job/draw';
  import { job } from '../lib/job/job.svelte';
  import { formatMm } from '../lib/machine-format';

  let { onback }: { onback: () => void } = $props();

  const SPEEDS = [1, 5, 10, 25, 50];
  let speed = $state(10);
  let playing = $state(false);
  let highlight = $state<number | null>(null);

  const p = $derived(job.program);
  const t = $derived(job.playhead);
  const head = $derived(p ? headAt(p, t) : null);
  const move = $derived(p ? moveAt(p, t) : undefined);
  const contour = $derived(p?.contours.findLast((c) => c.t0 <= t + 1e-9));
  const phase = $derived.by(() => {
    if (!p) return '';
    if (t >= p.duration) return 'Fertig';
    if (!move) return 'Durchstechen (Verweilzeit)';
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

  function clock(s: number): string {
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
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
    <Button variant="primary" onclick={onback}>Zur Maschine</Button>
  </div>
{:else}
  <div class="sim">
    <div class="top">
      <Button onclick={onback}>‹ Zurück</Button>
      <div class="title">
        <strong title={job.name}>{job.name}</strong>
        <span>{p.contours.length} Konturen · simuliert wird der fertige G-Code</span>
      </div>
      <span class="chip" class:bad={job.errors.length}>{job.errors.length} Fehler</span>
      <span class="chip" class:warn={job.hints.length}>{job.hints.length} Hinweis{job.hints.length === 1 ? '' : 'e'}</span>
    </div>

    <div class="body">
      <div class="stage">
        <JobPreview program={p} {t} wco={job.wco} head {highlight} label="Simulation des Jobs" />
        <ul class="legend" aria-label="Legende">
          <li><span class="sw done"></span>geschnitten</li>
          <li><span class="sw arc"></span>Brenner an</li>
          <li><span class="sw open"></span>offen</li>
          <li><span class="sw rapid"></span>Eilgang</li>
          <li><span class="dot"></span>Zündpunkt</li>
        </ul>
      </div>

      <aside>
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
        </section>
        <section class="checks" aria-label="Prüfungen">
          <span class="label">Prüfungen</span>
          <ul>
            {#each job.checks?.summary ?? [] as s (s.label)}
              <li class:ok={s.ok} class:bad={!s.ok && s.level === 'error'} class:warn={!s.ok && s.level === 'hint'}>
                <span class="mark" aria-hidden="true">{s.ok ? '✓' : s.level === 'error' ? '✕' : '!'}</span>{s.label}
              </li>
            {/each}
          </ul>
          {#each job.checks?.findings ?? [] as f, i (i)}
            <button type="button" class="finding {f.level}" onclick={() => jumpTo(f.contour)} disabled={f.contour === undefined}>
              {f.text}{#if f.line}<span class="line"> (Zeile {f.line})</span>{/if}
            </button>
          {/each}
        </section>
      </aside>
    </div>

    <div class="timeline">
      <Button variant="primary" size="l" label={playing ? 'Simulation anhalten' : 'Simulation abspielen'} onclick={toggle}>
        {playing ? '❚❚ Anhalten' : t >= p.duration ? '▶ Nochmal' : '▶ Abspielen'}
      </Button>
      <div class="track">
        <input
          type="range"
          min="0"
          max={p.duration}
          step="0.01"
          value={t}
          aria-label="Zeitpunkt der Simulation"
          oninput={(e) => {
            playing = false;
            job.playhead = Number((e.currentTarget as HTMLInputElement).value);
          }}
        />
        <div class="pierces" aria-hidden="true">
          {#each p.contours as c (c.index)}<span style:left="{(100 * c.t0) / Math.max(p.duration, 1e-9)}%"></span>{/each}
        </div>
      </div>
      <span class="mono time">{clock(t)} / {clock(p.duration)}</span>
      <div class="speeds" role="radiogroup" aria-label="Tempo">
        {#each SPEEDS as s (s)}
          <button type="button" role="radio" aria-checked={s === speed} class:sel={s === speed} onclick={() => (speed = s)}>{s}×</button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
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
  .chip {
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--chip);
    font-size: 14px;
    font-weight: 600;
    color: var(--text-2);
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
  aside {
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
    font-size: 12px;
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
    align-items: center;
    gap: var(--space-4);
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
  .pierces {
    position: absolute;
    left: 8px;
    right: 8px;
    top: calc(50% - 4px);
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
