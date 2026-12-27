/** German texts for Einstellungen › Sicherung. Spread into index.ts; the English twin is en/backup.ts. */
const parts = (n: number) => (n === 1 ? '1 Teil' : `${n} Teile`);
const jobs = (n: number) => (n === 1 ? '1 Job' : `${n} Jobs`);
const list = (all: string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} und ${all.at(-1)}` : (all[0] ?? ''));
const both = (p: number, j: number) => [p ? parts(p) : '', j ? jobs(j) : ''].filter(Boolean).join(' und ');

export const backup = {
  backup: {
    look: 'Ansehen',
    /** In the list of topics. */
    never: 'Noch keine',
    folderGone: 'Ordner fehlt',
    failedShort: 'Ging nicht',
    byHand: 'Als Datei',

    last: (when: string) => `Zuletzt ${when}`,
    /** The chosen folder is not there. */
    lastHere: (when: string) => `Zuletzt ${when}, nur auf diesem PC`,
    none: 'Noch keine Sicherung',
    byItself: 'Kerf sichert von selbst, nach jedem Job und beim Beenden.',
    /** What there is now, not what is in the last one. */
    counts: (p: number, j: number, m: number) => `Jetzt in Kerf: ${parts(p)} · ${jobs(j)} · ${m === 1 ? '1 Maschine' : `${m} Maschinen`}`,
    copy: (p: number, j: number) => `${parts(p)} · ${jobs(j)}`,
    failed: 'Die letzte Sicherung ging nicht.',
    shrunk: (was: number, is: number) => `Beim letzten Mal waren es ${parts(was)}, jetzt ${is}. Kerf löscht deshalb keine alte Sicherung.`,
    keys: 'Schlüssel für Onshape und KI sind nie dabei.',

    folder: 'Ordner',
    inCloud: (name: string) => `Der Ordner liegt in ${name} und damit nicht nur auf diesem PC.`,
    onlyHere: 'Liegt nur auf diesem PC. Sicherer ist ein USB-Stick oder ein Cloud-Ordner.',
    otherDisk: 'Liegt auf einem anderen Laufwerk.',
    away: (dir: string) => `Der Ordner ${dir} ist nicht da. Steckt der USB-Stick?`,
    meanwhile: (dir: string) => `Kerf sichert solange in ${dir} und holt es nach, sobald der Ordner wieder da ist.`,
    thereLast: (when: string) => `Dort zuletzt ${when}.`,
    other: 'Anderer Ordner …',
    now: 'Jetzt sichern',
    saving: 'Sichert …',
    retry: 'Noch einmal versuchen',
    done: 'Gesichert.',
    jobRuns: 'Ein Job läuft. Danach sichert Kerf von selbst.',

    /** Choosing the folder. */
    where: 'Wohin sichern?',
    documents: 'Dokumente',
    drive: (letter: string, name: string) => (name ? `Laufwerk ${name} (${letter})` : `Laufwerk ${letter}`),
    stick: (letter: string, name: string) => `USB-Stick ${name ? `${name} ` : ''}(${letter})`,
    here: 'jetzt',
    own: 'Oder ein anderer Ordner',
    ownHint: 'Den ganzen Pfad, zum Beispiel D:\\Sicherung',
    take: 'Hierhin sichern',
    typeFirst: 'Erst den Pfad eintippen',
    noPlace: 'Dorthin kann Kerf nicht schreiben. Der Ordner bleibt, wie er war.',
    moved: 'Kerf sichert ab jetzt dort.',

    restore: 'Zurückholen',
    restoreText: 'Auf einem neuen PC, oder wenn etwas verloren ging.',
    see: 'Sicherungen ansehen',
    back: 'Zurück',
    which: 'Welche Sicherung?',
    noCopies: 'In dem Ordner liegt noch keine Sicherung.',
    more: (n: number) => `${n} ältere zeigen`,
    file: 'Andere Datei …',
    reading: 'Wird gelesen …',
    broken: 'Diese Datei ist beschädigt oder keine Sicherung von Kerf.',
    newer: 'Diese Sicherung stammt von einem neueren Kerf. Bring erst Kerf auf den neuesten Stand.',
    unreadable: 'Die Datei ließ sich nicht lesen.',

    /** What of one. */
    fromHere: 'Von diesem PC.',
    fromPc: (pc: string) => `Vom PC ${pc}.`,
    what: 'Was willst du zurückholen?',
    nothing: 'Hier fehlt nichts.',
    nothingText: 'Alles aus dieser Sicherung ist auch hier.',
    library: 'Bibliothek',
    libraryText: (missing: number, other: number, gone: number) =>
      [missing ? `${parts(missing)} ${missing === 1 ? 'fehlt' : 'fehlen'} hier` : '', other ? `${other} ${other === 1 ? 'ist' : 'sind'} hier anders` : '', gone ? `${gone} hast du hier gelöscht` : ''].filter(Boolean).join(', '),
    chosen: (n: number, all: number) => `${n} von ${all} gewählt`,
    choose: 'Auswählen',
    history: 'Verlauf',
    historyText: (n: number) => `${jobs(n)} ${n === 1 ? 'fehlt' : 'fehlen'} hier`,
    historyGone: 'Gelöschte Jobs',
    historyGoneText: (n: number) => `${jobs(n)} hast du hier gelöscht`,
    machine: 'Maschine',
    machineOther: (name: string, n: number) => `Kommt als „${name}“ dazu${n ? `, ${n === 1 ? '1 Schnittwert ist' : `${n} Schnittwerte sind`} anders` : ''}`,
    machineMissing: (name: string) => `„${name}“ fehlt hier`,
    only: 'Es kommt nur etwas dazu. Was hier ist, bleibt, wie es ist.',
    go: (p: number, j: number, m: number) => `${list([p ? parts(p) : '', j ? jobs(j) : '', m ? (m === 1 ? '1 Maschine' : `${m} Maschinen`) : ''].filter(Boolean))} zurückholen`,
    goNone: 'Zurückholen',
    pick: 'Erst etwas auswählen',
    /** Told afterwards. */
    brought: (p: number, j: number) => (p || j ? `${both(p, j)} zurückgeholt.` : ''),
    full: 'Nicht zurückgeholt: Speicher voll.',
    machineBack: 'Maschine dazugekommen. Umschalten unter „Maschinenprofil“.',

    whichParts: 'Welche Teile?',
    every: 'Alle',
    noOne: 'Keine',
    useParts: (n: number) => (n ? `${parts(n)} übernehmen` : 'Keine Teile übernehmen'),
    missing: 'Fehlen hier',
    differ: 'Sind hier anders',
    deleted: 'Hast du hier gelöscht',
    sizeHere: (size: string, here: string) => `${size}, hier ${here}`,
    sizeSame: (size: string, how: string) => `${size} wie hier, ${how}`,

    /** The first start on a new computer. */
    found: 'Sicherung gefunden',
    orNew: 'Oder neu einrichten',
    foundText: (when: string, pc: string, p: number, j: number) => `Vom PC ${pc}, zuletzt ${when}: ${both(p, j)}. Alles übernehmen, auch Maschine und Einstellungen?`,
    foundTake: 'Alles übernehmen',

    /** The web demo. */
    webText: 'In der Demo liegt alles nur in diesem Browser. Als Datei kannst du es aufheben und in Kerf auf dem PC wieder laden.',
    webSave: 'Als Datei speichern',
    webLoad: 'Aus Datei laden',
    webSaved: (name: string) => `„${name}“ gespeichert.`,

    /** Told in a notice. */
    missingNotice: (dir: string) => `Der Ordner ${dir} für die Sicherung fehlt.`,
    failedNotice: 'Die Sicherung ging nicht.',
    noFiles: 'Kerf kann seine Dateien nicht öffnen und merkt sich alles nur im Fenster.',
    older: 'Eine Datei war beschädigt. Kerf hat den Stand davor genommen.',
    lost: 'Eine Datei war beschädigt. Hol den letzten Stand aus der Sicherung zurück.',
    notWritten: 'Kerf kann gerade nicht speichern. Ist die Festplatte voll?',
  },
};
