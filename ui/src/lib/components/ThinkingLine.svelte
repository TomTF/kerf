<script lang="ts">
  /**
   * While Kerf waits for a proposal: a line that draws a part which keeps turning into another one.
   * Only a sign that something is going on; it shows nothing of the answer and says nothing.
   */
  import { onMount } from 'svelte';

  const N = 240;
  /** Seconds a shape stays, and turns into the next one. */
  const HOLD = 1.8;
  const TURN = 1.2;
  /** Seconds the pen takes once around. */
  const ROUND = 2.8;
  /** Length of the bright part behind the pen (share of the outline), in steps that fade. */
  const TAIL = 0.34;
  const STEPS = 12;

  const TAU = 2 * Math.PI;
  /** A regular polygon with rounded corners: `soft` 0 is sharp, 1 a circle. */
  const polygon = (n: number, soft: number, turn = 0) => (a: number) => {
    const d = ((((a - turn) % (TAU / n)) + TAU / n) % (TAU / n)) - Math.PI / n;
    return (1 - soft) * (Math.cos(Math.PI / n) / Math.cos(d)) * 1.08 + soft * 0.92;
  };
  const teeth = (n: number, deep: number) => (a: number) => 0.88 + deep * Math.tanh(3.2 * Math.cos(n * a));
  /** Parts by their distance from the middle, all around: a disc, a nut, a gear, a plate, a star, a flower. */
  const SHAPES: ((a: number) => number)[] = [() => 0.9, polygon(6, 0.04), teeth(8, 0.1), polygon(4, 0.04, Math.PI / 4), (a) => 0.76 + 0.24 * Math.cos(5 * (a - Math.PI / 2)), (a) => 0.86 + 0.13 * Math.cos(6 * a)];

  const smooth = (x: number) => x * x * (3 - 2 * x);

  function outline(t: number): [number, number][] {
    const k = Math.floor(t / (HOLD + TURN));
    const mix = smooth(Math.max(0, (t - k * (HOLD + TURN) - HOLD) / TURN));
    const [from, to] = [SHAPES[k % SHAPES.length]!, SHAPES[(k + 1) % SHAPES.length]!];
    // Turns slowly, so that no two rounds look the same.
    const lean = t * 0.12;
    return Array.from({ length: N }, (_, i) => {
      const a = (i / N) * TAU;
      const r = 44 * (from(a) * (1 - mix) + to(a) * mix);
      return [60 + r * Math.cos(a + lean), 60 - r * Math.sin(a + lean)];
    });
  }

  let t = $state(0);
  onMount(() => {
    // Asked for less motion: the still picture stands for it.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let first: number | undefined;
    let id = requestAnimationFrame(function step(now) {
      first ??= now;
      t = (now - first) / 1000;
      id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  });

  const text = (q: [number, number]) => `${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
  const line = $derived.by(() => {
    const p = outline(t);
    /** A point on the outline, between two of its corners too: the pen moves evenly. */
    const at = (share: number): [number, number] => {
      const s = (((share % 1) + 1) % 1) * N;
      const i = Math.floor(s);
      const [a, b, f] = [p[i % N]!, p[(i + 1) % N]!, s - i];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    };
    const pen = t / ROUND + 0.25;
    const tail = Array.from({ length: STEPS }, (_, k) => {
      const [from, to] = [pen - (TAIL * (k + 1)) / STEPS, pen - (TAIL * k) / STEPS];
      return { d: `M${Array.from({ length: 7 }, (_, j) => text(at(from + ((to - from) * j) / 6))).join('L')}`, o: (1 - k / STEPS) ** 1.6 };
    });
    return { all: `M${p.map(text).join('L')}Z`, tail, pen: at(pen) };
  });
</script>

<svg viewBox="0 0 120 120" aria-hidden="true">
  <path class="all" d={line.all} />
  {#each line.tail as s, i (i)}<path class="tail" d={s.d} opacity={s.o} />{/each}
  <circle class="glow" cx={line.pen[0]} cy={line.pen[1]} r="7" />
  <circle class="pen" cx={line.pen[0]} cy={line.pen[1]} r="3" />
</svg>

<style>
  svg {
    flex: none;
    display: block;
    width: 132px;
    height: 132px;
    margin: var(--space-4) auto var(--space-2);
  }
  @media (max-height: 760px) {
    svg {
      width: 72px;
      height: 72px;
      margin: var(--space-1) auto 0;
    }
  }
  path {
    fill: none;
    stroke-linejoin: round;
  }
  .all {
    stroke: var(--border-strong);
    stroke-width: 1.5;
  }
  .tail {
    stroke: var(--accent);
    stroke-width: 2.5;
  }
  .pen {
    fill: var(--accent);
  }
  .glow {
    fill: var(--accent);
    opacity: 0.18;
  }
</style>
