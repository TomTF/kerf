<script lang="ts">
  import Button from '../Button.svelte';
  import NumberField from '../NumberField.svelte';
  import { m } from '../../i18n/i18n.svelte';
  import { notice } from '../../notice.svelte';
  import { errorText, pickFile, readText } from '../../profile/file';
  import { readFluidnc, takeFluidnc } from '../../profile/fluidnc-config';
  import { LIMITS, type AxisName } from '../../profile/profile';
  import { profiles, type ProfileDraft } from '../../profile/profile.svelte';
  import { edit } from './edit';

  /** Travel, speed and acceleration of the axes, by hand or out of FluidNC's config.yaml. */
  let { locked }: { locked: boolean } = $props();

  const t = $derived(m().settings.profile);
  const mc = $derived(profiles.active.machine);
  /** Shortest travel of an axis (mm), as readProfile wants it. */
  const SHORTEST = 10;

  interface Row {
    label: string;
    unit: string;
    limit: (a: AxisName) => { min: number; max: number };
    get: (a: AxisName) => number;
    set: (d: ProfileDraft, a: AxisName, v: number) => void;
  }
  const AXES: AxisName[] = ['x', 'y', 'z'];
  const rows = $derived<Row[]>([
    { label: t.travelMin, unit: 'mm', limit: (a) => ({ min: LIMITS.travel.min, max: mc.travel[a][1] - SHORTEST }), get: (a) => mc.travel[a][0], set: (d, a, v) => (d.machine.travel[a][0] = v) },
    { label: t.travelMax, unit: 'mm', limit: (a) => ({ min: mc.travel[a][0] + SHORTEST, max: LIMITS.travel.max }), get: (a) => mc.travel[a][1], set: (d, a, v) => (d.machine.travel[a][1] = v) },
    { label: t.maxRate, unit: 'mm/min', limit: () => LIMITS.maxRate, get: (a) => mc.maxRate[a], set: (d, a, v) => (d.machine.maxRate[a] = v) },
    { label: t.accel, unit: 'mm/s²', limit: () => LIMITS.accel, get: (a) => mc.accel[a], set: (d, a, v) => (d.machine.accel[a] = v) },
    { label: t.steps, unit: '', limit: () => LIMITS.stepsPerMm, get: (a) => mc.stepsPerMm[a], set: (d, a, v) => (d.machine.stepsPerMm[a] = v) },
  ]);
  const jogRows = [
    ['xy', 'step'],
    ['xy', 'hold'],
    ['z', 'step'],
    ['z', 'hold'],
  ] as const;

  async function readConfig() {
    const file = await pickFile('.yaml,.yml,.txt');
    if (!file) return;
    try {
      const v = readFluidnc(await readText(file));
      if (!v) notice.show(t.error.config, null, 'warn');
      else if (edit((d) => takeFluidnc(d, v))) notice.show(t.configTaken(v.name ?? file.name));
    } catch (e) {
      notice.show(errorText(e), null, 'warn');
    }
  }
</script>

<section>
  <div class="row"><Button disabled={locked} onclick={() => void readConfig()}>{t.config}</Button></div>
  <p class="hint">{t.configHint}</p>
</section>

<section>
  <div class="axes" role="group" aria-label={m().settings.topics.axes.title}>
    <span></span>
    {#each AXES as a (a)}<span class="head">{a.toUpperCase()}</span>{/each}
    {#each rows as r (r.label)}
      <span class="what">{r.label}{#if r.unit}<small>{r.unit}</small>{/if}</span>
      {#each AXES as a (a)}
        {@const limit = r.limit(a)}
        <NumberField compact label={`${a.toUpperCase()}: ${r.label}${r.unit ? ` (${r.unit})` : ''}`} unit="" value={r.get(a)} min={limit.min} max={limit.max} disabled={locked} onchange={(v) => edit((d) => r.set(d, a, v))} />
      {/each}
    {/each}
  </div>
  <p class="hint">{t.travelHint}</p>
</section>

<section>
  <h3>{t.more}</h3>
  <div class="two">
    {#each jogRows as [axis, kind] (axis + kind)}
      <NumberField label={t.jog[axis][kind]} unit="mm/min" int value={mc.jog[axis][kind]} min={LIMITS.jog.min} max={LIMITS.jog.max} disabled={locked} onchange={(v) => edit((d) => (d.machine.jog[axis][kind] = v))} />
    {/each}
    <NumberField label={t.junction} value={mc.junctionDeviation} min={LIMITS.junctionDeviation.min} max={LIMITS.junctionDeviation.max} disabled={locked} onchange={(v) => edit((d) => (d.machine.junctionDeviation = v))} />
  </div>
  <p class="hint">{t.camHint}</p>
</section>

<style>
  .axes {
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
    align-items: center;
  }
  .head {
    text-align: center;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-muted);
  }
  .what {
    font-size: 14px;
    color: var(--text-2);
  }
  small {
    display: block;
    font-size: 13px;
    color: var(--text-muted);
  }
  /* Too narrow for four columns: what it is goes above its three values. */
  @media (max-width: 600px) {
    .axes {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .axes > span:first-child {
      display: none;
    }
    .what {
      grid-column: 1 / -1;
      padding-top: var(--space-2);
    }
    small {
      display: inline;
      padding-left: var(--space-2);
    }
  }
</style>
