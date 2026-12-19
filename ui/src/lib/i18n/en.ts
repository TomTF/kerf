/**
 * English texts. Same shape as de.ts (the source); TypeScript reports a missing or extra text.
 * Short and plain, the way an operator at the machine says it. One term per thing:
 *
 *   Zeichnen = Draw             Schneiden = Cut               Maschine = Machine
 *   Bibliothek = Library        Vorschau = Preview            Tafel = sheet (the layout to cut)
 *   Blech = sheet (the metal; "plate" only for a part such as a base plate)
 *   Teil = part                 Kontur = contour              Loch = hole
 *   Zündung, Einstechen = pierce                              Anfahrt / Abfahrt = lead-in / lead-out
 *   Nullpunkt = work zero (in short: zero; "origin" only for the machine origin)
 *   Antasten = probe            Schwimmer = float switch      Referenzfahrt = homing
 *   Eilgang = rapid             Vorschub = feed               Verfahrweg = travel
 *   Schnitthöhe = cut height    Einstechhöhe = pierce height  Fugenbreite = kerf width
 *   Lichtbogen = arc            Brenner = torch               Brenner-Freigabe = torch enable
 *   Soll(-Spannung) = target (voltage)                        Not-Aus = E-stop
 *   Steuerung = controller      Endschalter = limit switch    Verbindung = connection
 *   Trennen = Disconnect        Verbinden = Connect           Simulator = simulator
 *   Stopp = Stop                Pause = Pause                 Weiter = Resume
 *   Rückgängig = Undo           Übernehmen = Apply            Abbrechen = Cancel
 *   Gesperrt = locked           Entsperren = unlock           WLAN = Wi-Fi
 *   Job = job                   Rahmen abfahren = trace the outline
 *
 * German "du" becomes plain "you". Keep a text about as long as the German one: the layout is
 * made for it.
 */
import type { Messages } from './de';
import { jobEn } from './areas/job.en';
import { machineEn } from './areas/machine.en';
import { cutEn } from './areas/cut.en';
import { drawEn } from './areas/draw.en';

export const en: Messages = {
  ...jobEn,
  ...machineEn,
  ...cutEn,
  ...drawEn,
  common: {
    cancel: 'Cancel',
    apply: 'Apply',
    undo: 'Undo',
    connect: 'Connect',
    details: 'Details',
    searching: 'Searching …',
    searchNetwork: 'Search network',
    stepsLeft: (n: number) => (n === 1 ? '1 step left ›' : `${n} steps left ›`),
    about: (time: string) => `approx. ${time} min`,
    took: (time: string) => `${time} min`,
  },

  lang: {
    label: 'Language',
  },

  nav: {
    label: 'Main areas',
    draw: 'Draw',
    cut: 'Cut',
    machine: 'Machine',
    library: 'Library',
    settings: 'Settings',
    settingsTitle: 'Settings',
    preview: 'Preview',
  },

  settings: {
    machine: 'Machine',
    thc: 'THC',
  },

  status: {
    simTag: 'Simulator ·',
    setPoint: 'target',
    cutVoltage: 'Cut voltage',
    thcOff: 'THC not connected',
    resume: 'Resume',
    pause: 'Pause',
    stop: 'Stop',
    connectionLost: 'Connection lost',
    connecting: 'Connecting …',
    waitingForData: 'Waiting for data …',
    noData: 'No data from the controller',
    locked: 'Locked',
    interrupted: 'Interrupted',
    alarm: 'Alarm',
    state: {
      notConnected: 'Not connected',
      idle: 'Ready',
      run: 'Running',
      jog: 'Jogging',
      home: 'Homing',
      paused: 'Pause',
      holding: 'Pausing …',
      door: 'Door open',
      alarm: 'Alarm – locked',
      check: 'Check mode',
      sleep: 'Sleep',
    },
  },

  codes: {
    alarm: {
      1: 'Limit switch triggered',
      2: 'Soft limit: target outside the travel limits',
      3: 'Aborted during a move – home again',
      4: 'Probe: float switch already triggered',
      5: 'Probe: no sheet found',
    },
    alarmOther: (code: number) => `Alarm ${code}`,
    error: {
      1: 'Command must start with a letter',
      2: 'Number in the wrong format',
      3: 'Unknown $ command',
      8: 'Only allowed when idle',
      9: 'Locked – unlock or home first',
      15: 'Target outside the travel limits',
      20: 'G-code not supported',
      22: 'Feed missing (give an F value)',
      24: 'Two conflicting G commands in one line',
      33: 'Invalid target for this move',
    },
    errorOther: 'see the FluidNC error list',
  },

  arc: {
    unknown: 'Arc state unknown (last seen ON) – check the machine; if in doubt, hit the E-stop',
    gap: 'Controller not answering – arc on',
    arcOn: 'THC reports arc ON – hit the E-stop at the machine',
    enableOn: 'THC reports torch enable ON – hit the E-stop at the machine',
  },

  run: {
    percent: (pct: number) => `Job ${pct} %`,
    contour: (n: number, total: number) => `Contour ${n}/${total}`,
    left: (time: string) => `${time} left`,
    done: 'Done',
    stopped: 'Stopped',
    aborted: 'Aborted',
    adopted: 'A job is already running',
  },

  thc: {
    noOffset: 'none',
    higher: (mm: string) => `${mm} mm higher`,
    lower: (mm: string) => `${mm} mm lower`,
    phase: {
      ready: 'Ready, not cutting',
      faultOff: 'Off due to a fault',
      waitArc: 'Waiting for arc',
      pierce: 'Piercing',
      regulate: 'Regulating',
      hold: 'Holding height',
      holdWhy: (why: string) => `Holding height (${why})`,
      retract: 'Retracting',
    },
    holdReason: {
      EN: 'not enabled',
      DIVE: 'voltage jump',
      ECKE: 'corner',
      SPG: 'voltage out of range',
      ADC: 'measurement fault',
    },
    fault: {
      adc: 'Voltage measurement fault: the THC is not regulating.',
      mux: 'Z switch-over fault: the THC stays off. Acknowledge it on the THC.',
      lost: (mm: string) => `${mm} mm of correction lost: probe Z again before the next cut.`,
    },
    signal: { good: 'good', fair: 'fair', weak: 'weak' },
    summary: {
      connecting: 'THC: connecting …',
      off: 'THC not connected',
      silent: 'THC stopped sending',
      fault: (fault: string) => `THC: ${fault}`,
      state: (phase: string, volts: string) => `THC: ${phase} · target ${volts} V`,
    },
  },

  connection: {
    dialog: 'Connection',
    closeMenu: 'Close menu',
    notConnected: 'Not connected',
    connecting: 'Connecting …',
    connectingTo: (host: string) => `Connecting to ${host} …`,
    connectingSim: 'Connecting to the simulator …',
    waitingForData: 'Waiting for data …',
    chipSim: 'Simulator · does not cut',
    chipLost: (attempt: number) => `Connection lost · attempt ${attempt}`,
    lossIn: (seconds: number) => `Connection lost · next attempt in ${seconds} s`,
    lossNow: 'Connection lost · reconnecting …',
    lossNote: 'If a job is running, the machine keeps going. Stop it only with the E-stop or the feed hold button on the machine.',
    simDetail: 'Nothing moves, no torch. Try out jobs without risk.',
    lastAt: (host: string) => `Machine last at ${host}`,
    fail: {
      sim: 'The simulator could not start.',
      notFluidnc: (host: string) => `${host} answers, but it is not a FluidNC controller.`,
      refused: (host: string) => `${host} refuses the connection. Is it the controller, and has it finished starting up?`,
      badAddress: (url: string, example: string) => `"${url}" is not a valid address. It looks like this: ${example}`,
      noAnswer: (host: string) => `No answer from ${host}. Is the machine switched on and on the same Wi-Fi?`,
    },
    block: {
      job: 'A job is running. You can switch once it has ended.',
      moving: 'The machine is moving. You can switch once it stands still.',
      notAtRest: 'The machine is not at rest (door open or check mode). You can switch after that.',
      detached: 'You can switch once the job on the controller has finished.',
      connecting: 'Connecting right now',
    },
    ask: {
      label: 'Confirm disconnect',
      abort: 'A job is running. Disconnecting aborts it at once; the machine then needs homing.',
      abortChoice: 'Disconnect and abort job',
      offline: 'The job keeps running on the controller. Stop it only at the machine.',
      anyway: 'Disconnect anyway',
      adopted: 'A job is already running. Disconnecting aborts it at once; the machine then needs homing.',
      sd: 'A job from the SD card is running on the controller. It can keep running after you disconnect, or Kerf stops it (the machine then needs homing).',
      sdKeep: 'Disconnect, job keeps running',
      sdStop: 'Stop job and disconnect',
      program: 'The machine is running a program. Disconnecting stops it at once; it then needs homing.',
      programStop: 'Disconnect and stop',
      waitForStatus: 'Waiting for the controller state …',
      mayRunOn: 'The job may still be running – check the machine',
    },
    scanQuestion: (name: string, host: string) =>
      name ? `Controller "${name}" found at ${host}. Connect?` : `Controller found at ${host}. Connect?`,
    action: {
      address: 'Connect to machine …',
      disconnect: 'Disconnect',
      giveUp: 'Stop trying',
      toSim: 'Switch to simulator',
      toMachine: 'Switch to machine',
      reconnect: 'Reconnect',
      retry: 'Try again',
      machine: 'Connect to machine',
      sim: 'Try without a machine',
    },
    jobBefore: 'A job is already running.',
    jobOnSd: 'A job from the SD card is still running on the controller.',
    panel: {
      target: 'Target',
      address: 'Address',
      noneFound: 'No controller found.',
      found: 'Controllers found',
      connecting: 'Connecting …',
      lost: 'Connection lost.',
      retryIn: (seconds: number) => `Next attempt in ${seconds} s`,
      reconnecting: 'Reconnecting …',
      attempt: (n: number) => `(attempt ${n})`,
      connectNow: 'Connect now',
      sdReady: 'Jobs run from the SD card: a Wi-Fi dropout does not interrupt the cut.',
      sdNone: 'SD card not readable: jobs go line by line over Wi-Fi. A dropout stops the job.',
      simHint: 'The simulator behaves like the Corgi and moves nothing. Use it to try out jobs without risk.',
    },
  },

  start: {
    title: 'What do you want to work with?',
    detachedTitle: 'A job from the SD card is still running on the controller',
    detachedText: 'Kerf sees it again only after connecting. Stop it only at the machine.',
    readOnly: 'Kerf only reads the state. Nothing moves.',
    changeAddress: 'Change address',
    enterAddress: 'Enter address',
    lastUsed: (host: string) => `Last: ${host}`,
    noAddress: 'No address yet: Kerf searches the network',
    simSub: 'Simulator: nothing moves, no torch',
    noneFound: 'No controller found. Is it switched on and on the same Wi-Fi?',
    before: (host: string) => `Previously: ${host}`,
    several: 'Several controllers found. Which one?',
    drawFirst: 'Draw first',
  },

  notice: {
    close: 'Close message',
  },

  data: {
    Maschinenbrenner: 'Machine torch',
    Standard: 'Standard 45 A',
    FineCut: 'FineCut',
    'FineCut langsam': 'FineCut slow',
    Handbrenner: 'Hand torch',
    Baustahl: 'Mild steel',
    Edelstahl: 'Stainless steel',
    Aluminium: 'Aluminum',
  },

  keypad: {
    enterValue: 'Enter a value',
    atLeast: (v: string, unit: string) => `At least ${v} ${unit}`.trim(),
    atMost: (v: string, unit: string) => `At most ${v} ${unit}`.trim(),
    range: (min: string, max: string, unit: string) => `${min} to ${max} ${unit}`.trim(),
    del: 'Delete',
    decimal: 'Decimal point',
    sign: 'Change sign',
  },
};
