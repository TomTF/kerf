import { createMockBackend } from './mock';
import { tauriBackend } from './tauri';
import type { MachineBackend } from './types';

/** Tauri injects `__TAURI_INTERNALS__`; without it we run in a plain browser (preview, screenshots). */
export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// `?alarm` in the browser preview shows the alarm state (for screenshots).
export const backend: MachineBackend = isTauri
  ? tauriBackend
  : createMockBackend({ alarm: new URLSearchParams(location.search).has('alarm') });
