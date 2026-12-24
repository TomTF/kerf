import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { simConfig } from '../machine-limits';
import type { Connected, Device, MachineBackend, SessionEvent, SessionJobEvent, ThcBackend, ThcEvent, ThcSettings } from './types';

/** Must match `EVENT` in src-tauri/src/machine.rs. */
const EVENT = 'machine://event';
const JOB_EVENT = 'machine://job';

export const tauriBackend: MachineBackend = {
  connect: (target) => invoke<Connected>('machine_connect', { target, sim: target.kind === 'simulator' ? simConfig() : null }),
  disconnect: (stop) => invoke<boolean>('machine_disconnect', { stop }),
  send: (line) => invoke('machine_send', { line }),
  realtime: (command) => invoke('machine_realtime', { command }),
  onEvent: (handler) => listen<SessionEvent>(EVENT, (e) => handler(e.payload)),
  jobStart: (lines, viaSd, ohmic) => invoke('job_start', { lines, viaSd, ohmic }),
  sdReady: () => invoke<boolean>('machine_sd_ready'),
  scan: () => invoke<Device[]>('machine_scan'),
  onJobEvent: (handler) => listen<SessionJobEvent>(JOB_EVENT, (e) => handler(e.payload)),
  setLanguage: (lang) => invoke('set_language', { lang }),
};

/** Must match `EVENT` in src-tauri/src/thc.rs. */
const THC_EVENT = 'thc://event';

export const tauriThc: ThcBackend = {
  connect: (target) => invoke<{ session: number; url: string }>('thc_connect', { target }),
  disconnect: () => invoke('thc_disconnect'),
  settings: () => invoke<ThcSettings>('thc_settings'),
  set: (values) => invoke<ThcSettings>('thc_set', { values }),
  onEvent: (handler) => listen<ThcEvent>(THC_EVENT, (e) => handler(e.payload)),
};
