import { loadCam } from '../cam/wasm';
import { locale } from '../i18n/i18n.svelte';
import { contact, heightLine, isProbe } from '../job/contact';
import { simConfig } from '../machine-limits';
import { MachineSim, setLanguage } from '../wasm/pkg/kerf_wasm.js';
import type { Contact, JobEnd, JobEvent, MachineBackend, MachineEvent, MachineStatus, SessionEvent, SessionJobEvent, ThcBackend, ThcEvent, ThcSettings, ThcStatus } from './types';

/**
 * The machine in a browser, without the desktop app: the simulator of the app (crates/kerf-sim as
 * WebAssembly), driven here in real time. A job is streamed as the app does it (kerf-fluidnc's
 * `job::stream`): a line goes out when the one before is answered, and it is done when the
 * machine stands again. A browser reaches no controller, so there is only the simulator.
 */

/** One time step of the simulated machine (s), as in the app. */
const TICK = 0.01;
/** How often the clock runs (ms); every time it catches up what has passed. */
const CLOCK_MS = 20;
/** The most it catches up at once (s): after a sleep of the computer the machine does not leap. */
const CATCH_UP = 2;
/** A status report every 200 ms and a THC report every 100 ms, as in the app (in ticks). */
const STATUS_EVERY = 20;
const THC_EVERY = 10;
/** Idle reports in a row after the last `ok` before a job counts as done. */
const IDLE_REPORTS = 2;
/** With ohmic sensing: idle reports from one place until a move off the contact counts as made. */
const AT_CONTACT = 3;

const say = (de: string, en: string) => (locale.lang === 'de' ? de : en);

interface Job {
  lines: string[];
  /** Lines sent, and those of them answered. */
  sent: number;
  acked: number;
  idle: number;
  /** Ohmic sensing: after a probe the inputs are read, pressed on the sheet and back at the contact. */
  ohmic: boolean;
  look: 'pressed' | 'back' | null;
  pressed: MachineStatus | null;
  /** The contact, until the height is set. */
  by: Contact | null;
}

/** What the THC sends (THC/firmware `remote.h`), as kerf-thc reads it. */
interface RawThc {
  state: string;
  code: number;
  hold: string;
  volts: number;
  target: number;
  offset: number;
  en: number;
  arc: number;
  adc: number;
  mux: number;
  lost: number;
  rssi: number;
}

export function createSimBackend(): { machine: MachineBackend; thc: ThcBackend } {
  const machineHandlers = new Set<(ev: SessionEvent) => void>();
  const jobHandlers = new Set<(ev: SessionJobEvent) => void>();
  const thcHandlers = new Set<(ev: ThcEvent) => void>();
  let sim: MachineSim | null = null;
  let session = 0;
  let thcSession = 0;
  let thcOn = false;
  let clock: ReturnType<typeof setInterval> | undefined;
  let last = 0;
  let owed = 0;
  let ticks = 0;
  let job: Job | null = null;
  /** Console lines the machine has not answered yet; a job must not take their `ok` for its own. */
  let asked = 0;
  /** The machine moves under a program, by the latest report. */
  let running = false;

  const emitJob = (event: JobEvent) => jobHandlers.forEach((h) => h({ session, event }));
  const endJob = (end: JobEnd) => {
    job = null;
    emitJob({ type: 'end', value: end });
  };
  const connected = (): MachineSim => {
    if (!sim) throw new Error(say('Nicht verbunden', 'Not connected'));
    return sim;
  };

  /** Passes on what the machine said (JSON list of events) and follows the job with it. */
  function deliver(events: string) {
    if (events === '[]') return;
    for (const event of JSON.parse(events) as MachineEvent[]) {
      const at = session;
      machineHandlers.forEach((h) => h({ session, event }));
      // A handler may have closed the connection.
      if (!sim || at !== session) return;
      if (event.type === 'message') follow(event.value);
    }
  }

  function follow(msg: Extract<MachineEvent, { type: 'message' }>['value']) {
    if (msg.type === 'status') {
      const { kind } = msg.value.state;
      running = kind === 'run' || kind === 'hold' || kind === 'home';
      if (!job) return;
      if (kind === 'alarm') return endJob({ kind: 'alarm', code: 0 });
      if (job.look) return look(job, msg.value);
      if (job.acked < job.lines.length) return;
      job.idle = kind === 'idle' ? job.idle + 1 : 0;
      if (job.idle >= IDLE_REPORTS) endJob({ kind: 'done' });
      return;
    }
    if (msg.type !== 'ok' && msg.type !== 'error' && msg.type !== 'alarm') return;
    if (!job) {
      asked = msg.type === 'alarm' ? 0 : Math.max(0, asked - 1);
      return;
    }
    if (msg.type === 'alarm') endJob({ kind: 'alarm', code: msg.value });
    else if (msg.type === 'ok') {
      job.acked += 1;
      emitJob({ type: 'progress', value: { acked: job.acked, total: job.lines.length } });
      if (job?.ohmic) job.look = job.pressed ? 'back' : isProbe(job.lines, job.acked - 1) ? 'pressed' : null;
    } else {
      endJob({ kind: 'rejected', index: job.acked, code: msg.value });
      // Off with the torch: nothing moves on with half a program.
      deliver(connected().realtime('reset'));
    }
  }

  /** After a probe: which contact stopped it, from the reports of the machine at rest. */
  function look(j: Job, status: MachineStatus) {
    j.idle = status.state.kind === 'idle' ? j.idle + 1 : 0;
    if (!j.idle) return;
    if (j.look === 'pressed') {
      j.pressed = status;
    } else {
      // The way back was accepted, not made, when its `ok` came.
      if (status.mpos?.z === j.pressed?.mpos?.z && j.idle < AT_CONTACT) return;
      const index = j.acked - 2;
      j.by = contact(j.pressed!.pins, status.pins);
      j.pressed = null;
      if (!j.by) return endJob({ kind: 'noContact', index });
      emitJob({ type: 'probed', value: { index, by: j.by } });
    }
    j.look = null;
    j.idle = 0;
  }

  /** Sends the lines of the job until the machine holds an answer back. */
  function feedJob() {
    while (sim && job && !job.look && job.sent === job.acked && job.sent < job.lines.length) {
      const line = job.lines[job.sent]!;
      const out = job.by ? heightLine(line, job.by) : line;
      job.by = null;
      job.sent += 1;
      deliver(sim.send(out));
    }
  }

  function run() {
    const now = performance.now();
    owed = Math.min(owed + (now - last) / 1000, CATCH_UP);
    last = now;
    for (; sim && owed >= TICK; owed -= TICK) {
      feedJob();
      if (!sim) return;
      deliver(sim.tick(TICK));
      ticks += 1;
      if (sim && ticks % STATUS_EVERY === 0) deliver(sim.status());
      if (sim && thcOn && ticks % THC_EVERY === 0) {
        const status = readThc(sim.thcStatus());
        thcHandlers.forEach((h) => h({ session: thcSession, status, closed: null }));
      }
    }
  }

  function close() {
    clearInterval(clock);
    sim?.free();
    sim = null;
    job = null;
    asked = 0;
    running = false;
    if (!thcOn) return;
    thcOn = false;
    thcHandlers.forEach((h) => h({ session: thcSession, status: null, closed: say('Verbindung getrennt', 'Connection lost') }));
  }

  const machine: MachineBackend = {
    async connect(target) {
      if (target.kind === 'controller') {
        throw new Error(say('Im Browser gibt es nur den Simulator. Mit der Maschine verbindet sich die Kerf-App für Windows.', 'In the browser there is only the simulator. Use the Kerf app for Windows to connect to the machine.'));
      }
      await loadCam();
      setLanguage(locale.lang);
      close();
      sim = new MachineSim(JSON.stringify(simConfig()));
      session += 1;
      ticks = 0;
      owed = 0;
      last = performance.now();
      clock = setInterval(run, CLOCK_MS);
      return { session, url: 'simulator', name: null, busy: null };
    },
    async disconnect() {
      const reset = sim !== null && (job !== null || running);
      const was = sim !== null;
      if (job) endJob({ kind: 'cancelled' });
      close();
      if (was) machineHandlers.forEach((h) => h({ session, event: { type: 'disconnected', value: say('getrennt', 'disconnected') } }));
      return reset;
    },
    async send(line) {
      const s = connected();
      if (job) throw new Error(say('Während ein Job läuft, ist die Konsole gesperrt', 'The console is locked while a job runs'));
      asked += 1;
      deliver(s.send(line));
    },
    async realtime(command) {
      const s = connected();
      if (command === 'reset') {
        if (job) endJob({ kind: 'cancelled' });
        asked = 0;
      }
      deliver(s.realtime(command));
    },
    async onEvent(handler) {
      machineHandlers.add(handler);
      return () => machineHandlers.delete(handler);
    },
    async jobStart(lines, _viaSd, ohmic) {
      connected();
      if (!lines.length) throw new Error(say('Der Job ist leer', 'The job is empty'));
      if (job) throw new Error(say('Es läuft schon ein Job', 'A job is already running'));
      if (asked > 0) throw new Error(say('Ein Konsolenbefehl ist noch unterwegs, bitte gleich nochmal', 'A console command is still on its way, please try again in a moment'));
      // The clock sends the first line, so nothing is reported before this returns.
      job = { lines, sent: 0, acked: 0, idle: 0, ohmic, look: null, pressed: null, by: null };
    },
    async sdReady() {
      return false;
    },
    async scan() {
      return [];
    },
    async onJobEvent(handler) {
      jobHandlers.add(handler);
      return () => jobHandlers.delete(handler);
    },
    async setLanguage(lang) {
      await loadCam();
      setLanguage(lang);
    },
  };

  /** One request to the THC; its refusal is thrown. */
  function ask(request: object): ThcSettings {
    if (!sim || !thcOn) throw new Error(say('THC nicht verbunden', 'THC not connected'));
    setLanguage(locale.lang);
    const { ok, error, type: _, id: __, ...values } = JSON.parse(sim.thcRequest(JSON.stringify({ id: 1, ...request })) ?? '{}') as Record<string, unknown>;
    if (!ok) throw new Error(String(error ?? ''));
    return values as ThcSettings;
  }

  const thc: ThcBackend = {
    async connect() {
      if (!sim) throw new Error(say('Der THC-Simulator läuft nur zusammen mit dem Maschinen-Simulator', 'The THC simulator only runs together with the machine simulator'));
      thcSession += 1;
      thcOn = true;
      return { session: thcSession, url: 'simulator' };
    },
    async disconnect() {
      thcOn = false;
    },
    async settings() {
      return ask({ cmd: 'get' });
    },
    async set(values) {
      return ask({ cmd: 'set', ...values });
    },
    async onEvent(handler) {
      thcHandlers.add(handler);
      return () => thcHandlers.delete(handler);
    },
  };

  return { machine, thc };
}

function readThc(text: string): ThcStatus {
  const r = JSON.parse(text) as RawThc;
  return {
    state: r.state,
    code: r.code,
    hold: r.hold,
    volts: r.volts,
    target: r.target,
    offset: r.offset,
    enable: r.en !== 0,
    arcOk: r.arc !== 0,
    adcOk: r.adc !== 0,
    muxFault: r.mux !== 0,
    lost: r.lost,
    rssi: r.rssi,
  };
}
