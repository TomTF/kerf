<script lang="ts">
  /** A part larger than a sheet: a sheet at each corner, all in one photo. */
  import { m } from '../../lib/i18n/i18n.svelte';

  const SHEETS = [
    { x: 74, y: 66, turn: -7 },
    { x: 326, y: 62, turn: 5 },
    { x: 78, y: 234, turn: 4 },
    { x: 322, y: 238, turn: -6 },
  ];
</script>

<svg viewBox="0 0 400 300" role="img" aria-label={m().photo.bigPicture}>
  <rect class="base" width="400" height="300" rx="10" />
  {#each SHEETS as s, n (n)}
    <g transform="translate({s.x} {s.y}) rotate({s.turn})">
      <rect class="sheet" x="-59" y="-42" width="118" height="84" rx="1.5" />
      {#each [0, 1, 2, 3, 4] as i (i)}{#each [-38, 30] as y (y)}<rect x={-54 + i * 25} {y} width="8" height="8" />{/each}{/each}
      {#each [-15, 7] as y (y)}{#each [-54, 46] as x (x)}<rect {x} {y} width="8" height="8" />{/each}{/each}
    </g>
  {/each}
  <path d="M88 84H312V216H236V176H164V216H88ZM121 108a11 11 0 1 0 .1 0ZM279 108a11 11 0 1 0 .1 0Z" />
  {#each SHEETS as s, n (n)}<text x={s.x + (s.x < 200 ? -38 : 38)} y={s.y + 6}>{n + 1}</text>{/each}
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    max-width: 660px;
    max-height: 100%;
    margin: auto;
    fill: var(--qr-ink);
  }
  .base {
    fill: var(--photo-base);
  }
  .sheet {
    fill: var(--qr-paper);
  }
  path {
    fill: var(--solid-shade);
    fill-rule: evenodd;
    stroke: var(--photo-line);
    stroke-width: 2.5;
  }
  text {
    fill: var(--photo-line);
    font: 700 22px var(--font-mono);
    text-anchor: middle;
  }
</style>
