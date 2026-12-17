import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Connected, MachineBackend, SessionEvent } from './types';

/** Must match `EVENT` in src-tauri/src/machine.rs. */
const EVENT = 'machine://event';

export const tauriBackend: MachineBackend = {
  connect: (target) => invoke<Connected>('machine_connect', { target }),
  disconnect: () => invoke('machine_disconnect'),
  send: (line) => invoke('machine_send', { line }),
  realtime: (command) => invoke('machine_realtime', { command }),
  onEvent: (handler) => listen<SessionEvent>(EVENT, (e) => handler(e.payload)),
};
