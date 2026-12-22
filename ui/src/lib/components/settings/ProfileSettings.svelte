<script lang="ts">
  import Button from '../Button.svelte';
  import ConfirmBox from '../ConfirmBox.svelte';
  import { m } from '../../i18n/i18n.svelte';
  import { notice } from '../../notice.svelte';
  import { errorText, fileName, parseProfile, pickFile, readText, saveFile } from '../../profile/file';
  import { OWN_ID, templateOf, type MachineProfile } from '../../profile/profile';
  import { profiles } from '../../profile/profile.svelte';
  import { deleteActive, exportText, profileBlock, resetProfile, switchTo } from '../../profile/switch';
  import { profileName } from '../../profile/words';
  import { edit } from './edit';

  /** Which machine Kerf works for, what it is called, and profiles as files. `oncreate`: a new one is in use. */
  let { locked, oncreate }: { locked: boolean; oncreate: () => void } = $props();

  const t = $derived(m().settings.profile);
  const p = $derived(profiles.active);
  let ask = $state<'reset' | 'delete' | null>(null);

  function use(to: MachineProfile) {
    if (switchTo(to.id)) notice.show(t.now(profileName(to)));
  }
  async function load() {
    const file = await pickFile('.json,application/json');
    if (!file) return;
    try {
      const read = parseProfile(await readText(file));
      // The machine may have been connected while the file was picked.
      if (!profileBlock()) use(profiles.add(read));
    } catch (e) {
      notice.show(errorText(e), null, 'warn');
    }
  }
  function save() {
    const name = fileName(p);
    saveFile(name, exportText());
    notice.show(t.saved(name));
  }
  function confirm() {
    const name = profileName(p);
    if (ask === 'reset' && resetProfile()) notice.show(t.resetDone);
    else if (ask === 'delete' && deleteActive()) notice.show(t.deleted(name));
    ask = null;
  }
</script>

<section>
  <div class="list" role="radiogroup" aria-label={t.choose}>
    {#each profiles.list as k (k.id)}
      {@const on = k.id === p.id}
      <button type="button" class="pick" class:sel={on} role="radio" aria-checked={on} disabled={!on && locked} onclick={() => !on && use(k)}>
        <span class="dot" aria-hidden="true"></span>
        <span class="name">{profileName(k)}</span>
        {#if on && profiles.changed}<small>{t.changed}</small>{/if}
      </button>
    {/each}
  </div>
  <div class="row">
    <Button disabled={locked} onclick={() => { use(profiles.add({ ...templateOf(OWN_ID)!, name: t.newName })); oncreate(); }}>{t.create}</Button>
    <Button variant="quiet" disabled={locked} onclick={() => use(profiles.add({ ...p, name: t.copyOf(profileName(p)) }))}>{t.copy}</Button>
  </div>
</section>

<section>
  <h3>{t.names}</h3>
  <div class="two">
    <label class="field"><span>{t.name}</span><input value={p.name} maxlength="80" disabled={locked} spellcheck="false" autocomplete="off" onchange={(e) => { const v = e.currentTarget.value; edit((d) => (d.name = v)); }} /></label>
    <label class="field"><span>{t.label}</span><input value={p.controller.label} placeholder={m().connection.panel.controller} maxlength="24" disabled={locked} spellcheck="false" autocomplete="off" onchange={(e) => { const v = e.currentTarget.value; edit((d) => (d.controller.label = v)); }} /></label>
  </div>
</section>

<section>
  <h3>{t.file}</h3>
  <p class="hint">{t.fileHint}</p>
  <div class="row">
    <Button onclick={save}>{t.save}</Button>
    <Button variant="quiet" disabled={locked} onclick={() => void load()}>{t.load}</Button>
  </div>
</section>

{#if ask}
  <ConfirmBox label={ask === 'reset' ? t.reset : t.remove} oncancel={() => (ask = null)}>
    <p class="ask">{ask === 'reset' ? t.askReset : t.askDelete(profileName(p))}</p>
    <div class="row">
      <Button autofocus onclick={() => (ask = null)}>{m().common.cancel}</Button>
      <Button variant="danger-rim" disabled={locked} onclick={confirm}>{ask === 'reset' ? t.reset : t.remove}</Button>
    </div>
  </ConfirmBox>
{:else if !templateOf(p.id)}
  <div><Button variant="link" disabled={locked} onclick={() => (ask = 'delete')}>{t.remove} …</Button></div>
{:else if profiles.changed}
  <div><Button variant="link" disabled={locked} onclick={() => (ask = 'reset')}>{t.reset} …</Button></div>
{/if}

<style>
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .pick {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .pick:disabled {
    color: var(--text-muted);
    cursor: default;
  }
  .pick.sel {
    border-color: var(--accent);
    background: var(--accent-bg);
  }
  .dot {
    flex: none;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid var(--border-strong);
  }
  .sel .dot {
    border-color: var(--accent);
    background: radial-gradient(var(--accent) 0 40%, transparent 45%);
  }
  .name {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .ask {
    margin: 0;
    line-height: 1.4;
  }
</style>
