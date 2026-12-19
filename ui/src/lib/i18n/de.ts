import { jobDe } from './areas/job.de';
import { machineDe } from './areas/machine.de';
import { cutDe } from './areas/cut.de';
import { drawDe } from './areas/draw.de';

/**
 * German texts: the source. en.ts has the same shape (type `Messages`), so TypeScript reports a
 * missing or extra text there. Nested by area; a text with values is a function, plurals included.
 * Decimals come in formatted (see format.ts), counts as numbers. How to add texts: README.md.
 */
export const de = {
  ...jobDe,
  ...machineDe,
  ...cutDe,
  ...drawDe,
  common: {
    cancel: 'Abbrechen',
    apply: 'Übernehmen',
    undo: 'Rückgängig',
    connect: 'Verbinden',
    details: 'Details',
    searching: 'Suche läuft …',
    searchNetwork: 'Im Netz suchen',
    /** A quiet "next" button: what is still missing (see next-state.ts). */
    stepsLeft: (n: number) => (n === 1 ? 'noch 1 Schritt ›' : `noch ${n} Schritte ›`),
    /** A job's time (durationText): estimated `ca. 3:15 min`, measured `3:15 min`. */
    about: (time: string) => `ca. ${time} min`,
    took: (time: string) => `${time} min`,
  },

  /** The language choice; the names of the languages stay in their own language (LANG_NAMES). */
  lang: {
    label: 'Sprache',
  },

  nav: {
    label: 'Hauptbereiche',
    draw: 'Zeichnen',
    cut: 'Schneiden',
    machine: 'Maschine',
    library: 'Bibliothek',
    /** In the rail, short so it fits its button with room to spare (13 letters of „Einstellungen“ do not). */
    settings: 'Optionen',
    /** Header title of the settings page. */
    settingsTitle: 'Einstellungen',
    /** Header title of the job preview, opened from Maschine or Schneiden. */
    preview: 'Vorschau',
  },

  /** Einstellungen (E8): one card each; the laser and language cards use their own texts. */
  settings: {
    machine: 'Maschine',
    thc: 'THC',
  },

  /** Status bar at the bottom of every view. */
  status: {
    simTag: 'Simulator ·',
    /** While cutting: `THC 127,4 V · soll 127 V` (measured, then the set point). */
    setPoint: 'soll',
    /** At rest: `Schneidspannung 127 V` (rule 4: plain words, also here). */
    cutVoltage: 'Schneidspannung',
    thcOff: 'THC nicht verbunden',
    resume: 'Weiter',
    pause: 'Pause',
    stop: 'Stopp',
    connectionLost: 'Verbindung verloren',
    connecting: 'Verbinde …',
    waitingForData: 'Warte auf Daten …',
    noData: 'Keine Daten von der Steuerung',
    locked: 'Gesperrt',
    /** A job is interrupted (phase "Unterbrochen"): never a green "Bereit" then. */
    interrupted: 'Unterbrochen',
    alarm: 'Alarm',
    /** The controller's states (FluidNC). */
    state: {
      notConnected: 'Nicht verbunden',
      idle: 'Bereit',
      run: 'Läuft',
      jog: 'Fährt (Jog)',
      home: 'Referenzfahrt',
      paused: 'Pause',
      holding: 'Hält an …',
      door: 'Tür offen',
      alarm: 'Alarm – gesperrt',
      check: 'Prüfmodus',
      sleep: 'Ruhezustand',
    },
  },

  /** FluidNC alarm and error codes, in the operator's words. */
  codes: {
    alarm: {
      1: 'Endschalter ausgelöst',
      2: 'Soft-Limit: Ziel außerhalb des Verfahrwegs',
      3: 'Abbruch während einer Bewegung – Position neu referenzieren',
      4: 'Antasten: Schwimmer war schon ausgelöst',
      5: 'Antasten: kein Blech gefunden',
    },
    alarmOther: (code: number) => `Alarm ${code}`,
    error: {
      1: 'Befehl muss mit einem Buchstaben beginnen',
      2: 'Zahl im falschen Format',
      3: 'Unbekannter $-Befehl',
      8: 'Nur im Ruhezustand erlaubt',
      9: 'Gesperrt – erst entsperren oder Referenzfahrt',
      15: 'Ziel liegt außerhalb des Verfahrwegs',
      20: 'G-Code wird nicht unterstützt',
      22: 'Vorschub fehlt (F-Wert angeben)',
      24: 'Zwei widersprüchliche G-Befehle in einer Zeile',
      33: 'Ungültiges Ziel für diese Bewegung',
    },
    errorOther: 'siehe FluidNC-Fehlerliste',
  },

  /** The red line on every view while the torch may burn and Kerf cannot reach the machine. */
  arc: {
    unknown: 'Lichtbogen-Stand unbekannt, zuletzt an – Maschine prüfen, im Zweifel Not-Aus',
    gap: 'Steuerung antwortet nicht – Lichtbogen an',
    arcOn: 'THC meldet Lichtbogen – Not-Aus an der Maschine drücken',
    enableOn: 'THC meldet Brenner-Freigabe – Not-Aus an der Maschine drücken',
  },

  /** A job run as the status bar shows it. */
  run: {
    percent: (pct: number) => `Job ${pct} %`,
    contour: (n: number, total: number) => `Kontur ${n}/${total}`,
    left: (time: string) => `noch ${time}`,
    done: 'Fertig',
    stopped: 'Gestoppt',
    aborted: 'Abgebrochen',
    adopted: 'Ein Job läuft (von vorher)',
  },

  /** THC states and faults (thc-format.ts). */
  thc: {
    noOffset: 'keine',
    higher: (mm: string) => `${mm} mm höher`,
    lower: (mm: string) => `${mm} mm tiefer`,
    phase: {
      ready: 'Bereit, kein Schnitt',
      faultOff: 'Aus wegen Störung',
      waitArc: 'Wartet auf Lichtbogen',
      pierce: 'Einstechen',
      regulate: 'Regelt',
      hold: 'Hält Höhe',
      holdWhy: (why: string) => `Hält Höhe (${why})`,
      retract: 'Fährt zurück',
    },
    /** Why the THC holds the height, by the code it reports. */
    holdReason: {
      EN: 'nicht freigegeben',
      DIVE: 'Spannungssprung',
      ECKE: 'Ecke',
      SPG: 'Spannung außerhalb',
      ADC: 'Messung gestört',
    },
    fault: {
      adc: 'Spannungsmessung gestört: der THC regelt nicht.',
      mux: 'Z-Umschaltung gestört: der THC bleibt aus. Am THC quittieren.',
      lost: (mm: string) => `Korrektur von ${mm} mm verloren: Z vor dem nächsten Schnitt neu antasten.`,
    },
    signal: { good: 'gut', fair: 'mittel', weak: 'schwach' },
    summary: {
      connecting: 'THC: Verbindung wird aufgebaut …',
      off: 'THC nicht verbunden',
      silent: 'THC sendet nichts mehr',
      fault: (fault: string) => `THC: ${fault}`,
      state: (phase: string, volts: string) => `THC: ${phase} · Soll ${volts} V`,
    },
  },

  /** Header chip, connection menu, Maschine › Verbindung, disconnect question (connection.ts). */
  connection: {
    dialog: 'Verbindung',
    closeMenu: 'Menü schließen',
    notConnected: 'Nicht verbunden',
    connecting: 'Verbinde …',
    connectingTo: (host: string) => `Verbinde mit ${host} …`,
    connectingSim: 'Verbinde mit dem Simulator …',
    waitingForData: 'Warte auf Daten …',
    chipSim: 'Simulator · schneidet nicht',
    chipLost: (attempt: number) => `Verbindung verloren · Versuch ${attempt}`,
    lossIn: (seconds: number) => `Verbindung verloren · nächster Versuch in ${seconds} s`,
    lossNow: 'Verbindung verloren · verbinde neu …',
    lossNote: 'Läuft ein Job, fährt die Maschine weiter. Anhalten nur mit Not-Aus oder Feed-Hold-Taster an der Maschine.',
    simDetail: 'Nichts bewegt sich, kein Brenner. Jobs lassen sich gefahrlos ausprobieren.',
    lastAt: (host: string) => `Maschine zuletzt unter ${host}`,
    /** Why a connect failed. */
    fail: {
      sim: 'Der Simulator ließ sich nicht starten.',
      notFluidnc: (host: string) => `${host} antwortet, ist aber keine FluidNC-Steuerung.`,
      refused: (host: string) => `${host} lehnt die Verbindung ab. Ist das die Steuerung, und ist sie fertig hochgefahren?`,
      badAddress: (url: string, example: string) => `„${url}“ ist keine gültige Adresse. Sie sieht so aus: ${example}`,
      noAnswer: (host: string) => `Keine Antwort von ${host}. Ist die Maschine eingeschaltet und im selben WLAN?`,
    },
    /** Why switching or connecting is held back. */
    block: {
      job: 'Ein Job läuft. Wechseln geht erst nach dem Ende.',
      moving: 'Die Maschine fährt gerade. Wechseln geht erst, wenn sie steht.',
      notAtRest: 'Die Maschine ist nicht in Ruhe (Tür offen oder Prüfmodus). Wechseln geht erst danach.',
      detached: 'Wechseln geht erst, wenn der Job auf der Steuerung fertig ist.',
      connecting: 'Verbindung wird gerade aufgebaut',
    },
    /** The question before disconnecting while a job runs. */
    ask: {
      label: 'Trennen bestätigen',
      abort: 'Job läuft. Trennen bricht ihn sofort ab, die Maschine braucht danach eine Referenzfahrt.',
      abortChoice: 'Trennen und Job abbrechen',
      offline: 'Der Job läuft auf der Steuerung weiter. Anhalten nur an der Maschine.',
      anyway: 'Trotzdem trennen',
      adopted: 'Ein Job läuft (von vorher). Trennen bricht ihn sofort ab, die Maschine braucht danach eine Referenzfahrt.',
      sd: 'Auf der Steuerung läuft ein Job von der SD-Karte. Er kann nach dem Trennen weiterlaufen, oder Kerf hält ihn an (danach braucht die Maschine eine Referenzfahrt).',
      sdKeep: 'Trennen, Job läuft weiter',
      sdStop: 'Job anhalten und trennen',
      program: 'Die Maschine fährt ein Programm. Trennen hält sie sofort an, danach braucht sie eine Referenzfahrt.',
      programStop: 'Trennen und anhalten',
      waitForStatus: 'Warte auf Stand der Steuerung …',
      mayRunOn: 'Job läuft möglicherweise weiter – an der Maschine prüfen',
    },
    scanQuestion: (name: string, host: string) =>
      name ? `Steuerung „${name}“ gefunden unter ${host}. Verbinden?` : `Steuerung gefunden unter ${host}. Verbinden?`,
    /** Choices in the menu and on the start card. */
    action: {
      address: 'Mit Maschine verbinden …',
      disconnect: 'Trennen',
      giveUp: 'Nicht mehr versuchen',
      toSim: 'Zum Simulator wechseln',
      toMachine: 'Zur Maschine wechseln',
      reconnect: 'Wieder verbinden',
      retry: 'Erneut versuchen',
      machine: 'Mit Maschine verbinden',
      sim: 'Ohne Maschine ausprobieren',
    },
    jobBefore: 'Ein Job läuft (von vorher).',
    jobOnSd: 'Auf der Steuerung läuft noch ein Job von der SD-Karte.',
    /** Maschine › Verbindung. */
    panel: {
      target: 'Ziel',
      address: 'Adresse',
      noneFound: 'Keine Steuerung gefunden.',
      found: 'Gefundene Steuerungen',
      connecting: 'Verbindung wird aufgebaut …',
      lost: 'Verbindung verloren.',
      retryIn: (seconds: number) => `Neuer Versuch in ${seconds} s`,
      reconnecting: 'Verbinde neu …',
      attempt: (n: number) => `(Versuch ${n})`,
      connectNow: 'Jetzt verbinden',
      sdReady: 'Jobs laufen von der SD-Karte: ein WLAN-Aussetzer unterbricht den Schnitt nicht.',
      sdNone: 'SD-Karte nicht lesbar: Jobs gehen Zeile für Zeile über WLAN. Ein Aussetzer stoppt den Job.',
      simHint: 'Der Simulator verhält sich wie der Corgi und fährt nichts. Damit lassen sich Jobs gefahrlos ausprobieren.',
    },
  },

  /** The start card: the first screen while nothing is connected. */
  start: {
    title: 'Womit möchtest du arbeiten?',
    detachedTitle: 'Auf der Steuerung läuft noch ein Job von der SD-Karte',
    detachedText: 'Kerf sieht ihn erst wieder nach dem Verbinden. Anhalten nur an der Maschine.',
    readOnly: 'Kerf liest dabei nur den Zustand. Nichts bewegt sich.',
    changeAddress: 'Adresse ändern',
    enterAddress: 'Adresse eingeben',
    lastUsed: (host: string) => `Zuletzt: ${host}`,
    noAddress: 'Noch keine Adresse: Kerf sucht im Netz',
    simSub: 'Simulator: nichts bewegt sich, kein Brenner',
    noneFound: 'Keine Steuerung gefunden. Ist sie eingeschaltet und im selben WLAN?',
    before: (host: string) => `Bisher: ${host}`,
    several: 'Mehrere Steuerungen gefunden. Mit welcher verbinden?',
    drawFirst: 'Erst zeichnen',
  },

  notice: {
    close: 'Meldung schließen',
  },

  /**
   * Names in the cut table (torches, materials). They are data keys, German in the backend and in
   * stored layouts; only their display follows the language (dataName).
   */
  data: {
    Maschinenbrenner: 'Maschinenbrenner',
    Handbrenner: 'Handbrenner',
    Standard: 'Standard 45 A',
    FineCut: 'FineCut',
    'FineCut langsam': 'FineCut langsam',
    Baustahl: 'Baustahl',
    Edelstahl: 'Edelstahl',
    Aluminium: 'Aluminium',
  },

  /** The keypad of NumberField. */
  keypad: {
    enterValue: 'Wert eingeben',
    atLeast: (v: string, unit: string) => `Mindestens ${v} ${unit}`.trim(),
    atMost: (v: string, unit: string) => `Höchstens ${v} ${unit}`.trim(),
    range: (min: string, max: string, unit: string) => `${min} bis ${max} ${unit}`.trim(),
    del: 'Löschen',
    decimal: 'Komma',
    sign: 'Vorzeichen wechseln',
  },
};

export type Messages = typeof de;
