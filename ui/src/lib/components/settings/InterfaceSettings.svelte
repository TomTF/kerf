<script lang="ts">
  /**
   * Einstellungen › Schnittstellen: the places Kerf gets parts and photos from, one row each, all
   * built alike: closed the name and how it stands, open its lines and "Dateien öffnen".
   */
  import { untrack, type Component } from 'svelte';
  import { lands } from '../../lands';
  import { m } from '../../i18n/i18n.svelte';
  import { nav } from '../../nav.svelte';
  import { onshape } from '../../onshape/onshape.svelte';
  import { phone } from '../../phone/phone.svelte';
  import { PASSWORD, places } from '../../places/places.svelte';
  import { inView } from '../../when-seen';
  import Button from '../Button.svelte';
  import Icon, { type IconName } from '../Icon.svelte';
  import CloudSettings from './CloudSettings.svelte';
  import FtpSettings from './FtpSettings.svelte';
  import OnshapeAway from './OnshapeAway.svelte';
  import OnshapeSettings from './OnshapeSettings.svelte';
  import PhoneSettings from './PhoneSettings.svelte';

  interface Row {
    id: string;
    icon: IconName;
    name: string;
    now: string;
    warns?: boolean;
    /** Each takes what it needs (`with`). */
    body: Component<any>;
    with?: Record<string, unknown>;
  }
  const NEW = 'new';
  const t = $derived(m().onshape);
  const tp = $derived(m().photo.phone);
  const ts = $derived(m().places.set);
  void places.look();

  /** The row that is open. */
  let open = $state<string | null>(null);
  let adding = $state(false);
  /** The server whose password is wanted at once. */
  let password = $state<string | null>(null);
  $effect(() => {
    const want = nav.interface;
    if (!want) return;
    untrack(() => {
      nav.interface = null;
      const id = want.replace(PASSWORD, '');
      adding = id === NEW;
      password = want.endsWith(PASSWORD) ? id : null;
      open = id;
    });
  });

  function cloud(kind: 'onedrive' | 'google', name: string): Row[] {
    const found = places.clouds.filter((c) => c.kind === kind);
    if (!found.length) return [{ id: kind, icon: 'cloud', name, now: ts.cloudOff, body: CloudSettings, with: { name } }];
    return found.map((place) => ({ id: place.id, icon: 'cloud', name: place.name, now: places.isHidden(place.id) ? ts.hidden : ts.cloudOn, body: CloudSettings, with: { name, place } }));
  }
  const rows = $derived<Row[]>([
    ...cloud('onedrive', 'OneDrive'),
    ...cloud('google', 'Google Drive'),
    ...places.servers.map((server): Row => ({ id: server.id, icon: 'server', name: server.name, now: places.refused.includes(server.id) ? ts.ftpRefused : ts.ftpOn, warns: places.refused.includes(server.id), body: FtpSettings, with: { server, password: password === server.id, onclose: () => (open = null) } })),
    ...(onshape.available ? [{ id: 'onshape', icon: 'cube' as const, name: t.app, now: onshape.refused ? t.failure[onshape.refused] : onshape.hint ? t.state.on : t.state.off, warns: onshape.refused !== null, body: OnshapeSettings }] : []),
    ...(phone.available ? [{ id: 'phone', icon: 'phone' as const, name: tp.name, now: phone.paired ? `${tp.on}, ${tp.onHint}` : tp.off, body: PhoneSettings }] : []),
    ...(adding ? [{ id: NEW, icon: 'server' as const, name: ts.newFtp, now: ts.notYet, body: FtpSettings, with: { onclose: (id: string | null) => ((adding = false), (open = id)) } }] : []),
  ]);
  function add() {
    adding = true;
    open = NEW;
  }
</script>

{#if !places.available}
  <!-- The web demo: nothing of it is there, so nothing can be opened or typed in. -->
  <OnshapeAway />
{:else}
  <div>
    {#each rows as a (a.id)}
      <section class="place" use:inView={open === a.id}>
        <h3>
          <button type="button" aria-expanded={open === a.id} onclick={() => ((password = null), (open = open === a.id ? null : a.id))}>
            <Icon name={a.icon} />
            <span class="what"><strong>{a.name}</strong><small class:warns={a.warns}>{a.now}</small></span>
            <Icon name={open === a.id ? 'chevron-up' : 'chevron-down'} />
          </button>
        </h3>
        {#if open === a.id}<div class="body"><a.body {...a.with} /></div>{/if}
      </section>
    {/each}
    {#if !adding}<div class="add" use:lands><Button variant="text" onclick={add}>+ {ts.addFtp}</Button></div>{/if}
  </div>
{/if}

<style>
  .place.place {
    gap: 0;
    border-top: 1px solid var(--border);
  }
  .place:last-of-type {
    border-bottom: 1px solid var(--border);
  }
  h3 > button {
    width: 100%;
    min-height: 64px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 0;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  h3 > button > :global(svg) {
    flex: none;
    color: var(--text-2);
  }
  .what {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  strong {
    font-size: 16px;
    font-weight: 600;
  }
  small {
    font-size: 13px;
    font-weight: 400;
    color: var(--text-muted);
  }
  small.warns {
    font-weight: 600;
    color: var(--warn);
  }
  /* What belongs to a row stands under its name. */
  .body {
    margin-left: 38px;
    padding-bottom: var(--space-5);
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  @media (max-width: 900px) {
    .body {
      margin-left: 0;
    }
  }
  .add {
    margin: var(--space-2) 0 0 calc(-1 * var(--space-4));
  }
  /* The lines of a row, the same for every place. */
  .body :global(.rows.rows) {
    gap: 0;
    border-bottom: 1px solid var(--border);
  }
  .body :global(.line) {
    display: grid;
    grid-template-columns: 116px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    min-height: 56px;
    border-top: 1px solid var(--border);
  }
  .body :global(.line.wide) {
    grid-template-columns: 116px minmax(0, 1fr);
  }
  /* A text button's words end where the rows end. */
  .body :global(.line > .btn) {
    margin-right: calc(-1 * var(--space-4));
  }
  .body :global(.k) {
    font-size: 14px;
    color: var(--text-muted);
  }
  .body :global(.v) {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: var(--space-2) 0;
    overflow-wrap: anywhere;
  }
  .body :global(.v strong) {
    font-size: 15px;
  }
  .body :global(.asks) {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-bottom: var(--space-3);
  }
  .body :global(.asks p),
  .body :global(.plain-text) {
    margin: 0;
    font-size: 15px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .body :global(.pair) {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 200px));
    gap: var(--space-2);
  }
</style>
