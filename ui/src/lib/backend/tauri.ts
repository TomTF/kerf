import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Connected, Device, MachineBackend, SessionEvent, SessionJobEvent } from './types';

/** Must match `EVENT` in src-tauri/src/machine.rs. */
const EVENT = 'machine://event';
const JOB_EVENT = 'machine://job';

export const tauriBackend: MachineBackend = {
  connect: (target) => invoke<Connected>('machine_connect', { target }),
  disconnect: () => invoke('machine_disconnect'),
  send: (line) => invoke('machine_send', { line }),
  realtime: (command) => invoke('machine_realtime', { command }),
  onEvent: (handler) => listen<SessionEvent>(EVENT, (e) => handler(e.payload)),
  jobStart: (lines, viaSd) => invoke('job_start', { lines, viaSd }),
  sdReady: () => invoke<boolean>('machine_sd_ready'),
  scan: () => invoke<Device[]>('machine_scan'),
  onJobEvent: (handler) => listen<SessionJobEvent>(JOB_EVENT, (e) => handler(e.payload)),
};
