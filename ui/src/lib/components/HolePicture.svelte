<script lang="ts">
  /**
   * A hole pattern ("Nur Löcher", 6b) as a picture: the holes, the helper lines dashed with the
   * edge they mark, the part they outline dotted, and the reference point as the magenta laser
   * cross. Front is at the bottom, as the part lies on the table. Drawn in screen pixels, so the
   * words keep the size of the other pictures and a fixed margin, whatever the part's size.
   * `labels`: the edge names, "Bezug" and the reference's distances to the first hole (large
   * pictures); `refText` says something else at the reference ("Bezug: hierhin"), `target` draws
   * it as a dashed target still to be reached (M10), `highlight` makes an edge stand out (Ausrichten).
   */
  import { contourBox, contourPath } from '../cam/layout';
  import { edgeOfLine, type Edge, type HolePattern } from '../sketch/holes';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';

  let {
    pattern,
    labels = false,
    label,
    refText = null,
    target = false,
    highlight = null,
  }: { pattern: HolePattern; labels?: boolean; label?: string; refText?: string | null; target?: boolean; highlight?: Edge | null } = $props();

  const t = $derived(m().draw.sketch.holes);
  let w = $state(0);
  let h = $state(0);
  const box = $derived(contourBox(pattern.shape.outer));
  /** Room around the drawing (px): the words need more. */
  const pad = $derived(labels ? 56 : 6);
  const k = $derived(Math.max(0, Math.min((w - 2 * pad) / Math.max(box.maxX - box.minX, 1), (h - 2 * pad) / Math.max(box.maxY - box.minY, 1))));
  /** Model to screen: centred, y up. */
  const sx = (x: number) => w / 2 + (x - (box.minX + box.maxX) / 2) * k;
  const sy = (y: number) => h / 2 - (y - (box.minY + box.maxY) / 2) * k;
  const cross = $derived(labels ? 14 : 7);
  const rx = $derived(sx(0));
  const ry = $derived(sy(0));

  /** The part the helper lines outline (the box of them), dotted; null without a front and a left one. */
  const part = $derived.by(() => {
    const edges = pattern.help.map(edgeOfLine);
    if (!edges.includes('front') || !edges.includes('left')) return null;
    const xs = pattern.help.flatMap(([x1, , x2]) => [x1, x2]);
    const ys = pattern.help.flatMap(([, y1, , y2]) => [y1, y2]);
    const x0 = sx(Math.min(...xs));
    const x1 = sx(Math.max(...xs));
    const y0 = sy(Math.max(...ys));
    const y1 = sy(Math.min(...ys));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  });

  /** Edge names at the line ends: under the front edge's right end, over the left edge's top end. */
  const tags = $derived(
    labels
      ? pattern.help.flatMap((l) => {
          const edge = edgeOfLine(l);
          const [x1, y1, x2, y2] = l;
          if (edge === 'front') return [{ x: sx(Math.max(x1, x2)), y: sy(y1) + 16, anchor: 'end', text: t.edge.front }];
          if (edge === 'left') return [{ x: sx(x1) + 4, y: sy(Math.max(y1, y2)) - 14, anchor: 'start', text: t.edge.left }];
          return [];
        })
      : [],
  );

  /** The reference's distances to the first hole (the one nearest to it), as drawn in Zeichnen. */
  const dims = $derived.by(() => {
    if (!labels) return null;
    const first = pattern.shape.holes
      .map(contourBox)
      .map((b) => ({ cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, r: (b.maxX - b.minX) / 2 }))
      .sort((a, b) => a.cx + a.cy - (b.cx + b.cy))[0];
    if (!first || first.cx <= 0 || first.cy <= 0) return null;
    return { ...first, x: num(first.cx, 1), y: num(first.cy, 1) };
  });
</script>

<div class="pic" bind:clientWidth={w} bind:clientHeight={h}>
  {#if w > 0 && h > 0}
    <svg width={w} height={h} role="img" aria-label={label ?? pattern.name}>
      {#if part}<rect class="part" x={part.x} y={part.y} width={part.w} height={part.h} />{/if}
      {#each pattern.help as l, i (i)}
        {@const [x1, y1, x2, y2] = l}
        <line class="help" class:hi={highlight !== null && edgeOfLine(l) === highlight} x1={sx(x1)} y1={sy(y1)} x2={sx(x2)} y2={sy(y2)} />
      {/each}
      {#each pattern.shape.holes as c, i (i)}
        <path class="hole" d={contourPath(c)} transform="translate({sx(0)} {sy(0)}) scale({k} {-k})" vector-effect="non-scaling-stroke" />
      {/each}
      {#if dims}
        <line class="dim" x1={rx} y1={sy(dims.cy)} x2={sx(dims.cx - dims.r)} y2={sy(dims.cy)} />
        <line class="dim" x1={sx(dims.cx)} y1={ry} x2={sx(dims.cx)} y2={sy(dims.cy - dims.r)} />
        <text class="dimtext" x={(rx + sx(dims.cx - dims.r)) / 2} y={sy(dims.cy) - 9} style:text-anchor="middle">{dims.x}</text>
        <text class="dimtext" x={sx(dims.cx) + 5} y={(ry + sy(dims.cy - dims.r)) / 2} style:text-anchor="start">{dims.y}</text>
      {/if}
      <g class="ref" class:target>
        {#if target}<circle class="aim" cx={rx} cy={ry} r={cross * 1.1} />{/if}
        <circle cx={rx} cy={ry} r={cross * 0.6} />
        <path d="M{rx - cross} {ry}H{rx + cross}M{rx} {ry - cross}V{ry + cross}" />
      </g>
      {#each tags as l, i (i)}
        <text x={l.x} y={l.y} style:text-anchor={l.anchor}>{l.text}</text>
      {/each}
      {#if labels}
        <!-- A row below the edge name: the two never touch. -->
        <text class="reftag" x={rx - 6} y={ry + 36} style:text-anchor="start">{refText ?? t.refTag}</text>
      {/if}
    </svg>
  {/if}
</div>

<style>
  .pic {
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  svg {
    display: block;
  }
  .part {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1;
    stroke-dasharray: 2 4;
  }
  .help {
    stroke: var(--text-muted);
    stroke-width: 1.5;
    stroke-dasharray: 8 5;
  }
  .help.hi {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .hole {
    fill: var(--surface-3);
    stroke: var(--text);
    stroke-width: 2;
  }
  .dim {
    stroke: var(--text-muted);
    stroke-width: 1;
  }
  .ref.target .aim {
    stroke-dasharray: 4 3;
  }
  .ref circle,
  .ref path {
    fill: none;
    stroke: var(--laser);
    stroke-width: 2;
  }
  text {
    fill: var(--text-2);
    font-family: var(--font-ui);
    font-size: 13px;
    dominant-baseline: central;
  }
  .dimtext {
    font-family: var(--font-mono);
    font-size: 12px;
  }
  .reftag {
    fill: var(--laser);
    font-weight: 700;
  }
</style>
