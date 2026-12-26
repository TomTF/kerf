/** German texts for: Machine view, jog, zeroing, edge align, THC panel, console, G-code help, simulation view. Spread into de.ts; the English twin is en/machine.ts. */
import { fittedDe as fitted, type Fitting } from '../fitting';

export const machine = {
  /** Maschine: the view, the jog pad, zeroing and the sheet edge (MachineView, JogPad, EdgeAlign, zeroing). */
  machine: {
    /** `flow` and `inputs` only on narrow screens, where the side panel is the left column. */
    tabs: { flow: 'Ablauf', job: 'Job', thc: 'THC', inputs: 'Eingänge', console: 'Konsole' },
    connectNow: 'Jetzt verbinden',
    /** The banner while an alarm holds the machine. */
    alarmNext: 'Erst Referenzfahrt, dann weiterarbeiten.',
    startLockText: 'Die Maschine kennt ihre Position noch nicht: Referenzfahrt an die Endschalter, oder entsperren ohne.',
    limits: (axes: string) => `Endschalter ${axes} melden „ausgelöst“: Referenzfahrt so nicht möglich, Verdrahtung prüfen.`,
    position: 'Position',
    /**
     * The tools for checking and fault finding (D1): one quiet button above the position opens them
     * as a page over the steps (while a job runs, beside the run display).
     */
    tools: {
      open: 'THC · Eingänge · Konsole',
      title: 'THC, Eingänge und Konsole',
      openNoThc: 'Eingänge · Konsole',
      titleNoThc: 'Eingänge und Konsole',
      close: 'Schließen',
    },
    /** Under the large position values: what they are. */
    workUnit: 'mm · Werkstück',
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
      /** Neither contact after a probe (ohmic sensing): nothing was ignited there. */
      noContact: 'Kein Kontakt beim Antasten, nicht gezündet.',
      noContactNow: 'Brenner hochfahren, Ring, Leitung und Schwimmer prüfen, dann testen.',
      /** What "Antasten testen" found since. */
      tested: { ohmic: 'Test in Ordnung: Ohmic hat geschaltet.', float: 'Nur der Schwimmer hat geschaltet. Der Job nimmt dann dessen Höhe.' },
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
    short: { probe: 'Schwimmer', ohmic: 'Ohmic', hold: 'Halt' },
    active: 'aktiv',
    jogCard: 'Fahren',
    /** Unlock without homing, beside "Referenzfahrt" while the machine is locked. */
    unlock: 'Nur entsperren',
    home: 'Referenzfahrt',
    testProbe: 'Schwimmer prüfen',
    /** The ohmic contact among the inputs, on a machine that has it. */
    ohmic: 'Ohmic-Kontakt (Kappe)',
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
      /** Under "Weitere Teile aus diesem Blech" while the sheet has locked areas (S1). */
      usedLocked: 'Ecke und Winkel gesperrt: die gesperrten Flächen gelten nur mit ihnen. „Neues Blech …“ in Schneiden gibt sie frei.',
    },
    /** The phase Einrichten (WorkflowCard, setup.ts): four steps from the homing to Start. */
    setup: {
      title: 'Einrichten',
      /** The card's title while it asks before the start. */
      startTitle: 'Starten',
      /** Beside "Starten" when the target is the simulator. */
      simAside: 'Simulator',
      /** Beside the title: `2 von 4 erledigt`. */
      count: (done: number, total: number) => `${done} von ${total} erledigt`,
      steps: {
        home: 'Referenzfahrt',
        job: 'Job',
        sheet: 'Blech',
        thc: 'Schneidspannung',
      },
      /** The points of the step "Blech". */
      parts: {
        corner: 'Ecke links vorne',
        surface: 'Oberfläche antasten',
        outline: 'Umriss abfahren',
      },
      /** What the open step's button does, under its name. */
      sub: {
        home: 'Fährt an die Endschalter, damit die Maschine weiß, wo sie steht',
        /** Before a homing: what to look at first. */
        homeFirst: 'Tisch frei? Brenner oben? Dann an die Endschalter fahren, damit die Maschine weiß, wo sie steht.',
        job: 'Eine G-Code-Datei öffnen oder Teile in Schneiden anordnen',
        preview: 'Im Simulator abspielen: stimmen Teile und Wege?',
        surface: 'tippt aufs Blech, damit die Höhe stimmt',
      },
      /** aria-label of a step: `Schritt 2 von 4: Job, offen`. */
      stepLabel: (n: number, total: number, name: string, state: string) => `Schritt ${n} von ${total}: ${name}, ${state}`,
      done: 'erledigt',
      doneAt: (time: string) => `erledigt ${time}`,
      setAt: (time: string) => `gesetzt ${time}`,
      cornerAt: (time: string) => `Ecke ${time}`,
      open: 'offen',
      next: 'jetzt dran',
      /** An X/Y zero Kerf did not set after the homing (from before, or typed in the console). */
      old: 'alter Nullpunkt der Steuerung – neu setzen',
      /** An X/Y zero set while the machine was not homed. */
      unhomed: 'vor der Referenzfahrt gesetzt – neu setzen',
      /** An X/Y zero a cut used since. */
      cut: 'schon geschnitten – neu setzen',
      probing: 'wird angetastet …',
      /** A later step while the job is not done yet. */
      needJob: 'erst Job',
      /** Step 1 while locked with triggered limit switches. */
      check: 'prüfen',
      limits: (axes: string) => `Endschalter ${axes} ausgelöst – Verkabelung prüfen`,
      showInputs: 'Eingänge zeigen',
      /** The quiet button of a done row (Nochmal antasten). */
      again: 'Nochmal',
      /** The job step. */
      openFile: 'Datei öffnen',
      /** To Schneiden, while the sheet there has no parts. */
      arrange: 'Teile anordnen',
      /** Another job, beside the loaded one. */
      other: 'Anderer Job',
      viewPreview: 'Vorschau ansehen',
      previewOpen: 'Vorschau ansehen',
      previewSeen: 'Vorschau ✓',
      view: 'Ansehen',
      /** Under the buttons of the job step. */
      fileHint: 'Fertige Programme, etwa aus Fusion (Plasma-Post), mit „Datei öffnen“ laden',
      /** The job step while pierces lack a probe (amber: Kerf can add it). */
      unprobed: (n: number) => (n === 1 ? '1 Zündung ohne Antasten' : `${n} Zündungen ohne Antasten`),
      /** The box of a file that ignites without probing (M4): the finding and its fix together. */
      probeBox: {
        title: 'Kann nicht starten:',
        what: 'zündet ohne Antasten',
        text: (n: number) =>
          `Der Brenner würde ${n === 1 ? 'einmal' : `${n}-mal`} zünden, ohne die Blechhöhe zu messen. Kerf setzt das Antasten davor, deine Datei bleibt, wie sie ist.`,
        fix: 'Antasten einfügen',
        or: 'Oder die Zeichnung als DXF oder SVG speichern und in Zeichnen öffnen.',
        added: (n: number, mm: string) =>
          `Antasten vor ${n === 1 ? '1 Zündung' : `${n} Zündungen`} eingefügt, es sucht bis ${mm} mm unter dem Nullpunkt. Die Datei selbst ist unverändert.`,
      },
      /** The sheet step: how to find the corner, in three parts (the middle one bold). */
      how: { a: 'Brenner über die ', b: 'Ecke links vorne', c: ' fahren.' },
      /** The same with a laser on the torch. */
      howLaser: { a: 'Laserkreuz auf die ', b: 'Ecke links vorne', c: ' fahren.' },
      /** Under the sentence for a job that starts at the sheet edge. */
      edgeCorner: 'Der Brenner zündet über der Blechkante: die Ecke genau treffen, die Kanten müssen gerade und sauber sein.',
      tilted: 'Liegt das Blech schief?',
      alignLink: 'Ausrichten ›',
      align: 'Ausrichten',
      cornerHere: 'Ecke hier',
      probe: 'Antasten',
      trace: 'Abfahren',
      straight: 'liegt gerade',
      turned: (deg: string) => `gedreht ${deg}°`,
      /** A point that comes after the one to do now. */
      later: 'danach',
      optionalOutline: 'wahlweise, Brenner aus',
      optionalOutlineLaser: 'wahlweise, mit dem Laserkreuz',
      recommended: 'empfohlen bei schiefem Blech',
      /** The corner or surface puts the job outside the travel (the note says where). */
      travel: 'passt nicht in den Verfahrweg',
      /** A line of the job cannot be turned with the sheet (the note says which). */
      turnFails: 'Job lässt sich nicht drehen',
      /** The sheet picture, read out. */
      picture: 'Blech mit Job, Ecke links vorne markiert',
      pictureZero: 'Ecke links vorne',
      pictureZeroShort: 'Ecke',
      /** The step "Schneidspannung" (rule 4: plain words, the effect in one line). */
      thcNow: (v: string) => `eingestellt ${v} V`,
      thcSame: (v: string) => `${v} V wie im Job`,
      thcSet: (v: string) => `Auf ${v} V`,
      thcWhy: (v: string) => `Job will ${v} V. Damit hält der THC die Höhe.`,
      /** The job uses the THC, the THC is away: cut without it only after asking. */
      thcOff: 'THC nicht verbunden',
      thcWithout: 'ohne Verbindung zum THC',
      withoutThc: 'Ohne Verbindung schneiden',
      withoutAsk:
        'Kerf sieht den THC nicht. Ist er eingeschaltet, regelt er mit seinem letzten Sollwert, sonst gar nicht: dann folgt der Brenner dem Blech nicht. Trotzdem schneiden?',
      withoutYes: 'Trotzdem schneiden',
      /** The squeezed done steps (Design-Konzept 4a "Platz"): `Referenzfahrt, Job ✓`. */
      doneList: (names: string) => `${names} ✓`,
      showDone: 'Aufklappen',
      laterList: (names: string) => `Danach: ${names}`,
      /** Start locked: the file must be fixed first. */
      fileBad: 'Datei hat einen Fehler',
      /** Start while steps are open, named: `noch offen: Blech, Schneidspannung ›` (more: `… +1`). */
      openSteps: (names: string) => `noch offen: ${names} ›`,
      /** Start locked: no work offset reported yet. */
      noWco: 'Nullpunkt noch unbekannt',
      /** The sheet after "Nächstes Blech, gleicher Anschlag" (Fertig, M8). */
      sameStop: 'gleicher Anschlag',
      /** The sheet after "Weitere Teile aus diesem Blech" (S1): corner and surface stay. */
      sameSheet: 'gleiches Blech, Teile daneben',
      /** The job step while the job that was cut is still loaded after "Weitere Teile". */
      cutAgain: 'schon geschnitten – neue Teile aus Schneiden holen',
      /** The box in the job step for it (rule 3). */
      cutAgainBox: 'Dieser Job ist auf dem Blech schon geschnitten. Von vorn schneidet er dieselbe Stelle noch einmal.',
      cutAgainFix: 'Weitere Teile anordnen',
      /** The job step when the loaded job cuts into a locked area of the sheet (S1). */
      onUsed: 'Job schneidet in gesperrte Fläche',
      /** The same once the corner or the angle is new since the areas were cut. */
      usedMoved: 'Ecke/Winkel neu: gesperrte Flächen stimmen nicht mehr',
      /** The box in the job step for both. */
      onUsedBox: 'Auf diesem Blech ist dort schon geschnitten. In Schneiden die Teile neu anordnen oder die Fläche freigeben.',
      usedMovedBox: 'Ecke oder Winkel sind seit dem Schnitt neu: die gesperrten Flächen liegen nicht mehr dort, wo geschnitten wurde. In Schneiden „Neues Blech …“ wählen oder die Flächen freigeben.',
      usedFix: 'Gesperrte Flächen ansehen',
    },
    /** The phase Fertig (FinishedCard, M3): the run in one line, the ways on, the cut. */
    /** "Nur Löcher" at the machine (6b, M10, M10b): the step "Teil" for a hole pattern. */
    part: {
      /** Under a locked button while the controller takes a new zero (at most a few seconds). */
      zeroWait: 'wird übernommen …',
      step: 'Teil',
      /** The same texts for a machine without a laser crosshair (profile/words.ts puts them in place). */
      torch: {
        how: 'Brennerspitze auf den Bezug fahren (magenta im Bild rechts).',
        later: 'Danach: Löcher mit dem Brenner abfahren (empfohlen), dann Oberfläche antasten.',
        unknown: 'Kerf kennt den Umriss des Teils nicht. Der Brenner fährt jedes Loch an, ohne zu zünden: so siehst du, ob alle auf dem Teil liegen.',
        tour: 'Löcher mit dem Brenner abfahren',
        touring: 'Brenner fährt die Löcher ab …',
        alignHow: 'Brennerspitze weiter rechts an die Kante vorne fahren, dann „Punkt 2 hier“.',
        outside: (n: number) => `Loch ${n} liegt für den Brenner außerhalb des Verfahrwegs`,
        isCross: 'Bezug = Brennerspitze',
        noLaser: 'Gemessen mit der Brennerspitze',
      },
      /** M10: where the laser crosshair goes, by how the reference was chosen in the sketch. */
      how: 'Laserkreuz auf den Bezug fahren (magenta im Bild rechts).',
      refHere: 'Bezug hier',
      ref: 'Bezug',
      refAt: (at: string) => `Bezug ${at}`,
      again: 'Neu setzen',
      refFirst: 'erst Bezug',
      later: 'Danach: Löcher mit dem Laser abfahren (empfohlen), dann Oberfläche antasten.',
      laterOnly: 'Danach: Oberfläche antasten',
      unknown: 'Kerf kennt den Umriss des Teils nicht. Der Laser fährt jedes Loch an: so siehst du, ob alle auf dem Teil liegen.',
      tour: 'Löcher mit dem Laser abfahren',
      tourName: 'Löcher abfahren',
      touring: 'Laser fährt die Löcher ab …',
      touredAt: (at: string) => `abgefahren ${at}`,
      tourAgain: 'Nochmal',
      skip: 'Ohne Abfahren weiter',
      skipped: 'nicht abgefahren',
      firstToured: 'beim ersten Teil abgefahren',
      align: 'Ausrichten',
      alignHow: 'Laserkreuz weiter rechts an die Kante vorne fahren, dann „Punkt 2 hier“.',
      point2: 'Punkt 2 hier',
      tilt: (deg: string, ccw: boolean) => `Teil liegt ${deg}° schief, ${ccw ? 'gegen den' : 'im'} Uhrzeigersinn gedreht.`,
      tiltMore: 'Mehr als üblich: Liegen beide Punkte an der Kante vorne?',
      surfaceWhere: 'Antasten auf dem Schenkel, in dem die Löcher liegen.',
      probeAtHole: 'Am ersten Loch antasten',
      probeOutside: 'Das erste Loch liegt für den Brenner außerhalb des Verfahrwegs',
      outside: (n: number) => `Loch ${n} liegt für das Laserkreuz außerhalb des Verfahrwegs`,
      alignCornerOnly: 'Ausrichten geht nur mit Bezug an der Ecke.',
      /** The job tab (M10, M10b). */
      target: 'Bezug: hierhin',
      isCross: 'Bezug = Laserkreuz',
      facts: (n: number, time: string) => `${n === 1 ? '1 Loch' : `${n} Löcher`} · ${time}`,
      zeroNote: 'Der Bezug wird der Nullpunkt. Liegt das Teil schief, danach „Ausrichten“: zweiter Punkt an der Kante vorne.',
      zeroSet: 'Nullpunkt ist der Bezug. Liegt das Teil schief, nimm „Ausrichten“: zweiter Punkt an derselben Kante.',
      laser: 'Gemessen mit Laserkreuz · Kerf rechnet den Versatz zum Brenner ein',
      noLaser: 'Kein Laserversatz eingestellt: Kerf nimmt das Laserkreuz als Brennermitte',
      change: 'Ändern',
      /** The start confirmation: Start names what it skips (rule 7). */
      notToured: 'Löcher nicht abgefahren',
      notTouredNote: 'Ob alle Löcher auf dem Teil liegen, zeigt nur das Abfahren.',
      startAnyway: 'Ohne Abfahren starten',
      setWithout: (v: string) => `Auf ${v} V setzen und ohne Abfahren starten`,
      keepWithout: (v: string) => `Mit ${v} V ohne Abfahren starten`,
      firstPart: 'Löcher beim ersten Teil abgefahren',
      /** Fertig. */
      holesIn: (n: number, time: string) => `${n === 1 ? '1 Loch' : `${n} Löcher`} in ${time}`,
      holesCut: (n: number) => (n === 1 ? '1 Loch geschnitten' : `${n} Löcher geschnitten`),
      next: 'Nächstes Teil',
      nextSub: 'Gleicher Job. Das nächste Teil hinlegen, Bezug neu setzen.',
      other: 'Anderes Lochbild',
    },
    finished: {
      label: 'Fertig',
      /** `27 Konturen in 3:12`. */
      title: (n: number, time: string) => `${n === 1 ? '1 Kontur' : `${n} Konturen`} in ${time}`,
      ways: 'Wie geht es weiter?',
      next: 'Nächstes Blech, gleicher Anschlag',
      nextSub: 'Neues Blech an denselben Anschlag legen. Ecke und Vorschau bleiben.',
      more: 'Weitere Teile aus diesem Blech',
      /** After "Weitere Teile": the cut parts are locked in Schneiden (S1). */
      locked: (n: number) =>
        n === 1 ? '1 geschnittenes Teil ist gesperrt, neue Teile kommen daneben.' : `${n} geschnittene Teile sind gesperrt, neue Teile kommen daneben.`,
      /** The notice's action: the parts just cut once more, arranged beside them. */
      again: 'Dieselben noch einmal',
      againNotFit: (n: number) => (n === 1 ? '1 Teil passt nicht mehr daneben.' : `${n} Teile passen nicht mehr daneben.`),
      againDone: 'Dieselben Teile neben die geschnittenen gelegt.',
      fresh: 'Neues Blech einrichten',
      rate: 'Wie war der Schnitt?',
      /** The cut edge pictures, in the order of the tiles (finish.ts RATINGS). */
      ratings: { good: 'Gut', drossBelow: 'Bart unten', drossAbove: 'Bart oben', bevel: 'Kante schräg', notThrough: 'Nicht durch' },
      /** Before the override, which follows in bold: `Vorschub lief zuletzt auf 90 %.` */
      feedRan: 'Vorschub lief zuletzt auf',
      /** After the override when it changed after the first contour: `(ab Kontur 7)`. */
      feedFrom: (n: number) => `(ab Kontur ${n})`,
      /** The button: the run's feed into the cut data of the material. */
      /** The override is in the sentence above it. */
      remember: (name: string) => `Für ${name} merken`,
      rememberLabel: (feed: string, name: string) => `Vorschub ${feed} mm/min in die Schnittdaten von ${name} übernehmen`,
      saved: 'Gespeichert ✓',
      /** The loaded job was made again with the new feed, the override is back at 100 %. */
      savedJob: 'Job mit neuem Vorschub, Regler auf 100 %',
      /** "Rückgängig" without a live link: the cut data go back, the job keeps the new feed. */
      undoKeptJob: 'Schnittdaten zurückgenommen. Der geladene Job behält den neuen Vorschub, der Regler bleibt auf 100 %.',
      /** A file from elsewhere names no material Kerf knows: where to change it instead. */
      noMaterial: 'Die Datei kommt nicht aus Kerf: den Vorschub im CAM-Programm ändern.',
      /** A Kerf job whose material is no longer in the cut table. */
      noEntry: (name: string) => `${name} steht nicht mehr in der Schnitttabelle: den Vorschub in Schneiden von Hand eintragen.`,
      /** A rating other than "Gut" for another material than the one chosen in Schneiden. */
      otherMaterial: (cut: string, chosen: string) =>
        `Der Schnitt lief mit ${cut}, in Schneiden ist ${chosen} gewählt. Dort ${cut} wählen, um die Schnittdaten anzupassen.`,
      /** A rating other than "Gut" for a file from elsewhere. */
      noCutData: 'Die Datei kommt nicht aus Kerf: die Schnittdaten im CAM-Programm anpassen.',
    },
    /** The start dialog of the next sheet (M8): plain words, no machine coordinates. */
    nextSheet: {
      title: 'Nächstes Blech starten',
      labels: { job: 'Job', sheet: 'Blech', height: 'Höhe', thc: 'Schneidspannung', thcState: 'THC', feed: 'Vorschub' },
      job: (name: string, n: number, time: string) => `${name} · ${n === 1 ? '1 Kontur' : `${n} Konturen`} · ${time}`,
      sheet: (time: string, turn: string) => `Ecke wie beim letzten Blech (gesetzt ${time}), ${turn}`,
      noCorner: 'Ecke nicht von Kerf gesetzt: im Schritt Blech setzen',
      probesAll: 'wird vor jeder Zündung neu angetastet',
      probeFirst: 'Der Job tastet nicht vor jeder Zündung an: erst Oberfläche antasten',
      thcSame: (v: string) => `${v} V, wie im Job`,
      thcDiffers: (set: string, job: string) => `THC steht auf ${set} V, der Job braucht ${job} V`,
      thcOff: 'THC nicht verbunden: im Schritt Schneidspannung entscheiden',
      /** The feed override is still off 100 % from the last run. */
      feedOff: (pct: number) => `Vorschub steht auf ${pct} %`,
      /** The same in the dialog's row "Vorschub". */
      feedOffRow: (pct: number) => `steht auf ${pct} %`,
      feedReset: 'Auf 100 %',
      /** "Starten" after a rest job: the whole job, loaded again, cannot start as it is. */
      wholeNotReady: 'Der ganze Job lässt sich so nicht starten: in Einrichten steht, was fehlt.',
      confirm: 'Das neue Blech liegt am selben Anschlag',
      start: 'Starten',
      simNote: 'Simulator: schneidet nicht.',
      /** Why "Starten" is locked: `erst Referenzfahrt`. */
      first: (what: string) => `erst ${what}`,
      confirmFirst: 'erst bestätigen',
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
    /** The free sheet shape (Design-Konzept 4a, M9, M9b, M9c, M9d): traced with the laser crosshair. */
    form: {
      choice: 'Form des Blechs',
      /** The same texts for a machine without a laser crosshair (profile/words.ts puts them in place). */
      torch: {
        how: 'Brennerspitze an die nächste Blechecke fahren, dann „Punkt hier“. Gerade Kanten: nur die Endpunkte. Schließen ab 3\u00a0Punkten.',
        checkTitle: 'Brenner steht auf Punkt 1?',
        checkText:
          'Die Motoren melden ihre Lage nicht zurück. Kerf fährt Punkt 1 an: Steht die Brennerspitze genau auf der Blechecke, bestätigst du. Sonst neu abfahren.',
        noLaser: 'Gemessen mit der Brennerspitze',
      },
      rect: 'Rechteck',
      free: 'Freie Form',
      /** The rectangle is the usual sheet (D1): the free shape is a line under the step, not a switch above it. */
      toFree: 'Kein Rechteck?',
      toFreeLink: 'Freie Form abfahren ›',
      toRect: 'Doch ein Rechteck ›',
      how: 'Laserkreuz an die nächste Blechecke fahren, dann „Punkt hier“. Gerade Kanten: nur die Endpunkte. Schließen ab 3\u00a0Punkten.',
      pointHere: (n: number) => `Punkt ${n} hier`,
      removeLast: 'Letzten löschen',
      close: 'Form schließen',
      minPoints: 'ab 3 Punkten',
      crossFirst: 'erst Kreuzung lösen',
      /** M9c: `Linie 4–5 kreuzt Linie 1–2.` */
      crosses: (a: string, b: string) => `Linie ${a} kreuzt Linie ${b}.`,
      removePoint: (n: number) => `Punkt ${n} löschen`,
      /** What follows the shape, while it is not done. */
      later: 'Danach: Oberfläche',
      outlineRecommended: 'empfohlen',
      /** 4a "Umriss": the point's name on a free shape, short for the one line. */
      outlineRec: 'Umriss empfohlen',
      /** The point "Form" of the step, in place of the corner. */
      shape: 'Form',
      points: (n: number) => (n === 1 ? '1 Punkt' : `${n} Punkte`),
      open: 'Form noch offen',
      crossing: 'Linien kreuzen sich',
      closed: 'Form geschlossen',
      shapeLine: (n: number, margin: string) => `${n} Punkte, Rand ${margin} mm`,
      /** The done line of the step. */
      doneLine: (n: number) => `Form · ${n} Punkte`,
      again: 'Neu abfahren',
      take: 'Form übernehmen',
      takeSub: 'Kerf legt den Nullpunkt an die Form, Schneiden nimmt sie als Blech.',
      checkState: 'Punkt 1 prüfen',
      zeroGone: 'Nullpunkt verstellt – neu übernehmen',
      takeAgain: 'Neu setzen',
      /** The check of a shape taken before the last homing, or reused (Gültigkeit). */
      checkTitle: 'Laser steht auf Punkt 1?',
      checkText:
        'Die Motoren melden ihre Lage nicht zurück. Kerf fährt Punkt 1 an: Steht das Laserkreuz genau auf der Blechecke, bestätigst du. Sonst neu abfahren.',
      goPoint1: 'Zu Punkt 1 fahren',
      onPoint1: 'Steht auf Punkt 1',
      notOnPoint1: 'erst zu Punkt 1 fahren',
      moving: 'Fährt …',
      stillMoving: 'Maschine fährt noch',
      /** The laser offset changed while there are traced points. */
      laserChanged: 'Laserversatz geändert',
      laserChangedText: 'Der Laserversatz wurde geändert, die Punkte passen nicht mehr zusammen. Form neu abfahren.',
      /** M9c and 4a: a point tapped in the picture. */
      pick: 'Im Bild wählen',
      pickHint: 'Einen Punkt im Bild antippen.',
      pointN: (n: number) => `Punkt ${n}`,
      goThere: 'Hinfahren',
      remove: 'Löschen',
      /** Rule 7: the traced points cost time. */
      discardAsk: (n: number) => `Form mit ${n === 1 ? '1 Punkt' : `${n} Punkten`} verwerfen?`,
      discardText: 'Das Abfahren hat Zeit gekostet. Verwerfen nimmt die Punkte und das Blech in Schneiden weg.',
      keep: 'Behalten',
      discard: 'Verwerfen',
      /** M9b: parts of a job from Schneiden over the margin. */
      outsideState: (n: number) => (n === 1 ? '1 Teil ragt über den Rand' : `${n} Teile ragen über den Rand`),
      outsideParts: (n: number) => (n === 1 ? '1 Teil ragt über den Rand.' : `${n} Teile ragen über den Rand.`),
      rearrange: 'Nochmal anordnen',
      /** M9d: a finished G-code file. */
      fileOutside: 'Die Datei passt so nicht auf diese Form.',
      findFit: 'Passende Lage suchen',
      otherSheet: 'Anderes Blech',
      fitFound: (deg: number) => (deg ? `Passt um ${deg}° gedreht und verschoben.` : 'Passt verschoben.'),
      fitApply: 'Lage übernehmen',
      fitNote: 'Danach die Vorschau nochmal ansehen.',
      fitShown: 'Vorschlag im Bild gestrichelt.',
      noFit: (mm: number) => `Die Datei passt nicht auf diese Form, auch nicht gedreht. Es fehlen etwa ${mm} mm.`,
      smallMargin: (mm: number) => `Rand auf ${mm} mm`,
      /** The surface on a free shape. */
      toProbe: 'Zum Antastpunkt',
      probedOutside: 'neben dem Blech angetastet – nochmal',
      /** The panel beside it (Job tab) and its picture. */
      title: 'Blech · freie Form',
      openNote: (margin: string) =>
        `Die Form schließt sich auch, wenn du Punkt 1 wieder anfährst. Kerf zieht danach einen Rand von ${margin} mm nach innen ab.`,
      crossNote: 'Einen Punkt löschen und anders setzen, dann weiter.',
      closedNote: 'Liegt die gestrichelte Linie überall auf dem Blech? Dann „Form übernehmen“.',
      laser: 'Gemessen mit Laserkreuz · Kerf rechnet den Versatz zum Brenner ein',
      noLaser: 'Gemessen mit der Brennerspitze · kein Laserversatz eingestellt',
      change: 'Ändern',
      margin: 'Rand zur Blechkante',
      marginWhat: 'deckt Messfehler und die unsaubere Kante eines Reststücks ab',
      inTravel: 'passt in den Verfahrweg',
      outsideContours: (n: number) => (n === 1 ? '1 Kontur außerhalb der Form' : `${n} Konturen außerhalb der Form`),
      /** For people parts count, contours second (4a "Zählen"). */
      partsContours: (parts: number, contours: number) => `${parts === 1 ? '1 Teil' : `${parts} Teile`} · ${contours === 1 ? '1 Kontur' : `${contours} Konturen`}`,
      contours: (n: number) => (n === 1 ? '1 Kontur' : `${n} Konturen`),
      allInside: 'alles innerhalb der Form',
      fitLine: (deg: number) => `Gefundene Lage: um ${deg}° gedreht`,
      picture: 'Blech mit gemessener Form',
      legendEdge: 'Blechkante',
      legendMargin: (mm: string) => `Rand ${mm} mm`,
      laserCross: 'Laserkreuz',
      closesTo: 'schließt zu Punkt 1',
      crossMark: 'kreuzt',
      probeSpot: 'Antastpunkt',
      over: (mm: number) => `ragt ca. ${mm} mm über`,
      /** The setting under Verbindung. */
      laserSetting: 'Laserkreuz am Brenner',
      /** Optionen: what goes onto the corner and round the outline. */
      useCorner: 'Ecke anfahren mit',
      useTrace: 'Umriss abfahren mit',
      useLaser: 'Laserkreuz',
      useTorch: 'Brenner',
      useNoLaser: 'Ohne Versatz geht beides mit dem Brenner.',
      useUnchecked: 'Den Versatz erst mit „Versatz prüfen“ einmessen, dann trifft das Laserkreuz die Ecke genau.',
      laserX: 'Versatz X',
      laserY: 'Versatz Y',
      laserHow:
        'Einmal einmessen: mit dem Brenner einen Punkt ankörnen, dann das Laserkreuz genau darauf fahren. Versatz = Position beim Ankörnen minus Position jetzt. 0 und 0: ohne Laser, mit der Brennerspitze messen.',
    },
    /** The test hole for the laser offset (ProbeHoleFlow, Design-Konzept 11.9). */
    probeHole: {
      /** The row in the job tab and the line in the settings. */
      row: {
        label: 'Laserkreuz am Brenner',
        entered: (day: string | null) => (day ? `Versatz eingetragen ${day}, ` : 'Versatz '),
        never: 'nie geprüft',
        open: 'Prüfen',
        checked: (day: string, mm: string) => `Versatz geprüft ${day} für Blech ${mm} mm`,
        thickness: (mm: string) => `Das Blech jetzt ist ${mm} mm dick: bei einem deutlich anderen Blech Versatz neu prüfen.`,
        check: 'Versatz prüfen',
      },
      /** Why "Prüfen" is locked. */
      block: {
        simulator: 'Das Probeloch gibt es nur an der echten Maschine.',
        noSheet: 'Erst Blech setzen.',
        noCut: 'Für dieses Blech gibt es keine Schnittdaten.',
        interrupted: 'Erst den unterbrochenen Job beenden.',
        part: 'Bei einem Teil ohne Blech gibt es keine freie Stelle: den Versatz in den Einstellungen eintragen.',
        noMap: 'Bei gedrehtem Blech oder einem Job aus einer Datei lässt sich die Stelle nicht dem Blech zuordnen.',
      },
      title: 'Laserversatz prüfen',
      stepOf: (n: number) => `Schritt ${n} von 3`,
      current: (x: string, y: string, day: string | null) => `Versatz X ${x} · Y ${y} mm${day ? `, eingetragen ${day}` : ''}`,
      steps: ['Stelle wählen', 'Loch schneiden', 'Laserkreuz auf die Lochmitte'],
      spot: {
        text: (left: string, back: string) =>
          `Laserkreuz auf freies Blech fahren. Geschnitten wird unter dem Brenner: ${left} mm links und ${back} mm hinter dem Laserkreuz (oranger Ring).`,
        textOther: 'Laserkreuz auf freies Blech fahren. Geschnitten wird unter dem Brenner (oranger Ring), nicht beim Laserkreuz.',
        sheet: (when: string) => `Blech gesetzt · ${when}`,
        onSheet: 'Brenner-Ziel auf dem Blech und im Verfahrweg',
        free: (mm: number, first: boolean) => `${mm} mm frei ums Brenner-Ziel${first ? ' · solange ungeprüft' : ''}`,
        hole: 'Loch hier',
        picture: 'Blech mit Brenner-Ziel, Schutzkreis und Laserkreuz',
        torch: 'Brenner-Ziel',
        laser: 'Laserkreuz',
        legend: (d: string) => `Brenner-Ziel, hier entsteht das Loch ⌀ ${d} · Laserkreuz`,
        zone: (mm: number, next: number) => `Gestrichelter Kreis: ${mm} mm frei, weil der Versatz noch nie geprüft ist; danach ${next} mm.`,
        zoneChecked: (mm: number) => `Gestrichelter Kreis: ${mm} mm frei.`,
      },
      /** Why "Loch hier" is locked. */
      problem: {
        noPosition: 'Die Maschine meldet keine Position.',
        travel: 'Brenner-Ziel oder der Weg des Laserkreuzes danach liegt außerhalb des Verfahrwegs.',
        offSheet: 'Das Brenner-Ziel liegt neben dem Blech.',
        edge: (mm: number) => `Das Brenner-Ziel ist näher als ${mm} mm an der Blechkante.`,
        part: (mm: number) => `Das Brenner-Ziel ist näher als ${mm} mm an einem Teil.`,
        locked: (mm: number) => `Das Brenner-Ziel ist näher als ${mm} mm an einer gesperrten Fläche.`,
      },
      confirm: {
        title: 'Probeloch schneiden?',
        where: 'Stelle',
        whereText: (left: string, back: string) => `genau unter dem Brenner, ${left} mm links und ${back} mm hinter dem Laserkreuz`,
        whereOther: 'genau unter dem Brenner, nicht beim Laserkreuz',
        size: 'Loch',
        sizeText: (d: string) => `⌀ ${d} mm, Anschnitt von der Seite, ohne weitere Fahrt`,
        data: 'Schnittdaten',
        dataText: (what: string) => `${what}, wie im Job`,
        how: 'Ablauf',
        howText: 'Kerf tastet an und schneidet, ohne seitlich zu fahren. Danach fährt es das Laserkreuz dorthin, wo die Lochmitte sein sollte.',
        tick: 'Unter dem Brenner liegt freies Blech, kein Teil',
        ppe: 'Schau auf den Brenner, nicht auf den Laser. Der Brenner zündet: Schutzausrüstung an?',
        cut: 'Loch schneiden',
        needTick: 'Loch schneiden erst bestätigen',
        moved: 'Der Brenner steht nicht mehr an der gewählten Stelle. Stelle noch einmal wählen.',
      },
      cutting: 'Probeloch wird geschnitten …',
      moving: 'Laserkreuz fährt zur Lochmitte …',
      failed: {
        title: 'Das Loch gilt nicht',
        text: 'Der Schnitt wurde gestoppt, das Loch ist nicht ganz geschnitten. Die Stelle bleibt gesperrt. „Nochmal“ schneidet ein neues Loch an anderer Stelle.',
        again: 'Nochmal',
        titleMove: 'Abgebrochen nach dem Schnitt',
        textMove: 'Das Loch ist geschnitten und die Stelle gesperrt, aber das Laserkreuz kam nicht zur Lochmitte. „Nochmal“ schneidet ein neues Loch an anderer Stelle.',
      },
      mid: {
        text: (step: string) => `Laserkreuz mit ${step} mm auf die Lochmitte fahren. Dann „Mitte hier“.`,
        here: 'Mitte hier',
        cut: (day: string) => `Loch geschnitten · ${day}, im Blech gesperrt`,
        picture: 'Probeloch mit Laserkreuz',
      },
      result: {
        title: 'Versatz',
        off: (parts: string) => `Das Loch lag ${parts} als erwartet.`,
        right: (mm: string) => `${mm} mm weiter rechts`,
        left: (mm: string) => `${mm} mm weiter links`,
        back: (mm: string) => `${mm} mm weiter hinten`,
        front: (mm: string) => `${mm} mm weiter vorne`,
        and: 'und',
        expected: 'Grau gestrichelt: die erwartete Mitte. Ein Kästchen = 1 mm.',
        same: 'Versatz stimmt',
        sameText: (mm: string) => `Das Laserkreuz weicht nur ${mm} mm ab. Der Versatz bleibt, wie er ist.`,
        old: 'bisher',
        next: 'neu',
        stale: 'Was mit dem alten Versatz gemessen wurde (Form, Bezug), steht nach „Übernehmen“ auf „neu setzen“.',
        apply: 'Übernehmen',
        again: 'Neu messen',
        discard: 'Verwerfen',
        done: 'Fertig',
        far: (mm: string) => `Das Laserkreuz steht ${mm} mm vom erwarteten Platz. Steht es auf dem Probeloch?`,
        farYes: 'Ja, auf dem Loch',
        farNo: 'Nein, nochmal fahren',
      },
      notice: {
        changed: 'Laserversatz geändert',
        same: 'Laserversatz stimmt',
        cutStopped: 'Probeloch gestoppt',
      },
    },
    /** "Ausrichten" (EdgeAlign): the corner is point 1, a second point on the front edge gives the rotation. */
    edge: {
      flow: 'Blech ausrichten',
      step: (n: number) => `Ausrichten · Schritt ${n} von 2`,
      step1: (fine: string, laser: boolean) =>
        `${laser ? 'Laserkreuz' : 'Brenner'} genau auf die Ecke links vorne fahren (zum Schluss mit ${fine} mm). Punkt 1 wird die Ecke.`,
      step2: (min: number, laser: boolean) =>
        `Entlang der Vorderkante nach rechts, bis ${laser ? 'das Laserkreuz' : 'der Brenner'} wieder genau auf der Kante steht. Mindestens ${min} mm, besser 300 mm.`,
      distance: 'Abstand zu Punkt 1:',
      tooClose: 'noch zu nah',
      still: 'Erst stillstehen: die Maschine fährt noch.',
      point1: 'Punkt 1 setzen',
      point2: 'Punkt 2 setzen',
      /** More than usual (M6): a question, not a refusal. */
      ask: (deg: string, ccw: boolean) => `Blech liegt ${deg}° schief, ${ccw ? 'gegen den' : 'im'} Uhrzeigersinn gedreht.`,
      /** Labels in its picture. */
      p1: 'Punkt 1 = Ecke',
      p2: 'Punkt 2',
      askMore: 'Mehr als üblich: Liegen beide Punkte an der Vorderkante?',
      accept: 'Übernehmen',
      again: 'Neu messen',
    },
    /** "Bohrpunkte markieren" (Entwurf M11): an optional help for the start holes of a thick sheet. */
    drills: {
      name: 'Bohrpunkte markieren',
      /** The row's state (Design-Konzept 12.7: name above, state below). */
      rowOffer: (n: number) => (n === 1 ? 'wahlweise · B1' : n === 2 ? 'wahlweise · B1, B2' : `wahlweise · B1–B${n}`),
      rowMarked: (n: number) => (n === 1 ? 'wahlweise · B1 mit Plasma markiert' : `wahlweise · B1–B${n} mit Plasma markiert`),
      rowLaser: (done: number, n: number) => `wahlweise · ${done} von ${n} gekörnt`,
      rowRunning: 'läuft',
      /** Under the folded Blech step. */
      closedAsk: 'Startbohrungen?',
      closedGo: 'Bohrpunkte markieren ›',
      closedDone: 'Bohrpunkte mit Plasma markiert ›',
      plasma: 'Plasma',
      laser: 'Laserkreuz',
      /** No laser offset yet: one quiet line at the foot, with the way to Optionen. */
      noLaser: 'Laserkreuz statt Plasma: erst den Laserversatz eintragen,',
      /** The same when the plasma source cannot mark: the crosshair is the only way. */
      needLaser: 'Zum Zeigen der Bohrpunkte erst den Laserversatz eintragen,',
      toOptions: 'Optionen ›',
      plasmaSay: (n: number) =>
        n === 1
          ? 'Kerf fährt B1 an und setzt einen Plasmapunkt. Hände weg vom Tisch.'
          : `Kerf fährt ${n === 2 ? 'B1 und B2' : `B1 bis B${n}`} an und setzt je einen Plasmapunkt. Hände weg vom Tisch.`,
      plasmaValues: (name: string, amps: string, height: string, time: string) => `${name ? `${name} · ` : ''}${amps}\u00a0A · ${height}\u00a0mm über dem Blech · etwa ${time}`,
      /** `f` null: there is only one nozzle, so only the current is to set. */
      tick: (f: Fitting | null, amps: string, source: string) => `${f ? `${fitted(f)} drin, ` : ''}${source} auf ${amps}\u00a0A`,
      markAll: (n: number) => (n === 1 ? 'B1 markieren' : n === 2 ? 'B1 und B2 markieren' : `B1–B${n} markieren`),
      running: (i: number, n: number) => `Markiert B${i} von ${n}. Hände weg vom Tisch.`,
      runningKeys: 'Pause und Stopp unten rechts, wie bei jedem Job.',
      doneHead: 'Jetzt vor dem Schneiden:',
      doneCartridge: (f: Fitting) => `${fitted(f)} einsetzen`,
      doneAmps: (amps: string | null, source: string) => `${source} zurück auf ${amps ? `${amps}\u00a0A` : 'den Strom des Jobs'}`,
      moved: 'Blech zum Bohren abnehmen? Danach die Ecke neu setzen.',
      again: 'Nochmal markieren ›',
      marking: 'Bohrpunkte werden markiert …',
      marked: (n: number, f: Fitting | null, amps: string | null, source: string) =>
        `${n === 1 ? 'B1' : `B1–B${n}`} markiert. Jetzt ${f ? `${fitted(f)} einsetzen, ` : ''}${source} zurück auf ${amps ? `${amps}\u00a0A` : 'den Strom des Jobs'}.`,
      stopped: 'Markieren gestoppt',
      needTick: 'Erst Kartusche und Strom bestätigen.',
      needTickNozzle: 'Erst Düse und Strom bestätigen.',
      needTickAmps: 'Erst den Strom bestätigen.',
      needSurface: 'Erst die Oberfläche antasten.',
      noProbe: 'Dieser Job tastet nicht an: markieren nur mit dem Laserkreuz.',
      outside: (name: string) => `${name} liegt außerhalb des Verfahrwegs.`,
      where: (i: number, n: number) => `B${i} von ${n}`,
      first: (i: number) => `Das Laserkreuz fährt zu B${i}: erst ganz nach oben, dann langsam seitlich.`,
      there: (i: number) => `Das Laserkreuz steht über B${i}. Ankörnen, dann weiter.`,
      goTo: (i: number) => `Zu B${i} fahren`,
      back: (i: number) => `‹ B${i}`,
      next: (i: number) => `Weiter zu B${i}`,
      last: 'Fertig',
      halt: 'Anhalten',
      moving: (i: number) => `Fährt zu B${i} …`,
      slow: '„Weiter“ fährt langsam: erst ganz nach oben, dann seitlich.',
      end: 'Beenden ›',
      allShown: (n: number) => `Alle ${n} Bohrpunkte gezeigt.`,
      allPunched: (n: number) => (n === 1 ? 'B1 ist gekörnt.' : `B1–B${n} sind gekörnt.`),
      keyDrill: (dia: string) => `Bohrpunkt (⌀ ${dia} mm)`,
      keyDone: 'gekörnt',
      keyMarked: 'markiert',
      keyNext: 'nächster',
      /** Only holes of a part that are drilled after the cut. */
      later: {
        closedAsk: 'Bohrpunkte?',
        moved: 'Das Blech danach nicht mehr verschieben.',
        keyDrill: (_dia: string): string => 'Bohrpunkt',
      },
      /** The same for the dots on the bend lines of a sheet laid flat. */
      bends: {
        name: 'Biegepunkte markieren',
        closedAsk: 'Biegepunkte?',
        closedGo: 'Biegepunkte markieren ›',
        closedDone: 'Biegepunkte mit Plasma markiert ›',
        needLaser: 'Zum Zeigen der Biegepunkte erst den Laserversatz eintragen,',
        moved: 'Das Blech danach nicht mehr verschieben.',
        marking: 'Biegepunkte werden markiert …',
        allShown: (n: number) => `Alle ${n} Biegepunkte gezeigt.`,
        keyDrill: (_dia: string): string => 'Biegepunkt',
      },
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
    arcVolts: 'Schneidspannung',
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
    reload: 'Nochmal lesen',
    targetVolts: 'Schneidspannung',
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
    /** A rest job: how many contours it still cuts, and that its first way is made at the start. */
    contoursLeft: (n: number) => `noch ${n === 1 ? '1 Kontur' : `${n} Konturen`}`,
    exactRest: 'mit der Anfahrt von dort, wo der Brenner jetzt steht',
    /** The same while nobody knows where the torch stands. */
    exactRestLater: 'die Anfahrt legt Kerf beim Start um die geschnittenen Teile',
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
    toZeroXY: 'Zur Maschine, Ecke links vorne setzen',
    toZeroZ: 'Zur Maschine, Oberfläche antasten',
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
    /** `?job=noprobe`: a finished file that ignites without probing. */
    noProbeJob: 'fusion-halter.nc',
    basePlate: 'Fußplatte',
    flange: 'Flansch DN80',
    gusset: 'Knotenblech',
    ring: 'Ring',
    /** `?used`: the new parts beside the cut ones (S1). */
    holePlate: 'Lochplatte',
    /** The sample sketches of "Zeichnen" (`?draw=sketch&demo=…`, Z3 to Z3d). */
    strip: 'Lochleiste 280 × 40',
    flangeSketch: 'Flansch ⌀ 350',
    perforated: 'Lochblech 230 × 140',
    /** "Nur Löcher" (Z4, M10, M10b): a row of holes in an angle already on the table. */
    holeRow: 'Lochbild Winkel 4 × ⌀ 12',
    discs: 'Scheiben',
  },
};
