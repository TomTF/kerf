// Mirrors the serde output of kerf-fluidnc (crates/kerf-fluidnc/src/{status,message,client}.rs).
import type { Lang } from '../i18n/languages';

export interface Position {
  x: number;
  y: number;
  z: number;
}

export type MachineState =
  | { kind: 'idle' | 'run' | 'jog' | 'alarm' | 'check' | 'home' | 'sleep' }
  | { kind: 'hold' | 'door'; code: number };

export interface Pins {
  limitX: boolean;
  limitY: boolean;
  limitZ: boolean;
  probe: boolean;
  /** The second probe input (`toolsetter_pin`): the ohmic contact of the torch. */
  toolsetter: boolean;
  door: boolean;
  hold: boolean;
  reset: boolean;
  cycleStart: boolean;
}

export interface MachineStatus {
  state: MachineState;
  mpos: Position | null;
  wpos: Position | null;
  wco: Position | null;
  feed: number;
  spindle: number;
  pins: Pins;
  overrides: { feed: number; rapid: number; spindle: number } | null;
  /** Job running from the SD card: percent of the file read. */
  sd: { percent: number; file: string } | null;
}

export type Message =
  | { type: 'status'; value: MachineStatus }
  | { type: 'ok' }
  | { type: 'error'; value: number }
  | { type: 'alarm'; value: number }
  | { type: 'info'; value: string }
  | { type: 'gcodeState'; value: string }
  | { type: 'other'; value: string };

export type MachineEvent =
  | { type: 'message'; value: Message }
  | { type: 'unparsed'; value: string }
  | { type: 'session'; value: string }
  | { type: 'disconnected'; value: string };

/** Every event carries the id of the connection it belongs to; late events of an old one are dropped. */
export interface SessionEvent {
  session: number;
  event: MachineEvent;
}

export interface Connected {
  session: number;
  url: string;
  /** Controller name from FluidNC (`HostName`); null for the simulator or when it gave none. */
  name: string | null;
  /**
   * A session taken over after the window was reloaded mid-job: what runs there. `stream`: a job
   * the backend sends or watches (a disconnect always stops it); `sd`: a file job the controller
   * runs on its own. Null (or missing) for a new session, whose reports tell.
   */
  busy?: 'stream' | 'sd' | null;
}

export type Realtime =
  | 'statusReport'
  | 'feedHold'
  | 'cycleStart'
  | 'reset'
  | 'jogCancel'
  | 'feedReset'
  | 'feedPlus10'
  | 'feedMinus10';

export interface Device {
  url: string;
  hostName: string;
  version: string;
}

export type Target = { kind: 'simulator' } | { kind: 'controller'; url: string };

/** The machine the simulator plays (kerf-sim's `Config`), from the machine profile. */
export interface SimConfig {
  min: [number, number, number];
  max: [number, number, number];
  rapidMmMin: number;
  stepsPerMm: [number, number, number];
  thcOutput: number;
}

/** What stopped a probe: the shield of the torch, or the switch of the floating head. */
export type Contact = 'ohmic' | 'float';

export type JobEnd =
  | { kind: 'done' }
  | { kind: 'rejected'; index: number; code: number }
  | { kind: 'alarm'; code: number }
  /** With ohmic sensing: after the probe in line `index` neither contact shows; the machine stands. */
  | { kind: 'noContact'; index: number }
  | { kind: 'cancelled' }
  | { kind: 'lost'; reason: string }
  /** SD job: the connection is gone, the controller keeps cutting. */
  | { kind: 'detached'; reason: string };

export type JobEvent =
  | { type: 'progress'; value: { acked: number; total: number } }
  /** With ohmic sensing: the contact that stopped the probe in line `index`. */
  | { type: 'probed'; value: { index: number; by: Contact } }
  | { type: 'end'; value: JobEnd };

export interface SessionJobEvent {
  session: number;
  event: JobEvent;
}

/** The UI's only way to the machine. Implemented by Tauri (real app), the simulator in the browser (sim.ts) and a stand-in for screenshots (mock.ts). */
export interface MachineBackend {
  connect(target: Target): Promise<Connected>;
  /**
   * Closes the connection. A job or program move is stopped with a reset; with `stop` false a
   * file job running on the controller (SD card) is left to go on. Resolves to whether a reset
   * went out (without a status report within 1 s the backend cannot tell what runs).
   */
  disconnect(stop: boolean): Promise<boolean>;
  send(line: string): Promise<void>;
  realtime(command: Realtime): Promise<void>;
  onEvent(handler: (ev: SessionEvent) => void): Promise<() => void>;
  /**
   * Runs a job (comments removed): from the SD card when `viaSd`, else streamed line by line.
   * `ohmic`: the machine has ohmic sensing, so each probe takes the height of the contact that
   * stopped it (job/contact.ts); only streamed.
   */
  jobStart(lines: string[], viaSd: boolean, ohmic: boolean): Promise<void>;
  /** Whether the controller's SD card is usable. */
  sdReady(): Promise<boolean>;
  /** FluidNC controllers found in the local network. */
  scan(): Promise<Device[]>;
  onJobEvent(handler: (ev: SessionJobEvent) => void): Promise<() => void>;
  /** The language of the backend's own texts (errors, notices): the UI's, set at start and on every switch. */
  setLanguage(lang: Lang): Promise<void>;
}

/** THC status as Kerf passes it on (see crates/kerf-thc `ThcStatus`). */
export interface ThcStatus {
  /**
   * Display name in the THC's own language (`AKTIV` or `ACTIVE`, `HOLD EN`). Shown only for an
   * unknown code: decide on `code` and `hold`, which are the same in every language.
   */
  state: string;
  /** 0 off, 1 waiting for the arc, 2 pierce, 3 active, 4 hold, 5 retract. */
  code: number;
  hold: string;
  volts: number;
  target: number;
  /** THC correction in mm, + = up. */
  offset: number;
  enable: boolean;
  arcOk: boolean;
  adcOk: boolean;
  muxFault: boolean;
  /** Correction lost after a fault (mm). */
  lost: number;
  rssi: number;
}

export interface ThcEvent {
  session: number;
  status: ThcStatus | null;
  /** Reason once the connection ended. */
  closed: string | null;
}

export type ThcTarget = { kind: 'simulator' } | { kind: 'url'; url: string };
export type ThcSettings = Record<string, number>;

/** The THC over Wi-Fi; separate from the machine connection. */
export interface ThcBackend {
  connect(target: ThcTarget): Promise<{ session: number; url: string }>;
  disconnect(): Promise<void>;
  settings(): Promise<ThcSettings>;
  /** Accepted only while the THC is off; all values or none. */
  set(values: ThcSettings): Promise<ThcSettings>;
  onEvent(handler: (ev: ThcEvent) => void): Promise<() => void>;
}
