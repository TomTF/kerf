<script lang="ts">
  import { HOLD_MS, STEPS, holdJog, stepJog, type Axis, type Dir } from '../jog';
  import { machine } from '../machine.svelte';
  import { num } from '../i18n/format';
  import { m } from '../i18n/i18n.svelte';

  let {
    enabled,
    reason = '',
    tight = false,
  }: {
    enabled: boolean;
    /** Why jogging is off, shown under the pad. */
    reason?: string;
    /** Keys a little lower, as on a low screen (a banner takes room above the cards). */
    tight?: boolean;
  } = $props();

  let step = $state<number>(10);
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let holding = $state(false);
  let pressed = $state<string | null>(null);
  /** The queued continuous jog line; a release may come before it has left. */
  let holdSent: Promise<unknown> = Promise.resolve();

  /**
   * Stops a continuous jog. The cancel byte goes out ahead of queued lines, so it could overtake
   * a `$J` that is still queued; a second cancel after that line has left catches it.
   */
  function stopHold() {
    machine.realtime('jogCancel');
    holdSent.then(() => setTimeout(() => machine.realtime('jogCancel'), 150)).catch(() => {});
  }

  // A disabled or vanished key may never see its pointerup: stop any continuous jog right away.
  $effect(() => {
    if (!enabled) cancel();
  });
  $effect(() => {
    const stop = () => cancel();
    const hidden = () => document.hidden && cancel();
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', hidden);
      cancel();
    };
  });

  function down(e: PointerEvent, axis: Axis, dir: Dir) {
    if (!enabled) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pressed = `${axis}${dir}`;
    holding = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      const cmd = holdJog(axis, dir, machine.status?.mpos);
      if (cmd) {
        holding = true;
        holdSent = machine.send(cmd);
      }
    }, HOLD_MS);
  }

  function up(axis: Axis, dir: Dir) {
    if (pressed !== `${axis}${dir}`) return;
    clearTimeout(holdTimer);
    pressed = null;
    if (holding) stopHold();
    else machine.send(stepJog(axis, dir, step));
    holding = false;
  }

  function cancel() {
    // Pointer lost (e.g. window lost focus): never leave a continuous jog running.
    clearTimeout(holdTimer);
    if (holding) stopHold();
    holding = false;
    pressed = null;
  }

  const keys: { axis: Axis; dir: Dir; label: string; area: string }[] = [
    { axis: 'y', dir: 1, label: 'Y+', area: 'yp' },
    { axis: 'x', dir: -1, label: 'X−', area: 'xm' },
    { axis: 'x', dir: 1, label: 'X+', area: 'xp' },
    { axis: 'y', dir: -1, label: 'Y−', area: 'ym' },
    { axis: 'z', dir: 1, label: 'Z+', area: 'zp' },
    { axis: 'z', dir: -1, label: 'Z−', area: 'zm' },
  ];
</script>

<div class="jog" class:tight>
  <div class="steps" role="radiogroup" aria-label={m().machine.jog.steps}>
    {#each STEPS as s (s)}
      <button type="button" role="radio" aria-checked={s === step} class:sel={s === step} onclick={() => (step = s)}>
        {num(s, 3)}
      </button>
    {/each}
    <span class="unit">mm</span>
  </div>
  <div class="pad">
    {#each keys as k (k.area)}
      <button
        type="button"
        class="key"
        class:down={pressed === `${k.axis}${k.dir}`}
        class:moving={holding && pressed === `${k.axis}${k.dir}`}
        style:grid-area={k.area}
        disabled={!enabled}
        aria-label={m().machine.jog.move(k.label)}
        onpointerdown={(e) => down(e, k.axis, k.dir)}
        onpointerup={() => up(k.axis, k.dir)}
        onpointercancel={cancel}
        onlostpointercapture={cancel}
        onkeydown={(e) => {
          if (enabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            if (e.repeat) return; // a held key must not queue step after step
            machine.send(stepJog(k.axis, k.dir, step));
          }
        }}
      >{holding && pressed === `${k.axis}${k.dir}` ? m().machine.jog.moving : k.label}</button>
    {/each}
    <span class="center mono" style:grid-area="c">{num(step, 3)}</span>
  </div>
  <p class="hint" class:static={enabled || !reason}>{enabled || !reason ? m().machine.jog.hint : reason}</p>
</div>

<style>
  .jog {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  .steps {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    background: var(--bg);
    border-radius: var(--radius-m);
    padding: 3px;
  }
  .steps button {
    flex: 1;
    min-height: var(--touch);
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-weight: 700;
    cursor: pointer;
    outline-offset: -2px;
  }
  .steps button.sel {
    background: var(--accent-bg-strong);
    color: var(--text);
  }
  .unit {
    padding: 0 var(--space-2);
    font-size: 13px;
    color: var(--text-muted);
  }
  .pad {
    display: grid;
    grid-template-areas:
      '.  yp .  zp'
      'xm c  xp .'
      '.  ym .  zm';
    grid-template-columns: repeat(4, 1fr);
    grid-template-rows: repeat(3, 64px);
    gap: var(--space-2);
  }
  /* Low screens (1280 × 800 and below): still large keys, and the cards fit without scrolling. */
  @media (max-height: 820px) {
    .pad {
      grid-template-rows: repeat(3, 56px);
    }
  }
  .key {
    border-radius: var(--radius-m);
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 700;
    cursor: pointer;
    touch-action: none; /* no scrolling or zooming while holding a jog key */
  }
  .key.down {
    background: var(--accent-bg-strong);
    border-color: var(--accent);
  }
  .key.moving {
    background: color-mix(in srgb, var(--warn) 18%, var(--surface-2));
    border: 2px solid var(--warn);
    font-size: 16px;
  }
  .key:disabled {
    color: var(--text-muted);
    border-color: var(--border);
    opacity: 0.5;
    cursor: not-allowed;
  }
  .center {
    display: grid;
    place-items: center;
    color: var(--text-muted);
    font-size: 14px;
  }
  .hint {
    margin: 0;
    font-size: 14px;
    color: var(--text-muted);
    text-align: center;
  }
  /* Low screens (1280 × 720): keys still large enough for gloves (52 px) but tighter, so both
     cards of the column fit beside the job panel; the standing hint gives way, a reason why the
     keys are off still shows. */
  @media (max-height: 760px) {
    .jog {
      gap: var(--space-2);
    }
    .pad {
      grid-template-rows: repeat(3, 52px);
      gap: 6px;
    }
    .hint.static {
      display: none;
    }
  }
  .tight {
    gap: var(--space-2);
  }
  .tight .pad {
    grid-template-rows: repeat(3, 52px);
    gap: 6px;
  }
</style>
