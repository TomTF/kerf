<script lang="ts">
  /**
   * A bent sheet laid flat as it lies on the table: its bend lines dashed in the middle of what is
   * bent, one away from the eye dash-dotted. With `measures` the lines are numbered, and the
   * distances to set the stop of the press by stand below and at the left.
   */
  import { fmt } from '../cam/draw.svelte';
  import { contourBox, shapePath } from '../cam/layout';
  import type { BendLine, BentInfo, Shape } from '../cam/types';

  let { shape, info, measures = false, label = '' }: { shape: Shape; info: BentInfo; measures?: boolean; label?: string } = $props();

  let w = $state(0);
  let h = $state(0);
  /** A line of text, and what a digit of it takes (px). */
  const ROW = 18;
  const CHAR = 7.6;
  const RING = 11;

  /** Each distance under its place; one too long for it goes a row further out. */
  function chain(at: number[], px: (v: number) => number): { mid: number; row: number; text: string }[] {
    const ends = [-Infinity, -Infinity, -Infinity];
    return at.slice(1).map((z, i) => {
      const [a, b] = [px(at[i]!), px(z)].sort((p, q) => p - q) as [number, number];
      const text = fmt(z - at[i]!);
      const half = (text.length * CHAR) / 2 + 3;
      const mid = (a + b) / 2;
      const free = ends.findIndex((e) => e <= mid - half);
      const row = free < 0 ? ends.length - 1 : free;
      ends[row] = mid + half;
      return { mid, row, text };
    });
  }
  const rows = (c: { row: number }[]) => c.reduce((n, x) => Math.max(n, x.row + 1), 1);

  const view = $derived.by(() => {
    if (!w || !h) return null;
    const b = contourBox(shape.outer);
    const [bw, bh] = [b.maxX - b.minX, b.maxY - b.minY];
    const fit = (left: number, foot: number) => {
      const pad = measures ? 14 : Math.min(w, h) * 0.08;
      const s = Math.max(1e-6, Math.min((w - 2 * pad - left) / bw, (h - 2 * pad - foot) / bh));
      const x0 = left + (w - left - s * bw) / 2;
      const y0 = (h - foot + s * bh) / 2;
      const [x, y] = [(v: number) => x0 + (v - b.minX) * s, (v: number) => y0 - (v - b.minY) * s];
      return { s, x, y, x0, y0, across: chain(info.across.at, x), up: chain(info.up.at, (v) => -y(v)) };
    };
    if (!measures) return { ...fit(0, 0), bw, bh };
    // How many rows the distances need follows from the size, which they make smaller.
    let v = fit(ROW + 14, ROW + 12);
    v = fit(rows(v.up) * ROW + 14, rows(v.across) * ROW + 12);
    return { ...v, bw, bh };
  });

  /** The numbers, each on its line near the end, none on another or on a dot. */
  const numbers = $derived.by(() => {
    if (!view || !measures) return [];
    const set = info.dots.map(([x, y]) => ({ x: view.x(x), y: view.y(y) }));
    const out: typeof set = [];
    for (const l of info.bends) {
      // From the top of an upright line, from the left of any other.
      const long = [...l.parts].sort((p, q) => len(q) - len(p))[0]!;
      const [p, q] = long.map(([x, y]) => ({ x: view.x(x), y: view.y(y) })).sort((a, b) => (Math.abs(a.x - b.x) < 1 ? a.y - b.y : a.x - b.x)) as [{ x: number; y: number }, { x: number; y: number }];
      const all = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      let at = Math.min(RING + 12, all / 2);
      const spot = () => ({ x: p.x + ((q.x - p.x) * at) / all, y: p.y + ((q.y - p.y) * at) / all });
      while (at + 2 * RING < all && set.some((o) => Math.hypot(o.x - spot().x, o.y - spot().y) < 2 * RING + 2)) at += RING;
      set.push(spot());
      out.push(spot());
    }
    return out;
  });
  const len = ([[a, b], [c, d]]: BendLine['parts'][number]) => Math.hypot(a - c, b - d);

  /** The strip that is bent, along one piece of its line. */
  function strip(l: BendLine, [[a, b], [c, d]]: BendLine['parts'][number]): string {
    const long = Math.hypot(c - a, d - b) || 1;
    const [nx, ny] = [((b - d) / long) * (l.width / 2), ((c - a) / long) * (l.width / 2)];
    return [[a + nx, b + ny], [c + nx, d + ny], [c - nx, d - ny], [a - nx, b - ny]].map(([x, y]) => `${view!.x(x!)},${view!.y(y!)}`).join(' ');
  }
</script>

<div class="bend" bind:clientWidth={w} bind:clientHeight={h}>
  {#if view}
    <svg width={w} height={h} role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={!label}>
      <path class="sheet" d={shapePath(shape)} transform="translate({view.x(0)} {view.y(0)}) scale({view.s} {-view.s})" />
      {#each info.bends as l, i (i)}
        {#each l.parts as p, k (k)}
          <polygon class="strip" points={strip(l, p)} />
          <line class="mid" class:down={!l.up} x1={view.x(p[0][0])} y1={view.y(p[0][1])} x2={view.x(p[1][0])} y2={view.y(p[1][1])} />
        {/each}
      {/each}
      {#each info.dots as [x, y], i (i)}<circle class="dot" cx={view.x(x)} cy={view.y(y)} r={measures ? 4 : 2.5} />{/each}
      {#each numbers as at, i (i)}
        <circle class="ring" cx={at.x} cy={at.y} r={RING} />
        <text class="no" x={at.x} y={at.y + 4.5}>{i + 1}</text>
      {/each}
      {#if measures}
        {@const foot = view.y0 + 8}
        {@const side = view.x0 - 8}
        {#if view.across.length}
          <path class="ticks" d="M{view.x0} {foot + 4}H{view.x0 + view.bw * view.s}{info.across.at.map((v) => `M${view.x(v)} ${foot}v8`).join('')}" />
          {#each view.across as c, i (i)}<text x={c.mid} y={foot + 21 + c.row * ROW}>{c.text}</text>{/each}
        {:else}
          <text x={view.x0 + (view.bw * view.s) / 2} y={foot + 14}>{fmt(view.bw)} mm</text>
        {/if}
        {#if view.up.length}
          <path class="ticks" d="M{side - 4} {view.y0}V{view.y0 - view.bh * view.s}{info.up.at.map((v) => `M${side} ${view.y(v)}h-8`).join('')}" />
          {#each view.up as c, i (i)}<text transform="translate({side - 12 - c.row * ROW} {-c.mid}) rotate(-90)">{c.text}</text>{/each}
        {:else}
          <text transform="translate({side - 4} {view.y0 - (view.bh * view.s) / 2}) rotate(-90)">{fmt(view.bh)} mm</text>
        {/if}
      {/if}
    </svg>
  {/if}
</div>

<style>
  .bend {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  /* Out of the flow: it takes its size from the frame, never the other way round. */
  svg {
    position: absolute;
    inset: 0;
    display: block;
  }
  .sheet {
    fill: var(--sheet);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .strip {
    fill: var(--accent);
    opacity: 0.16;
  }
  .mid {
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 7 5;
  }
  .mid.down {
    stroke-dasharray: 12 4 2 4;
  }
  .dot {
    fill: var(--accent);
  }
  .ring {
    fill: var(--surface);
    stroke: var(--accent);
    stroke-width: 1.5;
  }
  .ticks {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1;
  }
  text {
    font-size: 13px;
    font-weight: 500;
    text-anchor: middle;
    fill: var(--text-muted);
  }
  .no {
    font-weight: 600;
    fill: var(--text);
  }
</style>
