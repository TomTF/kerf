/** German texts for: Cut view, sheet dialog, plate, sheet view, library. Spread into de.ts; the English twin is en/cut.ts. */
import { fittedDe as fitted, type Fitting } from '../fitting';

const two = (n: number) => String(n).padStart(2, '0');

export const cut = {
  /** Schneiden: the sheet, the cut data, the parts list and the way to the machine. */
  cut: {
    /** A day as the operator reads it (checked mark, library). */
    day: (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`,

    /** Notices after a change on the sheet. */
    notice: {
      notFit: (n: number) => (n === 1 ? '1 Teil passt nicht mehr auf das Blech.' : `${n} Teile passen nicht mehr auf das Blech.`),
      arranged: 'Teile neu angeordnet.',
      arrangeFailed: (why: string) => `Anordnen nicht möglich: ${why}`,
      removed: (name: string) => `${name} entfernt.`,
      removedAll: (n: number) => (n === 1 ? '1 Teil entfernt.' : `Alle ${n} Teile entfernt.`),
      noRoom: 'Für ein weiteres Teil ist kein Platz frei. Blech vergrößern oder anordnen.',
      checked: (cut: string) => `${cut}: als geprüft gespeichert.`,
      reset: (cut: string) => `${cut}: zurück auf die Tabellenwerte.`,
    },

    /** The bar above the sheet and the sheet itself. */
    board: {
      zoomIn: 'Näher',
      zoomOut: 'Weiter weg',
      zoomAll: 'Alles',
      overview: 'Übersicht: Ausschnitt auf dem Blech',
      label: 'Blech',
      view: 'Ausschnitt',
      parts: 'Teile',
      whole: 'Ganzes Blech',
      changeSize: 'Blechmaße ändern',
      size: (w: string, h: string) => `Blech ${w} × ${h} mm`,
      /** The sheet once parts were cut from it (S1). */
      restSize: (w: string, h: string) => `Restblech ${w} × ${h} mm`,
      showPaths: 'Schneidbahnen zeigen',
      paths: 'Bahnen',
      arrangeLabel: 'Automatisch anordnen',
      arrange: 'Anordnen',
      empty: 'Noch keine Teile auf dem Blech.',
      drawPart: 'Teil zeichnen',
      rotate: 'Drehen 90°',
      copy: 'Kopie',
      remove: 'Entfernen',
      /** The sheet drawing (SheetView). */
      image: (w: string, h: string, n: number) => `Blech ${w} × ${h} mm mit ${n === 1 ? '1 Teil' : `${n} Teilen`}`,
      zero: 'Ecke links vorne',
      /**
       * Beside a break line: how much of the sheet is beyond it. `turned`: the words run up along
       * a side edge, so the arrow that points out of the picture there is ↓ (right) or ↑ (left).
       */
      beyond: (side: 'top' | 'bottom' | 'left' | 'right', mm: string, turned = false) =>
        `${(turned ? { top: '↑', bottom: '↓', left: '↑', right: '↓' } : { top: '↑', bottom: '↓', left: '←', right: '→' })[side]} noch ${mm} mm`,
      /** At the edge of the areas cut already (S1); the short one where the long one has no room. */
      usedLabel: (time: string) => `geschnitten ${time} · gesperrt`,
      usedLabelShort: (time: string) => `${time} gesperrt`,
      probeLabel: (time: string) => `Probeloch ${time}`,
      /** A tap on a locked area selects it. */
      pickArea: 'Gesperrte Fläche wählen',
    },

    /** The rest sheet (S1): areas cut already are locked. */
    used: {
      /** The row below the sheet while nothing is selected. */
      note: 'Neue Teile kommen neben die gesperrten Flächen. Fläche antippen, um sie freizugeben.',
      /** The row below the sheet for a selected area. */
      area: (time: string) => `Gesperrte Fläche · geschnitten ${time}`,
      free: 'Fläche freigeben',
      freeAll: 'Alle freigeben',
      freeAllLabel: 'Alle gesperrten Flächen freigeben',
      freed: 'Fläche freigegeben.',
      freedAll: (n: number) => (n === 1 ? '1 Fläche freigegeben.' : `${n} Flächen freigegeben.`),
    },

    /** The material card: torch, material, thickness and the cut values. */
    material: {
      title: 'Material',
      torch: 'Brenner',
      cartridge: 'Kartusche',
      /** Other plasma sources than a Powermax SYNC have nozzles (machine profile). */
      nozzle: 'Düse',
      /** The plasma source, when the machine profile has no name for it. */
      source: 'Plasmaschneider',
      /** After a switch: another cartridge or nozzle at the torch, and the current set on the plasma source. */
      cartridgeSet: (f: Fitting, amps: string, source: string) => `${fitted(f)} einsetzen, am ${source} ${amps} A einstellen.`,
      /** FineCut has a fast and a slow chart (Hypertherm "High Speed" / "Low Speed"), same cartridge. */
      speed: 'Tempo',
      speedFast: 'Schnell',
      speedSlow: 'Langsam',
      speedHelp: 'Gleiche Kartusche. Langsam: für kleine Löcher und enge Bögen.',
      speedSet: (amps: string, source: string) => `Am ${source} ${amps} A einstellen.`,
      currentHint: (source: string) => `am ${source} einstellen`,
      kerfShort: 'Fuge',
      change: 'Ändern',
      /** A cut rated in Fertig (other than "Gut"), at the top of the open cut data. */
      seen: (what: string) => `Letzter Schnitt: ${what}`,
      thickness: 'Dicke (mm)',
      edgeOnly: 'Nur mit Anschnitt an der Kante (mm)',
      thicknessLabel: 'Blechdicke in mm',
      current: 'Strom',
      feed: 'Vorschub',
      volts: 'Sollspannung',
      kerf: 'Fuge',
      pierceDelay: 'Einstechzeit',
      heights: 'Zündhöhe / Schnitthöhe',
      cutHeight: 'Schnitthöhe',
      edgeWait: 'Wartezeit an der Kante',
      checked: 'Geprüft',
      checkedOn: (day: string) => `Geprüft am ${day}`,
      done: 'Fertig',
      adjust: 'Werte und Hilfe',
      ownPrefix: 'Eigene Werte · ',
      ownTitle: 'Eigene Werte.',
      ownHint: 'Nach einem Probeschnitt als geprüft markieren.',
      guideTitle: (maker: string) => `Werte von ${maker}.`,
      guideHint: (chart: string) => `Schnitttabelle ${chart}. Ein Probeschnitt entscheidet.`,
      edgeTitle: 'Zu dick zum Einstechen.',
      edgeHint: (maker: string) => `Jede Außenkontur beginnt an der Blechkante (${maker}: Edge Start). Teile darum nahe an die Kante legen.`,
      /** The same for a row of the operator's own. */
      edgeHintOwn: 'Jede Außenkontur beginnt an der Blechkante. Teile darum nahe an die Kante legen.',
      /** A row of the operator's own in the cut table (machine profile). */
      rowTitle: 'Eigene Schnittwerte.',
      estimateTitle: 'Geschätzte Werte.',
      tooFastTitle: 'Zu schnell für die Maschine.',
      tooFast: (max: string) => `Sie fährt höchstens ${max} mm/min, der Schnitt wird unsauber. Nimm weniger Strom.`,
      estimateHint: 'Berechnet aus Material, Dicke und Strom. Mach zuerst einen Probeschnitt und passe die Werte an.',
      rowNew: 'Schnittwerte anlegen',
      rowEdit: 'Schnittwerte bearbeiten',
      edgeHoles: 'Löcher',
      edgeDrill: 'Startbohrungen',
      edgeSkip: 'Nur Außenkontur',
      edgeSkipHint: 'Löcher werden nicht geschnitten, die Teile kommen ohne sie heraus.',
      drillHint: (n: number, d: string) => (n === 1 ? `1 Startbohrung ⌀ ${d} mm vor dem Schneiden bohren. Sie ist im Blechbild eingezeichnet.` : `${n} Startbohrungen ⌀ ${d} mm vor dem Schneiden bohren. Sie sind im Blechbild eingezeichnet.`),
      markHint: (n: number) => `${n === 1 ? '1 Bohrpunkt' : `${n} Bohrpunkte`} vor dem Schneiden markieren (+ im Blechbild), in „Maschine“ beim Schritt Blech.`,
      bendHint: (n: number) => `${n === 1 ? '1 Biegepunkt' : `${n} Biegepunkte`} vor dem Schneiden markieren (+ im Blechbild), in „Maschine“ beim Schritt Blech.`,
      drillList: 'Bohrpunkte ab Ecke links vorne',
      drillAt: (x: string, y: string) => `von links ${x} mm · von vorne ${y} mm`,
    },

    /** The form for a row of the operator's own in the cut table (CutRowDialog). */
    row: {
      thickness: 'Blechdicke',
      pierceDelay: 'Einstechzeit',
      edgeStart: 'Zu dick zum Einstechen: Anschnitt an der Blechkante',
      noArcOk: 'Dein Plasmaschneider meldet den Lichtbogen nicht (kein Arc OK). Die Einstechzeit muss deshalb auch die Zeit zum Zünden enthalten.',
      manual: 'Nimm die Werte aus dem Handbuch deines Plasmaschneiders und prüfe sie mit einem Probeschnitt.',
      taken: 'Für dieses Material und diese Dicke gibt es schon Schnittwerte.',
      pierceLow: 'Die Einstechhöhe darf nicht unter der Schnitthöhe liegen.',
      save: 'Speichern',
      remove: 'Löschen',
      removed: (material: string, mm: number) => `Schnittwerte für ${material} ${String(mm).replace('.', ',')} mm gelöscht.`,
    },

    /** The cut data page (S2): each value with what it does, own values, help per cut edge. */
    cutData: {
      label: 'Schnittdaten',
      back: 'Schneiden',
      guide: (maker: string) => `Werte von ${maker}, ein Probeschnitt entscheidet`,
      guideEstimate: 'Geschätzt, mach zuerst einen Probeschnitt',
      guideOwn: 'Eigene Schnittwerte, ein Probeschnitt entscheidet',
      /** For a machine without a THC: the torch keeps the height it probed. */
      cutHeightNoThc: 'Abstand beim Schneiden. Ohne THC folgt der Brenner dem Blech nicht.',
      /** For a plasma source that does not report its arc: M3 does not wait for it. */
      pierceNoArcOk: 'Länger, bis der Strahl sicher durch ist. Die Zeit zum Zünden zählt mit.',
      own: (n: number) => (n === 1 ? '1 Wert geändert, ↺ setzt ihn zurück' : `${n} Werte geändert, ↺ setzt einzeln zurück`),
      /** Marks the values as checked: the test cut was good. */
      testGood: 'Probeschnitt gut',
      testGoodLabel: 'Nach einem guten Probeschnitt als geprüft speichern',
      reset: 'Zurücksetzen',
      resetLabel: 'Alle Werte zurück auf die Tabellenwerte',
      groups: { pierce: 'Einstechen', end: 'Ende der Kontur', cut: 'Schneiden' },
      /** Plain name, the technical word small behind it (rule 4), and what the value does. */
      rows: {
        pierceHeight: { name: 'Einstechhöhe', term: '', effect: 'Höher schont die Düse, zu hoch zündet schlecht.' },
        pierceDelay: { name: 'Wartezeit beim Einstechen', term: 'Pierce-Zeit', effect: 'Länger, bis der Strahl sicher durch ist.' },
        overburn: { name: 'Nachlauf', term: 'Overburn', effect: 'Fährt über den Anfang hinaus, damit das Teil frei ist.' },
        cutHeight: { name: 'Schnitthöhe', term: '', effect: 'Abstand beim Anschneiden, danach regelt der THC.' },
        feed: { name: 'Vorschub', term: '', effect: 'Zu langsam: Bart unten. Zu schnell: Bart oben.' },
        current: { name: 'Strom', term: '', effect: (source: string) => `Nur am ${source} einstellbar, passend zur Düse.` },
        volts: { name: 'Schneidspannung', term: 'THC-Soll', effect: 'Höher hebt den Brenner, der THC regelt danach.' },
        kerf: { name: 'Schnittbreite', term: 'Fuge', effect: 'Die Bahn läuft um die halbe Breite außen herum.' },
      },
      /** Under the overburn: it is one value for every material, Zurücksetzen leaves it. */
      allMaterials: 'gilt für alle Materialien',
      /** The button under a changed value: back to the guide value. */
      resetValue: (name: string, value: string, unit: string) => `${name} zurück auf Tabellenwert ${value} ${unit}`,
      valueReset: (name: string) => `${name} zurück auf den Tabellenwert.`,
      machineNote: 'Anschnitt und „Antasten ab“ stehen in Schneiden unter „Anschnitte, Löcher, Eilgänge“, der Schaltweg in Optionen unter „Antasten“.',
      help: {
        /** The same words as in Fertig, where the same help is offered. */
        title: 'Wie war der Schnitt?',
        pick: 'Antippen, wie die Kante aussieht.',
        /** After the name of what was seen, in bold. */
        cause: {
          drossBelow: 'heißt meist: zu langsam.',
          drossAbove: 'heißt meist: zu schnell, oder der Brenner steht zu hoch.',
          bevel: 'heißt meist: der Brenner steht zu hoch.',
          notThrough: 'heißt meist: zu schnell für die Dicke.',
        },
        /** Dross below with the feed above the guide value, after the name of it in bold. */
        causeFast: 'kommt auch von zu schnellem Schneiden.',
        /** When the change does not help. */
        tip: {
          /** With a THC the cut voltage decides how high the torch runs. */
          drossBelow: (thc: boolean) => `Bleibt der Bart: ${thc ? 'Schneidspannung' : 'Schnitthöhe'} prüfen, Düse und Elektrode ansehen.`,
          drossAbove: 'Bleibt er: Schneidspannung etwas senken, dann fährt der Brenner tiefer.',
          bevel: 'Bleibt sie: Düse und Elektrode ansehen, abgenutzte Teile schneiden schräg.',
          notThrough: (amps: string, source: string) => `Bleibt es: am ${source} ${amps} A prüfen und ob die Masseklemme fest sitzt.`,
        },
        drossAboveNoThc: 'Bleibt er: Schnitthöhe etwas senken.',
        propose: 'Vorschlag:',
        /** Why the cut voltage goes down. */
        lower: 'Brenner tiefer',
        atEdge: (name: string) => `${name} steht schon am Rand des Bereichs: Düse und Elektrode ansehen.`,
        /** Instead of a percentage: the suggestion ends at the guide value. */
        tableValue: (estimated: boolean): string => (estimated ? 'Schätzwert' : 'Tabellenwert'),
        /** Dross below, and the feed is at the guide value: no faster one is suggested. */
        atTable: (feed: string, estimated: boolean, thc: boolean) =>
          `Der Vorschub liegt aber schon auf dem ${estimated ? 'Schätzwert' : 'Tabellenwert'} ${feed} mm/min. Prüfe zuerst ${thc ? 'Schneidspannung' : 'Schnitthöhe'}, Düse und Elektrode.${estimated ? ' Passt alles, erhöhe den Vorschub von Hand in kleinen Schritten.' : ''}`,
        apply: 'Übernehmen',
        applyLabel: (name: string, value: string, unit: string, cut: string) => `${name} ${value} ${unit} für ${cut} übernehmen`,
        applied: (name: string, value: string, unit: string, cut: string) => `${name} jetzt ${value} ${unit}, gespeichert für ${cut}.`,
        after: 'Danach ein Probeschnitt.',
        note: 'Dieselbe Frage kommt nach jedem Job unter Fertig.',
      },
    },

    /** The parts card: one row per kind of part. */
    parts: {
      title: (n: number) => `Teile (${n})`,
      none: 'Noch keine Teile.',
      variant: (v: number) => `Variante ${v} · `,
      broken: 'nicht berechenbar',
      less: (name: string) => `${name}: eins weniger`,
      more: (name: string) => `${name}: eins mehr`,
      removeAll: 'Alle entfernen',
      /** Way back to the drawing from a web too thin for this sheet. */
      toDraw: 'Zu Zeichnen ›',
    },

    /** "Anschnitte, Löcher, Eilgänge": the CAM options. */
    options: {
      title: 'Anschnitte, Löcher, Eilgänge',
      leadIn: 'Anschnitt Radius',
      leadOut: 'Abfahrt Radius',
      holeFactor: 'Kleines Loch unter × Dicke',
      holeFeed: 'Vorschub kleine Löcher',
      overburn: 'Overburn',
      probeStart: 'Antasten ab',
      rapidClearance: 'Luft um geschnittene Teile',
      torchDiameter: 'Brennerdurchmesser mit Halter',
      slatSpacing: 'Abstand der Auflageleisten',
      rapidNote: 'Eilgänge fahren mit dieser Luft bis zum Brennerrand um Teile, die schon frei sind (0 = gerade). Wo der Platz fehlt, fahren sie enger, aber nie über ein Teil. Löcher, die breiter sind als der Leistenabstand, zählen mit, weil der Butzen stehen bleiben kann. Brenner und Leisten einmal an der Maschine messen.',
    },

    /** The footer: what the job holds, warnings, and the way to the machine. */
    /** "Nur Löcher" (6b): a hole pattern is its own job, shown instead of the sheet. */
    holes: {
      title: 'Lochbild',
      label: (name: string) => `Lochbild ${name}`,
      note: 'Eigener Job für ein Teil, das schon auf dem Tisch liegt: kein Blech, kein Schachteln, kein Rand. Nullpunkt ist der Bezug.',
      ref: 'Bezug',
      count: (n: number) => (n === 1 ? '1 Loch' : `${n} Löcher`),
      holeWord: (n: number): string => (n === 1 ? 'Loch' : 'Löcher'),
      edit: 'In Zeichnen ändern',
      back: 'Lochbild entfernen',
      removed: 'Lochbild entfernt: Schneiden zeigt wieder das Blech.',
      /** After parts went on the sheet while a hole pattern was the job (undo brings it back). */
      replaced: 'Lochbild ersetzt: Schneiden zeigt wieder das Blech.',
      backNote: (n: number) => (n === 1 ? 'Auf dem Blech wartet 1 Teil.' : n ? `Auf dem Blech warten ${n} Teile.` : ''),
    },
    go: {
      replaceLabel: 'Job ersetzen',
      replace: 'Ersetzen',
      /** For people parts count, contours second (4a "Zählen"): `8 Teile · 27 Konturen`. */
      parts: (n: number): string => (n === 1 ? 'Teil' : 'Teile'),
      contours: (n: number): string => (n === 1 ? 'Kontur' : 'Konturen'),
      metres: 'm Schnitt',
      seen: 'Gesehen',
      toMachine: 'Zur Maschine',
      checkAndSend: 'Prüfen und an die Maschine',
      atMachine: 'An der Maschine: dieser Stand',
      atMachineOld: 'An der Maschine liegt ein älterer Stand',
    },

    /** Why no job can be made from the sheet (plate.blocker). */
    blocker: {
      loading: 'CAM-Kern lädt …',
      loadError: (why: string) => `CAM-Kern nicht geladen: ${why}`,
      noParts: 'Noch keine Teile auf dem Blech',
      broken: 'Ein Teil lässt sich nicht mehr berechnen, bitte entfernen',
      chooseCut: 'Material und Dicke wählen',
      beyond: 'Teile ragen über das Blech. Anordnen?',
      edge: (mm: string) => `Teile zu nah am Rand (mindestens ${mm} mm). Anordnen?`,
      close: (mm: string) => `Teile zu nah beieinander (mindestens ${mm} mm). Anordnen?`,
      used: 'Teile liegen auf einer geschnittenen Fläche. Anordnen?',
      /** A web of a part too narrow for this sheet (5 mm, at least the thickness). */
      thinWeb: (mm: string, thickness: string, name: string) => `${name}: Steg ${mm} mm ist bei ${thickness} mm Blech zu schmal`,
    },

    /** Name of a placed part drawn as an own shape. */
    shapeName: 'Form',

    /** The sheet dialog: size, margin and gap. */
    sheet: {
      close: 'Blechmaße schließen',
      title: 'Blech',
      width: 'Breite (X)',
      height: 'Höhe (Y)',
      margin: 'Rand',
      gap: 'Abstand',
      clearance: (mm: string) => `Rand und Abstand gelten mit mindestens ${mm} mm: so weit reicht der Anschnitt mit Fuge über das Teil hinaus.`,
      zeroNote: 'Kerf misst alles ab der Ecke links vorne (Nullpunkt). Beim Einrichten fährst du den Brenner dorthin.',
      done: 'Fertig',
    },

    /** "Neues Blech …" (S4) and the free shape as the sheet (S3). */
    newSheet: {
      open: 'Neues Blech …',
      title: 'Neues Blech',
      rect: 'Rechteck',
      rectSub: 'Ecke links vorne wird an der Maschine gesetzt',
      width: 'Breite X',
      height: 'Tiefe Y',
      free: 'Freie Form',
      freeSub: 'Ecken an der Maschine abfahren',
      freeText: 'Für Reststücke und schräg abgeschnittene Bleche. Kerf wechselt zur Maschine, Schritt Blech.',
      last: 'Zuletzt gemessene Form',
      lastSub: (n: number, time: string) => `${n} Punkte, ${time}`,
      lastText: 'Kerf fährt zuerst Punkt 1 an. Steht das Laserkreuz auf der Blechecke, bestätigst du an der Maschine. Sonst neu abfahren.',
      lastTextTorch: 'Kerf fährt zuerst Punkt 1 an. Steht der Brenner auf der Blechecke, bestätigst du an der Maschine. Sonst neu abfahren.',
      take: 'Übernehmen',
      toMachine: 'Weiter zur Maschine ›',
      /** Why "Neues Blech …" is locked. */
      running: 'Job läuft',
      /** Short, in the bar: a rest job holds the corner (the whole reason stands under the sheet). */
      restLoaded: 'Restjob geladen',
      interrupted: 'erst Job beenden',
      /** The bar above a free shape. */
      shape: 'Freie Form',
      measured: (time: string) => `gemessen ${time}`,
      note: 'An der Maschine gemessen, keine Ecke nötig. Anordnen hält den Rand ein. Danach an der Maschine: Oberfläche antasten.',
      legend: (mm: string) => `Blechkante —— · Rand ${mm} mm - - -`,
      asOnTable: 'Lage wie auf dem Tisch',
    },
  },

  /** Bibliothek: saved parts, saving to it and the question before overwriting. */
  library: {
    label: 'Gespeicherte Teile',
    empty: 'Noch keine Teile gespeichert.',
    emptyHint: 'In „Zeichnen“ ein Teil anlegen und „In Bibliothek“ tippen.',
    drawPart: 'Teil zeichnen',
    broken: 'nicht berechenbar',
    brokenLong: 'Dieses Teil lässt sich mit dem aktuellen Stand nicht mehr berechnen.',
    kind: {
      sketch: 'Skizze',
      text: 'Schild mit Text',
      dxf: 'Aus Datei',
      onshape: 'Aus Onshape',
      own: 'Eigene Form',
      holes: 'Nur Löcher',
    },
    type: 'Art',
    size: 'Größe',
    font: 'Schrift',
    holes: 'Löcher',
    saved: 'Gespeichert',
    count: 'Anzahl',
    toSheet: 'Aufs Blech',
    goToSheet: 'Zum Blech',
    /** A hole pattern (6b) goes to Schneiden as its own job. */
    toCut: 'Zum Schneiden',
    holesNote: 'Löcher für ein Teil, das schon auf dem Tisch liegt: Kerf schneidet nur die Löcher.',
    holesNoRef: 'Dieses Lochbild hat keinen Bezug. In Zeichnen öffnen und einen Bezug wählen.',
    replaceNote: (name: string) => `Was in „Zeichnen“ offen ist, wird durch „${name}“ ersetzt.`,
    replace: 'Ersetzen',
    edit: 'Ändern',
    remove: 'Löschen',
    removed: (name: string) => `„${name}“ gelöscht.`,
    dxfNote: (file: string | undefined) =>
      `Teile aus einer Datei lassen sich hier nicht ändern: in „Zeichnen“ die Datei${file ? ` „${file}“` : ''} neu öffnen.`,
    notEditable: 'Ohne Skizze oder Text gespeichert, daher hier nicht änderbar: neu zeichnen und wieder speichern.',

    /** Saving drawn parts (keep.ts) and the question before overwriting (SaveChoice). */
    keep: {
      full: 'Nicht gespeichert: Speicher voll.',
      fullPartly: (done: number, total: number) => `Speicher voll: nur ${done} von ${total} Teilen gespeichert.`,
      savedNew: (name: string) => `„${name}“ als neues Teil gespeichert.`,
      savedNewMany: (n: number) => `${n} Teile als neue Teile gespeichert.`,
      taken: (name: string) => `„${name}“ gibt es schon in der Bibliothek.`,
      overwritten: (name: string) => `„${name}“ in der Bibliothek überschrieben.`,
      saved: (name: string) => `„${name}“ in der Bibliothek gespeichert.`,
      savedMany: (n: number) => `${n} Teile in der Bibliothek gespeichert.`,
      overwriteQuestion: (name: string) => `„${name}“ in der Bibliothek überschreiben?`,
      overwrite: 'Überschreiben',
      asNew: 'Als neues Teil speichern',
      asNewMany: 'Als neue Teile speichern',
    },
  },
};
