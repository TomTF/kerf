import { untrack } from 'svelte';
import { isTauri } from '../backend';
import { holeSetup } from '../hole-setup.svelte';
import { machine } from '../machine.svelte';
import { setup } from '../setup-state.svelte';
import { sheetForm } from '../sheet-form.svelte';
import { thc } from '../thc.svelte';
import { job } from './job.svelte';

/**
 * Browser preview only: `?ready…` ticks off the steps of "Einrichten" once the job and the first
 * report with a work offset are there (see App.svelte for the values). The outline stays
 * untraced (it is optional) unless `&framed` is given too. `interrupted`: `?interrupted`, which
 * prepares like `?ready`. With `ready=all` the THC then takes the job's cut voltage, as "Auf 127 V"
 * does, so all four steps are done and a `?run` starts (run-preview).
 */
export function previewReady(params: URLSearchParams, interrupted: boolean) {
  if (isTauri) return;
  const step = readyStep(params, interrupted);
  if (!step) return;
  $effect.root(() => {
    $effect(() => {
      step();
    });
  });
}

/**
 * The work of previewReady, done as far as the app's state allows each time it is called (its
 * effect, or a test, calls it again on every change); null when `params` ask for nothing.
 */
export function readyStep(params: URLSearchParams, interrupted: boolean): (() => void) | null {
  const ready = params.get('ready');
  if (ready === null && !interrupted) return null;
  const formParam = params.get('form');
  let prepared = false;
  let thcPrepared = ready !== 'all';
  const prepare = () => {
    prepared = true;
    // A hole pattern gets its reference the real way ("Bezug hier" at the crosshair), so the
    // work position reads 0 there; then the tour state asked for.
    const refToo = holeSetup.active && ready !== 'home' && ready !== 'corner';
    const xy: ('x' | 'y')[] = refToo ? [] : ['x', 'y'];
    machine.previewPrepared(ready === 'home' || ready === 'corner' ? [] : ready === 'surface' ? xy : [...xy, 'z']);
    if (ready !== 'home') job.markPreviewSeen();
    if (params.has('framed')) job.stamps = { ...job.stamps, framedAt: Date.now() };
    const tour = params.get('tour');
    const showTour = () => {
      if (tour === 'touring' || tour === 'done' || tour === 'skipped' || tour === 'first' || tour === 'align') holeSetup.preview(tour);
    };
    if (refToo) void holeSetup.setRef().then(showTour);
    else showTour();
    // The shape taken at the machine: its zero goes on it, then the search for a place.
    if (formParam === 'taken')
      void sheetForm.take().then(() => {
        if (params.get('fit') === '5') sheetForm.smallMargin();
        else if (params.has('fit')) sheetForm.findFit();
      });
  };
  return () => {
    if (!prepared && job.name !== null && machine.status?.wco) untrack(prepare);
    // `ready=all`: the THC takes the job's cut voltage once it reports and may be set (off, no job).
    if (thcPrepared || !setup.thcFacts || !thc.editable) return;
    thcPrepared = true;
    void setup.setThc();
  };
}
