<script lang="ts">
  /**
   * "Welches Blech liegt auf dem Tisch?" (V6): what lies in Schneiden, and the two answers. A job
   * interrupted at the machine is ended first, or nothing changes.
   */
  import Button from '../../lib/components/Button.svelte';
  import SheetMini from './SheetMini.svelte';
  import { plate } from '../../lib/cam/plate.svelte';
  import { materialName } from '../../lib/finish-state.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { num } from '../../lib/i18n/format';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { job } from '../../lib/job/job.svelte';
  import { clockTime } from '../../lib/job/preflight';
  import { momentText } from '../../lib/i18n/moment';

  const h = $derived(m().history);
  const t = $derived(h.table);
  const l = $derived(onTable.lying);
  const done = $derived(l?.parts.filter((p) => p.was.done).length ?? 0);
  const today = $derived(l !== null && new Date(l.job.at).toDateString() === new Date().toDateString());
  const lies = $derived(materialName(plate));
  const want = $derived(onTable.asked?.want ?? null);
  /** The sheet there is another one than the parts were cut from; the material is named twice only if it differs. */
  const other = $derived(want && (want.material !== plate.material || want.thickness !== plate.thickness) ? t.sameNot(lies, want.material === plate.material ? `${num(want.thickness, 3)} mm` : materialName(want)).replaceAll(' mm', '\u00a0mm') : null);
  const cut = $derived(new Set(l?.parts.map((p) => p.part.id) ?? []));
</script>

<div class="question">
  <div>
    <h2>{t.title}</h2>
    {#if job.stopPoint}
      <p>{h.endFirst}</p>
    {:else if l}
      <p>{t.job(today ? clockTime(l.job.at) : momentText(l.job.at, true), lies)} {l.job.end === 'unseen' ? t.unseen : done === l.parts.length ? t.allCut(done) : t.someCut(done, l.parts.length)}</p>
    {:else}
      <p>{t.locked(lies)}</p>
    {/if}
  </div>
  <div class="pic">
    <SheetMini w={plate.sheet.w} h={plate.sheet.h} outline={plate.sheet.outline} parts={plate.parts.map((p) => ({ ...p, off: cut.has(p.id) }))} areas={plate.used} label={lies} />
  </div>
  <div class="ways">
    {#if job.stopPoint}
      <Button onclick={() => job.endInterrupted()}>{h.endYes}</Button>
    {:else}
      <button type="button" class="way" onclick={() => onTable.another()}><b>{t.other}</b><small>{l ? (done ? t.otherSub : t.otherStay) : t.otherLocked}</small></button>
      <button type="button" class="way" onclick={() => onTable.stays()}><b>{t.same}</b><small class:warn={!!other}>{other ?? t.sameSub}</small></button>
    {/if}
    <Button variant="text" onclick={() => onTable.back()}>‹ {t.back}</Button>
  </div>
</div>

<style>
  .question {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
  }
  p {
    margin: 4px 0 0;
    font-size: 15px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .pic {
    flex: none;
    height: 158px;
    padding: var(--space-2);
    border-radius: var(--radius-m);
    background: var(--canvas);
  }
  .ways {
    margin-top: auto;
    display: grid;
    gap: var(--space-2);
  }
  .ways > :global(.btn.text) {
    justify-self: start;
    margin-left: calc(-1 * var(--space-3));
  }
  .way {
    min-height: 68px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: var(--space-2) var(--space-3);
    border: none;
    border-radius: var(--radius-m);
    background: var(--button);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .way b {
    font-size: 16px;
    font-weight: 600;
  }
  .way small {
    font-size: 14px;
    color: var(--text-2);
  }
  .way small.warn {
    color: var(--warn);
  }
</style>
