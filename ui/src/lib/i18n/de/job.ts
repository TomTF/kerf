/** German texts for: Job panel, job store, run, preflight, checks, program, preview, RunView, RunResult. Spread into de.ts; the English twin is en/job.ts. */
import { fittedDe as fitted, type Fitting } from '../fitting';

export const job = {
  /** How a job run ended or stands (job store, run.ts): the result box, the run line, notices. */
  jobRun: {
    /** End texts; most start with "Abgebrochen:" (abortedWith). */
    end: {
      abortedWith: (why: string) => `Abgebrochen: ${why}`,
      /** A line the controller rejected: what, then its error. */
      rejected: (what: string, code: number, text: string) => `${what} (error:${code} – ${text})`,
      rejectedStep: (n: number) => `Befehl ${n} abgelehnt`,
      rejectedLine: (n: number) => `Zeile ${n} abgelehnt`,
      rejectedPreamble: 'Vorbereitung vor dem Job abgelehnt',
      rejectedFrom: (n: number) => `Zeile ${n} oder eine spätere abgelehnt`,
      rejectedAtStart: 'Job gleich am Anfang abgelehnt',
      disconnected: 'Verbindung getrennt',
      /** Ohmic sensing: neither contact after a probe, so the height of the sheet is not known. */
      noContact: 'Beim Antasten kein Kontakt, weder Ohmic noch Schwimmer',
      dropped: 'Verbindung unterbrochen. Der Job läuft auf der Steuerung weiter; Kerf verbindet sich neu.',
      detached: (why: string) => `Verbindung unterbrochen (${why}). Der Job läuft auf der Steuerung weiter.`,
      stoppedOnDisconnect: 'Beim Trennen angehalten. Die Maschine braucht eine Referenzfahrt.',
      detachedAlarm: 'Steuerung steht im Alarm; der Job wurde während der Unterbrechung abgebrochen.',
      detachedDone: 'Job auf der Steuerung beendet. Was während der Unterbrechung geschah, hat Kerf nicht gesehen.',
      detachedLost: (pct: number) => `Job während der Unterbrechung beendet oder abgebrochen (zuletzt ${pct} % gelesen). Werkstück prüfen.`,
      /** A job taken over after a reload ("von vorher"). */
      adoptedLink: 'Der Job von vorher wurde mit der Verbindung beendet. Werkstück prüfen.',
      adoptedAlarm: 'Der Job von vorher wurde abgebrochen (Alarm). Werkstück prüfen.',
      adoptedDone: 'Der Job von vorher ist zu Ende. Kerf hat ihn nicht verfolgt, Werkstück prüfen.',
      adoptedAborted: 'Der Job von vorher wurde abgebrochen. Werkstück prüfen.',
    },
    /** Title and reason of the result box; `word` is Fertig / Gestoppt / Abgebrochen (run.*). */
    outcome: {
      cut: (n: number) => (n === 1 ? '1 Kontur geschnitten' : `${n} Konturen geschnitten`),
      notStarted: 'Nicht gestartet',
      afterLast: (word: string) => `${word} nach der letzten Kontur`,
      inContour: (word: string, n: number, total: number) => `${word} in Kontur ${n} von ${total}`,
    },
    /** The run display. */
    contourOf: (n: number, total: number) => `Kontur ${n} von ${total}`,
    noContour: 'Keine Kontur',
    /** The run line in "Job"; `line` is a number or "–". */
    side: {
      sent: (line: string) => `Läuft · gesendet bis Zeile ${line}`,
      read: (line: string) => `Läuft von der SD-Karte · gelesen bis Zeile ${line}`,
      fileRead: (pct: number) => `${pct} % der Datei gelesen`,
    },
    /** Under "Ein Job läuft (von vorher)". */
    adopted: {
      sd: 'Von der SD-Karte.',
      sdRead: (pct: number) => `Von der SD-Karte, ${pct} % der Datei gelesen.`,
      stream: 'Kerf sendet ihn weiter, zeigt aber keinen Fortschritt.',
      stop: 'Anhalten: Stopp in der Statusleiste.',
    },
    /** Why "Ab Kontur N fortsetzen" is locked: in the button, after the lock (lower case). */
    block: {
      offline: 'nicht verbunden',
      home: 'erst Referenzfahrt',
      zeroMoved: 'Nullpunkt anders als beim Stopp',
      notReady: 'Maschine nicht bereit',
      elsewhere: 'andere Maschine',
    },
    resumeAt: (n: number) => `Ab Kontur ${n} fortsetzen`,
    /** The locked resume button: short, so the reason fits beside it. */
    resumeLocked: (n: number) => `Ab Kontur ${n}`,
    pickOther: 'Andere Kontur wählen',
    /** What an outline run or probe test does while it runs (status bar, run line). */
    task: {
      frame: 'Umriss läuft',
      probeTest: 'Antasten wird getestet …',
    },
    /** Ohmic sensing: the shield had no contact at some probes, the float switch gave the height. */
    ohmic: {
      missed: (contour: number) => `Ohmic ohne Kontakt bei Kontur ${contour}, Höhe vom Schwimmer.`,
      missedMany: (n: number, all: number) => `Ohmic ohne Kontakt bei ${n} von ${all} Einstichen, Höhe vom Schwimmer.`,
      goesOn: 'Der Job läuft weiter.',
      advice: 'Kappe und Ring prüfen. Lack, Rost oder Zunder am Blech verhindern den Kontakt.',
    },
    notice: {
      framed: 'Umriss abgefahren.',
      frameStopped: (why: string) => `Umriss abfahren abgebrochen (${why}).`,
      probeTested: 'Antasten getestet: Der Schwimmer hat ausgelöst.',
      probeTestedOhmic: 'Antasten getestet: Ohmic hat geschaltet.',
      probeTestedFloat: 'Antasten getestet: Nur der Schwimmer hat geschaltet, Ohmic nicht. Kappe und Ring prüfen, Blech dort blank?',
      /** Tracing with the laser: the torch runs beside the outline and would leave the travel. */
      frameLaserTravel: 'Mit dem Laserkreuz geht das nicht: Der Brenner käme dabei aus dem Verfahrweg. In Optionen auf Brenner stellen oder das Blech weiter nach innen legen.',
      probeTestStopped: (why: string) => `Antasten testen abgebrochen (${why}).`,
    },
    /** Why the job store refuses a step. */
    refuse: {
      stillRunning: 'Job läuft noch',
      noJob: 'Kein Job geladen',
      jobRuns: 'Ein Job läuft',
      /** A file picked while a job is interrupted (job.load refuses it). */
      interrupted: 'Ein Job ist unterbrochen: erst fortsetzen oder „Job beenden …“.',
    },
    /** A connect cancelled too late found a job running there and was kept (machine.svelte.ts). */
    keptForJob: 'Auf der Maschine läuft ein Job. Kerf bleibt verbunden, damit du ihn siehst und anhalten kannst.',
  },

  /** The machine view while a job runs (RunView). */
  runView: {
    label: 'Job läuft',
    picture: 'Job auf der Maschine, aktuelle Kontur hervorgehoben',
    fromSd: 'Läuft von der SD-Karte weiter',
    /** Before the time left (in mono, then "min"): "noch ca. 1:20 min". */
    left: 'noch ca.',
    arc: 'Schneidspannung',
    feed: 'Vorschub',
    feedMinus: 'Vorschub minus 10 Prozent',
    feedReset: 'Vorschub zurück auf 100 Prozent',
    feedPlus: 'Vorschub plus 10 Prozent',
    /** The three override buttons (glove size, M7). */
    feedMinusShort: '−10',
    feedPlusShort: '+10',
    progress: 'Fortschritt',
    /** Under the override: since which contour it stands, or that it is the job's own feed. */
    feedSince: (n: number) => `ab Kontur ${n}`,
    feedAsJob: 'wie im Job',
    /** Under the arc voltage while the THC reports: set point and correction. */
    targetLine: (v: string, offset: string) => `Soll ${v} V · Korrektur ${offset}`,
    /** The arc while the THC sees none and is off. */
    arcOff: 'aus',
    /** The pause (M7): what the torch and the axes do, in large type. */
    pause: {
      word: 'Pause',
      torchOff: 'Brenner aus',
      /** A feed hold alone does not switch the plasma off: the THC still sees an arc. */
      torchOn: 'Brenner brennt noch',
      torchOnNote: 'Stopp schaltet ihn aus',
      /** Switched on, no arc: a pause during the pierce. */
      torchEnabled: 'Brenner eingeschaltet, kein Lichtbogen',
      torchUnknown: 'Brenner: keine Meldung vom THC',
      /** A machine without a THC: nothing tells Kerf about the arc. */
      torchUnseen: 'Der Brenner kann noch an sein',
      /** Hold:0, the axes have come to a stop; before that they still brake. */
      axes: 'Achsen stehen',
      axesBraking: 'Achsen bremsen',
      sheet: 'Blech nicht verschieben',
      /** Kerf cannot make the plasma fire again: a hold leaves the torch signal as it was. */
      resumeNote: (n: number) => `Ohne Lichtbogen schneidet „Weiter“ nicht: dann Stopp und ab Kontur ${n} fortsetzen.`,
    },
  },

  /** Maschine › Job (JobPanel). */
  jobPanel: {
    seen: 'Gesehen',
    noJob: 'Noch kein Job geladen – Schritt 2 links',
    fromSheet: 'Aus Schneiden holen',
    otherJob: 'Anderer Job',
    sheetChanged: 'Tafel wurde geändert',
    sheetBefore: 'Hier liegt noch der Stand von vorher.',
    takeAgain: 'Nochmal holen',
    replace: 'Job ersetzen',
    dropAndTake: 'Verwerfen und holen',
    resumedFrom: (n: number) => `Fortsetzung ab Kontur ${n}`,
    resumedNote: 'Nullpunkt und Drehung nicht ändern, sonst landet der Rest an der falschen Stelle.',
    loadWhole: 'Ganzen Job laden',
    facts: {
      contoursOf: (n: number, total: number) => `${n} von ${total}`,
      transfer: 'Übertragung',
      transferSim: 'Simulator (kein WLAN)',
      transferSd: 'SD-Karte',
      transferWifi: 'WLAN, Zeile für Zeile',
      rotated: 'Gedreht',
      /** `deg` formatted, without sign; `ccw` counter-clockwise. */
      rotation: (deg: string, ccw: boolean) => `${deg}° ${ccw ? 'gegen den Uhrzeigersinn' : 'im Uhrzeigersinn'}`,
      check: 'Prüfung',
      errors: (n: number) => `${n} Fehler`,
      hints: (n: number) => (n === 1 ? '1 Hinweis' : `${n} Hinweise`),
      /** The line of facts: `2 Konturen` (`n` formatted, e.g. `3 von 8`; `count` for the plural). */
      contourCount: (n: string, count: number) => `${n} ${count === 1 ? 'Kontur' : 'Konturen'}`,
      /** Before each finding of the check. */
      error: 'Fehler',
      hint: 'Hinweis',
      checkOk: 'Prüfung: in Ordnung',
    },
    preview: 'Vorschau ansehen',
    /** The keys under the picture: the corner, the laser crosshair, the torch, each with its symbol. */
    keyCorner: 'Ecke links vorne',
    keyLaser: 'Laserkreuz',
    keyTorch: 'Brenner',
    confirmLabel: 'Start bestätigen',
    thc: {
      off: 'THC nicht verbunden. Er regelt trotzdem, Kerf sieht aber keine Spannung und keine Störung.',
      reports: (what: string) => `THC meldet: ${what}`,
      notOff: (phase: string) => `THC ist nicht aus (${phase}). Freigabe vom letzten Job noch an?`,
      differs: (job: string, set: string) => `Job erwartet ${job} V, THC steht auf ${set} V.`,
      locked: 'Sollwert lässt sich gerade nicht setzen: Maschine muss stehen und der THC aus sein.',
      notSet: (why: string) => `Nicht gesetzt: ${why}`,
      /** `wait`: pierce delay in s, formatted; null when not known. */
      ready: (volts: string, asJob: boolean, wait: string | null) =>
        `THC bereit: Soll ${volts} V${asJob ? ' wie im Job' : ''}${wait !== null ? `, wartet nach dem Zünden ${wait} s` : ''}.`,
      setting: 'Sollwert wird gesetzt …',
      readBack: (volts: string) => `THC meldet ${volts} V zurück`,
    },
    start: 'Start',
    startFrom: (n: number) => `Start ab Kontur ${n}`,
    /** Why Start is locked while the machine takes the new zero. */
    hint: {
      zeroPending: 'Neuer Nullpunkt wird übernommen …',
    },
  },

  /** The list "Vor dem Start" and the start confirmation (preflight.ts). */
  preflight: {
    home: {
      done: 'erledigt',
      notYet: 'noch nicht seit dem Verbinden',
      open: 'keine Referenzfahrt seit dem Verbinden',
    },
    zero: {
      setAt: (time: string) => `gesetzt ${time}`,
      zMissing: 'Z-Nullpunkt fehlt',
      /** X/Y set, Z open: the line's own "Z antasten" probes where the torch stands. */
      zOverSheet: 'Z fehlt: Brenner übers Blech stellen',
      /** Why X/Y is open, in a few words. */
      moved: 'seit dem Abbruch geändert',
      cut: 'schon geschnitten',
      old: 'von früher',
      unhomed: 'vor der Referenzfahrt gesetzt',
      unknown: 'unbekannt',
      check: (why: string) => `${why}, prüfen`,
      xyAndZ: (xy: string) => `X/Y ${xy}, Z fehlt`,
      /** For the start confirmation. */
      openMoved: 'Nullpunkt seit dem Abbruch geändert',
      openCut: 'Nullpunkt schon geschnitten',
      openOld: 'Nullpunkt von früher',
    },
    preview: {
      yes: 'ja',
      notYet: 'noch nicht',
      open: 'Vorschau nicht angesehen',
    },
    frame: {
      at: (time: string) => `um ${time}`,
      beforeZero: 'vor dem neuen Nullpunkt',
      beforeCut: 'vor dem letzten Schnitt',
      notYet: 'noch nicht',
      open: 'Umriss nicht abgefahren',
    },
    thc: {
      volts: (v: string) => `${v} V`,
      differs: (job: string, set: string) => `Job ${job} V, THC ${set} V`,
      open: 'THC-Soll weicht ab',
    },
    /** Why "Umriss abfahren" is locked. */
    frameBlock: {
      offline: 'Nicht verbunden',
      running: 'Ein Job läuft',
      zeroPending: 'Neuer Nullpunkt wird übernommen …',
      notReady: 'Maschine nicht bereit',
      travel: 'Der Job verlässt den Verfahrweg: erst Nullpunkt X/Y prüfen',
    },
    restZeroMoved: 'Nullpunkt wurde seit dem Abbruch geändert – Fortsetzen schneidet versetzt',
    /** The two start buttons when the THC set point differs (volts formatted). */
    thcStart: {
      set: (v: string, sim: boolean) => `Auf ${v} V setzen und ${sim ? 'im Simulator starten' : 'starten'}`,
      keep: (v: string, sim: boolean) => `Mit ${v} V ${sim ? 'im Simulator starten' : 'starten'}`,
    },
    ago: {
      now: 'gerade eben',
      min: (n: number) => `vor ${n} min`,
      h: (n: number) => `vor ${n} h`,
    },
    when: {
      todayAt: (t: string) => `heute um ${t}`,
      yesterday: (t: string) => `gestern ${t}`,
      yesterdayAt: (t: string) => `gestern um ${t}`,
      day: (d: string, t: string) => `am ${d} ${t}`,
      dayAt: (d: string, t: string) => `am ${d} um ${t}`,
    },
    confirm: {
      titleSim: 'Im Simulator starten?',
      titleFrom: (n: number) => `Ab Kontur ${n} starten?`,
      title: 'Job starten?',
      noteSim: 'Nichts bewegt sich, kein Brenner. Der Simulator fährt den Job nur nach.',
      note: 'Der Brenner zündet. Blech aufgelegt, Schutzausrüstung an?',
      pierces: (n: number, time: string) => `${n === 1 ? '1 Zündung' : `${n} Zündungen`} · ${time}`,
      /** The row "Blech" (11.8): plain words, no coordinates. */
      sheet: {
        name: 'Blech',
        corner: 'Ecke links vorne',
        part: 'Teil',
        free: (n: number, time: string) => `Freie Form, ${n === 1 ? '1 Punkt' : `${n} Punkte`}, abgefahren ${time}`,
        toured: 'Löcher abgefahren',
        reference: { corner: 'Bezug Ecke links vorne', point: 'Bezug Punkt', centre: 'Bezug Mitte' },
        straight: 'liegt gerade',
        turned: (deg: string) => `${deg}° gedreht`,
        old: (when: string) => `Ecke von früher, gesetzt ${when}`,
        oldTick: (when: string) => `Das Blech liegt noch so wie ${when}`,
        unknown: 'Ecke nicht gesetzt',
        unknownTick: 'Ich habe die Ecke nicht gesetzt und starte trotzdem',
        cutAgain: (ago: string) => `Mit dieser Ecke lief dieser Job schon (${ago}). Liegt ein neues Blech da?`,
        cutAgainTick: 'Ja, hier liegt ein neues Blech',
        notTouredTick: 'Ich starte, ohne die Löcher abgefahren zu haben',
        /** `f` null: marking needs nothing else fitted. */
        cartridgeBack: (f: Fitting | null, source: string) => (f ? `${fitted(f)} wieder eingesetzt, Strom des Jobs am ${source} eingestellt` : `Strom des Jobs am ${source} eingestellt`),
        /** Said, not asked for: the part can be bent without them. */
        marksLeft: (n: number) => `${n === 1 ? '1 Bohrpunkt ist' : `${n} Bohrpunkte sind`} noch nicht markiert. Danach musst du selbst messen.`,
        bendsLeft: (n: number) => `${n === 1 ? '1 Biegepunkt ist' : `${n} Biegepunkte sind`} noch nicht markiert. Nach dem Schneiden geht das nicht mehr.`,
        drillTick: (n: number) => (n === 1 ? 'Die Startbohrung ⌀ 8 mm ist gebohrt (B1, Liste in Schneiden)' : `Alle ${n} Startbohrungen ⌀ 8 mm sind gebohrt (B1–B${n}, Liste in Schneiden)`),
      },
      open: (list: string) => `Offen: ${list}.`,
      startSim: 'Simulieren',
      start: 'Starten',
    },
  },

  /** Findings before a job runs (checks.ts): in the preview and the job panel. Numbers formatted. */
  checks: {
    noMoves: 'Der Job enthält keine Bewegungen.',
    notProbed: (n: number) => `Kontur ${n}: Zündung ohne vorheriges Antasten.`,
    /** All of them in one line (listFindings): Kerf can add the probes. */
    unprobedAll: (n: number) => `${n === 1 ? '1 Zündung' : `${n} Zündungen`} ohne Antasten. „Antasten einfügen“ im Schritt Job setzt es davor.`,
    thcOnAtTorchOff: (n: number) => `Kontur ${n}: THC ist beim Abschalten des Brenners noch an.`,
    noThc: 'Der Job schaltet einen THC ein. Im Maschinenprofil gibt es keinen: Der Brenner folgt dem Blech nicht.',
    torchOnAtEnd: 'Am Ende des Jobs ist der Brenner noch an (M5 fehlt).',
    /** Ohmic sensing: a file that sets the height after a probe in its own way. */
    foreignProbe: 'Die Datei tastet anders an als Kerf. Mit Ohmic Sensing ist die Höhe dann nicht sicher: in Optionen unter „Antasten“ ausschalten oder den Job in Kerf neu erzeugen.',
    arcAfterProbe: 'Bogen direkt nach dem Antasten, ohne X/Y davor: die Steuerung kann ihn ablehnen. Die Datei muss nach dem Antasten X/Y neu setzen (im CAM-Programm, Fehler 33).',
    tooBig: (w: string, h: string) => `Der Job ist ${w} × ${h} mm groß und passt nicht auf den Tisch.`,
    outOfTravel: (axis: string, lo: string, hi: string, min: string, max: string) =>
      `${axis} verlässt den Verfahrweg (${lo} … ${hi} mm, erlaubt ${min} … ${max}).`,
    thenZero: 'Nullpunkt X/Y neu setzen.',
    thenBigger: 'Der Job ist größer als der Tisch.',
    probeHere: 'An der Maschine den Brenner über das Blech fahren und „Z antasten“.',
    zTooHigh: (hi: string, room: string) => `Z-Nullpunkt liegt zu hoch: Der Job fährt auf Z ${hi} mm, über dem Nullpunkt ist nur Platz bis Z ${room} mm.`,
    zTooLow: (lo: string, room: string) => `Z-Nullpunkt liegt zu tief: Der Job fährt hinunter bis Z ${lo} mm, unter dem Nullpunkt ist nur Platz bis Z ${room} mm.`,
    innerLate: (inner: number, outer: number) =>
      `Kontur ${inner} liegt innerhalb von Kontur ${outer}, wird aber danach geschnitten. Das Teil kann sich vorher lösen.`,
    /**
     * A rapid over a part cut free (M13). `round`: Kerf's job goes round where there is room, here
     * there was none; `off`: Kerf's job with the detours switched off; `other`: a file from elsewhere.
     */
    rapidOverPart: (n: number, z: string, mode: 'round' | 'off' | 'other') =>
      `Ein Eilgang fährt auf ${z} mm über das Teil von Kontur ${n}, das schon frei ist${mode === 'round' ? ', für einen Umweg ist kein Platz' : ''}. Kippt es hoch, bleibt der Brenner hängen. ${
        mode === 'round'
          ? 'Teile weiter auseinander legen oder beim Lauf hinsehen.'
          : mode === 'off'
            ? 'Umwege sind aus: Schneiden › „Luft um geschnittene Teile“.'
            : 'Beim Lauf hinsehen.'
      }`,
    /** The checklist in the preview. */
    summary: {
      travel: 'Alle Bahnen im Verfahrweg',
      /** X/Y set, Z0 still at the top: Z is set by „Oberfläche antasten“ before the start. */
      travelXY: 'Alle Bahnen im Verfahrweg X/Y (Z erst nach dem Antasten)',
      fits: 'Job passt auf den Tisch (Nullpunkt noch nicht gesetzt)',
      process: 'Vor jedem Zünden Höhe gemessen, Höhenregelung vor Brenner aus beendet',
      order: 'Innenkonturen vor Außenkonturen',
      rapids: 'Kein Eilgang über geschnittene Teile',
    },
  },

  /** Problems reading or rewriting a program (program.ts, transform.ts); `code` is a G or M word. */
  jobProgram: {
    beyondAscii: 'Zeichen wie Umlaute außerhalb eines Kommentars; die Steuerung liest sie als Sofortbefehl',
    unreadable: 'Zeile nicht lesbar',
    unsupported: (code: string) => `${code} wird nicht unterstützt`,
    pause: (code: string) => `${code} hält das Programm an; im Job nicht unterstützt`,
    afterEnd: 'Zeile nach dem Programmende (M2/M30)',
    rapidTorchOn: 'Eilgang bei brennendem Brenner',
    g53Motion: 'G53 nur mit G0 oder G1',
    noFeed: 'Vorschub fehlt (F)',
    arcRadius: 'Bogen mit unmöglichem Radius',
    arcNoCentre: 'Bogen ohne I/J oder R',
    arcOff: (mm: string) => `Bogen endet nicht auf dem Kreis (${mm} mm daneben); die Steuerung lehnt ihn ab (error:33)`,
    rotateFixed: 'X/Y in Maschinen- oder Nullpunktbefehl; gedreht nicht möglich',
    rotateOneAxis: 'Nur X oder Y, bevor beide bekannt sind; gedreht nicht möglich',
    /** Why a rest job cannot be made. */
    rest: {
      first: 'Ab der ersten Kontur: den ganzen Job starten',
      noTorchOff: 'Vor dieser Kontur geht der Brenner nicht aus',
      noTravel: 'Keine Fahrt zwischen den Konturen gefunden',
      relative: 'Programm fährt relativ (G91); Fortsetzen nicht möglich',
      /** G-code comment on top of a rest job (the parentheses come from the caller). */
      head: (n: number, total: number) => `Kerf: Fortsetzung ab Kontur ${n} von ${total}`,
    },
    /** The sheet edge measurement. */
    edge: {
      tooClose: (d: string, min: number) => `Punkte zu nah beieinander (${d} mm, mindestens ${min} mm)`,
      notRight: 'Punkt 2 muss rechts von Punkt 1 liegen, an der Vorderkante.',
      tooSteep: (deg: string, max: number) =>
        `Kante steht ${deg}° schräg; mehr als ${max}° ist vermutlich falsch gemessen (Punkt 2 entlang der Vorderkante, rechts von Punkt 1).`,
    },
    /** "Antasten einfügen" (add-probes.ts). The comment goes into the G-code: ASCII only. */
    probe: {
      comment: 'Kerf: Blech antasten',
      refused: {
        relative: 'Die Datei fährt relativ (G91), wo sie zündet: Antasten kann Kerf dort nicht einfügen.',
        inch: 'Die Datei rechnet in Zoll (G20): Antasten kann Kerf nicht einfügen.',
        unknown: 'Vor einer Zündung steht nicht fest, wo der Brenner ist: Antasten kann Kerf nicht einfügen.',
        arc: 'Vor einer Zündung ist noch ein Bogen aktiv: Antasten kann Kerf nicht einfügen.',
        feed: 'Die Datei schneidet, bevor sie einen Vorschub (F) nennt: Antasten kann Kerf nicht einfügen.',
      },
    },
  },

  /** Under the preview (preview.ts) and in its picture (draw.ts). */
  jobPreview: {
    label: 'Vorschau des Jobs',
    moreErrors: (first: string, more: number) => `${first} (und ${more} ${more === 1 ? 'weiterer Fehler' : 'weitere Fehler'})`,
    watch: 'Bis zum Ende abspielen, dann gilt sie als angesehen.',
    watchPart: (seen: number, total: number) => `Bis zum Ende abspielen, dann gilt sie als angesehen (${seen} von ${total} Konturen gesehen).`,
    outside: 'außerhalb des Verfahrwegs',
    /** At the contour an interrupted job goes on with. */
    contour: (n: number) => `Kontur ${n}`,
    /** Under the picture while a job is interrupted. */
    legend: 'Grau: geschnitten · Orange: hier geht es weiter',
    /** On the work zero while it is locked. */
    zeroLocked: 'Ecke gesperrt',
  },

  /** Taking the sheet from Schneiden as the job (sheet-job.ts, take-sheet.ts). */
  sheetJob: {
    dropRest: (n: number) => `Die Fortsetzung ab Kontur ${n} verwerfen und die Tafel laden?`,
    endStop: (n: number) => `Der Job ist bei Kontur ${n} unterbrochen. Job beenden und die Tafel laden? Fortsetzen geht danach nicht mehr.`,
    replaceFile: (name: string) => `An der Maschine liegt „${name}“ aus einer Datei. Durch die Tafel ersetzen?`,
    material: (name: string, mm: string) => `${name} ${mm} mm`,
    parts: (n: number) => (n === 1 ? '1 Teil' : `${n} Teile`),
    busy: 'An der Maschine läuft gerade ein Job',
    ack: 'Hinweise erst bestätigen',
    noPlan: 'Kein Job berechnet',
  },
};
