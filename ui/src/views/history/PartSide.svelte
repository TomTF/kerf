<script lang="ts">
  /** A part of the history at the right (V3): change it, keep it in the library, or cut it again. */
  import Button from '../../lib/components/Button.svelte';
  import ConfirmBox from '../../lib/components/ConfirmBox.svelte';
  import CountStepper from '../../lib/components/CountStepper.svelte';
  import PartThumb from '../../lib/components/PartThumb.svelte';
  import { templateInfo, templateSize } from '../../lib/cam/catalog';
  import { editPast, fmt, placedNote, replacesWork, showPlaced } from '../../lib/cam/draw.svelte';
  import { stableText } from '../../lib/cam/fingerprint';
  import { editable, library } from '../../lib/cam/library.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import { cam } from '../../lib/cam/wasm';
  import { materialName } from '../../lib/finish-state.svelte';
  import type { PastCut, PastShape } from '../../lib/history/entry';
  import { onTable, type Again } from '../../lib/history/on-table.svelte';
  import { dayText } from '../../lib/i18n/day';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { notice, undoAction } from '../../lib/notice.svelte';

  let { shape, cut, at, count, again = null, oncount, onback, ondraw, onopensheet }: {
    shape: PastShape;
    cut: PastCut | null;
    /** When it was cut (ms): the last time, or in the job it was opened from. */
    at: number;
    count: number;
    /** The job it is looked at in. */
    again?: Again | null;
    oncount: (n: number) => void;
    /** "‹ Zum Job": it was opened from one. */
    onback?: () => void;
    ondraw: () => void;
    onopensheet: () => void;
  } = $props();

  const t = $derived(m().history);
  const item = $derived({ id: -1, uid: '', saved: '', ...shape });
  const can = $derived(editable(item));
  const why = $derived(shape.source?.kind === 'dxf' ? t.fromFile(shape.source.file) : t.noSketch);
  const isKept = $derived(library.items.some((i) => i.name === shape.name && stableText(i.template) === stableText(shape.template)));
  const wrong = $derived(onTable.differs(cut));
  const ok = $derived(plate.ready && !plate.check(shape.template));
  const holes = $derived(ok && shape.template.kind === 'custom' ? cam.shape(shape.template).holes.length : 0);
  const sizes = $derived([templateSize(shape.template), shape.template.kind === 'custom' ? (holes ? t.holes(holes) : '') : templateInfo(shape.template.kind).name].filter(Boolean).join(', '));
  /** "heute" and "gestern" need no "am"; in a job it is that day, not the last one. */
  const day = $derived(/\d/.test(dayText(at, 'date')) ? (onback ? t.cutOn : t.lastFrom) : onback ? t.cutOnDay : t.lastFromDay);
  const feed = $derived(onTable.feedNote(cut));
  let replacing = $state<string | null>(null);

  function adapt() {
    replacing = null;
    if (editPast($state.snapshot(shape) as PastShape, count, cut, () => oncount(0))) ondraw();
  }
  function keep() {
    const it = library.add(shape.name, $state.snapshot(shape.template) as PastShape['template'], $state.snapshot(shape.source) as PastShape['source']);
    const k = m().library.keep;
    if (!it) return notice.show(k.full, null, 'warn');
    notice.show(k.saved(it.name), undoAction(() => library.remove(it.id)));
  }
  /** As chosen now: the question about the sheet may come in between. */
  function add() {
    const [s, n] = [$state.snapshot(shape) as PastShape, count];
    const go = () => {
      const missing = plate.add(s.template, s.name, n, 0, s.source);
      showPlaced(placedNote(n - missing, n), !missing, onopensheet, undefined, false);
    };
    onTable.start(go, cut, true, again);
  }
</script>

{#if onback}<div class="back"><Button variant="text" onclick={onback}>‹ {t.toJob}</Button></div>{/if}
<div>
  <h2>{shape.name}</h2>
  <p>{sizes}{#if cut}<br />{day(dayText(at, 'date', Date.now(), true), materialName(cut))}{/if}</p>
</div>
<div class="pic"><PartThumb template={shape.template} label="{shape.name} {templateSize(shape.template)} mm" /></div>
{#if feed}<p>{feed}</p>{/if}
<div class="lines">
  {#if replacing}
    <ConfirmBox label={replacing} oncancel={() => (replacing = null)}>
      <p>{replacing} {m().library.replaceNote(shape.name)}</p>
      <div class="two">
        <Button onclick={() => (replacing = null)}>{m().common.cancel}</Button>
        <Button onclick={adapt}>{m().library.replace}</Button>
      </div>
    </ConfirmBox>
  {:else}
    <button type="button" class="line" disabled={!can} onclick={() => ((replacing = replacesWork(item)), replacing || adapt())}>
      <b>{t.adapt}</b><span>{can ? t.inDraw : why}</span>{#if can}<i aria-hidden="true">›</i>{/if}
    </button>
  {/if}
  <button type="button" class="line" disabled={isKept} onclick={keep}>
    <b>{t.keep}</b><span>{isKept ? t.isKept : t.notKept}</span>{#if !isKept}<i aria-hidden="true">›</i>{/if}
  </button>
  <div class="line"><b>{t.count}</b><CountStepper label={t.count} value={count} min={0} onchange={oncount} /></div>
</div>
<div class="foot">
  <Button variant="primary" size="l" stacked state={!ok || !count ? 'locked' : wrong ? 'open' : 'ready'} why={ok && !count ? t.pickFirst : wrong} warns={!!count} onclick={add}>{count ? t.toSheet(count) : m().draw.toSheet}</Button>
</div>

<style>
  .back {
    margin: calc(-1 * var(--space-2)) 0 calc(-1 * var(--space-3)) calc(-1 * var(--space-3));
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  p {
    margin: 2px 0 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .pic {
    flex: 0 1 210px;
    min-height: 90px;
    padding: var(--space-4);
    border-radius: var(--radius-m);
    background: var(--canvas);
  }
  .lines {
    flex: none;
    display: flex;
    flex-direction: column;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: 60px;
    padding: 0;
    border: none;
    border-top: 1px solid var(--border);
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .line:disabled,
  div.line {
    cursor: default;
  }
  .line b {
    flex: 1;
    font-size: 16px;
    font-weight: 600;
  }
  .line:disabled b {
    color: var(--text-muted);
  }
  .line span {
    min-width: 0;
    overflow: hidden;
    font-size: 14px;
    color: var(--text-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .line i {
    font-size: 18px;
    font-style: normal;
    font-weight: 600;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  .foot {
    margin-top: auto;
    display: grid;
  }
</style>
