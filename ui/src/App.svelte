<script lang="ts">
  import NavRail, { type View } from './lib/components/NavRail.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import { isTauri } from './lib/backend';
  import { machine } from './lib/machine.svelte';
  import MachineView from './views/MachineView.svelte';
  import PlaceholderView from './views/PlaceholderView.svelte';

  const TITLES: Record<View, string> = { draw: 'Zeichnen', cut: 'Schneiden', machine: 'Maschine', library: 'Bibliothek' };

  // Browser preview only: `?view=draw` opens a view, `?connect` connects the mock (used for screenshots).
  const params = new URLSearchParams(location.search);
  const startView = params.get('view');
  let view = $state<View>(!isTauri && startView && startView in TITLES ? (startView as View) : 'machine');
  if (!isTauri && params.has('connect')) machine.connect({ kind: 'simulator' });
  const linkText = $derived(
    machine.link === 'connected' ? 'verbunden' : machine.link === 'connecting' ? 'Verbindung wird aufgebaut …' : 'nicht verbunden',
  );
</script>

<div class="app">
  <NavRail current={view} onselect={(v) => (view = v)} />
  <div class="main">
    <header>
      <h1>{TITLES[view]}</h1>
      <span class="chip"><span class="dot" class:on={machine.link === 'connected'}></span>Maschine {linkText}</span>
    </header>
    <main>
    {#if view === 'machine'}
      <MachineView />
    {:else if view === 'draw'}
      <PlaceholderView title="Zeichnen" stage={3} text="Teile-Vorlagen kommen in Stufe 3, freie Skizze und Text in Stufe 5." />
    {:else if view === 'cut'}
      <PlaceholderView title="Schneiden" stage={3} text="Tafel, Schnitttabelle, Anschnitte und Nesting kommen in Stufe 3." />
    {:else}
      <PlaceholderView title="Bibliothek" stage={4} text="Gespeicherte Teile sowie DXF- und Onshape-Import kommen in Stufe 4." />
    {/if}
    </main>
    <StatusBar />
  </div>
</div>

<style>
  .app {
    height: 100%;
    display: flex;
  }
  .main,
  main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  header {
    min-height: 64px;
    padding: 0 var(--space-6);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    border-bottom: 1px solid var(--border);
  }
  h1 {
    margin: 0;
    flex: 1;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: 8px 12px;
    border-radius: 999px;
    background: var(--chip);
    font-size: 13px;
    color: var(--text-2);
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-muted);
  }
  .dot.on {
    background: var(--ok);
  }
</style>
