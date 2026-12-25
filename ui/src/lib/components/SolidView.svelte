<script lang="ts">
  /**
   * A part in space, drawn from its triangles (solid-picture.ts), the chosen faces in blue. With
   * `onpick` it can be turned and its faces tapped; `rim` is an outline laid over it, seen straight on.
   */
  import type { PartMesh, Shape } from '../cam/types';
  import { contourPoints } from '../cam/layout';
  import { mix, paint, rgb, see, type Eye, type Seen } from '../onshape/solid-picture';
  import { theme } from '../theme/theme.svelte';
  import { whenSeen } from '../when-seen';

  let {
    mesh,
    eye,
    chosen = [],
    pale = false,
    rim = null,
    label = '',
    steady = false,
    onturn,
    onpick,
  }: {
    mesh: PartMesh;
    eye: Eye;
    /** Onshape's ids of faces. */
    chosen?: string[];
    /** They are only a proposal so far. */
    pale?: boolean;
    rim?: Shape | null;
    label?: string;
    /** The same size however it is turned. */
    steady?: boolean;
    onturn?: (eye: Eye) => void;
    /** The id of the face tapped, null beside the part. */
    onpick?: (face: string | null) => void;
  } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let seen = $state(false);
  let size = $state.raw({ w: 0, h: 0 });
  let turning = $state(false);
  let last: Seen | null = null;

  $effect(() => {
    if (!canvas) return;
    const watch = new ResizeObserver(([e]) => (size = { w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) }));
    watch.observe(canvas);
    return () => watch.disconnect();
  });

  $effect(() => {
    void theme.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g || !seen || !size.w || !size.h) return;
    const css = getComputedStyle(canvas);
    const colour = (role: string) => rgb(css.getPropertyValue(role));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Twice as fine, so its edges come out smooth; not while it turns.
    const fine = dpr * (turning ? 1 : 2);
    const [w, h] = [Math.round(size.w * fine), Math.round(size.h * fine)];
    last = see(mesh, eye, w, h, 3 * fine, steady);
    const blue = new Set(chosen.map((id) => mesh.faces.indexOf(id)));
    const lit = colour('--solid-lit');
    const accent = colour('--accent');
    const pixels = paint(last, eye, { lit, shade: colour('--solid-shade'), edge: colour('--solid-edge'), chosen: pale ? mix(accent, lit, 0.6) : accent }, blue);
    const sheet = document.createElement('canvas');
    sheet.width = w;
    sheet.height = h;
    sheet.getContext('2d')!.putImageData(new ImageData(pixels, w, h), 0, 0);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    g.imageSmoothingQuality = 'high';
    g.drawImage(sheet, 0, 0, canvas.width, canvas.height);
    if (!rim) return;
    const k = dpr / fine;
    g.setTransform(last.scale * k, 0, 0, -last.scale * k, last.left * k, last.bottom * k);
    g.beginPath();
    for (const c of [rim.outer, ...rim.holes]) {
      contourPoints(c).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    }
    g.resetTransform();
    g.lineWidth = 3 * dpr;
    g.lineJoin = 'round';
    g.strokeStyle = css.getPropertyValue('--accent');
    g.stroke();
  });

  /** Where the finger went down, and whether it moved since. */
  let from: { x: number; y: number; eye: Eye } | null = null;
  function down(e: PointerEvent) {
    if (!onpick || !e.isPrimary) return;
    from = { x: e.clientX, y: e.clientY, eye };
    canvas!.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!from || !e.isPrimary) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (!turning && Math.hypot(dx, dy) < 8) return;
    turning = true;
    const up = from.eye.up + dy * 0.008;
    onturn?.({ round: from.eye.round - dx * 0.008, up: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, up)) });
  }
  function done(e: PointerEvent) {
    if (!from || !e.isPrimary) return;
    if (!turning && e.type === 'pointerup' && last) {
      const box = canvas!.getBoundingClientRect();
      const x = Math.floor(((e.clientX - box.left) / box.width) * last.w);
      const y = Math.floor(((e.clientY - box.top) / box.height) * last.h);
      const f = last.face[y * last.w + x] ?? -1;
      onpick?.(mesh.faces[f] ?? null);
    }
    from = null;
    turning = false;
  }
</script>

<canvas
  bind:this={canvas}
  use:whenSeen={() => (seen = true)}
  class:turns={!!onpick}
  role={label ? 'img' : undefined}
  aria-label={label || undefined}
  aria-hidden={label ? undefined : true}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={done}
  onpointercancel={done}
></canvas>

<style>
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .turns {
    cursor: grab;
    touch-action: none;
  }
  .turns:active {
    cursor: grabbing;
  }
</style>
