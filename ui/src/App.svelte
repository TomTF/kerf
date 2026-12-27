<script lang="ts">
  import NavRail, { type View } from './lib/components/NavRail.svelte';
  import StatusBar from './lib/components/StatusBar.svelte';
  import { notice } from './lib/notice.svelte';
  import { backend, isTauri } from './lib/backend';
  import { FILE_WITHOUT_PROBE, PLATE_WITH_HOLE, PREVIEW_CROSSING, PREVIEW_SHAPE, WIDE_BRACKET } from './lib/job/fixtures';
  import { sheetForm } from './lib/sheet-form.svelte';
  import { drillMarks } from './lib/drill-marks.svelte';
  import { job } from './lib/job/job.svelte';
  import { machine } from './lib/machine.svelte';
  import MachineView from './views/MachineView.svelte';
  import SimulationView from './views/SimulationView.svelte';
  import CutView from './views/CutView.svelte';
  import DrawView from './views/DrawView.svelte';
  import LibraryView from './views/LibraryView.svelte';
  import SettingsView from './views/SettingsView.svelte';
  import { plate } from './lib/cam/plate.svelte';
  import { draw, sketchOut } from './lib/cam/draw.svelte';
  import { sketch } from './lib/sketch/sketch.svelte';
  import { emptySketch } from './lib/sketch/model';
  import { buildDemo, DEMOS, type DemoName } from './lib/sketch/samples';
  import { holePattern } from './lib/sketch/holes';
  import { cutSegments } from './lib/sketch/pattern';
  import { cam } from './lib/cam/wasm';
  import { nav } from './lib/nav.svelte';
  import { ohmic } from './lib/ohmic.svelte';
  import { assist } from './lib/assist/settings.svelte';
  import { phone } from './lib/phone/phone.svelte';
  import { photo } from './lib/photo/photo.svelte';
  import { defaultUrl } from './lib/connection';
  import ProfileChoice from './lib/components/ProfileChoice.svelte';
  import { profiles } from './lib/profile/profile.svelte';
  import { restoreSheetJob, sheetPlan, takeSheet } from './lib/job/take-sheet';
  import { lockCut } from './lib/finish-state.svelte';
  import { SYMPTOMS, type Symptom } from './lib/cam/cut-help';
  import SheetAsk from './views/history/SheetAsk.svelte';
  import { onTable } from './lib/history/on-table.svelte';
  import { pastView } from './lib/history/view.svelte';
  import { demoJobs } from './lib/history/demo';
  import { history } from './lib/history/history.svelte';
  import { recordJobs } from './lib/history/record.svelte';
  import { backup } from './lib/backup/backup.svelte';
  import { previewRun } from './lib/job/run-preview.svelte';
  import { previewReady } from './lib/job/ready-preview.svelte';
  import { arcAlarm } from './lib/arc-alarm';
  import { thc } from './lib/thc.svelte';
  import { locale, m, type Lang } from './lib/i18n/i18n.svelte';

  const VIEWS: View[] = ['draw', 'cut', 'machine', 'library', 'settings'];

  /**
   * The page and the backend speak the UI language: `<html lang>` for the screen reader and the
   * hyphenation, the backend for its errors and notices. Before the first connect (its errors come
   * in this language) and on every switch. A backend without the command keeps German.
   */
  function tellLanguage(lang: Lang) {
    document.documentElement.lang = lang;
    backend.setLanguage(lang).catch(() => {});
  }
  tellLanguage(locale.lang);
  $effect(() => tellLanguage(locale.lang));
  void phone.start();
  recordJobs();
  backup.follow();

  // Browser preview only: `?view=draw` opens a view, `?connect` connects the mock (used for screenshots).
  const params = new URLSearchParams(location.search);
  const startView = params.get('view');
  let view = $state<View>(!isTauri && VIEWS.includes(startView as View) ? (startView as View) : 'machine');
  if (!isTauri && params.has('connect')) void machine.connect({ kind: 'simulator' });
  // The app connects once to the last target at start. `?start` plays that in the browser against
  // the mock: a controller at the default address that does not answer (`?start=wait`: the attempt
  // never ends, `?start=sim`: the simulator). Without a param the start card waits for a choice.
  if (isTauri) {
    // Not before the machine was chosen: its travel and rates are not known.
    if (profiles.chosen) void machine.startup(machine.lastTarget);
  }
  else if (params.has('start')) void machine.startup(params.get('start') === 'sim' ? { kind: 'simulator' } : { kind: 'controller', url: defaultUrl() });
  // Screenshots of a loaded job:
  // - `?job` loads a test job from a file; `?job=sheet` takes the sheet (with `?demo` on an empty
  //   one), `?job=stale` too, but as if the sheet changed since; `?job=noprobe` a file that
  //   ignites without probing (M4, "Antasten einfügen").
  // - `?sim` (or `?sim=12.5`, the playhead in s) also opens the preview; with `?from=cut` as if
  //   opened from Schneiden.
  // - `?rot=2.5` turns the sheet, `?resume=1` loads the rest job from contour 2.
  // - `?ready` ticks off the list "Vor dem Start" (homing, corner, surface, preview; the outline
  //   with `&framed`); `?confirm` opens the start confirmation (see StartBox). Steps of
  //   "Einrichten": `?ready=home` only the homing; `?ready=corner` homing and preview, the corner
  //   open (M1); `?ready=surface` the corner set too, the surface open (M5); `?ready=all` as
  //   `?ready`, and the THC takes the job's cut voltage (Start ready).
  // - `?edge=1|2|3` a step of "Ausrichten", `?edge=tilt` its question after 22.4° (M6).
  // Phase Einrichten against the mockups (add `&lang=en` for English):
  //   M1 `?connect&job=sheet&demo&ready=corner`, M5 the same with `ready=surface` at 1024 × 768,
  //   M6 `?connect&job=sheet&demo&ready=surface&edge=tilt`, M4 `?connect&job=noprobe&ready=home`,
  //   Start ready `?connect&job=sheet&demo&ready=all`.
  // - `?run=7&end=stop|alarm|done|hold`: a job run against the mock, see `MockRun` in
  //   lib/backend/mock.ts; `&feed=90` turns the feed override to 90 % in that contour; `&next`
  //   (after `end=done`) opens the start dialog of the next sheet over Fertig, `&next=ok` with the
  //   same stop ticked (lib/job/run-preview). With `ready=all` the run starts once the THC has the
  //   job's cut voltage.
  // Phases Läuft, Pause and Fertig against the mockups (add `&lang=en` for English):
  //   Läuft `?connect&job=sheet&demo&ready=all&run=7`,
  //   M7 Pause at 90 % from contour 7 `?connect&job=sheet&demo&ready=all&run=7&end=hold&feed=90`,
  //   M3 Fertig with "Vorschub lief zuletzt auf 90 % (ab Kontur 7)"
  //   `?connect&job=sheet&demo&ready=all&run=7&end=done&feed=90`,
  //   M8 next sheet `?connect&job=sheet&demo&ready=all&run=7&end=done&feed=90&next` (not ticked)
  //   and the same with `&next=ok` (ticked, Starten green; the override row in amber).
  // - `?interrupted`: the phase "Unterbrochen" after Stopp in contour 7 of the demo sheet (as
  //   `?job=sheet&demo&ready&run=7&end=stop`); `?interrupted=alarm` after a limit switch alarm
  //   there, before the homing; `?interrupted=unlocked` the same after "Entsperren". Add
  //   `&connect`, `&lang=de|en` as usual.
  // - `?form=open|cross|closed|taken|reused`: the free sheet shape (Design-Konzept 4a) traced at
  //   the mock, see PREVIEW_SHAPE: 4 points still open, 5 points whose last line crosses line 1–2,
  //   closed and waiting for "Form übernehmen", taken (Schneiden uses it; with `ready` Kerf puts
  //   the zero on it once the mock reports), or reused from "Zuletzt gemessene Form" with point 1
  //   still to check. `&fit` runs "Passende Lage suchen" after taking, `&fit=5` first sets the
  //   margin to 5 mm (the search then finds a place). `?job=wide` loads a G-code bracket too big
  //   for that shape at 10 mm margin. `?newsheet` opens "Neues Blech …" in Schneiden. With `?demo`
  //   and `form=taken|reused` the demo parts are arranged inside the shape.
  // Free sheet shape against the mockups (add `&lang=en` for English):
  //   M9 `?connect&job=sheet&demo&ready=corner&form=open`,
  //   M9c `?connect&job=sheet&demo&ready=corner&form=cross`,
  //   M9b closed, before taking `?connect&job=sheet&demo&ready=corner&form=closed`,
  //   taken, surface next with the probe spot `?connect&job=sheet&demo&ready=corner&form=taken`,
  //   M9d before the search `?connect&job=wide&ready=corner&form=taken`,
  //   M9d nothing fits `?connect&job=wide&ready=corner&form=taken&fit`,
  //   M9d a place found ("Lage übernehmen") `?connect&job=wide&ready=corner&form=taken&fit=5`,
  //   point 1 to check, shape reused `?connect&job=sheet&demo&ready=corner&form=reused`,
  //   S3 `?view=cut&demo&form=taken`, S4 `?view=cut&demo&form=taken&newsheet`.
  // - `?used` (with `?view=cut&demo`): the demo parts count as cut and are locked, as after
  //   "Weitere Teile aus diesem Blech" (S1), with two new hole plates arranged beside them; with
  //   `&form=taken` on the free shape. Without `used`, `?demo` starts with no locked areas.
  //   `&more` (after `run=…&end=done`) taps "Weitere Teile aus diesem Blech" in Fertig itself, so
  //   the real way leads to Schneiden; `&more=again` then "Dieselben noch einmal", `&more=run`
  //   also sends those parts and holds their job running (see run-preview). `?cutdata` opens the cut data (S2) in Schneiden,
  //   `?cutdata=drossBelow|drossAbove|bevel|notThrough` as from "Wie war der Schnitt?" with that
  //   cut edge picked.
  // Rest sheet and cut data against the mockups (add `&lang=en` for English):
  //   S1 `?view=cut&demo&used`, S1 on the free shape `?view=cut&demo&form=taken&used`,
  //   S1 the real way `?connect&job=sheet&demo&ready=all&run=7&end=done&more`, with the parts
  //   beside the cut ones `…&more=again`, and cutting them (Läuft in Schneiden) `…&more=run`,
  //   S2 `?view=cut&cutdata`, S2 after "Bart unten" `?view=cut&cutdata=drossBelow`, after
  //   "Nicht durch" `?view=cut&cutdata=notThrough` (also `drossAbove`, `bevel`).
  // - `?holes` (Design-Konzept 6b, "Nur Löcher"): Schneiden holds the hole pattern of the sample
  //   `holes` (a row of 4 holes in an angle, reference front left), as "Weiter zum Schneiden"
  //   leaves it; with `&job=sheet` it is the loaded job and the step "Blech" is "Teil". Without
  //   `holes`, `?demo` and `?job=sheet` start with no hole pattern. `&tour=touring|done|skipped|
  //   first|align` puts the step "Teil" in that state once the job is ready: the laser on its way,
  //   toured, "Ohne Abfahren weiter", toured at the first part ("Nächstes Teil"), "Ausrichten" open.
  //   `&nextpart` (after `run=3&end=done`) taps "Nächstes Teil" in Fertig.
  // Nur Löcher against the mockups (add `&lang=en` for English):
  //   Z4 `?view=draw&draw=sketch&demo=holes`, Z4 a helper line selected `…&demo=help`, Z4 the
  //   reference missing `…&demo=noref`, Z4 the box "Das wären Scheiben" `…&demo=discs`,
  //   Schneiden with the hole pattern `?view=cut&holes`,
  //   M10 reference open `?connect&holes&job=sheet&ready=corner`,
  //   M10b reference set, before the tour `?connect&holes&job=sheet&ready=surface`, the laser on
  //   its way `…&tour=touring`, toured `…&tour=done`, "Ausrichten" `…&tour=align`,
  //   start dialog with "Löcher nicht abgefahren" `?connect&holes&job=sheet&ready=all&confirm`,
  //   with "Löcher beim ersten Teil abgefahren" `…&ready=all&tour=first&confirm`,
  //   Fertig with "Nächstes Teil" `?connect&holes&job=sheet&ready=all&run=3&end=done`, after
  //   tapping it (reference open again) `…&run=3&end=done&nextpart`.
  // - `&probe=spot|confirm|cutting|failed|mid|result|far` (with `?connect&job=sheet&demo&ready=all`):
  //   the test hole for the laser offset (11.9, E6 to E6c) at that step: pick a spot, the question,
  //   cutting, stopped, crosshair on the middle, the result (0.8 mm off), the question at 14 mm.
  //   The torch goes to a free spot first; the offset is X 42, Y -18.5, never checked.
  // - `?reset` starts without an interruption saved by an earlier preview; the params above that
  //   load or run a job do so too, so a screenshot always starts from a known state.
  const formParam = isTauri ? null : params.get('form');
  if (formParam === 'open') sheetForm.preview(PREVIEW_SHAPE.slice(0, 4), false, false);
  else if (formParam === 'cross') sheetForm.preview(PREVIEW_CROSSING, false, false);
  else if (formParam === 'closed') sheetForm.preview(PREVIEW_SHAPE, true, false);
  else if (formParam === 'taken') sheetForm.preview(PREVIEW_SHAPE, true, true);
  else if (formParam === 'reused') sheetForm.preview(PREVIEW_SHAPE, true, 'reused');
  const interrupted = !isTauri && params.has('interrupted');
  if (!isTauri && ['reset', 'job', 'sim', 'run', 'interrupted', 'resume'].some((k) => params.has(k))) job.dropStop();
  const jobParam = isTauri ? null : interrupted ? 'sheet' : params.get('job');
  function previewJob() {
    // Never past the end: the time would read "0:13 / 0:11" and the marker leave the chart.
    if (params.has('sim')) job.playhead = Math.min(Number(params.get('sim')) || 0, job.program?.duration ?? 0);
    if (params.has('rot')) job.setRotation(Number(params.get('rot')) || 0);
    if (params.has('resume')) job.resumeFrom(Number(params.get('resume')) || 1);
  }
  // `?ready…` (and `?interrupted`) tick off the steps of Einrichten once the job is there.
  previewReady(params, interrupted);

  // "Zeichnen" in the browser preview (screenshots), always with `?view=draw`:
  // - Z1 Vorlage: `?view=draw` (the template tab is the first).
  // - `&draw=sketch|text|file` opens that tab. With `&draw=sketch&demo=<name>` the sketch is
  //   replaced by a sample (lib/sketch/samples.ts), the panel as in the design:
  //   Z2 `demo` or `demo=gusset` (one size open, its line chosen), Z2 all sizes set `demo=plate`,
  //   Z2 with the finding "not closed" `demo=gap`, Z3a `demo=strip`, Z3 row `demo=row`,
  //   Z3b bolt circle `demo=flange`, Z3c grid with its check `demo=grid`, Z3d copy panel
  //   `demo=copy`, the pattern finding over the canvas `demo=check`, a grid of 10 000 refused
  //   as too many `demo=many` (the cap message in the panel).
  // - Schneiden with a web too thin for the sheet: `?view=cut&demo&web`.
  const drawMode = params.get('draw');
  if (!isTauri && (drawMode === 'sketch' || drawMode === 'text' || drawMode === 'file')) draw.mode = drawMode;
  const demoName = params.get('demo') || 'gusset';
  if (!isTauri && drawMode === 'sketch' && params.has('demo') && DEMOS.includes(demoName as DemoName)) showDemo(demoName as DemoName);
  if (!isTauri && drawMode === 'sketch' && demoName === 'many') {
    showDemo('grid');
    const p = sketch.s.pats[0];
    if (p) sketch.setPattern(p.id, { nx: 100, ny: 100 });
  }

  /** Loads a sample sketch with its name and opens the panel it is shown with. */
  function showDemo(name: DemoName) {
    const s = emptySketch();
    const v = buildDemo(name, s);
    sketch.load(s);
    sketch.tool = 'select';
    const names = m().demoParts;
    const title: Record<DemoName, string> = {
      strip: names.strip,
      row: names.strip,
      copy: names.strip,
      flange: names.flangeSketch,
      grid: names.perforated,
      check: names.perforated,
      gusset: names.gusset,
      gap: names.gusset,
      plate: names.basePlate,
      holes: names.holeRow,
      help: names.holeRow,
      noref: names.holeRow,
      discs: names.discs,
    };
    sketchOut.name = title[name];
    if (v.copy) sketch.pickCopy(v.copy.pat, v.copy.index);
    else if (v.panel !== undefined) sketch.openPattern(v.panel);
    else sketch.pick(v.sel);
  }

  if (!isTauri && jobParam === 'noprobe') {
    job.load(m().demoParts.noProbeJob, FILE_WITHOUT_PROBE);
    previewJob();
  } else if (!isTauri && jobParam === 'wide') {
    job.load('halter.nc', WIDE_BRACKET);
    previewJob();
  } else if (!isTauri && jobParam !== 'sheet' && jobParam !== 'stale' && (params.has('job') || params.has('sim'))) {
    job.load(m().demoParts.testJob, PLATE_WITH_HOLE);
    previewJob();
  }

  // `?demo` puts a few parts on an empty sheet (screenshots).
  const usedParam = !isTauri && params.has('used');
  void plate.load().then(() => {
    restoreSheetJob();
    if (isTauri) return;
    // A known start: locked areas only where asked for, `?used` on the demo parts alone.
    if (params.has('demo')) plate.freeAllUsed();
    if (usedParam) plate.clear();
    if ((params.has('demo') || interrupted) && !plate.parts.length) {
      const names = m().demoParts;
      plate.add({ kind: 'holePlate', w: 200, h: 120, r: 10, holeD: 14, inset: 20, nx: 2, ny: 2 }, names.basePlate, 2);
      plate.add({ kind: 'flange', d: 220, dIn: 80, n: 8, pcd: 170, holeD: 14 }, names.flange, 1);
      plate.add({ kind: 'gusset', a: 150, b: 150, c: 15 }, names.gusset, 3);
      plate.add({ kind: 'ring', d: 120, dIn: 60 }, names.ring, 2);
      // `&web`: a plate with 6 mm webs on 10 mm sheet, for the web finding in Schneiden.
      if (params.has('web')) {
        plate.add({ kind: 'holePlate', w: 160, h: 80, r: 0, holeD: 12, inset: 12, nx: 4, ny: 2 }, names.holePlate, 1);
        plate.setCut(plate.torch, plate.material, 10, 'Standard');
      }
      // `&thick`: 20 mm mild steel, edge start with start holes (Bohrpunkte markieren, M11).
      // The demo's thin webs do not hold on 20 mm: sturdier parts there.
      if (params.has('thick')) {
        plate.clear();
        plate.add({ kind: 'holePlate', w: 300, h: 160, r: 10, holeD: 30, inset: 60, nx: 2, ny: 1 }, names.basePlate, 2);
        plate.add({ kind: 'ring', d: 220, dIn: 80 }, names.ring, 2);
        plate.setCut(plate.torch, plate.material, 20, 'Standard');
      }
      // On the free shape: arranged inside it, as "Anordnen" does (S3).
      if (formParam === 'taken' || formParam === 'reused') plate.arrange();
      plate.selected = null;
    }
    const plan = usedParam ? sheetPlan() : null;
    if (plan) {
      // Cut six minutes ago, as "Weitere Teile aus diesem Blech" locks it; then new parts beside it.
      lockCut(plan.gcode, Date.now() - 6 * 60_000, true);
      notice.dismiss();
      plate.add({ kind: 'holePlate', w: 200, h: 100, r: 8, holeD: 12, inset: 18, nx: 2, ny: 2 }, m().demoParts.holePlate, 2);
      plate.arrange();
      plate.selected = null;
    }
    // `?past`: jobs in the history; `?past=lies`: the last one still lies in Schneiden, cut.
    if (params.has('past')) {
      const jobs = params.get('past') === 'empty' ? [] : demoJobs(previewHoles());
      history.jobs = jobs;
      const last = jobs[0];
      if (params.get('past') === 'lies' && last?.cut) {
        plate.putSheet({ w: 1000, h: 500 }, last.parts.map((q) => ({ ...last.shapes[q.s]!, x: q.x, y: q.y, rot: q.rot })));
        plate.setCut(last.cut.torch, last.cut.material, last.cut.thickness, last.cut.cartridge);
        plate.setCutJob(last.id);
      }
      pastView.tab = 'past';
    }
    // `?holes`: the sample hole pattern in Schneiden; a known start without it otherwise.
    if (params.has('holes')) plate.setHoles(previewHoles());
    else if (params.has('demo') || jobParam === 'sheet') plate.setHoles(null);
    const symptom = params.get('cutdata');
    if (!isTauri && plate.tableCut && (SYMPTOMS as readonly string[]).includes(symptom ?? '')) {
      const e = plate.tableCut;
      nav.cutHelp = { rating: symptom as Symptom, entry: { torch: e.torch, cartridge: e.cartridge, material: e.material, thickness: e.thickness } };
    }
    if (jobParam === 'sheet' || jobParam === 'stale') {
      plate.ackWarnings();
      if (!takeSheet()) return;
      if (jobParam === 'stale') job.origin = { kind: 'sheet', key: 'älterer Stand' };
      previewJob();
      // `&drills=plasma|tour`: "Bohrpunkte markieren" open, the laser tour at B3 (M11).
      const d = params.get('drills');
      if (d === 'plasma' || d === 'tour') drillMarks.preview(d);
    }
  });

  /** The hole pattern of the sample `holes`, as Zeichnen hands it to Schneiden. */
  function previewHoles() {
    const s = emptySketch();
    buildDemo('holes', s);
    const p = holePattern(m().demoParts.holeRow, s, cam.sketch(cutSegments(s)).parts);
    return p && { ...p, sketch: s };
  }

  /** The preview, and where it was opened from: back goes there ("‹ Zur Tafel" from Schneiden). */
  let simulating = $state(!isTauri && params.has('sim'));
  let simFrom = $state<'cut' | 'machine'>(!isTauri && params.get('from') === 'cut' ? 'cut' : 'machine');

  // Browser preview only: `?run=…` starts a job against the mock (screenshots, see run-preview);
  // `&more` goes on to Schneiden as "Weitere Teile aus diesem Blech" does.
  // With `&view=machine` it stays on Maschine (Einrichten after "Weitere Teile", step Blech).
  previewRun(() => {
    if (params.get('view') !== 'machine') view = 'cut';
    simulating = false;
  });
  // `?notice`: the notice after "Job anhalten und trennen" without a reset (screenshots of the notice line).
  if (!isTauri && params.has('notice')) notice.show(m().connection.ask.mayRunOn, null, 'warn');

  $effect(() => {
    // The chip menu ("Adresse ändern") or "Ändern" beside the laser offset: Einstellungen takes the request.
    if (!nav.settings) return;
    view = 'settings';
    simulating = false;
  });
  $effect(() => {
    if (!nav.past) return;
    nav.past = false;
    pastView.tab = 'past';
    view = 'library';
    simulating = false;
  });
  $effect(() => {
    if (!nav.sketch) return;
    nav.sketch = false;
    view = 'draw';
    simulating = false;
  });
  $effect(() => {
    // The job line in the status bar asks for Maschine › Job; MachineView opens the tab and clears the request.
    if (!nav.jobTab) return;
    view = 'machine';
    simulating = false;
  });
  $effect(() => {
    // A dropped link starts a reconnect; one closed on purpose does not.
    if (machine.link === 'disconnected') job.connectionLost(machine.reconnect !== null);
  });
  $effect(() => ohmic.follow());
  $effect(() => {
    // Remember how far the controller has read an SD job, for the end after a dropped link.
    const pct = machine.status?.sd?.percent;
    if (job.busy && pct !== undefined) job.sdPercent = pct;
  });
  $effect(() => {
    // Back after a drop during an SD job (or a job taken over after a reload): has the
    // controller finished meanwhile? Only that controller can tell (see job.detachedReport).
    if (job.run !== 'detached' || machine.link !== 'connected') return;
    job.detachedReport(machine.target, machine.status);
  });
  /** The torch may burn while Kerf cannot reach the machine: red on every view. */
  /**
   * The first start asks for the machine. A preview with URL params does not (screenshots), but
   * `?first` shows it.
   */
  const askMachine = $derived(!profiles.chosen && (isTauri || params.size === 0 || params.has('first')));
  const arc = $derived(arcAlarm({ machineLink: machine.link, machineSilentMs: machine.silentMs, thc }));
</script>

<!-- A file dropped beside its place would open instead of Kerf. -->
<svelte:window
  ondragover={(e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  }}
  ondrop={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
/>

<div class="app">
  <!-- The preview opened from Schneiden belongs there (its way back is "Zur Tafel"). -->
  <NavRail
    news={photo.news ? { view: 'draw', text: m().photo.came } : phone.waiting && assist.usable ? { view: 'draw', text: phone.waiting.photo ? m().assist.phone.photoCame : m().assist.phone.textCame } : null}
    current={view === 'machine' && simulating && simFrom === 'cut' ? 'cut' : view}
    onselect={(v) => {
      // A notice belongs to the view it came from ("Zum Blech" from Zeichnen).
      if (v !== view) notice.dismiss();
      view = v;
      simulating = false;
    }}
  />
  <div class="main">
    <!-- No head line (Design-Konzept 12, D1): the rail names the view, the status bar the connection
         (its state opens the connection menu). The view's name stays for the screen reader. -->
    <h1 class="sr">{view === 'machine' && simulating ? m().nav.preview : view === 'settings' ? m().nav.settingsTitle : m().nav[view]}</h1>
    {#if arc}<p class="arc k-down {arc.tone}" role="alert">{arc.text}</p>{/if}
    <main>
    {#if view === 'machine' && simulating}
      <SimulationView
        from={simFrom}
        onmachine={() => (simulating = false)}
        onsheet={() => {
          simulating = false;
          view = 'cut';
        }}
      />
    {:else if view === 'machine'}
      <MachineView
        onsimulate={() => {
          // From Maschine the preview starts at the beginning; while a job is interrupted its card
          // has put the playhead at the contour to go on with.
          if (!job.stopPoint) job.playhead = 0;
          simFrom = 'machine';
          simulating = true;
        }}
        ondraw={() => (view = 'draw')}
        onsheet={() => (view = 'cut')}
      />
    {:else if view === 'draw'}
      <DrawView onopensheet={() => (view = 'cut')} />
    {:else if view === 'cut'}
      <CutView
        ondraw={() => (view = 'draw')}
        onmachine={() => {
          view = 'machine';
          simulating = false;
        }}
        onsimulate={() => {
          view = 'machine';
          simFrom = 'cut';
          simulating = true;
        }}
      />
    {:else if view === 'settings'}
      <SettingsView />
    {:else}
      <LibraryView
        ondraw={() => (view = 'draw')}
        onopensheet={() => (view = 'cut')}
        onmachine={() => {
          view = 'machine';
          simulating = false;
        }}
      />
    {/if}
    </main>
    <!-- In Maschine the bar repeats nothing the view shows large (position, run progress, arc voltage). -->
    <StatusBar inMachine={view === 'machine' && !simulating} onaddress={() => (nav.settings = 'address')} />
  </div>
</div>

{#if askMachine}<ProfileChoice />{/if}
{#if onTable.asked && !onTable.asked.inline}<SheetAsk />{/if}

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
  /* A view appears (concept 11.11): its root fades in once. */
  main > :global(*) {
    animation: k-enter 220ms var(--ease-out);
  }
  :global(.sr) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .arc {
    margin: 0;
    padding: var(--space-3) var(--space-6);
    background: var(--danger);
    color: var(--on-danger);
    font-size: 17px;
    font-weight: 700;
  }
  .arc.warn {
    background: var(--warn-fill);
    color: var(--on-warn);
  }
  h1 {
    margin: 0;
  }
</style>
