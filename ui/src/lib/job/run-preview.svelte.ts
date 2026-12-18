import { isTauri } from '../backend';
import { machine } from '../machine.svelte';
import { job } from './job.svelte';

/**
 * Browser preview only: `?run=…` (or `?interrupted`) starts the loaded job against the mock, for
 * screenshots of the run display, the status bar and the end of a run. The mock holds the job in the contour asked
 * for and ends it as `end` says (see `run` in backend/mock.ts for all params). Connects the mock
 * simulator itself unless `?connect` does.
 */
export function previewRun() {
  if (isTauri) return;
  const params = new URLSearchParams(location.search);
  if (!params.has('run') && !params.has('interrupted')) return;
  if (!params.has('connect')) void machine.connect({ kind: 'simulator' });
  let started = false;
  $effect.root(() => {
    $effect(() => {
      if (started) return;
      const idle = machine.link === 'connected' && machine.status?.state.kind === 'idle';
      if (!idle || !job.program || job.errors.length || !job.wco || machine.offsetPending) return;
      started = true;
      void job.start();
    });
  });
}
