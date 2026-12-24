/** German texts for: Draw: sketch, text, file, templates, catalog. Spread into de.ts; the English twin is en/draw.ts. */

/** What went on the sheet, for the note after "Aufs Blech". */
export type PlacedWhat = 'part' | 'set' | 'sign' | 'lettering';

/** One, many, and "von n …" (dative) of what was placed. */
const NOUN: Record<PlacedWhat, [string, string, string]> = {
  part: ['Teil', 'Teile', 'Teilen'],
  set: ['Satz', 'Sätze', 'Sätzen'],
  sign: ['Schild', 'Schilder', 'Schildern'],
  lettering: ['Schriftzug', 'Schriftzüge', 'Schriftzügen'],
};

const q = (s: string) => `„${s}“`;

export const draw = {
  /** "Zeichnen": the four kinds of drawing and what all of them share. */
  draw: {
    modes: {
      label: 'Art der Zeichnung',
      template: 'Vorlage',
      sketch: 'Skizze',
      text: 'Text',
      file: 'Datei',
    },
    name: 'Name',
    /** How many parts go on the sheet (the pattern's count is "Löcher"). */
    count: 'Stück',
    toSheet: 'Aufs Blech',
    /** The button in the notice after placing. */
    openSheet: 'Zum Blech',
    saveToLibrary: 'In Bibliothek',
    /** The − and + beside a count. */
    less: (what: string) => `${what}: eins weniger`,
    more: (what: string) => `${what}: eins mehr`,
    preview: (what: string) => `Vorschau ${what}`,
    holes: (n: number) => (n === 1 ? '1 Loch' : `${n} Löcher`),
    parts: (n: number) => (n === 1 ? '1 Teil' : `${n} Teile`),
    /** Note after putting things on the sheet. */
    placed: (placed: number, wanted: number, what: PlacedWhat) => {
      const [one, many, of] = NOUN[what];
      if (placed === wanted) return `${placed === 1 ? `1 ${one}` : `${placed} ${many}`} auf dem Blech.`;
      if (placed === 0) return 'Auf dem Blech ist kein Platz mehr frei. Blech vergrößern oder Teile entfernen.';
      return `${placed} von ${wanted} ${of} auf dem Blech, für ${wanted - placed} ist kein Platz.`;
    },
    /** Opening a library entry would replace this. */
    replaceSketch: 'Aktuelle Skizze ersetzen?',
    replaceText: 'Aktuellen Text ersetzen?',

    /** The template panel and the part templates (also named in the library and on the sheet). */
    templates: {
      title: 'Vorlagen',
      sizes: 'Abmessungen',
      /** Why "Aufs Blech" cannot be tapped: the numbers do not make a part. */
      lockBad: 'Maße passen nicht',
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
        inset: 'Abstand Loch zum Rand',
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
        path: 'Kontur',
        dim: 'Bemaßen',
      },
      redo: 'Wiederherstellen',
      /** The switch: a tap adds to the selection instead of replacing it. */
      multi: 'Mehrere wählen',
      /** Under its symbol in the tool rail. */
      multiShort: 'Mehrere',
      fit: 'Einpassen',
      titleNone: 'Längen und Bedingungen',
      titleTwo: 'Zwei Elemente gewählt',
      titleMany: (n: number) => `${n} Elemente gewählt`,
      /** The chosen element, as the panel's title and in the open-size note (`in`: inside a sentence). */
      element: {
        line: 'Linie',
        horizontal: 'Waagrechte Linie',
        vertical: 'Senkrechte Linie',
        circle: 'Kreis',
        arc: 'Bogen',
        path: 'Freie Kontur',
      },
      elementIn: {
        line: 'Linie',
        horizontal: 'waagrechte Linie',
        vertical: 'senkrechte Linie',
        circle: 'Kreis',
        arc: 'Bogen',
        path: 'freie Kontur',
      },
      /** A free contour: held by its corners, no sizes or conditions. */
      contour: {
        close: 'Kontur schließen',
        corner: 'Ecke',
        left: 'Von links',
        bottom: 'Von unten',
        width: 'Breite gesamt',
        height: 'Höhe gesamt',
        midLeft: 'Mitte von links',
        midBottom: 'Mitte von unten',
        sizeHint: 'Die Kontur wird im Ganzen größer oder kleiner, Löcher darin bleiben, wie sie sind.',
        hint: 'Eine Ecke antippen für Radius und Lage, oder ziehen. Die Kontur dazwischen antippen, um dort eine Ecke einzufügen.',
        cornerHint: 'Gemessen vom linken und unteren Rand der Kontur. Nur der Umriss rund um diese Ecke ändert sich.',
        tight: (mm: string) => `Hier ist nur Platz für Radius ${mm} mm.`,
        crossed: 'Die Kontur kreuzt sich selbst oder eine andere Form. Eine Ecke zurückziehen oder „Rückgängig“.',
        /** On "Aufs Blech" meanwhile. */
        crossedShort: 'Kontur kreuzt sich ›',
        bowed: 'Neben einem Bogen bleibt die Ecke spitz.',
        soft: 'Weich gerundet',
        softHint: 'So rund, wie Platz ist',
        softNow: (mm: string) => `So rund, wie Platz ist: jetzt Radius ${mm} mm`,
        soften: 'Ecken weich runden',
        softenHint: 'Jede Ecke wird so rund, wie Platz ist. Spitzen zwischen runden Ecken bleiben, Breite und Höhe auch.',
        add: 'Ecke hier einfügen',
        remove: 'Ecke entfernen',
        /** With nothing chosen in a sketch with many sizes. */
        many: 'Diese Skizze hat viele Maße, deshalb stehen nur Breite und Höhe an der Zeichnung. Eine freie Form lässt sich leichter an ihren Ecken ändern.',
        make: 'In freie Kontur umwandeln',
        makeHint: 'Der Umriss bleibt, wie er ist, und wird danach an seinen Ecken geändert. Seine Maße und Bedingungen entfallen.',
      },
      conditions: 'Bedingungen',
      /** A size not set yet, in its field and on the canvas. */
      askSize: 'antippen und eingeben',
      unknownSize: '? mm',
      /** The note over the canvas: which size is open; a tap shows it. */
      openAt: (n: number, what: string, chosen: boolean) => `Noch ${n === 1 ? '1 Maß' : `${n} Maße`} offen: ${what}${chosen ? ' (gewählt)' : ''}`,
      /** "Aufs Blech" while sizes are open (rule 1, state open). */
      openShort: (n: number) => (n === 1 ? '1 Maß offen ›' : `${n} Maße offen ›`),
      /** An outline whose lines do not meet (rule 3: the fix in the same box). */
      notClosed: (n: number) => `Form nicht geschlossen: ${n === 1 ? '1 offenes Ende' : `${n} offene Enden`}.`,
      closeLine: 'Mit einer Linie schließen',
      showEnds: 'Offene Enden zeigen',
      /** Why "Aufs Blech" cannot be tapped. */
      lockEmpty: 'erst zeichnen',
      lockOpen: 'Form nicht geschlossen',
      help: 'Mit „Auswählen“ eine Linie antippen für Länge und Winkel, einen Kreis für den Durchmesser. Zwei Elemente antippen für Winkel oder Abstand dazwischen.',
      clearAll: 'Alles löschen',
      /** "Schneidet: Teil mit Umriss · Nur Löcher" (Design-Konzept 6b, Z4). */
      holes: {
        cuts: 'Schneidet:',
        part: 'Teil mit Umriss',
        holes: 'Nur Löcher',
        title: 'Nur Löcher · nichts gewählt',
        what: 'Für Löcher in ein Teil, das schon auf dem Tisch liegt. Jede geschlossene Form wird ein Loch: Schnittbreite nach innen, Anschnitt aus der Mitte.',
        ref: 'Bezug',
        refName: { corner: 'Ecke links vorne', point: 'gewählter Punkt', centre: 'Kreismitte' },
        refMissing: 'fehlt',
        change: 'Ändern',
        changing: 'Abbrechen',
        refWhat: 'An der Maschine fährst du diesen Punkt mit dem Laserkreuz an. Das Teil liegt dabei so wie im Bild: vorne ist unten.',
        refWhatTorch: 'An der Maschine fährst du diesen Punkt mit der Brennerspitze an. Das Teil liegt dabei so wie im Bild: vorne ist unten.',
        noRefWhat: 'Noch kein Bezug. Zwei Hilfslinien, die sich in einer Ecke treffen, geben ihn; oder „Ändern“ und einen Punkt oder Kreis antippen.',
        helpWhat: 'Hilfslinien (gestrichelt) tragen Maße, Kerf schneidet sie nicht. Eine Linie wird zur Hilfslinie über „Als Hilfslinie“, wenn sie gewählt ist.',
        asHelp: 'Als Hilfslinie',
        isHelp: 'Hilfslinie: trägt Maße, wird nicht geschnitten.',
        help: 'Hilfslinie',
        edge: { front: 'Kante vorne', left: 'Kante links' },
        refTag: 'Bezug',
        pickRef: 'Bezug: einen Punkt, ein Linienende oder einen Kreis antippen',
        /** "Weiter zum Schneiden" while the reference is missing (rule 1, state open). */
        refOpen: 'Bezug fehlt ›',
        more: 'Mehr ›',
        less: 'Weniger',
        openAndRef: (n: number) => (n === 1 ? '1 Maß und Bezug offen ›' : `${n} Maße und Bezug offen ›`),
        lockNone: 'keine geschlossene Form',
        discs: 'Das wären Scheiben. Löcher in ein vorhandenes Teil?',
        keepDiscs: 'Scheiben sind richtig',
        /** An outline drawn around the holes: every closed shape is cut, so it would be too. */
        around: 'Der Umriss würde ausgeschnitten. Hier wird jede geschlossene Form ein Loch.',
        aroundAsHelp: 'Als Hilfslinien',
        aroundShow: 'Zeigen',
        aroundOpen: 'Umriss würde ausgeschnitten ›',
        madeHelp: 'Umriss ist jetzt Hilfslinie: trägt Maße, wird nicht geschnitten.',
        count: (n: number) => (n === 1 ? '1 Loch' : `${n} Löcher`),
        defaultName: 'Lochbild',
        toCut: 'Weiter zum Schneiden',
        /** The notice after "Weiter zum Schneiden". */
        inCut: (name: string) => `${name} ist in Schneiden.`,
        openCut: 'Zum Schneiden',
      },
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
      /** A distance to an upright or level line, by the side it is measured from. */
      distanceFrom: (side: 'left' | 'right' | 'bottom' | 'top', mm: string) => `Abstand ${{ left: 'von links', right: 'von rechts', bottom: 'von unten', top: 'von oben' }[side]} ${mm} mm`,
      setList: 'Gesetzt',
      release: 'Maß aufheben',
      releaseLabel: (what: string) => `${what} aufheben`,
      deleteOne: 'Element entfernen',
      deleteMany: 'Elemente entfernen',
      /** A change refused because it cannot hold together with the rest. */
      conflict: 'Geht nicht: widerspricht einem anderen Maß oder einer Bedingung.',
      tooMany: (n: number) => `Höchstens ${n} Löcher in einem Muster.`,
      apart: (mm: string) => `Einzeln angeordnet: in der Skizze liegen sie enger als ${mm} mm.`,
      /** The line under the canvas: what to tap next with the tool. */
      hint: {
        select: 'Antippen wählt ein Element, ein weiteres Antippen ersetzt die Auswahl',
        selectMulti: 'Antippen wählt weitere Elemente dazu, noch einmal antippen nimmt eines heraus',
        pickLine: 'Linie antippen, entlang der die Reihe läuft',
        lineStart: 'Startpunkt antippen',
        lineNext: 'Nächsten Punkt antippen · am Startpunkt schließen',
        rectStart: 'Erste Ecke antippen',
        rectEnd: 'Gegenüberliegende Ecke antippen',
        circleCentre: 'Mittelpunkt antippen',
        circleEdge: 'Punkt auf dem Kreis antippen',
        arcStart: 'Anfang des Bogens antippen',
        arcEnd: 'Ende des Bogens antippen',
        arcThrough: 'Punkt auf dem Bogen antippen',
        quiet: 'Viele Maße: ein Element antippen zeigt seine',
        contour: 'Ecke antippen oder ziehen · Kontur antippen: Ecke einfügen',
        pathStart: 'Erste Ecke antippen',
        pathNext: 'Nächste Ecke antippen',
        pathClose: 'Nächste Ecke antippen · an der ersten Ecke schließen',
        dimFirst: 'Element antippen, das ein Maß bekommt',
        dimSecond: 'Noch einmal antippen: sein eigenes Maß · ein zweites Element: das Maß dazwischen',
        dimNone: 'Zwischen diesen beiden gibt es kein Maß · ein anderes Element antippen',
      },
      grid: (mm: string) => `Raster ${mm} mm`,
      canvas: (n: number) => `Skizze, ${n} Elemente`,
      endLine: 'Linie beenden',

      /** Patterns (Design-Konzept 6a): rows, grids and bolt circles of copies of a template. */
      pattern: {
        repeat: 'Wiederholen',
        kind: { row: 'Reihe', grid: 'Raster', circle: 'Lochkreis' },
        repeatHint: {
          circle: 'Macht Kopien dieses Kreises. Sie folgen ihm, wenn du ihn änderst.',
          shape: 'Macht Kopien dieser Form. Sie folgen ihr, wenn du sie änderst.',
          many: 'Macht Kopien der gewählten Formen. Sie folgen ihnen, wenn du sie änderst.',
        },
        /** What the template is; mm come formatted. */
        look: {
          hole: (d: string) => `Loch ⌀ ${d}`,
          square: (w: string, h: string) => `Quadrat ${w} × ${h}`,
          rect: (w: string, h: string) => `Rechteck ${w} × ${h}`,
          slot: (w: string, h: string) => `Langloch ${w} × ${h}`,
          shape: (w: string, h: string) => `Form ${w} × ${h}`,
          many: (n: number) => `${n} Formen`,
        },
        title: (what: string) => `Muster aus ${what}`,
        holes: (n: number, skipped: number) => (skipped ? `${n - skipped} von ${n} Löchern` : n === 1 ? '1 Loch' : `${n} Löcher`),
        dir: 'Richtung',
        alongLine: 'Linie',
        count: 'Löcher',
        spread: 'Verteilen',
        step: 'Abstand',
        edges: 'Rand zu Rand',
        edge: 'Rand',
        edgeUnit: 'mm bis Lochmitte',
        /** Edge to edge: the step is not set, it follows. */
        stepX: 'Abstand →',
        stepY: 'Abstand ↑',
        stagger: 'Jede zweite Reihe versetzt',
        pcd: 'Teilkreis',
        whole: 'Ganzer Kreis',
        range: 'Bereich',
        span: 'Bereich',
        start: 'Erstes Loch',
        startHint: '0° ist oben, die Kopien folgen im Uhrzeigersinn.',
        skipped: (n: number) => (n === 1 ? '1 Loch ausgelassen' : `${n} Löcher ausgelassen`),
        restore: 'Zurückholen',
        dissolve: 'Muster auflösen',
        first: 'Nur erstes Loch',
        /** A copy tapped (Z3d). */
        copyTitle: (k: number, n: number) => `Loch ${k} von ${n}`,
        copyTag: 'Kopie',
        copyHelp: 'Kopien folgen dem ersten Loch. Größe und Lage änderst du dort, dann ändern sich alle.',
        toFirst: 'Zum ersten Loch ›',
        skipThis: 'Dieses Loch auslassen',
        keepThis: 'Dieses Loch zurückholen',
        label: 'Muster',
        edit: 'Ändern ›',
        /** One line about a pattern: "Reihe · 7 · Rand 20". */
        rowEdges: (n: number, mm: string) => `Reihe · ${n} · Rand ${mm}`,
        rowStep: (n: number, mm: string) => `Reihe · ${n} · Abstand ${mm}`,
        grid: (nx: number, ny: number, dx: string, dy: string) => `Raster · ${nx} × ${ny} · Abstand ${dx} × ${dy}`,
        circle: (n: number, d: string) => `Lochkreis · ${n} · ⌀ ${d}`,
        /** On the canvas. */
        template: 'Vorlage',
        times: (n: number) => `${n}×`,
        skippedTag: 'ausgelassen',
        copyTagAt: (k: number) => `Loch ${k} · Kopie`,
        outside: (n: number) => `${n} außerhalb`,
        tooClose: (n: number) => `${n} zu eng`,
        pcdTag: (d: string) => `⌀ ${d} Teilkreis`,
        follows: 'Abstand ergibt sich',
        followHint: 'Erstes Loch ändern: alle folgen.',
        followEdges: 'Erstes Loch ändern: alle folgen. Blech länger: die Löcher rücken mit.',
        /** The check (rule 3): what is wrong, and the computed ways out in the same box. */
        out: (n: number) => (n === 1 ? '1 Loch ragt über den Rand.' : `${n} Löcher ragen über den Rand.`),
        tight: (n: number) => (n === 1 ? '1 Loch liegt zu eng.' : `${n} Löcher liegen zu eng.`),
        web: (mm: string) => `Mindestens ${mm} mm Steg.`,
        noFix: {
          out: 'Weniger Löcher oder einen kleineren Abstand einstellen.',
          tight: 'Weniger Löcher oder einen größeren Abstand einstellen.',
          first: 'Das erste Loch ins Teil ziehen, die Kopien folgen.',
        },
        check: 'Muster prüfen ›',
        keepFirst: (what: string) => `Erst das Muster prüfen: ${what}`,
        fix: {
          fewer: (n: number) => `${n} Löcher, mittig`,
          fewerCircle: (n: number) => `${n} Löcher`,
          fewerGrid: (nx: number, ny: number) => `${nx} × ${ny} Löcher, mittig`,
          /** Fewer holes with more room between them, when the spacing alone cannot grow. */
          fewerWider: (nx: number, ny: number, step: string) => `${nx} × ${ny} Löcher, Abstand ${step}`,
          step: (step: string) => `Abstand ${step}, mittig`,
          centre: 'Mittig setzen',
          edge: (mm: string) => `Rand ${mm} mm`,
          pcd: (d: string) => `Teilkreis ⌀ ${d}`,
        },
      },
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

    /** Opening a drawing: DXF or SVG. */
    file: {
      /** Name of a part from a drawing without a file name. */
      defaultName: 'Form',
      drawing: (file: string) => `Zeichnung ${file}`,
      unit: (unit: string) => `Einheit ${unit}`,
      /** DXF that states no unit: the operator says what its numbers are. */
      unitOf: 'Einheit',
      unitMissing: 'steht nicht in der Datei',
      millimetres: 'Millimeter',
      inch: 'Zoll',
      partsOf: (on: number, all: number) => `Teile · ${on} von ${all}`,
      part: (n: number) => `Teil ${n}`,
      all: 'Alle',
      none: 'Keine',
      openOther: 'Andere Datei',
      countEach: 'Anzahl je Teil',
      lead: 'Eine Zeichnung als DXF oder SVG öffnen.',
      about: 'Geschlossene Linien werden zu Teilen, Linien darin zu Löchern.',
      program: 'Fertigen G-Code öffnest du unter „Maschine“.',
      isProgram: 'Das ist ein fertiges Programm, keine Zeichnung. Öffne es unter „Maschine“.',
      open: 'Zeichnung öffnen',
      /** SVG: size of the whole drawing. */
      whole: 'Ganze Zeichnung',
      width: 'Breite',
      height: 'Höhe',
      ask: 'Stimmt die Größe?',
      which: 'Welche Größe stimmt?',
      askWhy: 'In der Datei steht kein Maß in mm. Für eine andere Größe tippe auf Breite oder Höhe, das andere Maß passt sich an.',
      size: (w: string, h: string) => `${w} × ${h} mm`,
      sizeOk: (w: string, h: string) => `${w} × ${h} mm stimmt`,
      /** Under "Aufs Blech". */
      sizeFirst: 'erst Größe prüfen ›',
      nonePicked: 'kein Teil angehakt',
      /** Places where the lines do not meet: shown in the picture, repaired on request. */
      spots: {
        canRepair: 'Kerf kann reparieren',
        repairAll: (n: number) => (n === 1 ? '1 Stelle reparieren' : `${n} Stellen reparieren`),
        single: 'Einzeln ansehen',
        notCut: 'Wird nicht geschnitten',
        done: (n: number) => (n === 1 ? '1 Stelle repariert' : `${n} Stellen repariert`),
        view: 'Ansehen',
        undo: 'Rückgängig',
        fileStays: 'Deine Datei bleibt unverändert.',
        gap: (mm: string) => `Lücke, ${mm} mm`,
        outlineOpen: (mm: string) => `Außenkontur offen, ${mm} mm`,
        over: (mm: string) => `Linie steht ${mm} mm über`,
        line: (mm: string) => `Einzelne Linie, ${mm} mm`,
        run: (mm: string) => `Offener Linienzug, ${mm} mm`,
        /** What the spot costs. */
        holeMissing: 'Dieses Loch fehlt sonst',
        partMissing: 'Dieses Teil fehlt sonst',
        holeLeft: 'Dieses Loch fehlt',
        partLeft: 'Dieses Teil fehlt',
        noShape: 'gehört zu keiner Form',
        notClosed: 'schließt sich nicht',
        /** Many of a kind on one line. */
        gaps: (n: number) => (n === 1 ? '1 Lücke' : `${n} Lücken`),
        overs: (n: number) => (n === 1 ? '1 Linie steht über' : `${n} Linien stehen über`),
        lines: (n: number) => (n === 1 ? '1 einzelne Linie' : `${n} einzelne Linien`),
        runs: (n: number) => (n === 1 ? '1 offener Linienzug' : `${n} offene Linienzüge`),
        upTo: (mm: string) => `bis ${mm} mm`,
        leftOpen: (mm: string) => `so gelassen, bis ${mm} mm`,
        /** The spot seen close up. */
        gapHow: 'Kerf ergänzt die gestrichelte Linie.',
        overHow: 'Das überstehende Stück fällt weg.',
        maybeMeant: 'Vielleicht ist das Absicht.',
        gapDone: 'Die Lücke ist geschlossen.',
        overDone: 'Das überstehende Stück ist weg.',
        repair: 'Reparieren',
        leave: 'So lassen',
        repairAfterAll: 'Doch reparieren',
        whole: 'Ganze Zeichnung',
        next: 'Nächste Stelle',
        of: (i: number, n: number) => `${i} von ${n}`,
        mark: (n: number) => `Stelle ${n}`,
        marks: (n: number) => `${n} Stellen`,
        missing: (n: number) => (n === 1 ? '1 fehlt' : `${n} fehlen`),
        /** Under "Aufs Blech". */
        missingWhat: (holes: number, parts: number) => {
          const h = holes === 1 ? '1 Loch' : `${holes} Löcher`;
          const p = parts === 1 ? '1 Teil' : `${parts} Teile`;
          if (!parts) return holes === 1 ? `${h} fehlt` : `${h} fehlen`;
          if (!holes) return parts === 1 ? `${p} fehlt` : `${p} fehlen`;
          return `${p} und ${h} fehlen`;
        },
        repairFirst: 'erst reparieren',
        nothingClosed: 'keine geschlossene Form',
        savedLacking: (saved: string, missing: string) => `${saved} ${missing}.`,
        nothingHow: 'Kerf schneidet nur geschlossene Umrisse. Schließe den Umriss im Zeichenprogramm und öffne die Datei neu.',
      },
    },
  },
};
