<script lang="ts">
  /** The test strip bent to 90°, seen from the end, with the two measures taken outside. */
  let { thickness: t, radius: r, label }: { thickness: number; radius: number; label: string } = $props();
  const o = $derived(r + t);
  /** Its sides in the picture: a thick sheet is drawn smaller. */
  const L = 52;
  const scale = $derived(Math.min(1, L / 3 / o));
  const sheet = $derived.by(() => {
    const [a, b, c] = [t * scale, r * scale, o * scale];
    return `M0 0H${a}V${L - c}A${b} ${b} 0 0 0 ${c} ${L - a}H${L}V${L}H${c}A${c} ${c} 0 0 1 0 ${L - c}Z`;
  });
</script>

<svg viewBox="-24 -10 98 82" role="img" aria-label={label}>
  <path class="sheet" d={sheet} />
  <path d="M-9 0V{L}M-12 0H-2M-12 {L}H-2" />
  <path d="M0 {L + 9}H{L}M0 {L + 3}V{L + 12}M{L} {L + 3}V{L + 12}" />
  <text x="-13" y={L / 2 + 1}>A</text>
  <text x={L / 2} y={L + 14}>B</text>
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  path {
    fill: none;
    stroke: var(--accent);
    stroke-width: 1.5;
    vector-effect: non-scaling-stroke;
  }
  .sheet {
    fill: var(--sheet);
    stroke: var(--text-2);
  }
  text {
    font-size: 3.4px;
    font-weight: 600;
    text-anchor: middle;
    fill: var(--text);
  }
</style>
