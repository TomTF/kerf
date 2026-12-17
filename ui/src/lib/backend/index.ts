import { createMockBackend } from './mock';
import { createMockThc } from './mock-thc';
import { tauriBackend, tauriThc } from './tauri';
import type { MachineBackend, ThcBackend } from './types';

/** Tauri injects `__TAURI_INTERNALS__`; without it we run in a plain browser (preview, screenshots). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// Browser preview: `?alarm` shows a soft-limit alarm, `?locked` the start lock, `?sd` a usable SD card,
// `?drop` a link that drops and does not come back (for screenshots).
export const backend: MachineBackend = isTauri
  ? tauriBackend
  : createMockBackend({
      alarm: mockAlarm(new URLSearchParams(location.search)),
      sd: new URLSearchParams(location.search).has('sd'),
      drop: new URLSearchParams(location.search).has('drop'),
    });

// Browser preview: `?cutting` shows the THC mid-cut, `?nothc` an unreachable THC.
export const thcBackend: ThcBackend = isTauri
  ? tauriThc
  : createMockThc({ cutting: new URLSearchParams(location.search).has('cutting'), absent: new URLSearchParams(location.search).has('nothc') });

function mockAlarm(p: URLSearchParams): 'start' | 'code' | undefined {
  if (p.has('alarm')) return 'code';
  if (p.has('locked')) return 'start';
  return undefined;
}
