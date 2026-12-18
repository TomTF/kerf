/** German texts for: Cut view, sheet dialog, plate, sheet view, library. Spread into de.ts; the English twin is cut.en.ts. */

const two = (n: number) => String(n).padStart(2, '0');

export const cutDe = {
  /** Schneiden: the sheet, the cut data, the parts list and the way to the machine. */
  cut: {
    /** A day as the operator reads it (checked mark, library). */
    day: (d: Date) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`,

    /** Notices after a change on the sheet. */
    notice: {
      notFit: (n: number) => (n === 1 ? '1 Teil passt nicht mehr auf die Tafel.' : `${n} Teile passen nicht mehr auf die Tafel.`),
      arranged: 'Teile neu angeordnet.',
      arrangeFailed: (why: string) => `Anordnen nicht möglich: ${why}`,
      removed: (name: string) => `${name} entfernt.`,
      removedAll: (n: number) => (n === 1 ? '1 Teil entfernt.' : `Alle ${n} Teile entfernt.`),
      noRoom: 'Für ein weiteres Teil ist kein Platz frei. Tafel vergrößern oder anordnen.',
      checked: (cut: string) => `${cut}: als geprüft gespeichert.`,
      reset: (cut: string) => `${cut}: zurück auf Richtwerte.`,
    },

    /** The bar above the sheet and the sheet itself. */
    board: {
      label: 'Tafel',
      view: 'Ausschnitt',
      parts: 'Teile',
      whole: 'Ganze Tafel',
      changeSize: 'Tafelmaße ändern',
      size: (w: string, h: string) => `Tafel ${w} × ${h} mm`,
      showPaths: 'Schneidbahnen zeigen',
      paths: 'Bahnen',
      arrangeLabel: 'Automatisch anordnen',
      arrange: 'Anordnen',
      empty: 'Noch keine Teile auf der Tafel.',
      drawPart: 'Teil zeichnen',
      rotate: 'Drehen 90°',
      copy: 'Kopie',
      remove: 'Entfernen',
      /** The sheet drawing (SheetView). */
      image: (w: string, h: string, n: number) => `Tafel ${w} × ${h} mm mit ${n === 1 ? '1 Teil' : `${n} Teilen`}`,
      zero: 'Nullpunkt',
    },

    /** The material card: torch, material, thickness and the cut values. */
    material: {
      title: 'Material',
      torch: 'Brenner',
      kerfShort: 'Fuge',
      change: 'Ändern',
      /** A cut rated in Fertig (other than "Gut"), at the top of the open cut data. */
      seen: (what: string) => `Letzter Schnitt: ${what}`,
      thickness: 'Dicke (mm)',
      thicknessLabel: 'Blechdicke in mm',
      current: 'Strom',
      feed: 'Vorschub',
      volts: 'Sollspannung',
      kerf: 'Fuge',
      pierceDelay: 'Einstechzeit',
      pierceHeight: 'Zündhöhe',
      cutHeight: 'Schnitthöhe',
      heights: 'Zündhöhe / Schnitthöhe',
      setCurrent: (amps: string) => `Strom ${amps} A, am Powermax einstellen.`,
      markChecked: 'Nach Probeschnitt geprüft',
      checked: 'Geprüft',
      checkedOn: (day: string) => `Geprüft am ${day}`,
      done: 'Fertig',
      reset: 'Auf Richtwerte zurücksetzen',
      adjust: 'Werte anpassen',
      ownPrefix: 'Eigene Werte · ',
      ownTitle: 'Eigene Werte.',
      ownHint: 'Nach einem Probeschnitt als geprüft markieren.',
      guideTitle: 'Richtwerte.',
      guideHint: 'Vor dem ersten Schnitt mit dem Handbuch des Powermax 45 SYNC abgleichen.',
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
    },

    /** "Anschnitte und kleine Löcher": the CAM options. */
    options: {
      title: 'Anschnitte und kleine Löcher',
      leadIn: 'Anschnitt Radius',
      leadOut: 'Abfahrt Radius',
      holeFactor: 'Kleines Loch unter × Dicke',
      holeFeed: 'Vorschub kleine Löcher',
      overburn: 'Overburn',
      probeOffset: 'Schaltweg Antasten',
      probeStart: 'Antasten ab',
    },

    /** The footer: what the job holds, warnings, and the way to the machine. */
    go: {
      replaceLabel: 'Job ersetzen',
      replace: 'Ersetzen',
      pierces: 'Zündungen',
      metres: 'm Schnitt',
      about: 'ca.',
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
      noParts: 'Noch keine Teile auf der Tafel',
      broken: 'Ein Teil lässt sich nicht mehr berechnen, bitte entfernen',
      chooseCut: 'Material und Dicke wählen',
      beyond: 'Teile ragen über die Tafel. Anordnen?',
      edge: (mm: string) => `Teile zu nah am Rand (mindestens ${mm} mm). Anordnen?`,
      close: (mm: string) => `Teile zu nah beieinander (mindestens ${mm} mm). Anordnen?`,
    },

    /** Name of a placed part drawn as an own shape. */
    shapeName: 'Form',

    /** The sheet dialog: size, margin and gap. */
    sheet: {
      close: 'Tafelmaße schließen',
      title: 'Tafel',
      width: 'Breite (X)',
      height: 'Höhe (Y)',
      margin: 'Rand',
      gap: 'Abstand',
      clearance: (mm: string) => `Rand und Abstand gelten mit mindestens ${mm} mm: so weit reicht der Anschnitt mit Fuge über das Teil hinaus.`,
      zeroNote: 'Nullpunkt ist die Ecke links vorne. Beim Einrichten X und Y dort nullen.',
      done: 'Fertig',
    },
  },

  /** Bibliothek: saved parts, saving to it and the question before overwriting. */
  library: {
    label: 'Gespeicherte Teile',
    empty: 'Noch keine Teile gespeichert.',
    emptyHint: 'In „Zeichnen“ ein Teil anlegen und „In Bibliothek speichern“ tippen.',
    drawPart: 'Teil zeichnen',
    broken: 'nicht berechenbar',
    brokenLong: 'Dieses Teil lässt sich mit dem aktuellen Stand nicht mehr berechnen.',
    kind: {
      sketch: 'Skizze',
      text: 'Schild mit Text',
      dxf: 'DXF-Datei',
      own: 'Eigene Form',
    },
    type: 'Art',
    size: 'Größe',
    font: 'Schrift',
    holes: 'Löcher',
    saved: 'Gespeichert',
    count: 'Anzahl',
    toSheet: 'Auf die Tafel',
    goToSheet: 'Zur Tafel',
    replaceNote: (name: string) => `Was in „Zeichnen“ offen ist, wird durch „${name}“ ersetzt.`,
    replace: 'Ersetzen',
    edit: 'Bearbeiten',
    remove: 'Löschen',
    removed: (name: string) => `„${name}“ gelöscht.`,
    dxfNote: (file: string | undefined) =>
      `Teile aus einer DXF-Datei lassen sich hier nicht ändern: in „Zeichnen“ die Datei${file ? ` „${file}“` : ''} neu öffnen.`,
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
