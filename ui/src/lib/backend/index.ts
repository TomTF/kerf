import { createMockBackend } from './mock';
import { tauriBackend } from './tauri';
import type { MachineBackend } from './types';

/** Tauri injects `__TAURI_INTERNALS__`; without it we run in a plain browser (preview, screenshots). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// Browser preview: `?alarm` shows a soft-limit alarm, `?locked` the start lock (for screenshots).
export const backend: MachineBackend = isTauri
  ? tauriBackend
  : createMockBackend({ alarm: mockAlarm(new URLSearchParams(location.search)) });

function mockAlarm(p: URLSearchParams): 'start' | 'code' | undefined {
  if (p.has('alarm')) return 'code';
  if (p.has('locked')) return 'start';
  return undefined;
}
