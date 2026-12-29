<script lang="ts">
  /**
   * Z3: the settings of a pattern (Reihe, Raster, Lochkreis), what is left out, the check with
   * its computed ways out in the same box (Z3c, rule 3), and "Muster auflösen" / "Nur erstes Loch".
   */
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import CountStepper from '../../lib/components/CountStepper.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import { fmt } from '../../lib/cam/draw.svelte';
  import { roomFor, type Pattern, type PatternKind, type PatternSize } from '../../lib/sketch/model';
  import { circleAt, fixes, total, type Finding, type Fix } from '../../lib/sketch/pattern';
  import { unchecked } from '../../lib/sketch/sizes';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { patternTitle } from '../../lib/sketch/pattern-text';

  /** `web`: the least material between holes and to the edge (mm), from the sheet thickness. */
  let { p, finding, web }: { p: Exclude<Pattern, { kind: 'mirror' }>; finding: Finding | undefined; web: number } = $props();

  const t = $derived(m().draw.sketch.pattern);
  /** Most holes this pattern may have beside the other patterns. */
  const room = $derived(roomFor(sketch.s, p));
  const KINDS: Exclude<PatternKind, 'mirror'>[] = ['row', 'grid', 'circle'];
  // Worked out on a copy of the sketch within a fixed time; not while a point is dragged.
  const ways = $derived(finding && !sketch.dragging ? fixes(sketch.s, finding, web) : []);
  const headline = $derived(finding ? (finding.out.length ? t.out(finding.out.length) : t.tight(finding.tight.length)) : '');
  const noFix = $derived(finding?.out.includes(0) ? t.noFix.first : finding?.out.length ? t.noFix.out : t.noFix.tight);
  /** Its sizes from the photo, not checked yet. */
  const photo = $derived(p.from ? unchecked(sketch.s).filter((z) => z.pat === p.id) : []);
  const from = (which: PatternSize) => !!p.from?.includes(which);
  const circle = $derived(p.kind === 'circle' ? circleAt(sketch.s, p) : null);

  /** The words on a fix button; the same step again only moves the pattern to the middle. */
  function fixText(f: Fix): string {
    if (f.kind === 'fewer') return p.kind === 'circle' ? t.fix.fewerCircle(f.n) : t.fix.fewer(f.n);
    if (f.kind === 'fewerGrid' && f.dx !== undefined && f.dy !== undefined) return t.fix.fewerWider(f.nx, f.ny, f.dx === f.dy ? fmt(f.dx) : `${fmt(f.dx)} / ${fmt(f.dy)}`);
    if (f.kind === 'fewerGrid') return t.fix.fewerGrid(f.nx, f.ny);
    if (f.kind === 'edge') return t.fix.edge(fmt(f.edge));
    if (f.kind === 'pcd') return t.fix.pcd(fmt(f.d));
    if (f.kind === 'step' && p.kind === 'row') {
      if (f.step === p.step) return t.fix.centre;
      const arrow = p.dir === 'x' ? '→ ' : p.dir === 'y' ? '↑ ' : '';
      return t.fix.step(`${arrow}${fmt(f.step)}`);
    }
    if (f.kind === 'gridStep' && p.kind === 'grid') {
      const parts = [f.dx !== p.dx ? `→ ${fmt(f.dx)}` : '', f.dy !== p.dy ? `↑ ${fmt(f.dy)}` : ''].filter(Boolean);
      return parts.length ? t.fix.step(parts.join(' ')) : t.fix.centre;
    }
    return t.fix.centre;
  }
</script>

<Card title={patternTitle(sketch.s, p)}>
  <p class="count">{t.holes(total(p), p.skip.length)}</p>
  <ScrollArea>
    {#if finding}
      <!-- The ways out first, so they are in view without scrolling (rule 3). -->
      <div class="finding" role="group" aria-label={headline}>
        <p class="head">{headline}</p>
        {#each ways as f, i (i)}
          <Button variant={i === 0 ? 'primary' : 'secondary'} onclick={() => sketch.fix(p.id, f)}>{fixText(f)}</Button>
        {:else}
          <p>{noFix}</p>
        {/each}
        <p class="web">{t.web(fmt(web))}</p>
      </div>
    {/if}
    <div class="seg" role="group" aria-label={t.label}>
      {#each KINDS as k (k)}
        <button type="button" class:sel={p.kind === k} aria-pressed={p.kind === k} onclick={() => sketch.setKind(p.id, k)}>{t.kind[k]}</button>
      {/each}
    </div>

    <div class="rows">
      {#if p.kind === 'row'}
        <div class="row">
          <span>{t.dir}</span>
          <div class="seg">
            <button type="button" class:sel={p.dir === 'x'} aria-pressed={p.dir === 'x'} aria-label="{t.dir} X" onclick={() => sketch.setDir(p.id, 'x')}>→</button>
            <button type="button" class:sel={p.dir === 'y'} aria-pressed={p.dir === 'y'} aria-label="{t.dir} Y" onclick={() => sketch.setDir(p.id, 'y')}>↑</button>
            <button type="button" class:sel={typeof p.dir === 'number' || sketch.lineFor === p.id} aria-pressed={typeof p.dir === 'number'} onclick={() => (sketch.lineFor = p.id)}>{t.alongLine}</button>
          </div>
        </div>
        <div class="row">
          <span>{t.count}</span>
          <CountStepper label={t.count} value={p.n} min={2} max={room} onchange={(n) => sketch.setPattern(p.id, { n })} />
        </div>
        <div class="row">
          <span>{t.spread}</span>
          <div class="seg wrap">
            <button type="button" class:sel={p.spread === 'step'} aria-pressed={p.spread === 'step'} onclick={() => sketch.setSpread(p.id, 'step')}>{t.step}</button>
            <button type="button" class:sel={p.spread === 'edges'} aria-pressed={p.spread === 'edges'} onclick={() => sketch.setSpread(p.id, 'edges')}>{t.edges}</button>
          </div>
        </div>
        {#if p.spread === 'edges'}
          <div class="row">
            <span>{t.edge}</span>
            <NumberField compact label={t.edge} unit={t.edgeUnit} value={p.edge} min={0} max={5000} onchange={(v) => sketch.setEdge(p.id, v)} />
          </div>
        {:else}
          <div class="row">
            <span>{t.step}</span>
            <NumberField compact label={t.step} about={from('step')} value={p.step} min={0.1} max={5000} onchange={(step) => sketch.setPattern(p.id, { step })} />
          </div>
        {/if}
      {:else if p.kind === 'grid'}
        <div class="row">
          <span>{t.count}</span>
          <div class="pair">
            <NumberField compact label="{t.count} →" unit="" int value={p.nx} min={1} max={100} onchange={(nx) => sketch.setPattern(p.id, { nx })} />
            <span class="x">×</span>
            <NumberField compact label="{t.count} ↑" unit="" int value={p.ny} min={1} max={100} onchange={(ny) => sketch.setPattern(p.id, { ny })} />
          </div>
        </div>
        <div class="row">
          <span>{t.step}</span>
          <div class="pair">
            <NumberField compact label={t.stepX} unit="→" about={from('dx')} value={p.dx} min={0.1} max={5000} onchange={(dx) => sketch.setPattern(p.id, { dx })} />
            <NumberField compact label={t.stepY} unit="↑" about={from('dy')} value={p.dy} min={0.1} max={5000} onchange={(dy) => sketch.setPattern(p.id, { dy })} />
          </div>
        </div>
        <button type="button" class="check" class:on={p.stagger} role="switch" aria-checked={p.stagger} onclick={() => sketch.setPattern(p.id, { stagger: !p.stagger })}>
          <span class="box" aria-hidden="true">{p.stagger ? '✓' : ''}</span>{t.stagger}
        </button>
      {:else if circle}
        <div class="row">
          <span>{t.count}</span>
          <CountStepper label={t.count} value={p.n} min={2} max={room} onchange={(n) => sketch.setPattern(p.id, { n })} />
        </div>
        <div class="row">
          <span>{t.pcd}</span>
          <NumberField compact label={t.pcd} about={from('d')} value={circle.r * 2} min={0.1} max={10000} onchange={(d) => sketch.setCircle(p.id, { d })} />
        </div>
        <div class="row">
          <span>{t.spread}</span>
          <div class="seg wrap">
            <button type="button" class:sel={p.whole} aria-pressed={p.whole} onclick={() => sketch.setPattern(p.id, { whole: true })}>{t.whole}</button>
            <button type="button" class:sel={!p.whole} aria-pressed={!p.whole} onclick={() => sketch.setPattern(p.id, { whole: false })}>{t.range}</button>
          </div>
        </div>
        {#if !p.whole}
          <div class="row">
            <span>{t.span}</span>
            <NumberField compact label={t.span} unit="°" value={p.span} min={1} max={359} onchange={(span) => sketch.setPattern(p.id, { span })} />
          </div>
        {/if}
        <div class="row">
          <span>{t.start}</span>
          <NumberField compact label={t.start} unit="°" value={Math.round(circle.start * 10) / 10} min={0} max={359.9} onchange={(start) => sketch.setCircle(p.id, { start })} />
        </div>
        <p class="hint">{t.startHint}</p>
      {/if}
    </div>

    {#each photo as z (z.key)}<Button onclick={() => sketch.confirm(z.key)}>{m().photo.fits(fmt(z.value))}</Button>{/each}
    {#if sketch.message === 'conflict'}<p class="draw-why" role="status">{m().draw.sketch.conflict}</p>{/if}
    {#if sketch.message === 'tooMany'}<p class="draw-why" role="status">{m().draw.sketch.tooMany(sketch.limit)}</p>{/if}

    {#if p.skip.length}
      <div class="left">
        <span>{t.skipped(p.skip.length)}</span>
        <Button onclick={() => sketch.restore(p.id)}>{t.restore}</Button>
      </div>
    {/if}
  </ScrollArea>
  <!-- Opened by its number in "Bemaßen": back to the tool. -->
  {#if sketch.tool === 'dim'}
    <Button onclick={() => sketch.pick([])}>{m().draw.sketch.dim.close}</Button>
  {:else}
    <div class="ends">
      <Button variant="quiet" onclick={() => sketch.endPattern(p.id, 'dissolve')}>{t.dissolve}</Button>
      <Button variant="quiet" onclick={() => sketch.endPattern(p.id, 'first')}>{t.first}</Button>
    </div>
  {/if}
</Card>

<style>
  .count {
    margin: calc(-1 * var(--space-2)) 0 0;
    color: var(--text-muted);
    font-size: 13px;
  }
  .rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .row {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2);
    color: var(--text-2);
    font-size: 14px;
  }
  .row .seg button {
    padding: 0 var(--space-2);
  }
  /* "Rand zu Rand", "Ganzer Kreis": two lines rather than a cut word. */
  .seg.wrap button {
    white-space: normal;
    line-height: 1.15;
  }
  .pair {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .pair > :global(*) {
    flex: 1;
  }
  .x {
    flex: none !important;
    color: var(--text-muted);
  }
  .hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 13px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .box {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border: 1.5px solid var(--text-muted);
    border-radius: 5px;
    font-size: 14px;
  }
  .check.on .box {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .left {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    font-size: 14px;
  }
  .finding {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--warn);
    border-radius: var(--radius-m);
    font-size: 14px;
    color: var(--text-2);
  }
  .finding p {
    margin: 0;
  }
  .finding .head {
    color: var(--text);
    font-weight: 700;
  }
  .finding .web {
    color: var(--text-muted);
    font-size: 13px;
  }
  /* A fix names its numbers: two lines rather than cut words in the narrow column. */
  .finding :global(.btn) {
    white-space: normal;
    line-height: 1.2;
    padding: 4px var(--space-3);
  }
  .ends {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .ends :global(.btn) {
    padding: 4px var(--space-2);
    white-space: normal;
    line-height: 1.2;
  }
</style>
