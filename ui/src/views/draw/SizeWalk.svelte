<script lang="ts">
  /**
   * The side column while sizes are gone through one by one (Design-Konzept 20): the keypad
   * stands open, the field is empty and says in grey what the photo gave, or how large it was drawn. "14 stimmt" keeps a size from the photo.
   */
  import { untrack } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import KeyGrid from '../../lib/components/KeyGrid.svelte';
  import { entryValue, keyOf, press, type Entry, type Key } from '../../lib/keypad';
  import { decimalSign, num } from '../../lib/i18n/format';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { places } from '../../lib/sketch/sizes';
  import { sketch } from '../../lib/sketch/sketch.svelte';
  import { walk } from '../../lib/sketch/walk.svelte';

  const t = $derived(m().draw.sketch.walk);
  const at = $derived(walk.at);
  /** A size nobody has given yet: there is nothing to confirm. */
  const asked = $derived(walk.kind === 'ask');
  const deg = $derived(at?.name === 'angle');
  let entry = $state<Entry>({ text: '', fresh: true });

  let last = '';
  $effect(() => {
    const [z, sel] = [walk.at, sketch.sel.join()];
    if (!z) return;
    if (z.key !== last) {
      last = z.key;
      untrack(() => {
        entry = { text: '', fresh: true };
        walk.show();
      });
    } else if (sel !== z.ids.join()) walk.leave();
  });

  const value = $derived(entryValue(entry.text));
  const max = $derived(deg ? 360 : 5000);
  const good = $derived(value >= 0.1 && value <= max);
  /** What else the size holds for. */
  const same = $derived(at && (at.field === 'diameter' || at.field === 'radius') ? places(sketch.s, at.ids[0]!) : 1);

  function key(k: Key) {
    // After a number that did not go a digit starts a new one.
    if (sketch.message === 'conflict' && k !== 'del') entry = { text: '', fresh: true };
    sketch.message = null;
    entry = press(entry, k, { int: false, signed: false, sep: decimalSign() });
  }
  function next() {
    if (!entry.text) {
      if (!asked) walk.confirm();
    }
    else if (good) walk.enter(value);
  }
  /** "Rest später" keeps what is typed already; if that does not fit, it says so and stays. */
  function later() {
    if (good && entry.text && !walk.enter(value)) return;
    walk.stop();
  }
  function onkeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey || target?.closest('input, textarea, [role="dialog"]')) return;
    const k = keyOf(e.key, decimalSign());
    if (k) key(k);
    // On a button Enter presses that button.
    else if (e.key === 'Enter' && target?.tagName !== 'BUTTON') next();
    else if (e.key === 'Escape') walk.stop();
    else return;
    e.preventDefault();
  }
</script>

<svelte:window {onkeydown} />

{#if at}
  <section class="walk" aria-label={t.name[at.name]}>
    <h2>{t.name[at.name]}</h2>
    <output class="entry" class:bad={sketch.message === 'conflict'}>
      <span class="was">{entry.text ? '' : (asked ? t.drawn : t.photo)(num(at.value, asked && !deg ? 0 : 1))}</span><span>{entry.text}<i aria-hidden="true"></i><small>{deg ? '°' : 'mm'}</small></span>
    </output>
    <KeyGrid onkey={key} />
    {#if sketch.message === 'conflict'}
      <p class="why" role="status">{m().draw.sketch.conflict}</p>
    {:else if sketch.grew}
      <p role="status">{m().draw.sketch.dim.grew}</p>
    {:else if same > 1}
      <p>{at.field === 'diameter' ? m().photo.sameHoles(same) : m().photo.sameRounds(same)}</p>
    {/if}
    <span class="gap"></span>
    <div class="pair">
      <Button size="l" onclick={() => walk.skip()}>{t.skip}</Button>
      <Button size="l" variant="primary" disabled={entry.text ? !good : asked} onclick={next}>{entry.text || asked ? t.next : m().photo.fits(`${num(at.value, 1)}${deg ? '°' : ''}`)}</Button>
    </div>
    <Button size="l" onclick={later}>{t.later}</Button>
  </section>
{/if}

<style>
  .walk {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    overflow-y: auto;
  }
  h2 {
    /* Field and keys at the same place as with "Bemaßen". */
    display: flex;
    align-items: center;
    flex: none;
    min-height: 28px;
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--text-muted);
  }
  .entry {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 60px;
    padding: 0 var(--space-3);
    background: var(--field);
    border: 1px solid var(--accent);
    border-radius: var(--radius-s);
    font-family: var(--font-mono);
    font-size: 24px;
  }
  .entry.bad {
    border-color: var(--warn);
  }
  .entry span {
    display: inline-flex;
    align-items: center;
  }
  .entry .was {
    font-family: var(--font-ui);
    font-size: 15px;
    color: var(--text-muted);
  }
  /* The cursor: what is typed goes in here. */
  .entry i {
    width: 2px;
    height: 28px;
    margin-left: 3px;
    background: var(--accent);
  }
  .entry small {
    margin-left: var(--space-2);
    font-size: 16px;
    color: var(--text-2);
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .why {
    color: var(--warn);
  }
  .gap {
    flex: 1;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
</style>
