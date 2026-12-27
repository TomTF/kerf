<script lang="ts">
  /**
   * A job of the history at the right: a sheet with its parts to cut again (V1, V2), a hole
   * pattern (V8), or a file (V7).
   */
  import Button from '../../lib/components/Button.svelte';
  import ConfirmBox from '../../lib/components/ConfirmBox.svelte';
  import CountStepper from '../../lib/components/CountStepper.svelte';
  import HolePicture from '../../lib/components/HolePicture.svelte';
  import PartThumb from '../../lib/components/PartThumb.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import FileMini from './FileMini.svelte';
  import SheetMini from './SheetMini.svelte';
  import { templateSize } from '../../lib/cam/catalog';
  import { editPast, fmt, placedNote, replacesWork, showPlaced } from '../../lib/cam/draw.svelte';
  import { validSource } from '../../lib/cam/library.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import { materialName } from '../../lib/finish-state.svelte';
  import { countOf, kindOf, type PastJob } from '../../lib/history/entry';
  import { history } from '../../lib/history/history.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { pastView } from '../../lib/history/view.svelte';
  import { momentText } from '../../lib/i18n/moment';
  import { num } from '../../lib/i18n/format';
  import { dataName, m } from '../../lib/i18n/i18n.svelte';
  import { job } from '../../lib/job/job.svelte';
  import { durationText } from '../../lib/job/preflight';
  import { tableSize } from '../../lib/machine-limits';
  import { notice, undoAction } from '../../lib/notice.svelte';

  let { j, ondraw, onopensheet, onmachine }: { j: PastJob; ondraw: () => void; onopensheet: () => void; onmachine: () => void } = $props();

  const t = $derived(m().history);
  const kind = $derived(kindOf(j));
  const cutText = $derived(j.cut ? `${materialName(j.cut)}, ${dataName(j.cut.torch)}, ${num(j.cut.feed, 0)} mm/min` : '');
  const doneCount = $derived(j.parts.filter((p) => p.done).length);
  /** What was cut in which time and how it was, or where it stopped. */
  const how = $derived.by(() => {
    if (j.end === 'running') return t.running.charAt(0).toUpperCase() + t.running.slice(1);
    if (j.end === 'unseen') return t.unseenNote;
    if (j.end === 'stopped') {
      const at = t.stoppedIn(Math.min(j.cutTo + 1, j.contours), j.contours);
      return j.parts.length ? `${t.doneOf(doneCount, j.parts.length)}, ${at}` : at.charAt(0).toUpperCase() + at.slice(1);
    }
    const n = kind === 'holes' ? t.holes(j.holes!.shape.holes.length || j.contours) : t.contours(j.contours);
    return [j.ms === null ? n : t.cutIn(n, durationText(j.ms / 1000, false)), j.runs > 1 ? t.times(j.runs) : '', j.rating ? t.rated[j.rating] : ''].filter(Boolean).join(' · ');
  });
  const lines = $derived(kind === 'file' ? [`${j.name}, ${fmt(j.file!.w)} × ${fmt(j.file!.h)}`, how] : j.end === 'stopped' || j.end === 'unseen' ? [how, cutText] : [cutText, how]);

  const counts = $derived(pastView.counts(j));
  const total = $derived(counts.reduce((a, b) => a + b, 0));
  const waits = $derived(pastView.waiting?.id === j.id);
  const wrong = $derived(onTable.differs(j.cut));

  /** The text button over the parts: another choice of all of them. */
  const swap = $derived.by((): { text: string; to: number[] } => {
    const then = pastView.asThen(j);
    const same = (a: number[]) => a.every((n, i) => n === counts[i]);
    if (j.end === 'stopped' && doneCount) return same(then) ? { text: t.onlyMissing, to: pastView.first(j) } : { text: t.asThen, to: then };
    return total ? { text: t.allZero, to: then.map(() => 0) } : { text: t.asThen, to: then };
  });
  const missingOnly = $derived(j.end === 'stopped' && doneCount > 0 && counts.every((n, i) => n === pastView.first(j)[i]));

  /** A question at the foot: a new sheet for the whole job, or the end of the one interrupted. */
  let ask = $state<'whole' | 'end' | null>(null);
  let then: () => void = () => {};
  $effect(() => {
    void j.id;
    ask = null;
    replacing = null;
  });
  /** Ends an interrupted job first, when the operator says so. */
  function ended(go: () => void) {
    if (!job.stopPoint) return go();
    then = go;
    ask = 'end';
  }

  /** As chosen now: the question about the sheet may come in between. */
  function add() {
    const [was, some, all] = [j, [...counts], total];
    const go = () => {
      let missing = 0;
      was.shapes.forEach((s, i) => {
        const n = some[i]!;
        if (n) missing += plate.add($state.snapshot(s.template) as typeof s.template, s.name, n, 0, $state.snapshot(s.source) as typeof s.source);
      });
      showPlaced(placedNote(all - missing, all), !missing, onopensheet, undefined, false);
    };
    onTable.start(go, was.cut, true, { job: was });
  }

  /** What is missing of a stopped job stands first. */
  const order = $derived.by(() => {
    const miss = j.end === 'stopped' ? pastView.first(j) : [];
    return j.shapes.map((_, i) => i).sort((a, b) => Number(!miss[a]) - Number(!miss[b]) || a - b);
  });
  const feed = $derived(kind === 'file' ? null : onTable.feedNote(j.cut));

  const size = $derived(j.sheet ? `${fmt(j.sheet.w)} × ${fmt(j.sheet.h)}` : '');
  const table = $derived(tableSize());
  const wholeWhy = $derived(!j.sheet || j.sheet.outline ? t.wholeFree : j.sheet.w > table.w || j.sheet.h > table.h ? t.wholeTooBig : null);
  const uncut = $derived(plate.parts.length - (onTable.lying?.parts.filter((p) => p.was.done).length ?? 0));
  function whole() {
    ask = null;
    const before = plate.state();
    const back = onTable.newSheet();
    plate.putSheet(j.sheet!, []);
    onTable.set(j.cut);
    plate.putSheet(
      j.sheet!,
      j.parts.map((p) => ({ ...($state.snapshot(j.shapes[p.s]!) as PastJob['shapes'][number]), x: p.x, y: p.y, rot: p.rot })),
    );
    notice.show(
      [onTable.takeSaid(), t.wholeDone].filter(Boolean).join(' '),
      undoAction(() => {
        plate.putState(before);
        back();
      }),
    );
    onopensheet();
  }

  /** The sketch of a hole pattern, to change it. */
  const sketch = $derived(kind === 'holes' ? validSource({ kind: 'sketch', sketch: $state.snapshot(j.holes!.sketch) }) : undefined);
  const holeItem = $derived({ id: -1, uid: '', saved: '', name: j.name, template: { kind: 'custom' as const, shape: j.holes?.shape ?? { outer: { verts: [] }, holes: [] } }, source: sketch });
  let replacing = $state<string | null>(null);
  function adapt() {
    replacing = null;
    if (editPast({ name: holeItem.name, template: holeItem.template, source: sketch }, 1, j.cut, () => {})) ondraw();
  }
  function toCut() {
    const before = plate.holes ? $state.snapshot(plate.holes) : null;
    onTable.set(j.cut);
    plate.setHoles($state.snapshot(j.holes) as PastJob['holes']);
    const said = onTable.takeSaid();
    if (before) notice.show([said, t.holesReplaced].filter(Boolean).join(' '), undoAction(() => plate.setHoles(before as PastJob['holes'])));
    else if (said) notice.show(said);
    onopensheet();
  }

  async function load() {
    const text = await history.textOf(j.id);
    if (text === null) return history.change(j.id, { file: { ...j.file!, kept: false } });
    if (job.load(j.name, text, { kind: 'file' }, true)) onmachine();
  }

  async function remove() {
    notice.show(t.removed, undoAction(await history.remove(j.id)));
  }
</script>

<div>
  <div class="head">
    <h2>{momentText(j.at, false, 'short')}</h2>
    {#if j.end !== 'running' && !waits}<Button variant="text" onclick={() => void remove()}>{t.remove} ›</Button>{/if}
  </div>
  <p>{#each lines.filter(Boolean) as l, i (i)}{#if i}<br />{/if}{l}{/each}</p>
</div>

{#if kind === 'sheet'}
  <div class="pic sheet">
    <SheetMini w={j.sheet?.w ?? table.w} h={j.sheet?.h ?? table.h} outline={j.sheet?.outline} parts={j.parts.map((p) => ({ ...p, template: j.shapes[p.s]!.template, off: j.end === 'stopped' && p.done }))} label="{size} mm" />
  </div>
  <!-- It goes on at the machine: nothing to choose here before that. -->
  {#if !waits}
    <div class="over">
      <span>{missingOnly ? t.missing : t.again}</span>
      <Button variant="text" onclick={() => pastView.setCounts(j, swap.to)}>{swap.text}</Button>
    </div>
  {/if}
  <ScrollArea>
    <div class="parts">
      {#each order as i (i)}
        {@const s = j.shapes[i]!}
        <div class="part">
          <button type="button" class="look" aria-label={t.open(s.name)} onclick={() => (pastView.shape = i)}>
            <span class="thumb"><PartThumb template={s.template} /></span>
            <span class="name"><b>{s.name}</b><small>{templateSize(s.template)}</small></span>
            {#if waits}<span class="state">{t.doneShort(countOf(j)[i]!.done, countOf(j)[i]!.all)}</span>{/if}
            <span class="go" aria-hidden="true">›</span>
          </button>
          {#if !waits}<CountStepper label={s.name} value={counts[i]!} min={0} onchange={(n) => pastView.setCount(j, i, n)} />{/if}
        </div>
      {/each}
    </div>
  </ScrollArea>
{:else}
  <div class="pic one">
    {#if j.file}<FileMini file={j.file} label={j.name} />{:else if j.holes}<HolePicture pattern={j.holes} label={j.name} />{/if}
  </div>
  <p>{kind === 'holes' ? t.holesNote(j.holes!.shape.holes.length || j.contours) : j.file?.kept ? t.fileNote : t.fileGone}</p>
  {#if kind === 'holes'}
    {#if replacing}
      <ConfirmBox label={replacing} oncancel={() => (replacing = null)}>
        <p>{replacing} {m().library.replaceNote(j.name)}</p>
        <div class="two">
          <Button onclick={() => (replacing = null)}>{m().common.cancel}</Button>
          <Button onclick={adapt}>{m().library.replace}</Button>
        </div>
      </ConfirmBox>
    {:else}
      <button type="button" class="line" disabled={!sketch} onclick={() => ((replacing = replacesWork(holeItem)), replacing || adapt())}>
        <b>{t.adapt}</b><span>{sketch ? t.inDraw : t.noSketch}</span>{#if sketch}<i aria-hidden="true">›</i>{/if}
      </button>
    {/if}
  {/if}
{/if}

<div class="foot">
  {#if ask}
    <ConfirmBox label={ask === 'end' ? t.endYes : t.wholeAsk} oncancel={() => (ask = null)}>
      {#if ask === 'end'}<p>{t.endFirst}</p>
      {:else}<p><b>{t.wholeAsk}</b> {t.wholeSize(size)}{uncut > 0 ? ` ${t.wholeReplaces(uncut)}` : ''}</p>{/if}
      <div class="two">
        <Button onclick={() => (ask = null)}>{m().common.cancel}</Button>
        <Button
          onclick={() => {
            if (ask === 'whole') return whole();
            ask = null;
            job.endInterrupted();
            then();
          }}>{ask === 'end' ? t.endYes : t.wholeYes}</Button>
      </div>
    </ConfirmBox>
  {:else if waits}
    <p><b>{t.waits}</b><br />{t.waitsNote}</p>
    <Button variant="primary" size="l" onclick={onmachine}>{t.toMachine} ›</Button>
  {:else if kind === 'sheet'}
    {#if feed}<p>{feed}</p>{/if}
    <Button variant="primary" size="l" stacked state={!plate.ready || !total ? 'locked' : wrong ? 'open' : 'ready'} why={total ? wrong : t.pickFirst} warns={!!total} onclick={add}>{total ? t.toSheet(total) : m().draw.toSheet}</Button>
    <Button stacked state={wholeWhy || job.busy ? 'locked' : 'ready'} why={job.busy ? t.jobRuns : (wholeWhy ?? t.wholeSub(size, j.parts.length))} onclick={() => ended(() => (ask = 'whole'))}>{t.whole}</Button>
  {:else if kind === 'holes'}
    {#if feed}<p>{feed}</p>{/if}
    <Button variant="primary" size="l" stacked state={wrong ? 'open' : 'ready'} why={wrong} warns onclick={toCut}>{t.toCut}</Button>
  {:else if j.file?.kept}
    <Button variant="primary" size="l" stacked state={job.busy ? 'locked' : 'ready'} why={job.busy ? t.jobRuns : null} onclick={() => ended(() => void load())}>{t.fileLoad}</Button>
  {/if}
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    /* As high without its button, while the job runs or waits. */
    min-height: var(--touch);
    margin: -10px 0 -6px;
  }
  .head > :global(.btn),
  .over > :global(.btn) {
    flex: none;
    padding-right: 0;
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--text-2);
    overflow-wrap: anywhere;
  }
  p b {
    color: var(--text);
  }
  .pic {
    flex: none;
    padding: var(--space-2);
    border-radius: var(--radius-m);
    background: var(--canvas);
  }
  .pic.sheet {
    height: 158px;
  }
  .pic.one {
    height: 210px;
    padding: var(--space-4);
  }
  @media (max-width: 1099px), (max-height: 740px) {
    .pic.sheet {
      height: 92px;
    }
    .pic.one {
      height: 150px;
    }
  }
  .over {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin: -8px 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .parts {
    display: flex;
    flex-direction: column;
  }
  .part {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 60px;
  }
  .part + .part {
    border-top: 1px solid var(--border);
  }
  .part > :global(.stepper) {
    flex: none;
    grid-template-columns: repeat(3, var(--touch));
    gap: var(--space-1);
  }
  .state {
    flex: none;
    font-size: 14px;
    color: var(--text-2);
  }
  .look {
    flex: 1;
    min-width: 0;
    min-height: 60px;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 6px 0;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .thumb {
    flex: none;
    width: 40px;
    height: 40px;
  }
  .name {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .name b,
  .name small {
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .name b {
    font-size: 15px;
    font-weight: 600;
  }
  .name small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .go {
    font-size: 18px;
    font-weight: 600;
  }
  .line {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-2);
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
  .line b {
    flex: 1;
    font-weight: 600;
  }
  .line:disabled {
    cursor: default;
  }
  .line:disabled b {
    color: var(--text-muted);
  }
  .line span {
    font-size: 14px;
    color: var(--text-2);
  }
  .line i {
    font-size: 18px;
    font-style: normal;
    font-weight: 600;
  }
  .foot {
    flex: none;
    margin-top: auto;
    display: grid;
    gap: var(--space-2);
  }
  /* Locked it keeps its shape under the main button. */
  .foot > :global(.btn.stacked.locked:disabled) {
    align-items: center;
    background: var(--button-quiet);
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
