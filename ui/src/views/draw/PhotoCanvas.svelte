<script lang="ts">
  /**
   * The photo from straight above with the outline Kerf found on it. A cutout tapped is left out and
   * taken back in. The places to look at carry their number; one chosen is shown large.
   */
  import { m } from '../../lib/i18n/i18n.svelte';
  import { num } from '../../lib/i18n/format';
  import { photo, type Unsure } from '../../lib/photo/photo.svelte';
  import { boxOf, type Edge } from '../../lib/photo/shapes';

  let { zoom = null, onspot }: { /** The place shown large. */ zoom?: Unsure | null; onspot: (s: Unsure) => void } = $props();

  let W = $state(0);
  let H = $state(0);
  const box = $derived(boxOf(photo.part!.shapes[0]!.edge));
  const all = $derived(photo.around);
  /** The picture fills its place, but never at the cost of the part or its sizes. */
  const view = $derived.by(() => {
    const f = photo.flat!;
    const cover = Math.max(W / f.w, H / f.h);
    const k = Math.min(cover, Math.max(1, W - 130) / (all.maxX - all.minX), Math.max(1, H - 90) / (all.maxY - all.minY));
    if (!zoom) return { k, x: (all.minX + all.maxX) / 2, y: (all.minY + all.maxY) / 2 };
    // Large, but only what the picture has: no empty strip beside it.
    const near = Math.max(cover, 9);
    const keep = (v: number, from: number, size: number, room: number) => Math.min(from + size - room / near / 2, Math.max(from + room / near / 2, v));
    return { k: near, x: keep(zoom.at[0], f.x, f.w, W), y: keep(zoom.at[1], f.y, f.h, H) };
  });
  const X = (x: number) => W / 2 + (x - view.x) * view.k;
  const Y = (y: number) => H / 2 - (y - view.y) * view.k;
  const xy = (p: [number, number]) => `${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`;

  function path(e: Edge): string {
    if (e.kind === 'circle') {
      const r = (e.r * view.k).toFixed(1);
      return `M${xy([e.c[0] - e.r, e.c[1]])}A${r} ${r} 0 1 0 ${xy([e.c[0] + e.r, e.c[1]])}A${r} ${r} 0 1 0 ${xy([e.c[0] - e.r, e.c[1]])}Z`;
    }
    return `M${xy(e.segs[0]!.a)}${e.segs
      .map((s) => {
        if (s.kind === 'line') return `L${xy(s.b)}`;
        const at = (p: [number, number]) => Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
        const turn = (((s.ccw ? at(s.b) - at(s.a) : at(s.a) - at(s.b)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const r = (s.r * view.k).toFixed(1);
        return `A${r} ${r} 0 ${turn > Math.PI ? 1 : 0} ${s.ccw ? 0 : 1} ${xy(s.b)}`;
      })
      .join('')}Z`;
  }

  const t = $derived(m().photo);
  const size = (g: { look: string; w: number; h: number }) => (g.look === 'circle' ? `⌀ ${num(g.w, 1)}` : `${num(g.w, 1)} × ${num(g.h, 1)}`);
  /** The sizes beside the drawing: overall, and one of each group of cutouts where there is room. */
  const tags = $derived.by(() => {
    const first = photo.read?.found[0];
    // Seen at an angle, a thick part's holes look like crescents until the thickness is known.
    if (!first || zoom || photo.open === 'thick' || photo.open === 'kind') return [];
    const out: { x: number; y: number; text: string; w: number }[] = [];
    const put = (x: number, y: number, text: string, must = false) => {
      const w = text.length * 9 + 18;
      const clear = photo.left.every((s) => Math.abs(X(s.at[0]) - x) > w / 2 + 24 || Math.abs(Y(s.at[1]) - y) > 40);
      const free = clear && x > w / 2 && x < W - w / 2 && y > 16 && y < H - 16 && out.every((o) => Math.abs(o.x - x) > (o.w + w) / 2 + 2 || Math.abs(o.y - y) > 32);
      if (free || must) out.push({ x, y, text, w });
    };
    const round = first.look === 'circle';
    // Beside a marked place the overall size moves along its side.
    const low = photo.left.some((s) => Math.abs(X(s.at[0]) - X((box.minX + box.maxX) / 2)) < 70 && Math.abs(Y(s.at[1]) - Y(box.minY)) < 60);
    put(X((box.minX + box.maxX) / 2) + (low ? 110 : 0), Math.min(H - 18, Y(box.minY) + 24), `${round ? '⌀ ' : ''}${num(first.w, 1)}`, true);
    if (!round) {
      const text = num(first.h, 1);
      put(Math.max(text.length * 4.5 + 12, X(box.minX) - text.length * 4.5 - 16), Y((box.minY + box.maxY) / 2), text, true);
    }
    for (const g of photo.groups) {
      const i = g.of.find((o) => !photo.off.has(o));
      if (i === undefined) continue;
      const b = boxOf(photo.part!.shapes[i]!.edge);
      const text = size(g);
      const x = X((b.minX + b.maxX) / 2);
      const below = Y(b.minY) + 24;
      if (!photo.line) {
        put(x, below, text);
        continue;
      }
      // Under it, within it or over it, wherever it covers no line. Else the list alone says it.
      const y = [below, Y((b.minY + b.maxY) / 2), Y(b.maxY) - 24].find((y) => !covers(x, y, text.length * 9 + 18));
      if (y !== undefined) put(x, y, text);
    }
    return out;
  });
  /** Whether a tag there would lie on a line of the drawing. */
  function covers(x: number, y: number, w: number): boolean {
    const on = (px: number, py: number) => Math.abs(px - x) < w / 2 + 3 && Math.abs(py - y) < 17;
    return photo.part!.shapes.some(({ edge: e }) => {
      if (e.kind === 'circle') {
        const [dx, dy, r] = [X(e.c[0]) - x, Y(e.c[1]) - y, e.r * view.k];
        return Math.max(0, Math.abs(dx) - w / 2) < r && Math.max(0, Math.abs(dy) - 14) < r;
      }
      return e.segs.some((g) => {
        const [ax, ay, bx, by] = [X(g.a[0]), Y(g.a[1]), X(g.b[0]), Y(g.b[1])];
        const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 8) + 1;
        return Array.from({ length: n + 1 }, (_, i) => i / n).some((f) => {
          const [px, py] = [ax + f * (bx - ax), ay + f * (by - ay)];
          if (g.kind === 'line') return on(px, py);
          // Out from the chord to the bow, which is flat enough for that.
          const [cx, cy, r] = [X(g.c[0]), Y(g.c[1]), g.r * view.k];
          const d = Math.hypot(px - cx, py - cy) || 1;
          return on(cx + ((px - cx) / d) * r, cy + ((py - cy) / d) * r);
        });
      });
    });
  }
  const cutouts = $derived((photo.read?.found ?? []).slice(1));
  const name = (look: 'circle' | 'slot' | 'rect' | 'free', w: number, h: number) => `${t.one[look]} ${size({ look, w, h })}`;
</script>

<div class="canvas" class:busy={photo.busy} bind:clientWidth={W} bind:clientHeight={H}>
  {#if photo.flat && W && H}
    {@const f = photo.flat}
    <svg width={W} height={H} role="group" aria-label={t.picture}>
      {#if photo.line}<rect class="paper" width={W} height={H} />{/if}
      <image class:pale={photo.line} href={f.url} x={X(f.x)} y={Y(f.y + f.h)} width={f.w * view.k} height={f.h * view.k} preserveAspectRatio="none" />
      {#if !photo.line}
        <g class="rim">
          {#each photo.part!.shapes as s, i (i)}{#if i === 0 || cutouts.some((c) => c.of === i && !photo.off.has(i))}<path d={path(s.edge)} />{/if}{/each}
        </g>
      {/if}
      <path class="line" d={path(photo.part!.shapes[0]!.edge)} />
      {#each cutouts as c (c.of)}
        {@const off = photo.off.has(c.of)}
        <path
          class="line hole"
          class:off
          d={path(photo.part!.shapes[c.of]!.edge)}
          role="checkbox"
          tabindex="-1"
          aria-checked={!off}
          aria-label={name(c.look, c.w, c.h)}
          onclick={() => photo.toggle([c.of])}
          onkeydown={(e) => e.key === ' ' && photo.toggle([c.of])}
        />
      {/each}
      {#each photo.loose as l, i (i)}
        <path class="loose" d="M{l.map(xy).join('L')}" />
        {#each [l[0]!, l[l.length - 1]!] as p, j (j)}<circle class="end" cx={X(p[0])} cy={Y(p[1])} r="6" />{/each}
      {/each}
      {#each tags as g (g.text + g.x)}
        <g class="tag" transform="translate({g.x} {g.y})">
          <rect x={-g.w / 2} y="-14" width={g.w} height="28" rx="6" />
          <text>{g.text}</text>
        </g>
      {/each}
      {#each photo.spots as s, i (i)}
        {#if !photo.passed(s) && (photo.mending || photo.open !== 'thick')}
          {@const r = zoom ? 34 : 20}
          <!-- The list beside says the same to a screen reader. -->
          <g class="spot" transform="translate({X(s.at[0])} {Y(s.at[1])})" aria-hidden="true" onclick={() => onspot(s)}>
            <circle class="ring" {r} />
            <circle class="no" cx={-r} cy={-r} r="12" />
            <text x={-r} y={-r}>{i + 1}</text>
          </g>
        {/if}
      {/each}
    </svg>
  {/if}
</div>

<style>
  .canvas {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: var(--radius-m);
    background: var(--canvas);
  }
  svg {
    display: block;
    transition: opacity 150ms var(--ease-out);
  }
  .busy svg {
    opacity: 0.6;
  }
  path {
    fill: none;
    stroke-linejoin: round;
  }
  /* The line lies on the stroke itself: that is paler, so both are seen. */
  .paper {
    fill: var(--photo-rim);
  }
  .pale {
    opacity: 0.45;
  }
  .rim path {
    stroke: var(--photo-rim);
    stroke-width: 5;
    opacity: 0.85;
  }
  .line {
    stroke: var(--photo-line);
    stroke-width: 2.5;
    pointer-events: none;
  }
  .loose,
  .end {
    fill: none;
    stroke: var(--photo-ask);
    stroke-width: 3;
    pointer-events: none;
  }
  .hole {
    pointer-events: all;
    cursor: pointer;
    outline: none;
  }
  .hole.off {
    stroke: var(--photo-off);
    stroke-width: 2;
    stroke-dasharray: 5 5;
  }
  .tag {
    pointer-events: none;
  }
  .tag rect {
    fill: var(--photo-tag);
  }
  text {
    fill: var(--photo-tag-text);
    font: 700 15px var(--font-mono);
    text-anchor: middle;
    dominant-baseline: central;
  }
  .spot {
    cursor: pointer;
  }
  .ring {
    fill: transparent;
    stroke: var(--photo-ask);
    stroke-width: 3;
  }
  .no {
    fill: var(--photo-mark);
  }
  .spot text {
    fill: var(--on-warn);
    font-size: 13px;
  }
</style>
