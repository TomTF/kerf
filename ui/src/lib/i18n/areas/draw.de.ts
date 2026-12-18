/** German texts for: Draw: sketch, text, DXF, templates, catalog. Spread into de.ts; the English twin is draw.en.ts. */

/** What went on the sheet, for the note after "Auf die Tafel". */
export type PlacedWhat = 'part' | 'set' | 'sign' | 'lettering';

/** One, many, and "von n …" (dative) of what was placed. */
const NOUN: Record<PlacedWhat, [string, string, string]> = {
  part: ['Teil', 'Teile', 'Teilen'],
  set: ['Satz', 'Sätze', 'Sätzen'],
  sign: ['Schild', 'Schilder', 'Schildern'],
  lettering: ['Schriftzug', 'Schriftzüge', 'Schriftzügen'],
};

const q = (s: string) => `„${s}“`;

export const drawDe = {
  /** "Zeichnen": the four kinds of drawing and what all of them share. */
  draw: {
    modes: {
      label: 'Art der Zeichnung',
      template: 'Vorlage',
      sketch: 'Skizze',
      text: 'Text',
      dxf: 'DXF-Datei',
    },
    name: 'Name',
    count: 'Anzahl',
    toSheet: 'Auf die Tafel',
    /** The button in the notice after placing. */
    openSheet: 'Zur Tafel',
    saveToLibrary: 'In Bibliothek speichern',
    camLoading: 'CAM-Kern lädt …',
    preview: (what: string) => `Vorschau ${what}`,
    holes: (n: number) => (n === 1 ? '1 Loch' : `${n} Löcher`),
    parts: (n: number) => (n === 1 ? '1 Teil' : `${n} Teile`),
    /** Note after putting things on the sheet. */
    placed: (placed: number, wanted: number, what: PlacedWhat) => {
      const [one, many, of] = NOUN[what];
      if (placed === wanted) return `${placed === 1 ? `1 ${one}` : `${placed} ${many}`} auf der Tafel.`;
      if (placed === 0) return 'Auf der Tafel ist kein Platz mehr frei. Tafel vergrößern oder Teile entfernen.';
      return `${placed} von ${wanted} ${of} auf der Tafel, für ${wanted - placed} ist kein Platz.`;
    },
    /** Opening a library entry would replace this. */
    replaceSketch: 'Aktuelle Skizze ersetzen?',
    replaceText: 'Aktuellen Text ersetzen?',

    /** The template panel and the part templates (also named in the library and on the sheet). */
    templates: {
      title: 'Vorlagen',
      sizes: 'Abmessungen',
      name: {
        rect: 'Rechteck',
        holePlate: 'Lochplatte',
        circle: 'Ronde',
        ring: 'Ring',
        flange: 'Flansch',
        slot: 'Langloch',
        gusset: 'Knotenblech',
        angle: 'Winkel',
      },
      field: {
        width: 'Breite',
        height: 'Höhe',
        cornerRadius: 'Eckenradius',
        holeD: 'Lochdurchmesser',
        inset: 'Randabstand Lochmitte',
        holesX: 'Löcher in X',
        holesY: 'Löcher in Y',
        diameter: 'Durchmesser',
        outerD: 'Außendurchmesser',
        innerD: 'Innendurchmesser',
        bore: 'Bohrung (0 = keine)',
        pcd: 'Lochkreis',
        holeCount: 'Anzahl Löcher',
        length: 'Länge',
        legX: 'Schenkel waagrecht',
        legY: 'Schenkel senkrecht',
        notch: 'Eckausschnitt',
      },
    },

    /** Free sketch: tools, sizes, conditions, what is still open. */
    sketch: {
      label: 'Skizze',
      /** Name of the part when none is typed in. */
      defaultName: 'Skizze',
      toolLabel: 'Werkzeug',
      tool: {
        select: 'Auswählen',
        line: 'Linie',
        rect: 'Rechteck',
        circle: 'Kreis',
        arc: 'Bogen',
      },
      undo: 'Rückgängig',
      redo: 'Wiederholen',
      fit: 'Einpassen',
      titleNone: 'Längen und Bedingungen',
      titleOne: 'Ein Element gewählt',
      titleTwo: 'Zwei Elemente gewählt',
      help: 'Mit „Auswählen“ eine Linie antippen für Länge und Winkel, einen Kreis für den Durchmesser. Zwei Elemente antippen für Winkel oder Abstand dazwischen.',
      clearAll: 'Alles löschen',
      length: 'Länge',
      slope: 'Winkel zur Waagrechten',
      diameter: 'Durchmesser',
      radius: 'Radius',
      sweep: 'Öffnungswinkel',
      cornerAngle: 'Winkel an der Ecke',
      angleBetween: 'Winkel dazwischen',
      gap: {
        centres: 'Abstand der Mitten',
        'centre-line': 'Abstand Mitte–Linie',
        lines: 'Abstand',
      },
      /** Condition buttons and their names in the list. */
      con: {
        horizontal: 'Waagrecht',
        vertical: 'Senkrecht',
        length: 'Länge',
        radius: 'Radius',
        angle: 'Winkel',
        between: 'Winkel',
        equalSize: 'Gleich groß',
        equalLength: 'Gleich lang',
        parallel: 'Parallel',
        perpendicular: 'Rechtwinklig',
        tangent: 'Berührend',
        distance: 'Abstand',
      },
      /** A set size in the list; mm and degrees come formatted. */
      lengthIs: (mm: string) => `Länge ${mm} mm`,
      diameterIs: (mm: string) => `Durchmesser ${mm} mm`,
      radiusIs: (mm: string) => `Radius ${mm} mm`,
      sweepIs: (deg: string) => `Öffnungswinkel ${deg}°`,
      slopeIs: (deg: string) => `Winkel ${deg}° zur Waagrechten`,
      betweenIs: (deg: string) => `Winkel ${deg}°`,
      distanceIs: (name: string, mm: string) => `${name} ${mm} mm`,
      setList: 'Gesetzt',
      release: 'Lösen',
      releaseLabel: (what: string) => `${what} lösen`,
      deleteOne: 'Element löschen',
      deleteMany: 'Elemente löschen',
      empty: 'Noch nichts gezeichnet.',
      done: 'Alle Maße festgelegt.',
      open: (n: number) => (n === 1 ? 'Noch ein Maß offen.' : `Noch ${n} Maße offen.`),
      show: 'Zeigen',
      partsFrom: (n: number) => (n === 1 ? 'Teil aus der Skizze' : `${n} Teile aus der Skizze`),
      /** A change refused because it cannot hold together with the rest. */
      conflict: 'Geht nicht: widerspricht einem anderen Maß oder einer Bedingung.',
      apart: (mm: string) => `Einzeln angeordnet: in der Skizze liegen sie enger als ${mm} mm.`,
      /** The line under the canvas: what to tap next with the tool. */
      hint: {
        select: 'Element antippen zum Auswählen, Punkt ziehen zum Verschieben, Maß antippen zum Ändern',
        lineStart: 'Startpunkt antippen',
        lineNext: 'Nächsten Punkt antippen · am Startpunkt schließen',
        rectStart: 'Erste Ecke antippen',
        rectEnd: 'Gegenüberliegende Ecke antippen',
        circleCentre: 'Mittelpunkt antippen',
        circleEdge: 'Punkt auf dem Kreis antippen',
        arcStart: 'Anfang des Bogens antippen',
        arcEnd: 'Ende des Bogens antippen',
        arcThrough: 'Punkt auf dem Bogen antippen',
      },
      grid: (mm: string) => `Raster ${mm} mm`,
      canvas: (n: number) => `Skizze, ${n} Elemente`,
      endLine: 'Linie beenden',
    },

    /** Text: letters or a sign, the font, and the checks against the kerf. */
    text: {
      title: 'Text und Schrift',
      text: 'Text',
      /** Name of the part when none is typed in and the text is empty. */
      defaultName: 'Text',
      font: 'Schrift',
      chooseFont: 'Schrift wählen',
      openedFont: (name: string) => `${name} (geöffnet)`,
      missingFile: (name: string, file: string) => `Gespeichert mit der Schrift ${q(name)} aus der Datei ${q(file)}. Die Datei bitte erneut öffnen.`,
      missingInstalled: (name: string) => `Die Schrift ${q(name)} ist hier nicht installiert. Eine andere wählen oder eine Schrift-Datei öffnen.`,
      openFont: 'Schrift-Datei öffnen',
      openFontAgain: 'Schrift-Datei erneut öffnen',
      unreadable: (detail: string) => `Schrift nicht lesbar: ${detail}`,
      notAFont: (file: string) => `${q(file)} ist keine lesbare Schrift-Datei.`,
      insteadOf: (was: string, now: string) => `Statt ${q(was)} wird ${q(now)} verwendet.`,
      shape: 'Form',
      letters: 'Buchstaben',
      sign: 'Schild',
      lettersHint: 'Jeder Buchstabe wird ein Teil.',
      signHint: 'Der Text wird aus einer Platte ausgeschnitten. Stege halten die Innenformen von O, A, B …',
      fitSpacing: 'Abstand anpassen',
      spacingNotEnough: 'Mit mehr Abstand allein reicht es nicht. Größer schreiben.',
      previewLabel: 'Vorschau Text',
      partsLabel: (text: string) => `Text ${text}`,
      fontMissing: (name: string) => `Schrift ${q(name)} fehlt.`,
      readingFont: 'Schrift wird gelesen …',
      noFont: 'Eine Schrift-Datei öffnen (TTF oder OTF).',
      enterText: 'Text eingeben',
      sizes: 'Höhe und Abstand',
      height: 'Höhe der Großbuchstaben',
      spacing: 'Buchstabenabstand',
      margin: 'Rand um den Text',
      cornerRadius: 'Eckenradius',
      bridge: 'Stegbreite',
      widened: (mm: string, min: string) => `Buchstaben um ${mm} mm weiter auseinander, damit zwischen ihnen Platz für die Anschnitte ist (mindestens ${min} mm).`,
      /** A character in a hint, quoted. */
      quote: q,
      /** Findings of the kerf check; mm come formatted, `chars` quoted. */
      check: {
        tooClose: (kerf: string) => `Buchstaben liegen zu eng für den Schnittspalt (${kerf} mm). Abstand erhöhen oder größer schreiben.`,
        piecesClose: (kerf: string) => `Teile der Buchstaben liegen zu eng für den Schnittspalt (${kerf} mm), etwa der Punkt auf dem i. Größer schreiben.`,
        bridge: (min: string) => `Stege zu schmal für den Schnittspalt, mindestens ${min} mm.`,
        lost: (chars: string) => `Innenformen von ${chars} kleiner als der Schnittspalt, werden nicht ausgeschnitten.`,
        rough: (chars: string) => `Innenformen von ${chars} zu klein, werden nicht sauber.`,
      },
    },

    /** Opening a DXF drawing. */
    dxf: {
      /** Name of a part from a drawing without a file name. */
      defaultName: 'Form',
      drawing: (file: string) => `Zeichnung ${file}`,
      unit: (unit: string) => `Einheit ${unit}`,
      fromDrawing: 'Aus der Zeichnung',
      openOther: 'Andere Datei öffnen',
      countEach: 'Anzahl je Teil',
      lead: 'Eine Zeichnung aus dem CAD-Programm öffnen.',
      about: 'Geschlossene Linien werden zu Teilen. Maßstab und Einheit stehen in der Datei.',
      open: 'DXF-Datei öffnen',
    },
  },
};
