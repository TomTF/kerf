<script lang="ts">
  import { plate } from '../cam/plate.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';
  import { job } from '../job/job.svelte';
  import { machine } from '../machine.svelte';
  import { probeHole } from '../probe-hole.svelte';
  import { sheetPolygon } from '../probe-hole';
  import { sheetForm } from '../sheet-form.svelte';
  import { bounds, type Pt } from '../sheet-shape';

  /**
   * The picture of the test hole in the job tab (Design-Konzept 11.9, E6 to E6c). Steps 1 and 2:
   * the sheet with parts and locked areas, the torch target (orange ring), the laser crosshair
   * (magenta), the line between, and the dashed circle that must stay free. Step 3: a cut-out of
   * the hole, a millimetre grid, the expected middle (grey, dashed) and the crosshair.
   */
  let { width = 360, height = 250 }: { width?: number; height?: number } = $props();

  const t = $derived(m().machine.probeHole);
  const f = $derived(probeHole.flow);
  const wco = $derived(machine.status?.wco);
  const laser = $derived(probeHole.crosshair);
  const target = $derived(f && 'target' in f ? f.target : probeHole.target);
  const dia = $derived(f && 'dia' in f ? f.dia : 10);
  const zoomed = $derived(f?.step === 'mid' || f?.step === 'result');

  /** Machine X/Y to sheet mm. */
  const at = (p: Pt): Pt => (wco ? [p[0] - wco.x, p[1] - wco.y] : p);

  /** The overview's window: the sheet with a margin, in sheet mm; Y runs up, so the SVG is flipped. */
  const poly = $derived(sheetPolygon(plate.sheet));
  const view = $derived.by(() => {
    const b = bounds(poly);
    const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.04;
    return { x: b.minX - pad, y: b.minY - pad, w: b.maxX - b.minX + 2 * pad, h: b.maxY - b.minY + 2 * pad };
  });
  /** One screen pixel in sheet mm, so rings and strokes keep their size. */
  const px = $derived(Math.max(view.w / width, view.h / height));
  const flip = (p: Pt): Pt => [p[0], view.y * 2 + view.h - p[1]];
  const path = (pts: readonly Pt[]) => pts.map((p) => flip(p).join(',')).join(' ');
  const boxes = $derived(job.program ? job.program.contours.map((c) => c.bbox) : [...plate.boxes.values()]);
  const rect = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
    const [x, y] = flip([b.minX, b.maxY]);
    return { x, y, w: b.maxX - b.minX, h: b.maxY - b.minY };
  };

  /** The zoom window: 24 × 18 mm around the expected middle, machine X/Y. */
  const ZW = 24;
  const ZH = 18;
  const zoom = $derived(target ? { x: target[0] - ZW / 2, y: target[1] - ZH / 2 } : null);
  const zk = $derived(width / ZW);
  const zp = (p: Pt): Pt => (zoom ? [(p[0] - zoom.x) * zk, (ZH - (p[1] - zoom.y)) * zk] : [0, 0]);
  const off = $derived(f?.step === 'result' ? f.measured : null);
</script>

<svg class="pic" viewBox="0 0 {width} {height}" {width} {height} role="img" aria-label={zoomed ? t.mid.picture : t.spot.picture}>
  {#if !zoomed}
    <svg x="0" y="0" {width} {height} viewBox="{view.x} {view.y} {view.w} {view.h}" preserveAspectRatio="xMidYMid meet">
      <polygon class="sheet" points={path(poly)} stroke-width={1.5 * px} />
      {#each boxes as b, i (i)}
        {@const r = rect(b)}
        <rect class="part" x={r.x} y={r.y} width={r.w} height={r.h} stroke-width={px} />
      {/each}
      {#each plate.used as u, i (i)}
        {@const r = rect(u)}
        <rect class="locked" x={r.x} y={r.y} width={r.w} height={r.h} stroke-width={px} stroke-dasharray="{4 * px} {3 * px}" />
      {/each}
      {#if target}
        {@const tg = flip(at(target))}
        <circle class="zone" cx={tg[0]} cy={tg[1]} r={probeHole.clear} stroke-width={1.5 * px} stroke-dasharray="{6 * px} {4 * px}" />
        {#if laser}
          {@const ls = flip(at(laser))}
          <line class="link" x1={tg[0]} y1={tg[1]} x2={ls[0]} y2={ls[1]} stroke-width={1.5 * px} />
          <g class="laser" stroke-width={2 * px}>
            <circle cx={ls[0]} cy={ls[1]} r={6 * px} />
            <path d="M{ls[0] - 11 * px} {ls[1]}h{22 * px}M{ls[0]} {ls[1] - 11 * px}v{22 * px}" />
          </g>
        {/if}
        <circle class="torch" cx={tg[0]} cy={tg[1]} r={Math.max(dia / 2, 7 * px)} stroke-width={2.5 * px} />
      {/if}
    </svg>
  {:else if zoom && target}
    <!-- A grid of 1 mm squares, as the mockup shows. -->
    {#each { length: ZW + 1 } as _, i (i)}
      <line class="grid" x1={i * zk} y1="0" x2={i * zk} y2={ZH * zk} />
    {/each}
    {#each { length: ZH + 1 } as _, i (i)}
      <line class="grid" x1="0" y1={i * zk} x2={ZW * zk} y2={i * zk} />
    {/each}
    {@const mid = zp(target)}
    {#if off && laser}
      {@const hole = zp(laser)}
      <circle class="hole" cx={hole[0]} cy={hole[1]} r={(dia / 2) * zk} />
    {/if}
    <g class="expected">
      <path d="M{mid[0] - 10} {mid[1]}h20M{mid[0]} {mid[1] - 10}v20" />
    </g>
    {#if laser}
      {@const ls = zp(laser)}
      <g class="laser" stroke-width="2">
        <circle cx={ls[0]} cy={ls[1]} r="6" />
        <path d="M{ls[0] - 12} {ls[1]}h24M{ls[0]} {ls[1] - 12}v24" />
      </g>
    {/if}
    <text class="name" x="8" y={height - 8}>{t.mid.picture} · {num(ZW)} × {num(ZH)} mm</text>
  {/if}
</svg>

<style>
  .pic {
    display: block;
    max-width: 100%;
    height: auto;
    background: var(--canvas);
    border-radius: var(--radius-s);
  }
  .sheet {
    fill: var(--surface-3);
    stroke: var(--text-muted);
  }
  .part {
    fill: none;
    stroke: var(--text-2);
  }
  .locked {
    fill: none;
    stroke: var(--text-muted);
  }
  .zone {
    fill: none;
    stroke: var(--arc);
    opacity: 0.55;
  }
  .torch {
    fill: none;
    stroke: var(--arc);
  }
  .laser {
    fill: none;
    stroke: var(--laser);
  }
  .link {
    stroke: var(--laser);
    opacity: 0.7;
  }
  .grid {
    stroke: var(--border);
    stroke-width: 1;
  }
  .hole {
    fill: var(--surface-3);
    stroke: var(--text-2);
    stroke-width: 2;
  }
  .expected path {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 2;
    stroke-dasharray: 4 3;
  }
  .name {
    font-size: 12px;
    fill: var(--text-2);
  }
</style>
