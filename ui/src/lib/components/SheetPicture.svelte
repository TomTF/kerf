<script lang="ts">
  import type { Box } from '../job/program';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { sheetPicture } from '../sheet-picture';

  /**
   * The sheet picture of the step "Blech" (rule 5, M1, M6): the sheet edge, the job's outline on it
   * (dashed), the front left corner as the zero in blue, named below it. A turned sheet shows its
   * angle against the X axis; with `point2` (mm along the front edge) the edge measurement's two
   * points, the angle in amber while it is asked about.
   */
  let {
    sheet,
    job,
    rotation,
    point2 = null,
    locked = [],
    view = null,
    plain = false,
    width,
    height,
  }: {
    sheet: { w: number; h: number };
    job: Box | null;
    rotation: number;
    point2?: number | null;
    /** Locked areas of earlier jobs, as hatched blocks. */
    locked?: Box[];
    /** The part of the sheet shown (zoom rule, 11.4); the whole sheet when null. */
    view?: Box | null;
    /** The small picture of the start dialog: no text, only the drawing. */
    plain?: boolean;
    width: number;
    height: number;
  } = $props();

  const t = $derived(m().machine);
  const foot = $derived(plain ? 0 : 15);
  const p = $derived(sheetPicture({ sheet, job, rotation, point2, locked, view, size: { w: width, h: height, pad: 6, foot } }));
  /** The corner's name under the picture; a narrow picture says only "Ecke" (the hint beside it names which). */
  const cornerText = $derived(point2 !== null ? t.edge.p1 : width < 180 ? t.setup.pictureZeroShort : t.setup.pictureZero);
  /** From the corner on, moved left as far as it needs to fit (about 6 px a letter). */
  const labelX = $derived(Math.max(2, Math.min(p.corner[0] - 4, width - 4 - cornerText.length * 6)));
</script>

<svg class="pic" viewBox="0 0 {width} {height}" {width} {height} role="img" aria-label={t.setup.picture}>
  <defs>
    <pattern id="pic-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <path d="M0 0V6" class="hatch" />
    </pattern>
  </defs>
  <polygon class="sheet" points={p.sheet} />
  {#each p.locked as l, i (i)}<polygon class="locked" points={l} />{/each}
  {#if p.job}<polygon class="job" points={p.job} />{/if}
  {#if p.angle}
    <path class="axis" d={p.angle.axis} />
    <path class="arc" class:ask={point2 !== null} d={p.angle.arc} />
    <text class="deg" class:ask={point2 !== null} x={p.angle.label[0]} y={p.angle.label[1]} dominant-baseline="middle">{num(Math.abs(rotation), 1)}°</text>
  {/if}
  <path class="legs" d={p.legs} />
  <circle class="corner" cx={p.corner[0]} cy={p.corner[1]} r="3.5" />
  {#if p.point2}
    <circle class="corner" cx={p.point2[0]} cy={p.point2[1]} r="3.5" />
    <text class="name" x={p.point2[0]} y={p.point2[1] - 7} text-anchor="middle">{t.edge.p2}</text>
  {/if}
  {#if !plain}<text class="name zero" x={labelX} y={height - 4}>{cornerText}</text>{/if}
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
  .sheet {
    fill: var(--surface-3);
    stroke: var(--text-muted);
    stroke-width: 1.5;
  }
  /* Locked: hatched with a dashed edge, as in Schneiden. */
  .locked {
    fill: url(#pic-hatch);
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 3 2;
  }
  .hatch {
    stroke: var(--border-strong);
    stroke-width: 1;
  }
  .job {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1;
    stroke-dasharray: 3 3;
  }
  .axis {
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 3 3;
  }
  .arc {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.5;
  }
  .legs {
    fill: none;
    stroke: var(--accent);
    stroke-width: 3;
  }
  .corner {
    fill: var(--accent);
  }
  text {
    font-size: 11px;
    font-weight: 600;
  }
  .name {
    fill: var(--accent);
  }
  .deg {
    fill: var(--text-2);
  }
  /* The angle asked about: amber, a finding that waits for an answer. */
  .arc.ask {
    stroke: var(--warn);
  }
  .deg.ask {
    fill: var(--warn);
  }
</style>
