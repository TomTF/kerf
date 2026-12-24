/** German texts for: parts from Onshape (Zeichnen › Datei, Einstellungen › Onshape). Spread into index.ts; the English twin is en/onshape.ts. */
import type { FailureKind } from '../../onshape/backend';

const failure: Record<FailureKind, string> = {
  key: 'Onshape nimmt den Schlüssel nicht an.',
  access: 'Der Schlüssel darf das nicht lesen. In Onshape braucht er das Recht, Dokumente zu lesen.',
  limit: 'Die Abfragen deines Onshape-Kontos für dieses Jahr sind aufgebraucht. Exportiere das Teil in Onshape als DXF und öffne es hier.',
  busy: 'Zu viele Abfragen auf einmal. Warte einen Moment.',
  offline: 'Onshape ist nicht erreichbar. Geht das Internet?',
  timeout: 'Onshape braucht zu lange. Versuch es noch einmal.',
  gone: 'Das gibt es in Onshape nicht oder nicht mehr.',
  server: 'Onshape hat etwas geantwortet, das Kerf nicht versteht.',
  store: 'Der Schlüsselspeicher von Windows antwortet nicht.',
};

export const onshape = {
  onshape: {
    failure,
    /** Zeichnen › Datei. */
    from: 'Aus Onshape',
    title: 'Teile aus Onshape',
    otherFile: 'Andere Datei',
    otherPart: 'Anderes Teil',
    again: 'Neu holen',
    back: 'Zurück',
    search: 'Name oder Link',
    searchHint: 'Dokument suchen oder Link einfügen',
    go: 'Suchen',
    recent: 'Zuletzt geholt',
    documents: 'Deine Dokumente',
    results: (find: string) => `Gefunden zu „${find}“`,
    all: 'Alle zeigen',
    refresh: 'Aktualisieren',
    more: 'Mehr laden',
    none: 'Noch keine Dokumente in deinem Onshape-Konto.',
    noneFound: (find: string) => `Kein Dokument mit „${find}“ im Namen.`,
    studios: 'Part Studios',
    noStudios: 'In diesem Dokument ist kein Part Studio.',
    otherTab: 'Der Link zeigt auf kein Part Studio. Wähle eines aus:',
    loading: 'Onshape wird gefragt …',
    fetching: 'Teile werden geholt …',
    nothing: (name: string) => `In „${name}“ ist kein flaches Teil.`,
    nothingHow: 'Kerf schneidet Teile, die überall gleich dick sind, und Blechteile mit Abwicklung.',
    setUp: 'Kerf holt flache Teile direkt aus deinen Onshape-Dokumenten. Dafür braucht es einmal einen Schlüssel aus deinem Onshape-Konto.',
    toSetUp: 'Einrichten',
    newKey: 'Neuen Schlüssel eingeben',
    retry: 'Nochmal versuchen',
    lost: (part: string, name: string) => `„${part}“ gibt es in „${name}“ nicht mehr. Hake ein Teil an.`,
    /** Web demo, below "Zeichnung öffnen". */
    inApp: 'Teile aus Onshape holt die Windows-App.',

    /** A part in the list, and what "Aufs Blech" says. */
    thick: (mm: string) => `${mm} mm dick`,
    unknown: 'Dicke unbekannt',
    bent: 'Abwicklung',
    wrongSheet: (mm: string, sheet: string) => `${mm} mm dick, Blech hat ${sheet} mm`,
    wrongSheets: (sheet: string) => `andere Dicke, Blech hat ${sheet} mm`,

    changeSheet: 'Blech ändern',

    /** Bibliothek. */
    thickness: 'Dicke',
    fetch: 'Neu holen',
    note: (name: string) => `Aus Onshape, „${name}“. Neu holen öffnet den Stand von jetzt in „Zeichnen“.`,
    noteAway: (name: string) => `Aus Onshape, „${name}“.`,
    noteVersion: (name: string) => `Aus Onshape, „${name}“, feste Version.`,

    /** Einstellungen › Onshape. */
    now: { away: 'In der Demo absichtlich aus', off: 'Nicht verbunden', refused: 'Schlüssel abgelehnt', on: 'Verbunden' },
    how: 'So bekommst du einen Schlüssel',
    steps: [
      'Auf cad.onshape.com oben rechts auf dein Konto, dann „Mein Konto“ und links „Entwickler“.',
      'Unter „API-Schlüssel“ einen neuen anlegen. Als Recht genügt, Dokumente zu lesen.',
      'Beide Teile hier einfügen. Onshape zeigt den geheimen nur dieses eine Mal.',
    ],
    access: 'API-Schlüssel',
    secret: 'Geheimer Schlüssel',
    connect: 'Verbinden',
    testing: 'Wird geprüft …',
    connected: 'Verbunden',
    keyStore: 'Kerf legt beide im Schlüsselspeicher von Windows ab und schickt sie nur an cad.onshape.com.',
    key: 'Schlüssel',
    remove: 'Entfernen',
    askRemove: 'Schlüssel von diesem Gerät entfernen? In Onshape gilt er weiter, bis du ihn dort löschst.',
    calls: 'Abfragen',
    used: (n: number) => `${n} von diesem Gerät in diesem Jahr`,
    usedOf: (free: string) => `Kostenlose Konten haben ${free} im Jahr. Einmal Teile holen braucht etwa 4.`,
    getParts: 'Teile holen',
    away: {
      title: 'In dieser Demo absichtlich ausgeschaltet',
      why: 'Für Onshape braucht Kerf einen Schlüssel aus deinem Konto. So einen Schlüssel soll niemand in eine Webseite eintippen, deshalb gibt es das nur in der Windows-App.',
      what: 'Dort wählst du ein Dokument, und Kerf holt daraus die flachen Teile mit Name und Dicke.',
      app: 'App herunterladen',
    },
  },
};
