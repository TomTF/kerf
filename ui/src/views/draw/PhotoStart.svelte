<script lang="ts">
  /** Zeichnen › Foto before there is one: the three steps from the printed sheet to the photo. */
  import Button from '../../lib/components/Button.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { photo, SHEET_RANGE, SHEET_W } from '../../lib/photo/photo.svelte';

  let { onprint }: { onprint: () => void } = $props();
  const t = $derived(m().photo);
</script>

<ol class="steps">
  <li>
    <i aria-hidden="true">1</i>
    <div class="say">
      <h3>{t.print}</h3>
      <p>{t.printHint}</p>
      <div class="measure">
        <svg viewBox="0 0 150 116" aria-hidden="true">
          <rect class="sheet" x="1" y="1" width="148" height="98" rx="2" />
          {#each [0, 1, 2, 3, 4] as i (i)}{#each [6, 84] as y (y)}<rect x={8 + i * 31} {y} width="10" height="10" />{/each}{/each}
          {#each [32, 58] as y (y)}{#each [8, 132] as x (x)}<rect {x} {y} width="10" height="10" />{/each}{/each}
          <path d="M8 107H142M8 103v8M142 103v8" />
        </svg>
        <div>
          <NumberField label={t.measured} value={photo.sheet ?? SHEET_W} ask={photo.sheet === null ? t.enter : null} missing min={SHEET_RANGE[0]} max={SHEET_RANGE[1]} onchange={(v) => photo.setSheet(v)} />
          <p>{t.measuredHint(SHEET_W)}</p>
        </div>
      </div>
    </div>
    <span class="do"><Button variant={photo.sheet === null ? 'primary' : 'secondary'} onclick={onprint}>{t.printNow}</Button></span>
  </li>
  <li>
    <i aria-hidden="true">2</i>
    <div class="say">
      <h3>{t.lay}</h3>
      <p>{t.layHint}</p>
    </div>
    <span class="do text"><Button variant="text" onclick={() => (photo.large = true)}>{t.larger} ›</Button></span>
  </li>
  <li>
    <i aria-hidden="true">3</i>
    <div class="say">
      <h3>{t.shoot}</h3>
      <p>{t.shootHint}</p>
    </div>
  </li>
</ol>

<style>
  .steps {
    width: 100%;
    max-width: 640px;
    max-height: 100%;
    margin: auto;
    padding: var(--space-3) var(--space-5);
    overflow-y: auto;
    list-style: none;
  }
  li {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    gap: 0 var(--space-4);
    align-items: center;
    padding: var(--space-4) 0;
  }
  li + li {
    border-top: 1px solid var(--border);
  }
  li:first-child {
    align-items: start;
  }
  i {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--button);
    font-style: normal;
    font-weight: 700;
    font-size: 14px;
  }
  h3,
  p {
    margin: 0;
  }
  h3 {
    font-size: 17px;
    font-weight: 600;
  }
  p {
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.4;
  }
  .measure {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr);
    gap: var(--space-4);
    align-items: start;
    margin-top: var(--space-3);
  }
  .measure p {
    margin-top: var(--space-2);
  }
  /* Paper and ink in every theme: it looks like the sheet on the table. */
  svg {
    display: block;
    width: 100%;
    fill: var(--qr-ink);
  }
  .sheet {
    fill: var(--qr-paper);
    stroke: var(--border-strong);
  }
  path {
    fill: none;
    stroke: var(--warn);
    stroke-width: 1.6;
  }
  .do.text {
    margin-right: calc(-1 * var(--space-4));
  }
  @media (max-width: 1100px) {
    .steps {
      padding: var(--space-2) var(--space-4);
    }
    .measure {
      grid-template-columns: 120px minmax(0, 1fr);
    }
  }
</style>
