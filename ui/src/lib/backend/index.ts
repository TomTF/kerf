import { createMockBackend, type MockRun } from './mock';
import { createMockThc } from './mock-thc';
import { tauriBackend, tauriThc } from './tauri';
import type { MachineBackend, ThcBackend } from './types';

/** Tauri injects `__TAURI_INTERNALS__`; without it we run in a plain browser (preview, screenshots). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Preview URL params; none outside a browser (unit tests). */
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

// Browser preview: `?alarm` shows a soft-limit alarm, `?locked` the start lock, `?sd` a usable SD card,
// `?drop` a link that drops and does not come back. `?start` plays the app start against a
// controller that does not answer (`?start=wait`: the attempt never ends); the network search
// then finds it under a new address (for screenshots).
export const backend: MachineBackend = isTauri
  ? tauriBackend
  : createMockBackend({
      alarm: mockAlarm(params),
      sd: params.has('sd'),
      drop: params.has('drop'),
      controller: params.has('start') ? (params.get('start') === 'wait' ? 'hang' : 'fail') : undefined,
      foundAt: params.has('start') ? 'ws://192.168.0.191/' : undefined,
      run: mockRun(params),
    });

// Browser preview: `?cutting` shows the THC mid-cut (also while `?run` holds a job), `?nothc` an
// unreachable THC.
export const thcBackend: ThcBackend = isTauri
  ? tauriThc
  : createMockThc({ cutting: params.has('cutting') || mockRun(params)?.end === 'run', absent: params.has('nothc') });

/** `?run=7&end=stop`: see MockRun. */
function mockRun(p: URLSearchParams): MockRun | undefined {
  if (!p.has('run')) return undefined;
  const end = p.get('end');
  return { contour: Number(p.get('run')) || 1, end: end === 'stop' || end === 'alarm' || end === 'done' ? end : 'run' };
}

function mockAlarm(p: URLSearchParams): 'start' | 'code' | undefined {
  if (p.has('alarm')) return 'code';
  if (p.has('locked')) return 'start';
  return undefined;
}
