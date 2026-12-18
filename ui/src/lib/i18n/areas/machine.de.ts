/** German texts for: Machine view, jog, zeroing, edge align, THC panel, console, G-code help, simulation view. Spread into de.ts; the English twin is machine.en.ts. */
export const machineDe = {
  /** Maschine: the view, the jog pad, zeroing and the sheet edge (MachineView, JogPad, EdgeAlign, zeroing). */
  machine: {
    /** `flow` and `inputs` only on narrow screens, where the side panel is the left column. */
    tabs: { flow: 'Ablauf', job: 'Job', thc: 'THC', inputs: 'Eingänge', console: 'Konsole', conn: 'Verbindung' },
    connectNow: 'Jetzt verbinden',
    /** The banner while an alarm holds the machine. */
    alarmNext: 'Erst Referenzfahrt, dann weiterarbeiten.',
    startLockText: 'Die Maschine kennt ihre Position noch nicht: Referenzfahrt an die Endschalter, oder entsperren ohne.',
    limits: (axes: string) => `Endschalter ${axes} melden „ausgelöst“: Referenzfahrt so nicht möglich, Verdrahtung prüfen.`,
    position: 'Position',
    /** Column heads of the position card. */
    work: 'Werkstück',
    mach: 'Maschine',
    /** The per-axis zero, folded under "Von Hand". */
    zero: 'Null setzen',
    manual: 'Achsen einzeln nullen',
    zeroAxis: (axis: string) => `${axis} hier auf null setzen`,
    probeZ: 'Z antasten',
    probingZ: 'Z wird angetastet …',
    /** In place of "Achsen einzeln nullen" while a job is interrupted. */
    zeroLocked: 'Nullen gesperrt',
    /** Console: a line Kerf did not send, and why. */
    notSent: (why: string) => `Nicht gesendet: ${why}`,
    /** The phase "Unterbrochen" (InterruptedCard): a job stopped or aborted with contours left. */
    interrupted: {
      label: 'Unterbrochen',
      alarmLabel: 'Alarm · Unterbrochen',
      /** The time the run ended; after Stopp with the word. */
      stoppedAt: (time: string) => `Stopp ${time}`,
      alarmAt: (time: string) => `Alarm ${time}`,
      at: (n: number, total: number) => `Bei Kontur ${n} von ${total}`,
      progress: (done: number, left: number) =>
        `${done === 0 ? 'Noch keine Kontur ist' : done === 1 ? '1 Kontur ist' : `${done} Konturen sind`} geschnitten, ${left === 1 ? '1 fehlt' : `${left} fehlen`} noch.`,
      keeps: 'Bleibt für die Fortsetzung',
      /** The same in one line, after an alarm (the homing needs the room). */
      keepsShort: 'Blech, Ecke, Job und Schnittdaten',
      sheet: 'Blech und Ecke links vorne',
      sheetNote: 'Blech nicht verschieben. Ecke ist gesperrt, bis der Job beendet ist.',
      jobData: 'Job und Schnittdaten',
      probes: 'Vor jeder Zündung wird neu angetastet.',
      noProbe: 'Der Job tastet nicht an: Z bleibt, wie es gesetzt ist.',
      homeDone: 'erledigt',
      homeAfter: (time: string) => `erledigt · nach dem Stopp, ${time}`,
      homeNow: 'jetzt dran',
      homeNote: 'Danach passt die Ecke wieder wie vorher.',
      /** After an alarm, beside the homing: `$X` only, to move off a limit switch. */
      unlock: 'Entsperren',
      unlockNote: 'Nur zum Wegfahren vom Endschalter, danach Referenzfahrt.',
      /** In the homing step while a limit switch still reports "triggered": the next thing to do. */
      unlockFirst: 'Erst entsperren und vom Schalter wegfahren.',
      limitHit: (axes: string) => `Endschalter ${axes} ausgelöst`,
      plasmaOff: 'Plasma ist aus',
      /** The run went on while Kerf was closed or reloaded: how it ended is unknown. */
      lostSight: 'Kerf wurde neu gestartet, während der Job lief',
      /** Under the resume buttons: what going on does. */
      resumeNote: 'Fährt zur Kontur, tastet an und zündet neu.',
      resumeNoteNoProbe: 'Fährt zur Kontur und zündet neu.',
      end: 'Job beenden …',
      endNote: '(fragt nach, gibt die Ecke frei)',
      endLabel: 'Job beenden bestätigen',
      endQuestion: 'Job beenden? Fortsetzen geht danach nicht mehr. Die Ecke wird frei: Fürs nächste Blech setzt du sie neu.',
      endYes: 'Job beenden',
      /** The stop happened on another machine than the one connected (or chosen) now. */
      onSimulator: 'Unterbrochen am Simulator',
      onController: (host: string) => `Unterbrochen an der Steuerung ${host}`,
      elsewhereNote: 'Fortsetzen geht nur dort. Mit dieser Maschine verbinden oder den Eintrag verwerfen.',
      discard: 'Eintrag verwerfen …',
      discardNote: '(fragt nach)',
      discardLabel: 'Eintrag verwerfen bestätigen',
      discardQuestion: 'Eintrag verwerfen? Der Job bleibt geladen, Fortsetzen geht danach nicht mehr. Die Ecke wird frei.',
      discardYes: 'Verwerfen',
      /** The browser storage refused the record (full). */
      notSaved: 'Unterbrechung nicht gespeichert: Der Browser-Speicher ist voll. Nach einem Neustart weiß Kerf nichts mehr davon.',
      /** After a restart: the sheet job cannot be made again, the sheet in Schneiden changed. */
      sheetChanged: 'Unterbrochenen Job verworfen: Die Tafel in Schneiden ist nicht mehr die, von der er stammt.',
    },
    inputs: 'Eingänge',
    limit: (axis: string) => `Endschalter ${axis}`,
    probe: 'Höhenfühler (Schwimmer)',
    hold: 'Feed-Hold-Taster',
    /** Short names on the folded inputs line: `X, Y aktiv`. */
    short: { probe: 'Schwimmer', hold: 'Halt' },
    active: 'aktiv',
    /** The folded inputs card when no input is on. */
    noneActive: 'keiner aktiv',
    jogCard: 'Fahren',
    /** Unlock without homing, beside "Referenzfahrt" while the machine is locked. */
    unlock: 'Nur entsperren',
    home: 'Referenzfahrt',
    testProbe: 'Schwimmer prüfen',
    /** Under "Schwimmer prüfen" in the inputs: a check, not a step. */
    testSub: 'Fährt runter bis der Schwimmer schaltet und wieder hoch, setzt nichts',
    moves: 'Maschine bewegt sich',
    /** Why jogging, zeroing or "Z antasten" is locked (jog.ts). */
    block: {
      notConnected: 'Nicht verbunden',
      job: 'Ein Job läuft',
      alarm: 'Erst entsperren oder Referenzfahrt',
      noData: 'Keine Daten von der Steuerung',
      notReady: 'Maschine ist nicht bereit',
      homeFirst: 'Erst Referenzfahrt',
      zBottom: 'Z steht ganz unten',
      aligning: 'Ausrichten läuft',
      /** Zeroing while a job is interrupted (phase.zeroLock). */
      interrupted: 'Ecke gesperrt, bis der Job beendet ist',
      /** The same while a rest job is loaded without an interruption (from the preview). */
      restLoaded: 'Ecke gesperrt, solange der Restjob geladen ist. „Ganzen Job laden“ gibt sie frei.',
    },
    /** The card "Ablauf" (WorkflowCard, setup.ts): every step from the homing to Start. */
    setup: {
      title: 'Ablauf',
      steps: {
        home: 'Referenzfahrt',
        job: 'Job laden',
        zero: 'Blechecke (X/Y)',
        zeroZ: 'Blechoberfläche (Z)',
        preview: 'Vorschau prüfen',
        frame: 'Umriss abfahren',
        thc: 'THC-Sollwert',
      },
      /** What the open step's button does, under its name. */
      sub: {
        home: 'Fährt an die Endschalter, damit die Maschine weiß, wo sie steht',
        job: 'Eine G-Code-Datei öffnen oder Teile auf der Tafel anordnen',
        zero: 'Brenner über die Blechecke fahren, dann „Nullpunkt X/Y“ tippen',
        zeroZ: 'Setzt Z0 auf das Blech, mit dem Schwimmer',
        preview: 'Im Simulator abspielen: stimmen Teile und Wege?',
        frame: 'Fährt den Umriss in sicherer Höhe ab: passt er aufs Blech?',
        thc: 'Der Job erwartet einen anderen Sollwert als der THC',
      },
      /** aria-label of a step: `Schritt 2 von 6: Job laden, offen`. */
      stepLabel: (n: number, total: number, name: string, state: string) => `Schritt ${n} von ${total}: ${name}, ${state}`,
      done: 'erledigt',
      setAt: (time: string) => `gesetzt ${time}`,
      open: 'offen',
      next: 'jetzt dran',
      /** An X/Y zero Kerf did not set after the homing (from before, or typed in the console). */
      old: 'von früher – neu setzen',
      /** An X/Y zero set while the machine was not homed. */
      unhomed: 'vor der Referenzfahrt gesetzt – neu setzen',
      /** "Umriss abfahren": offered, Start does not wait for it. */
      optional: 'optional',
      /** A zero to set again, on a folded later step (the open step says why). */
      oldShort: 'alt',
      /** An X/Y zero a cut used since. */
      cut: 'schon geschnitten – neu setzen',
      probing: 'wird angetastet …',
      /** Preview, outline and THC without a job. */
      needJob: 'Erst Job laden',
      /** The preview was played. */
      seen: 'angesehen',
      /** Step 1 while locked with triggered limit switches. */
      check: 'prüfen',
      limits: (axes: string) => `Endschalter ${axes} ausgelöst – Verkabelung prüfen`,
      showInputs: 'Eingänge zeigen',
      /** The quiet button of a done step. */
      again: 'Nochmal',
      hide: 'Zuklappen',
      /** Buttons of the steps job, preview, outline and THC. */
      openFile: 'Datei öffnen',
      /** To Schneiden, while the sheet has no parts. */
      arrange: 'Teile anordnen',
      view: 'Ansehen',
      trace: 'Abfahren',
      thcTab: 'Zum THC',
      /** Under the buttons of "Job laden". */
      fileHint: 'Fertige Programme, etwa aus Fusion (Plasma-Post), mit „Datei öffnen“ laden',
      /** The line under Start while steps are open: `Noch offen: Umriss abfahren`. */
      openLeft: (names: string) => `Noch offen: ${names}`,
      /** More than two open: the list above names them. */
      openCount: (n: number) => `Noch ${n} Schritte offen`,
    },
    jog: {
      steps: 'Schrittweite',
      move: (key: string) => `${key} fahren`,
      /** On the key while a held jog runs. */
      moving: 'fährt',
      hint: 'Tippen: ein Schritt · Halten: Dauerfahrt',
    },
    /** Notices of "Null", "Nullpunkt X/Y" and "Z antasten" (zeroing, zero-undo.ts). */
    zeroing: {
      /** Joins the last two axes: `X und Y`. */
      and: 'und',
      done: (axes: string) => `${axes} auf null gesetzt.`,
      refused: (axes: string) => `Nullpunkt ${axes} nicht übernommen. Meldung in der Konsole prüfen.`,
      probed: 'Z auf Blechoberfläche gesetzt.',
      probeFailed: (why: string) => `Z antasten abgebrochen${why ? ` (${why})` : ''}. Z-Nullpunkt prüfen.`,
      notUndone: (why: string) => `Nicht zurückgenommen: ${why}.`,
      oldNotTaken: 'Alter Nullpunkt nicht übernommen. Nullpunkt prüfen.',
      /** Why the undo cannot be done now (after "Nicht zurückgenommen:"). */
      undoBlock: {
        session: 'die Verbindung wurde inzwischen neu aufgebaut',
        job: 'inzwischen lief ein Job',
        idle: 'die Maschine muss stehen',
        changed: 'der Nullpunkt wurde inzwischen geändert',
      },
    },
    /** "Blech ausrichten": zero X/Y on the corner, the rotation from a second point on the edge. */
    edge: {
      zeroXY: 'Nullpunkt X/Y',
      align: 'Blech ausrichten',
      rotated: 'Gedreht',
      ccw: 'gegen Uhrzeigersinn',
      cw: 'im Uhrzeigersinn',
      clearLabel: 'Drehung löschen',
      clear: 'Löschen',
      flow: 'Blechkante ausrichten',
      step: (n: number) => `Blechkante · Schritt ${n} von 2`,
      step1: (fine: string) =>
        `Brenner genau auf die Blechecke unten links fahren (zum Schluss mit ${fine} mm). Punkt 1 wird zum Nullpunkt X/Y.`,
      step2: (min: number) =>
        `Entlang der unteren Kante nach rechts, bis der Brenner wieder genau auf der Kante steht. Mindestens ${min} mm, besser 300 mm.`,
      distance: 'Abstand zu Punkt 1:',
      tooClose: 'noch zu nah',
      point1: 'Punkt 1 setzen',
      point2: 'Punkt 2 setzen',
    },
    /** machine.error when the backend reports the link closed. */
    lost: (why: string) => `Verbindung getrennt: ${why}`,
  },

  /** Maschine › THC (ThcPanel, thc.svelte.ts). */
  thcPanel: {
    connecting: 'Verbinde mit dem THC …',
    notConnected: 'THC nicht verbunden',
    machineFirst: 'Zuerst die Maschine verbinden.',
    noAnswer: 'Keine Antwort vom THC. Neuer Versuch alle 5 s.',
    stillRegulates: 'Der THC regelt trotzdem weiter. Kerf zeigt nur keine Spannung an und kann nichts einstellen.',
    connectNow: 'Jetzt verbinden',
    arcVolts: 'Lichtbogenspannung',
    noArc: 'kein Lichtbogen',
    noData: 'Keine Daten vom THC',
    target: 'Soll',
    offset: 'Korrektur',
    enable: 'Freigabe',
    on: 'an',
    off: 'aus',
    wifi: 'WLAN',
    settings: 'Einstellungen',
    notRead: 'Einstellungen nicht gelesen',
    lockFault: 'Gesperrt, THC meldet Störung',
    lockCut: 'Gesperrt, Schnitt läuft',
    lockJob: 'Gesperrt, Job läuft',
    unreadable: (why: string) => `Einstellungen nicht lesbar: ${why}`,
    reload: 'Neu lesen',
    targetVolts: 'Soll-Spannung',
    /** aria-labels of − and +, e.g. "0,5 V weniger". */
    less: (step: string, unit: string) => `${step} ${unit} weniger`,
    more: (step: string, unit: string) => `${step} ${unit} mehr`,
    pierceWait: 'THC wartet nach dem Zünden',
    pierceWaitSub: 'dann regelt er die Höhe',
    sending: 'Wird gesendet …',
    send: 'Am THC übernehmen',
    changed: 'Geändert, noch nicht am THC',
    unchanged: 'Keine Änderung',
    address: 'Adresse des THC',
    save: 'Speichern',
    simulated: 'THC im Simulator, kein echtes Gerät angeschlossen.',
    /** thc.set() refused by Kerf itself. */
    onlyWhenOff: 'Nur möglich, solange der THC aus ist und kein Job läuft',
  },

  /** Maschine › Konsole, the command picker and the G-code help (gcode-help.ts). */
  console: {
    locked: 'Während der Job läuft, ist die Eingabe gesperrt.',
    close: 'Schließen',
    commands: 'Befehle',
    empty: 'Noch keine Meldungen. Unter „Befehle“ stehen die häufigsten Befehle mit Erklärung.',
    suggestions: 'Vorschläge',
    /** Read out before a suggestion that moves the machine. */
    moves: 'Maschine bewegt sich:',
    command: 'Befehl',
    placeholder: 'Befehl eingeben',
    send: 'Senden',
    groupsLabel: 'Befehlsgruppen',
    groups: { machine: 'Maschine', zero: 'Nullpunkt', jog: 'Fahren', query: 'Abfragen' },
    /** The tag beside a command that does more than report. */
    risk: { moves: 'Maschine bewegt sich', offset: 'setzt Nullpunkt', mode: 'ändert Modus' },
    /** The catalogue; the G-code itself is in gcode-help.ts. */
    cmd: {
      unlock: { label: 'Entsperren', hint: 'Hebt die Sperre nach dem Einschalten oder einem Alarm auf, ohne zu fahren.' },
      home: { label: 'Referenzfahrt (alle Achsen)', hint: 'Fährt alle Achsen an ihre Endschalter, danach kennt die Steuerung die echte Position.' },
      homeZ: { label: 'Referenzfahrt nur Z', hint: 'Fährt nur Z nach oben an den Endschalter.' },
      torchOff: { label: 'Brenner aus', hint: 'Schaltet den Brenner ab, falls er noch an ist.' },
      zeroXY: { label: 'Werkstück-Nullpunkt X/Y hier', hint: 'Die aktuelle Brennerposition wird zur Ecke X 0 / Y 0 des Werkstücks (G54).' },
      zeroZ: { label: 'Z-Nullpunkt hier', hint: 'Die aktuelle Höhe wird zu Z 0 (Blechoberfläche).' },
      probe: { label: 'Blech antasten', hint: 'Senkt Z langsam, bis der Schwimmer das Blech meldet, höchstens bis 10 mm unter den Z-Nullpunkt.' },
      zUp: { label: 'Z ganz nach oben', hint: 'Fährt Z im Eilgang auf die oberste Maschinenposition. Sicher vor jeder X/Y-Fahrt.' },
      toZero: { label: 'Zum Werkstück-Nullpunkt', hint: 'Fährt im Eilgang zu X 0 / Y 0 des Werkstücks. Vorher Z hochfahren.' },
      relative: { label: 'Relativ fahren', hint: 'Fährt um den angegebenen Weg von der aktuellen Position aus. Werte vor dem Senden anpassen.' },
      absolute: { label: 'Absolute Werte', hint: 'Folgende Koordinaten gelten ab dem Nullpunkt (Normalzustand).' },
      modes: { label: 'Aktive Einstellungen', hint: 'Zeigt die aktiven Modi, z. B. absolut/relativ, Einheit, Werkstück-Koordinatensystem.' },
      offsets: { label: 'Gespeicherte Nullpunkte', hint: 'Listet die Werkstück-Nullpunkte G54 bis G59 und den letzten Antastpunkt.' },
      version: { label: 'Firmware-Version', hint: 'Zeigt Version und Bauart der Steuerung.' },
      config: { label: 'Konfiguration anzeigen', hint: 'Gibt die aktive config.yaml der Steuerung in der Konsole aus.' },
    },
    /** A typed line in words; the parts are joined with commas, the first letter made capital. */
    explain: {
      badFormat: 'Unbekanntes Format – die Steuerung wird das wohl ablehnen.',
      unknown: 'Kein bekannter Befehl – ohne Gewähr senden.',
      absolute: 'absolute Werte',
      relative: 'relative Werte (ab aktueller Position)',
      machineCoords: 'in Maschinenkoordinaten',
      torchOn: 'Brenner EIN',
      torchOff: 'Brenner aus',
      setZero: (target: string) => `Werkstück-Nullpunkt so setzen, dass hier ${target} gilt`,
      setZeroNoAxis: 'Nullpunkt setzen (ohne Achse wirkungslos)',
      probe: (target: string) => `antasten Richtung ${target} bis der Schwimmer schaltet`,
      rapid: (target: string) => `Eilgang nach ${target}`,
      feed: (target: string) => `Vorschub nach ${target}`,
      move: (target: string) => `Bewegung nach ${target} im zuletzt aktiven Modus`,
      dwell: (s: string) => `warten ${s} s`,
      jog: (text: string) => `Jog-Fahrt: ${text}`,
      home: 'Referenzfahrt.',
      system: 'Systembefehl der Steuerung ($-Befehl).',
    },
  },

  /** The job preview (SimulationView). */
  sim: {
    noJob: 'Kein Job geladen.',
    toMachine: 'Zur Maschine',
    toSheet: '‹ Zur Tafel',
    back: '‹ Zurück',
    resumedFrom: (n: number) => `Fortsetzung ab Kontur ${n}`,
    contours: (n: number) => (n === 1 ? '1 Kontur' : `${n} Konturen`),
    rotated: (deg: string) => `gedreht ${deg}°`,
    exact: 'gezeigt wird genau das Programm, das die Maschine bekommt',
    errors: (n: number) => `${n} Fehler`,
    hints: (n: number) => (n === 1 ? '1 Hinweis' : `${n} Hinweise`),
    preview: 'Vorschau des Jobs',
    legend: 'Legende',
    cutBefore: 'schon geschnitten',
    cut: 'geschnitten',
    torchOn: 'Brenner an',
    open: 'offen',
    rapid: 'Eilgang',
    pierce: 'Zündpunkt',
    now: 'Jetzt',
    contour: (n: number, total: number) => `Kontur ${n} / ${total}`,
    beforeFirst: 'Vor der ersten Kontur',
    on: 'an',
    off: 'aus',
    /** What the head does at the playhead. */
    phase: {
      done: 'Fertig',
      dwell: 'Durchstechen (Verweilzeit)',
      resumeLeadIn: 'Anfahrt für die Fortsetzung',
      rapid: 'Eilgang, Brenner aus',
      probe: 'Antasten',
      travel: 'Fahren, Brenner aus',
      cut: 'Schneiden',
      cutHeight: 'Auf Schnitthöhe',
    },
    resumeAt: (n: number) => `Ab Kontur ${n} fortsetzen`,
    resumeNote: 'Lädt den Job ab dieser Kontur, mit Antasten und Zünden wie im Original.',
    checks: 'Prüfungen',
    line: (n: number) => `(Zeile ${n})`,
    next: 'Nächster Schritt',
    onToMachine: 'Weiter zur Maschine',
    toZeroXY: 'Zur Maschine, Nullpunkt X/Y setzen',
    toZeroZ: 'Zur Maschine, Z antasten',
    backToSheet: 'Zurück zur Tafel',
    playLabel: 'Vorschau abspielen',
    pauseLabel: 'Vorschau anhalten',
    pause: '❚❚ Anhalten',
    again: '▶ Nochmal',
    play: '▶ Abspielen',
    zProfile: 'Z-Verlauf über die Zeit',
    zHeight: 'Höhe Z (mm)',
    time: 'Zeitpunkt der Vorschau',
    speed: 'Tempo',
  },

  /** Part names of the sample sheet (`?demo`) and the test job's file name (`?job`), browser preview only. */
  demoParts: {
    testJob: 'Testplatte_50x50.nc',
    basePlate: 'Fußplatte',
    flange: 'Flansch DN80',
    gusset: 'Knotenblech',
    ring: 'Ring',
  },
};
