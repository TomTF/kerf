import { createMockBackend, type MockRun } from './mock';
import { createMockThc } from './mock-thc';
import { createSimBackend } from './sim';
import { tauriBackend, tauriThc } from './tauri';
import type { MachineBackend, ThcBackend } from './types';

/** Tauri injects `__TAURI_INTERNALS__`; without it we run in a plain browser (preview, screenshots). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Preview URL params; none outside a browser (unit tests). */
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/**
 * The params that put the machine into a state for a screenshot: a stand-in (mock.ts) plays it.
 * Without any of them a browser has the real simulator (sim.ts), as in the web demo.
 */
const STAGED = ['connect', 'start', 'alarm', 'locked', 'sd', 'drop', 'adopt', 'late', 'ztop', 'feed', 'run', 'interrupted', 'ready', 'cutting', 'nothc', 'thc'];
const sim = isTauri || typeof window === 'undefined' || STAGED.some((k) => params.has(k)) ? null : createSimBackend();

// Browser preview: `?alarm` shows a soft-limit alarm, `?locked` the start lock, `?sd` a usable SD card,
// `?drop` a link that drops and does not come back. `?start` plays the app start against a
// controller that does not answer (`?start=wait`: the attempt never ends); the network search
// then finds it under a new address (for screenshots). `?adopt=sd|stream` connects to a session on
// which a job runs (as after a reload mid-job); `?late=3` lets the first status report come 3 s late.
// `?ztop` leaves the Z zero at the top of the travel, as before "Z antasten". `?feed=90` starts
// with the feed override at 90 %.
const mock = isTauri || sim
  ? null
  : createMockBackend({
      alarm: mockAlarm(params),
      sd: params.has('sd'),
      drop: params.has('drop'),
      controller: params.has('start') ? (params.get('start') === 'wait' ? 'hang' : 'fail') : undefined,
      foundAt: params.has('start') ? 'ws://192.168.0.191/' : undefined,
      run: mockRun(params),
      // `&more=run`: the job of the parts placed beside the cut ones runs too (see run-preview).
      runAgain: params.get('more') === 'run' ? { contour: 3, end: 'run' } : undefined,
      adopt: params.get('adopt') === 'sd' ? 'sd' : params.get('adopt') === 'stream' ? 'stream' : undefined,
      lateMs: params.has('late') ? Number(params.get('late') || 3) * 1000 : undefined,
      zTop: params.has('ztop'),
      feed: params.has('feed') ? Number(params.get('feed')) || 100 : undefined,
    });
export const backend: MachineBackend = sim?.machine ?? mock ?? tauriBackend;

// Browser preview: the THC cuts while the preview machine runs a job (`?run` holds one), so before
// the start it is off and takes a set point; `?cutting` shows it mid-cut without a job, `?nothc` an
// unreachable THC.
export const thcBackend: ThcBackend =
  sim?.thc ??
  (isTauri
  ? tauriThc
  : createMockThc({
      cutting: () => params.has('cutting') || !!mock?.cutting(),
      absent: params.has('nothc'),
      // `&thc=hold`: while it cuts, holding the height with the longest reason (screenshots).
      hold: params.get('thc') === 'hold',
    }));

/**
 * `?run=7&end=stop`: see MockRun. `?interrupted` stops in contour 7, `?interrupted=alarm` aborts
 * there by an alarm, `?interrupted=unlocked` as after "Entsperren" then.
 */
function mockRun(p: URLSearchParams): MockRun | undefined {
  const cut = p.get('interrupted');
  if (cut !== null) return { contour: 7, end: cut === 'alarm' || cut === 'unlocked' ? cut : 'stop' };
  if (!p.has('run')) return undefined;
  const end = p.get('end');
  return { contour: Number(p.get('run')) || 1, end: end === 'stop' || end === 'alarm' || end === 'done' || end === 'hold' ? end : 'run' };
}

function mockAlarm(p: URLSearchParams): 'start' | 'code' | undefined {
  if (p.has('alarm')) return 'code';
  if (p.has('locked')) return 'start';
  return undefined;
}
