<script lang="ts">
  import Button from './Button.svelte';
  import HolePicture from './HolePicture.svelte';
  import JobPreview from './JobPreview.svelte';
  import { plate } from '../cam/plate.svelte';
  import { holeSetup } from '../hole-setup.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { job } from '../job/job.svelte';
  import { durationText } from '../job/preflight';
  import { sheetMatch } from '../job/sheet-job';
  import { hasLaser } from '../machine-limits';
  import { nav } from '../nav.svelte';
  import { partText } from '../profile/words';
  import { phase } from '../phase-state.svelte';
  import { setup } from '../setup-state.svelte';
  import { sheetForm } from '../sheet-form.svelte';

  /**
   * Maschine › Job for a hole pattern while it is set up (Design-Konzept 6b, M10, M10b): the part
   * as it lies on the table with its reference point, "Bezug: hierhin" until it is set and
   * "Bezug = Laserkreuz" after; how many holes and how long; what the zero is and when to align;
   * and the laser offset the crosshair is measured with ("Ändern" opens the setting).
   */
  const t = $derived(partText());
  const corner = $derived(setup.current.sheet.parts.find((p) => p.id === 'corner'));
  /** The reference is set, or was for the part just cut (Fertig). */
  const set = $derived(!!corner?.set || phase.current === 'finished');
  /** The pattern in Schneiden is the one loaded: its picture shows the helper lines and edges. */
  const pattern = $derived(plate.holes && sheetMatch(job.origin, plate.fingerprint) === 'current' ? plate.holes : null);
  const laserSet = $derived(sheetForm.laser.x !== 0 || sheetForm.laser.y !== 0);
  const p = $derived(job.program);
</script>

<div class="panel">
  <h3 title={job.name ?? ''}>{job.name ?? ''}</h3>
  <div class="pic">
    {#if pattern}
      <HolePicture {pattern} labels refText={set ? t.isCross : t.target} target={!set} highlight={holeSetup.align ? 'front' : null} />
    {:else if p}
      <JobPreview program={p} corner />
    {/if}
  </div>
  {#if p}<p class="facts">{t.facts(p.contours.length, durationText(p.duration))}</p>{/if}
  <p class="note">{set ? t.zeroSet : t.zeroNote}</p>
  <div class="rule"></div>
  <div class="laser">
    <span>{laserSet ? t.laser : t.noLaser}</span>
    {#if hasLaser()}<Button variant="quiet" onclick={() => (nav.settings = 'laser')}>{t.change}</Button>{/if}
  </div>
</div>

<style>
  .panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    overflow-y: auto;
  }
  .panel > * {
    flex: none;
  }
  /* Takes the room left over, never less than a readable picture. */
  .panel > .pic {
    position: relative;
    flex: 1 1 200px;
    min-height: 150px;
    overflow: hidden;
    background: var(--canvas);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  p {
    margin: 0;
  }
  .facts {
    font-family: var(--font-mono);
    font-size: 15px;
    font-weight: 600;
  }
  .note,
  .laser {
    font-size: 13px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .rule {
    border-top: 1px solid var(--border);
    margin: var(--space-1) 0;
  }
  .laser {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
  }
  .laser span {
    flex: 1;
    min-width: 0;
  }
</style>
