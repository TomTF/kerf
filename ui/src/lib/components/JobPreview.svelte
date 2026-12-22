<script lang="ts">
  import { drawProgram, type DrawOptions } from '../job/draw';
  import { theme } from '../theme/theme.svelte';
  import type { Box, Program, Vec3 } from '../job/program';
  import { m } from '../i18n/i18n.svelte';

  let {
    program,
    t = Infinity,
    wco = null,
    head = false,
    highlight = null,
    ghost = null,
    current = null,
    torch = null,
    laser = null,
    lead = 'torch',
    mark = null,
    zeroLocked = false,
    corner = false,
    locked = [],
    sheet = null,
    zoom = 1,
    whole = false,
    drills = null,
    label,
  }: {
    program: Program;
    t?: number;
    wco?: Vec3 | null;
    head?: boolean;
    highlight?: number | null;
    ghost?: Program | null;
    /** Run display: the contour under the torch, see DrawOptions. */
    current?: number | null;
    torch?: Vec3 | null;
    /** The laser crosshair (work X/Y), see DrawOptions. */
    laser?: readonly [number, number] | null;
    /** Which of torch and laser is drawn strong, see DrawOptions. */
    lead?: 'torch' | 'laser';
    /** The drill points of "Bohrpunkte markieren", see DrawOptions. */
    drills?: DrawOptions['drills'];
    /** A label at the `current` contour, see DrawOptions. */
    mark?: string | null;
    /** The work zero is locked: drawn so at the corner. */
    zeroLocked?: boolean;
    /** The work zero as the blue corner, always in the picture. */
    corner?: boolean;
    /** Locked areas of earlier jobs (work mm), hatched. */
    locked?: Box[];
    /** The sheet in work mm: the picture follows the zoom rule (11.4). */
    sheet?: Box | null;
    /** Hand zoom and "Alles" (run picture), see ViewFacts. */
    zoom?: number;
    whole?: boolean;
    label?: string;
  } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let size = $state(0);

  $effect(() => {
    if (!canvas) return;
    const ro = new ResizeObserver(() => (size = canvas!.clientWidth * 10000 + canvas!.clientHeight));
    ro.observe(canvas);
    return () => ro.disconnect();
  });

  $effect(() => {
    void size;
    // The colours are read from the page when it draws.
    void theme.current;
    if (canvas) drawProgram(canvas, program, { t, wco, head, highlight, ghost, current, torch, laser, lead, drills, mark, zeroLocked, corner, locked, sheet, zoom, whole, lockText: m().jobPreview.zeroLocked });
  });
</script>

<div class="wrap" role="img" aria-label={label ?? m().jobPreview.label}><canvas bind:this={canvas}></canvas></div>

<style>
  .wrap {
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
    border-radius: var(--radius-m);
  }
</style>
