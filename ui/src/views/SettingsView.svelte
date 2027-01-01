<script lang="ts">
  import { untrack } from 'svelte';
  import ConnectionPanel from '../lib/components/ConnectionPanel.svelte';
  import LanguageSwitch from '../lib/components/LanguageSwitch.svelte';
  import LaserSettings from '../lib/components/LaserSettings.svelte';
  import SwitchRow from '../lib/components/SwitchRow.svelte';
  import ThemePicker from '../lib/components/ThemePicker.svelte';
  import AssistAway from '../lib/components/settings/AssistAway.svelte';
  import AssistSettings from '../lib/components/settings/AssistSettings.svelte';
  import BackupSettings from '../lib/components/settings/BackupSettings.svelte';
  import AxesSettings from '../lib/components/settings/AxesSettings.svelte';
  import { edit } from '../lib/components/settings/edit';
  import { inView } from '../lib/when-seen';
  import InterfaceSettings from '../lib/components/settings/InterfaceSettings.svelte';
  import PlasmaSettings from '../lib/components/settings/PlasmaSettings.svelte';
  import ProbeSettings from '../lib/components/settings/ProbeSettings.svelte';
  import ProfileSettings from '../lib/components/settings/ProfileSettings.svelte';
  import ThcSettings from '../lib/components/settings/ThcSettings.svelte';
  import { assist } from '../lib/assist/settings.svelte';
  import { backup } from '../lib/backup/backup.svelte';
  import { momentText } from '../lib/i18n/moment';
  import { chipLabel } from '../lib/connection';
  import { num } from '../lib/i18n/format';
  import { language, m } from '../lib/i18n/i18n.svelte';
  import { machine } from '../lib/machine.svelte';
  import { nav } from '../lib/nav.svelte';
  import { onshape } from '../lib/onshape/onshape.svelte';
  import { phone } from '../lib/phone/phone.svelte';
  import { places } from '../lib/places/places.svelte';
  import { profiles } from '../lib/profile/profile.svelte';
  import { sourceOf, sourceTitle } from '../lib/profile/sources';
  import { profileBlock } from '../lib/profile/switch';
  import { profileName, sourceName } from '../lib/profile/words';
  import { sheetForm } from '../lib/sheet-form.svelte';
  import { thc } from '../lib/thc.svelte';
  import { thcSummary } from '../lib/thc-format';
  import { theme } from '../lib/theme/theme.svelte';

  /**
   * Einstellungen (E8, concept 11.10): what is set once and rarely changed, reachable whether the
   * machine is connected or not. Left the topics, each with what is set now; right the one chosen,
   * always built alike: heading, one sentence, why it is locked, then its parts. Everything about
   * one thing is in its topic, so the THC's address is where the THC is switched on.
   */
  const t = $derived(m().settings);
  type Topic = keyof typeof t.topics;

  let topic = $state<Topic>('connection');
  /** The chip menu asked for an address: the connection opens on the controller (made again for a new ask). */
  let address = $state(false);
  let asks = $state(0);
  $effect(() => {
    const want = nav.settings;
    if (!want) return;
    untrack(() => {
      nav.settings = null;
      if (want === 'address') {
        address = true;
        asks++;
        topic = 'connection';
      } else topic = want;
    });
  });

  const p = $derived(profiles.active);
  const block = $derived(profileBlock());
  const travel = (a: 'x' | 'y') => num(p.machine.travel[a][1] - p.machine.travel[a][0]);
  const source = $derived(sourceOf(p.plasma.source));
  const assistNow = $derived.by(() => {
    const a = m().assist;
    const p = assist.provider;
    if (!assist.available) return a.away.now;
    if (!assist.on) return a.off;
    if (!p) return a.noProvider;
    if (assist.usable) return p === 'local' || p === 'other' ? a.names[p] : `${a.names[p]} · ${a.what[p]}`;
    return p === 'local' || p === 'other' ? a.noAddress(a.names[p]) : a.noKey(a.names[p]);
  });
  void onshape.look();
  void places.look();
  /** The names of what is connected; what needs a hand comes first. */
  const placesNow = $derived.by((): { now: string; warns?: boolean } => {
    const now = m().onshape.now;
    if (!places.available) return { now: now.away };
    if (onshape.refused) return { now: now.refused, warns: true };
    const names = [...places.all.filter((p) => p.kind !== 'pc').map((p) => p.name), ...(onshape.hint ? [m().onshape.app] : []), ...(phone.paired ? [m().photo.phone.name] : [])];
    return { now: names.join(', ') || m().places.set.none };
  });
  void backup.look();
  /** What is wrong stands in yellow. */
  const backupNow = $derived.by((): { now: string; warns?: boolean } => {
    const b = m().backup;
    if (!backup.byItself) return { now: b.byHand };
    if (backup.folder?.instead) return { now: b.folderGone, warns: true };
    if (backup.failed) return { now: b.failedShort, warns: true };
    return { now: backup.folder?.last ? momentText(backup.folder.last.at) : b.never };
  });
  /** The list in its groups: the connection, the machine, the app. */
  const groups = $derived<{ id: Topic; now: string; warns?: boolean }[][]>([
    [{ id: 'connection', now: chipLabel(machine).text }],
    [
      { id: 'profile', now: profileName(p) },
      { id: 'plasma', now: source ? sourceTitle(source) : sourceName() },
      { id: 'axes', now: `${travel('x')} × ${travel('y')} mm` },
      { id: 'thc', now: p.equipment.thc ? thcSummary(thc) : t.none },
      { id: 'probe', now: p.equipment.ohmic ? t.probe.both : t.probe.float(num(p.equipment.probeOffset)) },
      { id: 'laser', now: !p.equipment.laser ? t.none : sheetForm.laserSet ? `X ${num(sheetForm.laser.x)} · Y ${num(sheetForm.laser.y)} mm` : t.noOffset },
    ],
    [
      { id: 'backup', ...backupNow },
      { id: 'theme', now: theme.choice === 'system' ? `${t.theme.names.system} · ${t.theme.names[theme.current]}` : t.theme.names[theme.choice] },
      { id: 'language', now: language().name },
      { id: 'interfaces', ...placesNow },
      { id: 'assist', now: assistNow },
    ],
  ]);
  /**
   * The topics whose values belong to the machine profile: nothing changes while connected. Not
   * probing: its contacts are checked and measured at the connected machine.
   */
  const ofProfile = $derived(topic !== 'connection' && topic !== 'probe' && topic !== 'backup' && topic !== 'theme' && topic !== 'language' && topic !== 'interfaces' && topic !== 'assist');
</script>

<div class="settings">
  <nav aria-label={m().nav.settingsTitle}>
    {#each groups as g, i (i)}
      <div class="group">
        {#each g as x (x.id)}
          <button type="button" class:sel={topic === x.id} use:inView={topic === x.id} aria-current={topic === x.id ? 'page' : undefined} onclick={() => (topic = x.id)}>
            <strong>{t.topics[x.id].title}</strong><span class:warns={x.warns}>{x.now}</span>
          </button>
        {/each}
      </div>
    {/each}
  </nav>
  {#key topic}
    <div class="scroll">
      <div class="topic">
        <header>
          <h2>{t.topics[topic].title}</h2>
          <p>{t.topics[topic].text}</p>
        </header>
        {#if ofProfile && block}<p class="lock" role="status">{block}</p>{/if}
        {#if topic === 'connection'}
          {#key `${asks} ${p.id}`}<ConnectionPanel start={address ? 'controller' : undefined} />{/key}
        {:else if topic === 'profile'}
          <ProfileSettings locked={block !== null} oncreate={() => (topic = 'plasma')} />
        {:else if topic === 'plasma'}
          {#key p.id}<PlasmaSettings locked={block !== null} />{/key}
        {:else if topic === 'axes'}
          <AxesSettings locked={block !== null} />
        {:else if topic === 'thc'}
          <ThcSettings locked={block !== null} />
        {:else if topic === 'probe'}
          <ProbeSettings />
        {:else if topic === 'laser'}
          <section>
            <SwitchRow label={t.profile.laser} hint={t.profile.laserHint} on={p.equipment.laser} disabled={block !== null} onchange={(v) => edit((d) => (d.equipment.laser = v))} />
          </section>
          {#if p.equipment.laser}<section><LaserSettings /></section>{/if}
        {:else if topic === 'backup'}
          <BackupSettings />
        {:else if topic === 'theme'}
          <ThemePicker />
        {:else if topic === 'interfaces'}
          <InterfaceSettings />
        {:else if topic === 'assist'}
          {#if assist.available}<AssistSettings />{:else}<AssistAway />{/if}
        {:else}
          <div class="lang"><LanguageSwitch /></div>
        {/if}
      </div>
    </div>
  {/key}
</div>

<style>
  .settings {
    height: 100%;
    display: grid;
    grid-template-columns: 300px minmax(0, 1fr);
  }
  nav {
    overflow-y: auto;
    scrollbar-color: var(--border-strong) transparent;
    padding: var(--space-5) var(--space-4);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }
  /* The one that is open shows with a piece of the next. */
  nav button {
    scroll-margin-block: 32px;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .group + .group {
    padding-top: var(--space-3);
    border-top: 1px solid var(--border);
  }
  nav button {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: var(--touch-l);
    padding: var(--space-2) var(--space-3);
    border: none;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  nav button:hover {
    background: var(--hover);
  }
  nav button.sel {
    background: var(--accent-bg);
  }
  nav strong {
    font-weight: 600;
  }
  nav span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    color: var(--text-muted);
  }
  nav span.warns {
    font-weight: 600;
    color: var(--warn);
  }
  .scroll {
    overflow-y: auto;
    scrollbar-color: var(--border-strong) transparent;
    padding: var(--space-6);
  }
  .topic {
    max-width: 680px;
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }
  header h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
  }
  header p {
    margin: var(--space-1) 0 0;
    font-size: 14px;
    color: var(--text-muted);
  }
  .lock {
    margin: 0;
    padding: var(--space-3);
    border-radius: var(--radius-s);
    background: var(--surface-2);
    font-size: 14px;
    color: var(--text-2);
  }
  .lang {
    max-width: 320px;
  }
  /* The parts of every topic look alike, whichever component they are in. */
  .topic :global(section) {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
  }
  .topic :global(h3) {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .topic :global(.hint) {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-muted);
  }
  .topic :global(.seg) {
    background: var(--band-page);
    border: 1px solid var(--border);
  }
  .topic :global(section > .row) {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .topic :global(.two) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--space-2);
  }
  .topic :global(.field:not(button)) {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
    font-size: 13px;
    color: var(--text-muted);
  }
  .topic :global(.field input) {
    width: 100%;
    min-width: 0;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: var(--radius-s);
    border: 1px solid var(--field-border);
    background: var(--field);
    color: var(--text);
    font-size: 15px;
    user-select: text;
  }
  .topic :global(.field input:disabled) {
    opacity: var(--dim);
  }
  @media (max-width: 900px) {
    .settings {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    nav {
      flex-direction: row;
      flex-wrap: wrap;
      gap: var(--space-1);
      padding: var(--space-3) var(--space-4);
      border-right: none;
      border-bottom: 1px solid var(--border);
    }
    .group {
      display: contents;
    }
    nav button {
      min-height: var(--touch);
      justify-content: center;
    }
    nav span {
      display: none;
    }
    .scroll {
      padding: var(--space-4);
    }
  }
</style>
