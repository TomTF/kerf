<script lang="ts">
  import NavRail, { type View } from './lib/components/NavRail.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import { isTauri } from './lib/backend';
  import { PLATE_WITH_HOLE } from './lib/job/fixtures';
  import { job } from './lib/job/job.svelte';
  import { machine } from './lib/machine.svelte';
  import MachineView from './views/MachineView.svelte';
  import SimulationView from './views/SimulationView.svelte';
  import CutView from './views/CutView.svelte';
  import DrawView from './views/DrawView.svelte';
  import LibraryView from './views/LibraryView.svelte';
  import { plate } from './lib/cam/plate.svelte';
  import { draw } from './lib/cam/draw.svelte';
  import { sketch } from './lib/sketch/sketch.svelte';
  import { sampleSketch } from './lib/sketch/model';
  import ConnectionMenu from './lib/components/ConnectionMenu.svelte';
  import { chipLabel, DEFAULT_URL } from './lib/connection';

  const TITLES: Record<View, string> = { draw: 'Zeichnen', cut: 'Schneiden', machine: 'Maschine', library: 'Bibliothek' };

  // Browser preview only: `?view=draw` opens a view, `?connect` connects the mock (used for screenshots).
  const params = new URLSearchParams(location.search);
  const startView = params.get('view');
  let view = $state<View>(!isTauri && startView && startView in TITLES ? (startView as View) : 'machine');
  if (!isTauri && params.has('connect')) machine.connect({ kind: 'simulator' });
  // The app connects once to the last target at start. `?start` plays that in the browser against
  // the mock: a controller at the default address that does not answer (`?start=wait`: the attempt
  // never ends, `?start=sim`: the simulator). Without a param the start card waits for a choice.
  if (isTauri) void machine.startup(machine.lastTarget);
  else if (params.has('start')) void machine.startup(params.get('start') === 'sim' ? { kind: 'simulator' } : { kind: 'controller', url: DEFAULT_URL });
  // `?job` loads a test job, `?sim` also opens the simulation (screenshots).
  if (!isTauri && (params.has('job') || params.has('sim'))) job.load('Testplatte_50x50.nc', PLATE_WITH_HOLE);
  if (!isTauri && params.has('sim')) job.playhead = Number(params.get('sim')) || 0;
  // `?rot=2.5` turns the sheet, `?resume=1` loads the rest job from contour 2 (screenshots).
  if (!isTauri && params.has('rot')) job.setRotation(Number(params.get('rot')) || 0);
  if (!isTauri && params.has('resume')) job.resumeFrom(Number(params.get('resume')) || 1);

  // `?draw=sketch|text|dxf` opens that part of "Zeichnen"; with `?demo` an empty sketch gets a sample (screenshots).
  const drawMode = params.get('draw');
  if (!isTauri && (drawMode === 'sketch' || drawMode === 'text' || drawMode === 'dxf')) draw.mode = drawMode;
  if (!isTauri && drawMode === 'sketch' && params.has('demo') && sketch.s.ents.length === 0) sketch.change(sampleSketch, true);

  // `?demo` puts a few parts on an empty sheet (screenshots).
  void plate.load().then(() => {
    if (isTauri || !params.has('demo') || plate.parts.length) return;
    plate.add({ kind: 'holePlate', w: 200, h: 120, r: 10, holeD: 14, inset: 20, nx: 2, ny: 2 }, 'Fußplatte', 2);
    plate.add({ kind: 'flange', d: 220, dIn: 80, n: 8, pcd: 170, holeD: 14 }, 'Flansch DN80', 1);
    plate.add({ kind: 'gusset', a: 150, b: 150, c: 15 }, 'Knotenblech', 3);
    plate.add({ kind: 'ring', d: 120, dIn: 60 }, 'Ring', 2);
    plate.selected = null;
  });

  /** The simulation opens from the machine view and returns there. */
  let simulating = $state(!isTauri && params.has('sim'));

  $effect(() => {
    // A dropped link starts a reconnect; one closed on purpose does not.
    if (machine.link === 'disconnected') job.connectionLost(machine.reconnect !== null);
  });
  $effect(() => {
    // Remember how far the controller has read an SD job, for the end after a dropped link.
    const pct = machine.status?.sd?.percent;
    if (job.busy && pct !== undefined) job.sdPercent = pct;
  });
  $effect(() => {
    // Back after a drop during an SD job: has the controller finished meanwhile?
    const st = machine.status;
    if (job.run !== 'detached' || machine.link !== 'connected' || !st || st.sd) return;
    if (st.state.kind === 'idle' || st.state.kind === 'alarm') job.detachedEnded(st.state.kind === 'alarm');
  });
  const chip = $derived(chipLabel(machine));
  let menuOpen = $state(false);
</script>

<div class="app">
  <NavRail
    current={view}
    onselect={(v) => {
      view = v;
      simulating = false;
    }}
  />
  <div class="main">
    <header>
      <h1>{view === 'machine' && simulating ? 'Simulation' : TITLES[view]}</h1>
      <button type="button" class="chip {chip.tone}" aria-haspopup="dialog" aria-expanded={menuOpen} onclick={() => (menuOpen = !menuOpen)}>
        <span class="dot"></span><span class="text">{chip.text}</span>
      </button>
    </header>
    {#if menuOpen}<ConnectionMenu onclose={() => (menuOpen = false)} />{/if}
    <main>
    {#if view === 'machine' && simulating}
      <SimulationView onback={() => (simulating = false)} />
    {:else if view === 'machine'}
      <MachineView onsimulate={() => (simulating = true)} ondraw={() => (view = 'draw')} />
    {:else if view === 'draw'}
      <DrawView onopensheet={() => (view = 'cut')} />
    {:else if view === 'cut'}
      <CutView
        ondraw={() => (view = 'draw')}
        onsimulate={() => {
          view = 'machine';
          simulating = true;
        }}
      />
    {:else}
      <LibraryView ondraw={() => (view = 'draw')} onopensheet={() => (view = 'cut')} />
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
  /* Tappable: opens the connection menu. Each target has its own tone, the simulator a calm violet. */
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--touch);
    max-width: 46vw;
    padding: 0 var(--space-4);
    border: 1px solid transparent;
    border-radius: 999px;
    background: var(--chip);
    font-size: 14px;
    font-weight: 600;
    color: var(--text-2);
    white-space: nowrap;
    cursor: pointer;
  }
  .chip .text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chip[aria-expanded='true'] {
    border-color: var(--border-strong);
  }
  .dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--text-muted);
  }
  .chip.ok .dot {
    background: var(--ok);
  }
  .chip.sim {
    background: var(--sim-bg);
    color: var(--sim);
  }
  .chip.sim .dot {
    background: var(--sim);
  }
  .chip.busy .dot {
    background: var(--accent);
    animation: pulse 1s ease-in-out infinite alternate;
  }
  @keyframes pulse {
    to {
      opacity: 0.25;
    }
  }
  .chip.lost {
    color: var(--warn);
  }
  .chip.lost .dot {
    background: var(--warn);
  }
</style>
