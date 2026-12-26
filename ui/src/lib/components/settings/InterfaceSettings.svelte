<script lang="ts">
  /**
   * Einstellungen › Schnittstellen: a program Kerf fetches parts from is a row that opens; the only
   * one is open and needs no arrow. A further one goes into `apps`.
   */
  import { m } from '../../i18n/i18n.svelte';
  import { onshape } from '../../onshape/onshape.svelte';
  import OnshapeAway from './OnshapeAway.svelte';
  import OnshapeSettings from './OnshapeSettings.svelte';

  const t = $derived(m().onshape);
  const apps = $derived([{ id: 'onshape', name: t.app, now: !onshape.available ? t.now.away : onshape.refused ? t.failure[onshape.refused] : onshape.hint ? t.state.on : t.state.off, body: onshape.available ? OnshapeSettings : OnshapeAway }]);
</script>

{#each apps as a (a.id)}
  <section>
    <header>
      <h3>{a.name}</h3>
      <small class:refused={a.id === 'onshape' && onshape.refused !== null}>{a.now}</small>
    </header>
    <a.body />
  </section>
{/each}

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    border-top: 1px solid var(--border);
  }
  header {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 64px;
    margin-bottom: calc(-1 * var(--space-2));
  }
  h3 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
  }
  small {
    font-size: 13px;
    color: var(--text-muted);
  }
  small.refused {
    color: var(--warn);
  }
</style>
