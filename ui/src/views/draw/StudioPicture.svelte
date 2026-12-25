<script lang="ts">
  /** The small picture of a part, its chosen faces in blue, or of a sketch, its open ends in yellow. */
  import SolidView from '../../lib/components/SolidView.svelte';
  import { boxOf, linePath, shapePath, shapeView } from '../../lib/cam/layout';
  import type { StudioSketch } from '../../lib/cam/types';
  import { corner, normalOf } from '../../lib/onshape/solid-picture';
  import { isFace, type Item } from '../../lib/onshape/studio.svelte';

  let { item, ticked = true }: { item: Item; /** Else its faces are pale. */ ticked?: boolean } = $props();
  const mesh = $derived(item.part?.mesh ?? null);
  const faces = $derived(item.cuts.filter(isFace).map((c) => c.key.slice(5)));
  const eye = $derived(corner(mesh && faces[0] ? normalOf(mesh, faces[0]) : null));
  const contour = $derived(!mesh && item.cuts[0] ? shapeView(item.cuts[0].shape) : null);

  function view(s: StudioSketch) {
    const b = boxOf(
      s.parts.map((p) => ({ verts: p.shape.outer.verts.map((v) => ({ ...v, x: v.x + p.x, y: v.y + p.y })) })),
      s.lines,
    );
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY) || 1;
    const pad = size * 0.09;
    // Ends close to each other are one gap.
    const gaps = s.lines.flatMap(({ verts }) => {
      const [a, z] = [verts[0]!, verts[verts.length - 1]!];
      return Math.hypot(a.x - z.x, a.y - z.y) < size * 0.15 ? [{ x: (a.x + z.x) / 2, y: (a.y + z.y) / 2 }] : [a, z];
    });
    return { box: `${b.minX - pad} ${-b.maxY - pad} ${b.maxX - b.minX + 2 * pad} ${b.maxY - b.minY + 2 * pad}`, r: size * 0.05, gaps };
  }
</script>

{#if mesh}
  <SolidView {mesh} {eye} chosen={faces} pale={!ticked} />
{:else if contour}
  <svg viewBox={contour.box} aria-hidden="true"><path d={contour.d} transform="scale(1 -1)" /></svg>
{:else if item.sketch && (item.sketch.parts.length || item.sketch.lines.length)}
  {@const s = item.sketch}
  {@const v = view(s)}
  <svg viewBox={v.box} aria-hidden="true">
    <g transform="scale(1 -1)">
      {#each s.parts as p, i (i)}<path d={shapePath(p.shape)} transform="translate({p.x} {p.y})" />{/each}
      {#each s.lines as l, i (i)}<path class="line" d={linePath(l)} />{/each}
      {#each v.gaps as g, i (i)}<circle cx={g.x} cy={g.y} r={v.r} />{/each}
    </g>
  </svg>
{/if}

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  path {
    fill: var(--sheet);
    fill-rule: evenodd;
    stroke: var(--text-2);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  path.line {
    fill: none;
  }
  circle {
    fill: none;
    stroke: var(--warn);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
</style>
