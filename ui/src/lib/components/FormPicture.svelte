<script lang="ts">
  import { formPicture } from '../form-picture';
  import { formText } from '../profile/words';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * The free sheet shape as a picture (Design-Konzept 4a, M9, M9b, M9c, rule 5): numbered points,
   * the sheet edge solid, the margin dashed inside it, the laser crosshair with a dashed line from
   * the last point and the closing line to point 1 while open, a crossing in amber, the probe spot
   * and the job on it (contours over the margin in amber). `small`: the step's own picture, points
   * without numbers and no labels. Before the shape is taken a point can be tapped (4a, M9c): the
   * step then offers "Hinfahren" and "Löschen".
   */
  let { width, height, small = false }: { width: number; height: number; small?: boolean } = $props();

  const t = $derived(formText());
  const f = sheetForm;
  const foot = $derived(small || !f.closed ? 0 : 16);
  const p = $derived(
    formPicture({
      points: f.points,
      closed: f.closed,
      here: f.here,
      inner: f.inner,
      probe: f.taken && !f.check ? f.probeSpot : null,
      crossing: f.crossing,
      job: f.jobPicture,
      ghost: f.ghost,
      size: { w: width, h: height, pad: small ? 8 : 18, foot },
      labelW: t.probeSpot.length * 6.5,
    }),
  );
  const r = $derived(small ? 3 : 9);
  /** Points can be tapped until the shape is taken; 24 px round them makes 48 px to hit. */
  const tappable = $derived(!f.taken && f.points.length > 0);
</script>

<svg class="pic" viewBox="0 0 {width} {height}" {width} {height} role="img" aria-label={t.picture}>
  {#if f.closed}
    <polygon class="edge closed" points={p.edge} />
  {:else if p.marks.length > 1}
    <polyline class="edge" points={p.edge} />
  {/if}
  <!-- On top of the sheet's fill, else it hides under it. -->
  {#if p.inner}<polygon class="margin" points={p.inner} />{/if}
  {#each p.job as c, i (i)}
    <path class="job" class:out={c.out} d={c.d} />
  {/each}
  <!-- M9d: where "Lage übernehmen" puts the file, dashed over where it lies now. -->
  {#if p.ghost}<path class="ghost" d={p.ghost} />{/if}
  {#if p.closing}
    <path class="closing" d={p.closing.d} />
    {#if !small}<text class="note" x={p.closing.label[0]} y={p.closing.label[1]} text-anchor="middle">{t.closesTo}</text>{/if}
  {/if}
  {#if p.toHere}<path class="tohere" d={p.toHere} />{/if}
  {#if p.cross}
    <path class="cross" d={p.cross.d} />
    <circle class="crossat" cx={p.cross.at[0]} cy={p.cross.at[1]} r={small ? 4 : 9} />
    {#if !small}<text class="warn" x={p.cross.at[0] + 12} y={p.cross.at[1] - 10}>{t.crossMark}</text>{/if}
  {/if}
  {#each p.marks as k (k.n)}
    {@const sel = f.picked === k.n - 1}
    {#if f.closed && !sel && !f.picking}
      <circle class="dot" cx={k.at[0]} cy={k.at[1]} r={small ? 2 : 3} />
    {:else}
      <circle class="mark" class:sel class:pick={f.picking} cx={k.at[0]} cy={k.at[1]} {r} />
      {#if !small}<text class="num" x={k.at[0]} y={k.at[1]} text-anchor="middle" dominant-baseline="central">{k.n}</text>{/if}
    {/if}
  {/each}
  {#if p.probe}
    <g class="probe">
      <circle cx={p.probe[0]} cy={p.probe[1]} r={small ? 4 : 8} />
      <path d="M{p.probe[0] - (small ? 6 : 12)} {p.probe[1]}h{small ? 12 : 24}M{p.probe[0]} {p.probe[1] - (small ? 6 : 12)}v{small ? 12 : 24}" />
    </g>
    {#if !small && p.probeLabel}<text class="name" x={p.probeLabel.at[0]} y={p.probeLabel.at[1]} text-anchor={p.probeLabel.anchor}>{t.probeSpot}</text>{/if}
  {/if}
  {#if p.here}
    <g class="laser">
      <circle cx={p.here[0]} cy={p.here[1]} r={small ? 3 : 6} />
      <path d="M{p.here[0] - (small ? 6 : 11)} {p.here[1]}h{small ? 12 : 22}M{p.here[0]} {p.here[1] - (small ? 6 : 11)}v{small ? 12 : 22}" />
    </g>
    {#if !small}<text class="lasername" x={p.here[0] + 13} y={p.here[1] - 9}>{t.laserCross}</text>{/if}
  {/if}
  {#if tappable}
    {#each p.marks as k (k.n)}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <circle class="hit" role="button" tabindex="-1" aria-label={t.pointN(k.n)} cx={k.at[0]} cy={k.at[1]} r="24" onclick={() => f.choose(k.n - 1)} />
    {/each}
  {/if}
  {#if foot}
    <text class="legend" x="8" y={height - 5}>{t.legendEdge} ── · {t.legendMargin(num(f.margin))} - - -</text>
  {/if}
</svg>

<style>
  .pic {
    flex: none;
    display: block;
    max-width: 100%;
    height: auto;
    background: var(--canvas);
    border-radius: var(--radius-s);
  }
  /* Rule 5: the sheet edge solid, the margin dashed inside it. */
  .edge {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }
  .edge.closed {
    fill: var(--surface-3);
    stroke: var(--text-muted);
    stroke-width: 1.5;
  }
  .margin {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1;
    stroke-dasharray: 4 3;
  }
  .tohere {
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 5 4;
  }
  .closing {
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 1 3;
  }
  /* A crossing is a finding to fix: amber (rule 3), not red. */
  .cross {
    stroke: var(--warn);
    stroke-width: 2;
    stroke-dasharray: 6 3;
  }
  .crossat {
    fill: none;
    stroke: var(--warn);
    stroke-width: 2;
  }
  .mark {
    fill: var(--canvas);
    stroke: var(--accent);
    stroke-width: 2;
  }
  .mark.pick {
    stroke-width: 3;
  }
  .mark.sel {
    fill: var(--accent);
  }
  .dot {
    fill: var(--text-muted);
  }
  .hit {
    fill: transparent;
    cursor: pointer;
  }
  .job {
    fill: none;
    stroke: var(--text);
    stroke-width: 1.2;
  }
  .ghost {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 5 3;
  }
  .job.out {
    stroke: var(--warn);
    stroke-width: 1.6;
  }
  .probe circle,
  .probe path {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  .laser circle,
  .laser path {
    fill: none;
    stroke: var(--laser);
    stroke-width: 1.5;
  }
  text {
    font-size: 11px;
    font-weight: 600;
  }
  .num {
    fill: var(--text);
    font-size: 10px;
    font-weight: 700;
  }
  .note,
  .legend {
    fill: var(--text-muted);
    font-weight: 500;
  }
  .name {
    fill: var(--accent);
  }
  .lasername {
    fill: var(--laser);
  }
  .warn {
    fill: var(--warn);
  }
</style>
