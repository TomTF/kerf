<script lang="ts">
  import Button from './Button.svelte';
  import LanguageSwitch from './LanguageSwitch.svelte';
  import SourcePicker from './SourcePicker.svelte';
  import { m } from '../i18n/i18n.svelte';
  import { nav } from '../nav.svelte';
  import { errorText, parseProfile, pickFile, readText } from '../profile/file';
  import { HOME_ID, OWN_ID, templateOf, type MachineProfile } from '../profile/profile';
  import { profiles } from '../profile/profile.svelte';
  import { backup } from '../backup/backup.svelte';
  import { momentText } from '../i18n/moment';
  import type { Copy } from '../backup/backend';
  import { switchTo, useSource } from '../profile/switch';

  /**
   * The first start: which machine Kerf works for. Nothing drives before that is answered, and
   * there is no way round it: the travel and the rates of another machine would be wrong. Also
   * when the profile in use could not be read.
   */
  const t = $derived(m().settings.profile);
  let error = $state<string | null>(null);

  /** Another machine: its plasma source is asked for next. */
  let own = $state(false);

  /** A new computer with a backup in reach. */
  const tb = $derived(m().backup);
  let found = $state.raw<Copy | null>(null);
  let taking = $state(false);
  const title = $derived(own ? t.firstSource : found ? tb.found : t.firstTitle);
  void backup.found().then((c) => (found = c));
  async function take() {
    if (!found) return;
    taking = true;
    try {
      await backup.takeAll(found);
    } catch {
      error = tb.unreadable;
      found = null;
    }
    taking = false;
  }

  function start(p: MachineProfile) {
    switchTo(profiles.add(p).id);
  }
  /** A machine of one's own with this plasma source: on to what is left to enter. */
  function begin(source: string | null) {
    start({ ...templateOf(OWN_ID)!, name: t.newName });
    if (source !== null) useSource(source);
    nav.settings = source === null ? 'plasma' : 'axes';
  }
  async function load() {
    const file = await pickFile('.json,application/json');
    if (!file) return;
    try {
      start(parseProfile(await readText(file)));
    } catch (e) {
      error = errorText(e);
    }
  }
</script>

<div class="backdrop k-fade"></div>
<div class="dialog k-pop" role="dialog" aria-modal="true" aria-label={title}>
  <div class="top">
    <h2>{title}</h2>
    <!-- The switch of the start card lies under this dialog. -->
    <LanguageSwitch />
  </div>
  {#if profiles.damaged}<p class="warn" role="alert">{t.damaged}</p>{/if}
  {#if own || !found}<p class="text">{own ? t.firstSourceText : t.firstText}</p>{/if}
  {#if own}
    <SourcePicker onpick={begin} />
    <div><Button variant="text" onclick={() => (own = false)}>‹ {t.back}</Button></div>
  {:else}
  {#if found}
    <div class="found">
      <p class="text">{tb.foundText(momentText(found.at, true), found.pc, found.parts, found.jobs)}</p>
      <Button variant="primary" disabled={taking} onclick={() => void take()}>{tb.foundTake}</Button>
    </div>
    <h3>{tb.orNew}</h3>
  {/if}
  <div class="ways">
    <button type="button" onclick={() => switchTo(HOME_ID)}><strong>{templateOf(HOME_ID)!.name}</strong><span>{t.firstHome}</span></button>
    <button type="button" onclick={() => (own = true)}><strong>{t.firstOwn}</strong><span>{t.firstOwnText}</span></button>
  </div>
  {#if error}<p class="warn" role="alert">{error}</p>{/if}
  <div><Button variant="text" onclick={() => void load()}>{t.firstLoad} ›</Button></div>
  {/if}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 19;
    background: var(--veil);
  }
  .dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 20;
    transform: translate(-50%, -50%);
    width: min(560px, calc(100vw - 2 * var(--space-4)));
    max-height: calc(100vh - 2 * var(--space-4));
    overflow-y: auto;
    padding: var(--space-5);
    border-radius: var(--radius-l);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    font-weight: 600;
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .text,
  .warn {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
    color: var(--text-2);
  }
  .warn {
    color: var(--warn);
  }
  .found {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-bottom: var(--space-3);
    border-bottom: 1px solid var(--border);
  }
  .ways {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .ways button {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-height: var(--touch);
    padding: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .ways span {
    font-size: 13px;
    color: var(--text-muted);
  }
</style>
