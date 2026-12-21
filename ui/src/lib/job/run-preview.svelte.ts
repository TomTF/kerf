import { isTauri } from '../backend';
import { finish, placeAgain } from '../finish-state.svelte';
import { machine } from '../machine.svelte';
import { phase } from '../phase-state.svelte';
import { setup } from '../setup-state.svelte';
import { job } from './job.svelte';
import { takeSheet } from './take-sheet';
import { reloadPageOnHotUpdate } from '../hot-reload';

/**
 * Browser preview only: `?run=…` (or `?interrupted`) starts the loaded job against the mock, for
 * screenshots of the run display, the status bar and the end of a run. The mock holds the job in the contour asked
 * for and ends it as `end` says (see `run` in backend/mock.ts for all params). Connects the mock
 * simulator itself unless `?connect` does. The run counts as having taken the job's estimated
 * time ("27 Konturen in 3:15"): the mock ends it at once. With `&end=done`, `&next` then opens
 * the start dialog of the next sheet (M8), `&next=ok` with the same stop ticked. With
 * `&ready=all` the run waits until the THC has the job's cut voltage, so Läuft, Pause and Fertig
 * show the same set point. `&more` (after `&end=done`) takes "Weitere Teile aus diesem Blech" and
 * goes to Schneiden (`onsheet`); `&more=again` then taps "Dieselben noch einmal" (the parts beside
 * the cut ones), `&more=run` also sends them and starts that job, which the mock holds running in
 * contour 3 (Schneiden while it cuts beside the locked areas). `&nextpart` (a hole pattern, 6b)
 * taps "Nächstes Teil" in Fertig.
 */
export function previewRun(onsheet: () => void = () => {}) {
  if (isTauri) return;
  const params = new URLSearchParams(location.search);
  if (!params.has('connect') && (params.has('run') || params.has('interrupted'))) void machine.connect({ kind: 'simulator' });
  const steps = runSteps(params, onsheet);
  if (!steps) return;
  $effect.root(() => {
    for (const step of steps) {
      $effect(() => {
        step();
      });
    }
  });
}

/**
 * The work of previewRun as steps, each done as far as the app's state allows when called (one
 * effect each, or a test calling them again); null when `params` ask for no run.
 */
export function runSteps(params: URLSearchParams, onsheet: () => void = () => {}): (() => void)[] | null {
  if (!params.has('run') && !params.has('interrupted')) return null;
  const next = params.get('next');
  const more = params.has('more');
  const nextPart = params.has('nextpart');
  const again = params.get('more') === 'again' || params.get('more') === 'run';
  const runAgain = params.get('more') === 'run';
  let second: 'wait' | 'started' | null = runAgain ? 'wait' : null;
  const thcFirst = params.get('ready') === 'all';
  let started = false;
  let opened = next === null && !more && !nextPart;
  return [
    () => {
      if (started) return;
      // As job.start asks: a start it refuses (a stale report, say) is tried again on the next report.
      const idle = machine.link === 'connected' && !machine.stale && machine.status?.state.kind === 'idle';
      if (!idle || !job.program || job.errors.length || !job.wco || machine.offsetPending) return;
      if (thcFirst && setup.current.steps.some((s) => s.id === 'thc' && !s.done)) return;
      started = true;
      const duration = job.program.duration;
      void job.start().then(() => {
        if (job.run === 'idle') started = false;
      });
      finish.startedAt = Date.now() - duration * 1000;
    },
    // `&more=run`: the new job starts once the machine is idle again (as the first one did).
    () => {
      if (second !== 'wait' || !opened || job.origin?.kind !== 'sheet' || setup.more !== 'beside') return;
      const idle = machine.link === 'connected' && machine.status?.state.kind === 'idle';
      if (!idle || !job.program || job.errors.length || !job.wco || machine.offsetPending) return;
      second = 'started';
      void job.start();
    },
    () => {
      if (opened || phase.current !== 'finished') return;
      opened = true;
      if (nextPart) {
        finish.nextPart();
        return;
      }
      if (more) {
        finish.more(onsheet);
        if (!again) return;
        placeAgain();
        if (runAgain && takeSheet()) job.markPreviewSeen();
        return;
      }
      finish.next();
      if (next === 'ok') finish.confirm(true);
    },
  ];
}

reloadPageOnHotUpdate(import.meta.hot);
