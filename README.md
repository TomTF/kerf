<img src="assets/icon.svg" width="64" alt="">

# Kerf

*English summary: Kerf is a desktop app (Tauri 2, Rust, Svelte 5) for a self-built CNC plasma table. It draws simple parts or imports DXF, lays them out on the sheet, writes the G-code and runs the machine: a FluidNC controller (Elecrow Corgi board), a Hypertherm Powermax 45 SYNC and a self-built ESP32 torch height control. The UI is in German; a built-in simulator lets you try everything without a machine.*

Kerf ist CAD, CAM und Bedienpanel in einer App für einen selbst gebauten CNC-Plasmatisch. Man zeichnet ein Teil oder öffnet eine DXF-Datei, legt die Teile auf die Tafel, prüft den Job in der Vorschau und schneidet ihn, alles vom selben Touch-Laptop aus. Die Maschine dahinter: FluidNC auf dem Elecrow Corgi, eine Hypertherm Powermax 45 SYNC und eine eigene Höhenregelung (THC) mit ESP32.

![Schneiden: acht Teile auf der Tafel, mit Zündpunkten und Schnittreihenfolge](docs/screenshots/schneiden-tafel.png)

> **Stand:** Kerf ist gegen den eingebauten Simulator und die Steuerung ohne Mechanik getestet, noch nicht an einer fertig aufgebauten Maschine. Details unter [Stand](#stand).

## Inhalt

- [Bilder](#bilder)
- [Was Kerf kann](#was-kerf-kann)
- [Hardware](#hardware)
- [Simulator](#simulator)
- [Bauen und entwickeln](#bauen-und-entwickeln)
- [Stand](#stand)
- [Sicherheit](#sicherheit)
- [Lizenz](#lizenz)

## Bilder

| | |
|---|---|
| ![Zeichnen: Skizze mit Maßen und Bedingungen](docs/screenshots/zeichnen-skizze.png) | ![Vorschau: der fertige G-Code wird abgespielt, mit Höhenverlauf und Zeitleiste](docs/screenshots/vorschau.png) |
| **Zeichnen:** freie Skizze mit Maßen, Winkel und Bedingungen | **Vorschau:** das Programm, das die Maschine bekommt, wird abgespielt |
| ![Maschine: Position, Jog-Pad, Job geladen, Liste „Vor dem Start“ erledigt](docs/screenshots/maschine-bereit.png) | ![Maschine: Laufanzeige mit Kontur 7 von 27, Lichtbogenspannung und Vorschub](docs/screenshots/maschine-job-laeuft.png) |
| **Maschine:** Nullpunkt gesetzt, Z angetastet, Job bereit | **Laufender Job:** Kontur, Restzeit, Lichtbogenspannung, Vorschub ±10 % |

Alle Bilder sind im Simulator aufgenommen (1280 × 800).

## Was Kerf kann

Die App hat vier Bereiche in der linken Leiste: **Zeichnen**, **Schneiden**, **Maschine** und **Bibliothek**. Die Statusleiste unten ist immer sichtbar, mit Zustand, Position, THC-Werten sowie **Pause** und **Stopp**. Die Bedienung ist für Touch auf 12–14 Zoll ausgelegt (Schaltflächen mindestens 48 px), mit dunklem Thema.

### Zeichnen

- **Vorlagen:** Rechteck mit Eckenradius, Ronde, Ring, Flansch mit Lochkreis, Lochplatte, Langloch, Knotenblech, Winkel. Maße antippen, Ziffernblock, das Teil aktualisiert sich sofort.
- **Skizze:** Linienzug, Rechteck, Kreis, Bogen durch drei Punkte. Fangen an vorhandenen Punkten und am Raster. Maße (Länge, Durchmesser, Radius, Winkel, Abstand) und Bedingungen (waagrecht, senkrecht, gleich, parallel, rechtwinklig, berührend). Gelöst wird mit einem eigenen kleinen Löser in TypeScript (Gauß-Newton mit Levenberg-Marquardt-Dämpfung), ohne fremden Code. Nicht festgelegte Elemente sind gestrichelt, „Noch n Maße offen“ zeigt, was fehlt. Rückgängig und Wiederholen.
- **Text:** Systemschriften oder eine eigene TTF/OTF-Datei. Als einzelne Buchstaben oder als Schild (Platte mit ausgeschnittenem Text, Innenformen wie bei „A“ oder „O“ über Stege gehalten). Warnt bei zu engen Buchstaben, zu kleinen Innenformen und zu schmalen Stegen.
- **DXF-Import:** Linien, Kreise, Bögen, Polylinien mit Bögen, Splines und Ellipsen. Die Einheit kommt aus `$INSUNITS`, Lücken bis 0,1 mm werden geschlossen, Löcher werden erkannt. Offene Konturen und nicht gelesene Elemente (Text, Bemaßung) werden gemeldet. Teile aus Onshape kommen vorerst als DXF-Export.
- **Bibliothek:** Teile aus Vorlage, Skizze, Text und DXF unter einem Namen speichern, mit Anzahl auf die Tafel legen. Teile aus Vorlage, Skizze und Text lassen sich später weiter bearbeiten.

### Schneiden

- **Tafel:** Größe einstellbar, Teile ziehen und drehen, gleiche Teile als eine Zeile mit ×n. **Anordnen** legt die Teile automatisch in Reihen mit Abstand und Rand. Das ist einfaches Reihen-Packen, kein Nesting freier Formen; von Hand nachschieben geht immer.
- **Schnitttabelle** für die Powermax 45 SYNC, Hand- und Maschinenbrenner, Baustahl, Edelstahl und Alu: Vorschub, Zündhöhe, Einstechzeit, Schnitthöhe, Fugenbreite, Soll-Spannung. Das sind **Richtwerte**, und die App sagt das auch. Die Werte lassen sich je Material und Dicke anpassen und als „nach Probeschnitt geprüft“ markieren.
- **Fugenkorrektur** in der App, echte Bögen bleiben Bögen (kein G41/G42). Außenkonturen im Uhrzeigersinn, Löcher gegen.
- **Anschnitt und Auslauf** als Viertelbogen zur Abfallseite, nur an Außenecken oder auf Kanten, nie an Innenecken. Anschnitte meiden Nachbarteile.
- **Kleine Löcher** (unter 2,5 × Blechdicke): Anschnitt aus der Mitte, weniger Vorschub, THC aus, Overburn.
- **Reihenfolge:** Löcher vor der Außenkontur, verschachtelte Teile von innen nach außen, kurze Wege (nächster Nachbar, nachgebessert mit 2-opt und Or-opt) und kein Eilgang über schon geschnittene Teile.
- Liegen Teile zu eng, entsteht kein Job, und die App sagt, warum. Unter der Tafel stehen Zündungen, Schnittlänge und Zeit.

### G-Code

Kerf schreibt den Ablauf des Fusion-360-Plasma-Posts V1.0.49, auf den Steuerung und THC abgestimmt sind. Je Kontur:

```
G0 X.. Y..          zum Einstich
G38.2 Z.. F..       Blech antasten (Schwimmerkopf)
G10 L20 P1 Z-1.5    Z0 = Blechoberfläche (Schaltweg abgezogen)
G0 X.. Y.. Z..      Zündhöhe, X/Y neu gesetzt
M3 S1000            Brenner ein (FluidNC wartet auf Arc-OK)
G4 P..              Einstechen
G1 Z.. F..          auf Schnitthöhe
...                 Anschnitt
M62 P0              THC ein
G1/G2/G3 ...        Kontur
M63 P0              THC aus, Höhe halten
...                 Auslauf
M5                  Brenner aus
G0 Z15              sichere Höhe
```

- Vor **jeder** Zündung wird angetastet. Die Antastung sucht nur bis kurz unter das Blech, damit das Ziel im Z-Verfahrweg bleibt.
- Nach dem Antasten werden X und Y neu gesetzt: FluidNC legt die Position dort auf das Schrittraster, und der nächste Bogen würde sonst mit `error:33` abgelehnt.
- Bögen werden als G2/G3 mit I/J geschrieben. Fast gerade oder winzige Bögen werden zu Linien, weil sie die Bogenprüfung von FluidNC (32-Bit-Gleitkomma) nicht bestehen würden.
- Der Kopf ist lesbar: Material, Dicke, Strom, Brenner, Fuge, Schnittwerte, Antastung, Anschnitt, wo der Nullpunkt liegt, Zahl der Zündungen, Schnittlänge und Zeit. Jede Kontur hat einen Kommentar wie `(Kontur 3/27 - Flansch DN80: Bohrung 2, D14)`.
- **Nur ASCII.** FluidNC liest jedes Byte ab 0x80 als Sofortbefehl, auch in einem Kommentar. Umlaute werden umschrieben (`Zuendhoehe`), Steuerzeichen entfernt.
- Die **Zeitschätzung** rechnet jede Bewegung als Trapez mit den Beschleunigungen und Eilganggeschwindigkeiten der Config und der Eckgeschwindigkeit nach Junction Deviation, dazu die Einstechzeiten. Der G-Code-Kopf und die Anzeige nutzen dieselbe Rechnung.
- G-Code aus Fusion (Plasma-Post) lässt sich ebenso öffnen, prüfen und schneiden.

Wie das abgesichert ist:

- **G-Code-Audit** (`crates/kerf-cam/tests/gcode_audit.rs`): Ein eigener Leser baut aus dem Programmtext jeden Schnitt nach und vergleicht ihn mit der Zeichnung: Versatz um die halbe Fuge, Richtung, Anschnitte nur im Abfall, Abstand der Einstiche, Löcher vor ihrer Kontur, Bogenradien so, wie FluidNC sie prüft, und nur Wörter, die FluidNC v4 kennt. Ein Lauf mit Zufallsteilen (Fuzzing) hat Grenzfälle gefunden; die kleinsten davon stehen dort als feste Tests.
- **Durch den Simulator** (`crates/kerf-sim/tests/kerf_cam_programs.rs`): Kerfs Programme laufen Zeile für Zeile durch die simulierte Steuerung, mit Bogenprüfung und mit Soft-Limits. Jede Zeile muss angenommen werden, am Ende steht die Maschine still und der Brenner ist aus.
- Die Planung prüft den Fugenversatz selbst nach. Geht er nicht auf, wird das Teil nicht geschnitten, und die App warnt.

### Vorschau

Vor jeder echten Fahrt lässt sich der fertige G-Code abspielen, eigene Jobs wie Fusion-Dateien: Brennerkopf, Eilgänge, Zündpunkte, Z-Verlauf, THC an/aus, Tempo 1–50×, Zeitleiste mit Zündmarken. Automatische Prüfungen:

- alle Bahnen im Verfahrweg (mit dem aktuellen Nullpunkt), Z-Nullpunkt plausibel,
- vor jeder Zündung angetastet, THC aus vor `M5`, am Ende Brenner aus,
- Innenkonturen vor Außenkonturen (Hinweis),
- kein Eilgang über geschnittene Teile (Hinweis).

Fehler sperren den Start und führen dorthin, wo sie sich beheben lassen: an die Maschine (Nullpunkt, Z antasten) oder zurück zur Tafel.

### Maschine

- **Verbinden** mit der Steuerung über WLAN (WebSocket), Suche nach Geräten im Netz, oder mit dem Simulator. Verbinden bewegt nie die Maschine und sendet kein `$X`, keinen Reset und keinen Feed-Hold.
- **Referenzfahrt**, **Entsperren**, Anzeige der Eingänge (Endschalter X/Y/Z, Schwimmer, Feed-Hold-Taster).
- **Jog-Pad:** Tippen = ein Schritt (0,1 / 1 / 10 / 100 mm), Halten = Dauerfahrt, Loslassen = Jog-Cancel. Dauerfahrten zielen höchstens auf das Ende des Verfahrwegs, damit ein verlorenes „Loslassen“ nicht darüber hinaus fährt.
- **Nullpunkt** je Achse oder „Nullpunkt X/Y“ an der Blechecke, jeweils mit „Rückgängig“ (setzt den alten Versatz mit `G10 L2` zurück, ohne Bewegung).
- **Blech ausrichten:** zwei Punkte an der Blechkante anfahren (mindestens 50 mm auseinander, höchstens 15° schief). Die Drehung wird in den G-Code eingerechnet.
- **Z antasten** setzt Z0 auf das Blech; **Antasten testen** prüft den Schwimmer.
- **Umriss abfahren:** das Rechteck des Jobs auf sicherer Höhe abfahren, Brenner aus.
- **Vor dem Start:** Liste mit Referenzfahrt, Nullpunkt für dieses Blech, Vorschau angesehen, Umriss abgefahren, THC-Soll wie im Job. Sie informiert nur; die Start-Rückfrage nennt die offenen Punkte und die echten Werte. Weicht der THC-Sollwert vom Job ab, bietet sie „Auf … V setzen und starten“ an. Wurde derselbe Job mit demselben Nullpunkt schon geschnitten, warnt sie.
- **Übertragung:** Hat die Steuerung eine lesbare SD-Karte, lädt Kerf den Job hoch (alte Datei löschen, Größe nach dem Upload prüfen) und startet ihn dort. Ein WLAN-Aussetzer bricht den Schnitt dann nicht ab. Ohne SD-Karte streamt Kerf Zeile für Zeile über den WebSocket, jede Zeile wartet auf ihr `ok`. Das ist die Notlösung: Reißt dabei die Verbindung ab, endet der Job.
- **Laufanzeige:** Kontur n von m, Restzeit, Lichtbogenspannung, THC-Korrektur, Vorschub-Override in 10-%-Schritten, Fortschritt auch in der Statusleiste.
- **Fortsetzen ab Kontur n:** Nach Stopp oder Abbruch (zum Beispiel Bogenabriss) erzeugt Kerf einen Rest-Job ab dieser Kontur, mit Anheben, Anfahren, Modalzustand und vollem Antast- und Zündablauf. Bei SD-Jobs nimmt Kerf im Zweifel eine Kontur früher. Programme mit `G91` lassen sich so nicht fortsetzen.
- **THC-Reiter:** Lichtbogenspannung, Zustand, Korrektur, Störungen. Soll-Spannung und Wartezeit nach dem Zünden lassen sich ändern, aber nur, wenn der THC aus ist und kein Job läuft. Der THC verbindet sich zusammen mit der Maschine.
- **Konsole** für Sonderfälle: `$`-Befehle und G-Code direkt, mit Verlauf, Befehlsauswahl und einer Erklärung jeder Zeile auf Deutsch. `M3` (Brenner ein) steht bewusst nicht in der Auswahl. Während eines Jobs zeigt die Konsole nur an.

### Verhalten bei Fehlern

- **Stopp** sendet den Reset (Ctrl-X) an FluidNC. Die Steuerung hält an, und die `PlasmaSpindle` schaltet den Brenner bei jedem Alarm ab (`off_on_alarm: true`). **Pause** ist ein Feed-Hold, **Weiter** der Cycle-Start.
- Ein gestreamter Job endet bei `error:N`, bei verlorenen Meldungen oder bei Abbruch mit einem Reset und nicht mit einem Feed-Hold, damit der Brenner nicht weiterbrennt.
- **Verbindung verloren:** Kerf verbindet sich neu (nach 1, 2, 4, 8, 15 s) und übernimmt einen laufenden SD-Job; danach meldet es, ob die Datei bis zum Ende gelesen wurde. Trennen während eines SD-Jobs fragt nach: „Job anhalten und trennen“ oder „Trennen, Job läuft weiter“. „Angehalten“ meldet Kerf nur, wenn der Reset wirklich hinausging.
- Neuladen des Fensters (F5, Strg+R) ist in der App gesperrt, damit ein laufender Job nicht aus dem Blick gerät.
- **Lichtbogen-Alarm:** Meldet der THC einen Lichtbogen (oder meldete er ihn zuletzt), während die Maschine nicht erreichbar ist (Verbindung weg oder 5 s keine Meldung), zeigt jede Ansicht einen roten Balken „THC meldet Lichtbogen – Not-Aus an der Maschine drücken“. Kürzere Lücken von 3–5 s sind nur gelb, die kommen im WLAN beim Schneiden vor.

![Verbindung verloren, während der THC noch Lichtbogen meldet](docs/screenshots/verbindung-verloren-lichtbogen.png)

## Hardware

Kerf ist für genau diese Maschine geschrieben. Wer eine andere baut, muss die Werte unten anpassen, in der FluidNC-Config **und** im Code.

| Teil | Was |
|---|---|
| Steuerung | Elecrow Corgi (ESP32) mit FluidNC v4.0.3, im WLAN |
| Plasma | Hypertherm Powermax 45 SYNC, Handbrenner in einer Halterung, Maschinenbrenner geplant |
| Höhenregelung | eigener THC mit ESP32, eigenes Repo: [TomTF/thc](https://github.com/TomTF/thc) |
| Höhenfühler | Schwimmerkopf mit Schalter am Probe-Eingang |
| Bedienung | Windows-Touch-Laptop, 1280 × 800 (geht auch mit 1024 × 768 und 1920 × 1080) |

### FluidNC-Config

Die Config der Maschine liegt als Vorlage in [`docs/fluidnc/config.yaml`](docs/fluidnc/config.yaml). WLAN-Zugang und IP stehen nicht darin; die stellt man in FluidNC wie üblich über die `$Sta/...`-Einstellungen ein. Was Kerf davon erwartet:

| Punkt | Wert in der Vorlage | Wofür Kerf es braucht |
|---|---|---|
| Achsen | X 1000 mm, Y 1500 mm (zwei Motoren mit je eigenem Endschalter), Z 100 mm | Verfahrweg-Prüfung, Jog-Grenzen, Vorschau. Maschinen-Z läuft von −100 bis 0, Z referenziert oben |
| Schritte | X/Y 13,333 Schritte/mm, Z 320 Schritte/mm | Nach dem Antasten liegt die Position auf diesem Raster (0,075 mm); Prüfung und Simulator rechnen damit |
| Geschwindigkeit | max. X 10000, Y 8000, Z 2500 mm/min | Obergrenze für den Vorschub, Eilgang in der Zeitschätzung (Kerf rechnet XY mit 8000) |
| Beschleunigung | X 500, Y 400, Z 250 mm/s², `junction_deviation_mm: 0.01` | Zeitschätzung (Kerf rechnet XY mit 400) |
| Soft-Limits | `soft_limits: false` | In der Vorlage noch aus, solange nicht alle Endschalter verbaut sind. Kerfs Programme halten den Verfahrweg ein und laufen im Simulator auch mit Soft-Limits |
| Probe | `probe: pin: gpio.35:low` | `G38.2` vor jeder Zündung, Schaltweg des Schwimmers 1,5 mm (`G10 L20 P1 Z-1.5`) |
| Plasma | `PlasmaSpindle` mit `arc_ok_pin`, `arc_wait_ms: 3000`, `off_on_alarm: true` | `M3 S1000` wartet auf Arc-OK; bei jedem Alarm geht der Brenner aus |
| THC ein/aus | `user_outputs: digital0_pin: gpio.4` | `M62 P0` = THC regelt, `M63 P0` = THC hält die Höhe |
| Bögen | `arc_tolerance_mm: 0.002` | Kerf schreibt Bögen so, dass sie die Bogenprüfung bestehen |
| Feed-Hold-Taster | noch nicht in der Vorlage | Kerf zeigt den Eingang an, sobald er belegt ist (`control: feed_hold_pin`) |

Verbindung zur Steuerung:

- WebSocket `ws://<IP der Steuerung>/` (Port 80, Pfad `/`) mit dem Subprotokoll `webui-v3`, wie die FluidNC-WebUI v3. FluidNC sendet die Sitzungs-ID als Text und die Grbl-Ausgabe als Binärnachrichten.
- HTTP `GET /command?plain=<Befehl>` für einzelne Befehle und `POST /upload` für den Upload auf die SD-Karte.
- Der THC hat eine eigene WebSocket-Verbindung, standardmäßig `ws://thc-plasma.local:81/`.

### Wo der Code die Config spiegelt

Ändert sich die Maschine, müssen diese Stellen mitgehen:

- [`ui/src/lib/machine-limits.ts`](ui/src/lib/machine-limits.ts): Verfahrweg, höchste Geschwindigkeiten, Beschleunigung, Junction Deviation.
- [`crates/kerf-cam/src/cam.rs`](crates/kerf-cam/src/cam.rs): `RAPID_RATE_XY`, `RAPID_RATE_Z`, `ACCEL_XY`, `ACCEL_Z`, `JUNCTION_DEVIATION` für die Zeitschätzung im G-Code.
- [`crates/kerf-sim/src/machine.rs`](crates/kerf-sim/src/machine.rs): Verfahrweg (`MIN`, `MAX`) und `STEPS_PER_MM` des Simulators.
- [`ui/src/lib/job/checks.ts`](ui/src/lib/job/checks.ts): Schrittraster nach dem Antasten (13,333 Schritte/mm).
- [`crates/kerf-cam/src/table.rs`](crates/kerf-cam/src/table.rs): Schnitttabelle, falls ein anderes Plasma verwendet wird.

### THC

Der THC ist ein eigenes Gerät mit ESP32, das die Lichtbogenspannung misst und die Z-Achse nachregelt. Er regelt selbständig, auch ohne WLAN; Kerf setzt nur den Sollwert und zeigt die Livewerte. Schaltpläne, Firmware und Aufbau stehen im Repo [TomTF/thc](https://github.com/TomTF/thc). Kerf läuft auch ohne THC, die Höhe kommt dann nur aus der Antastung vor jeder Kontur.

## Simulator

Um Kerf auszuprobieren, braucht man keine Maschine. Der Simulator (`crates/kerf-sim`) ist eingebaut: Auf der Startkarte oder im Verbindungsmenü „Simulator“ wählen. Er spricht dieselben Schnittstellen wie die Steuerung (WebSocket `webui-v3`, `/command`, `/upload`) und verhält sich wie FluidNC v4, soweit Kerf sich darauf verlässt:

- Er startet im Alarm, `$X` entsperrt, `$H` referenziert, Jog und Programme laufen mit ihrem Vorschub, `!`, `~` und Ctrl-X wirken.
- Er lehnt ab, was FluidNC ablehnt: unbekannte Codes, zwei Codes einer Modalgruppe, fehlerhafte Bögen (Bogenprüfung wie in Grbl), mit Soft-Limits Ziele außerhalb des Verfahrwegs, Antasten ohne Kontakt.
- Er hält Antworten wie FluidNC bei `G4`, beim Warten auf Arc-OK nach `M3` und beim Antasten, und er legt die Position nach dem Antasten auf das Schrittraster.
- Er hat eine simulierte SD-Karte und einen simulierten THC auf `/thc`, der an Brenner, THC-Freigabe und Z gekoppelt ist.

Nicht nachgebildet sind Beschleunigung, G18/G19-Bögen und G28/G30/G92. Der Simulator lässt sich auch allein starten (`npm run sim`, dann `ws://127.0.0.1:8081/`). Solange er verbunden ist, steht oben „Simulator · schneidet nicht“.

## Bauen und entwickeln

Voraussetzungen:

- Rust (stable). `rust-toolchain.toml` holt `clippy`, `rustfmt` und das Ziel `wasm32-unknown-unknown`.
- `wasm-bindgen-cli` in der Version, die `crates/kerf-wasm` verwendet: `cargo install wasm-bindgen-cli --version 0.2.130`
- Node 24
- Die Voraussetzungen von Tauri 2 für das eigene System (unter Windows WebView2 und die MSVC-Build-Tools), siehe [v2.tauri.app/start/prerequisites](https://v2.tauri.app/start/prerequisites/).

Kerf wird unter Windows entwickelt und benutzt. Andere Systeme sind nicht getestet.

Alle Befehle laufen im Wurzelordner des Repos, auch `vite` und `vitest`: Die `vite.config.ts` liegt dort und zeigt auf `ui/`. In `ui/` aufgerufen schlägt `vite build` fehl.

```powershell
npm install
npm run build:wasm       # CAM-Kern (kerf-cam) als WebAssembly nach ui/src/lib/wasm/pkg
npm run tauri dev        # App mit Oberfläche; „Simulator“ startet den eingebauten Simulator
npm run dev:ui           # nur Oberfläche im Browser, mit Platzhalter-Daten (?connect, ?view=draw)
npm run sim              # Simulator allein auf ws://127.0.0.1:8081/
npm run tauri build      # fertige App bauen
```

`dev:ui`, `build:ui`, `check` und `test` bauen das WebAssembly vorher selbst. Nach Änderungen an `kerf-cam` oder `kerf-wasm` muss `npm run build:wasm` neu laufen, bevor man `vite` oder `vitest` direkt aufruft.

Prüfungen, besser nacheinander als parallel:

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets
npm run check                   # svelte-check
npm test                        # vitest, alle Tests unter ui/src
npx vitest run ui/src/lib/job   # nur ein Teil
```

### Aufbau

| Ordner | Inhalt |
|---|---|
| `crates/kerf-fluidnc` | FluidNC-Protokoll: Statusmeldungen, Meldungen, WebSocket-Verbindung, Job-Streaming, HTTP-Befehle, SD-Upload, Gerätesuche |
| `crates/kerf-sim` | FluidNC-Simulator mit SD-Karte und THC-Simulator, verhält sich wie der Corgi |
| `crates/kerf-thc` | Verbindung zum THC: Protokoll und Client |
| `crates/kerf-cam` | CAM-Kern: Geometrie, Vorlagen, Text, DXF-Import, Schnitttabelle, Fugenkorrektur, Anschnitte, Reihenfolge, Anordnen, G-Code, Zeitschätzung |
| `crates/kerf-wasm` | `kerf-cam` als WebAssembly für die Oberfläche (JSON rein und raus) |
| `src-tauri` | Tauri-App: Befehle zwischen Oberfläche und Rust-Kern, Maschinen- und THC-Sitzung, Systemschriften |
| `ui/src/views` | die Ansichten Zeichnen, Schneiden, Maschine, Vorschau, Bibliothek |
| `ui/src/lib` | Logik der Oberfläche (Job, Vorschau, Prüfungen, Skizzen-Löser, Verbindung, THC) und Komponenten; Design-Tokens in `ui/src/lib/theme/tokens.css` |
| `assets` | App-Symbol |
| `docs` | Bilder für dieses README und die FluidNC-Config als Vorlage |

## Stand

Kerf ist gegen den eingebauten Simulator getestet und an der Corgi-Steuerung ohne angeschlossene Mechanik (Verbindung, Status, Befehle, nur lesend). **An einer fertig aufgebauten Maschine wurde noch nichts geschnitten.** Die Schnitttabelle enthält Richtwerte, die noch nicht mit dem Handbuch und mit Probeschnitten abgeglichen sind.

Nur im Simulator geprüft, an der echten Steuerung noch offen:

- Upload auf die SD-Karte und `$SD/Delete` am echten FluidNC,
- einige Annahmen über FluidNC (Antworten bei `G4`, `M3` und `G38.2`, Position nach dem Antasten),
- der WLAN-Teil der THC-Firmware läuft bisher nur im Test auf dem PC, noch nicht auf dem ESP32.

Noch nicht drin:

- Onshape-Anbindung (bis dahin DXF-Export aus Onshape),
- SVG-Import,
- Startpunkt des Anschnitts per Finger verschieben,
- Restbleche speichern und wiederverwenden,
- eigene Einträge in der Schnitttabelle (vorhandene Werte lassen sich ändern),
- in der Skizze: Fangen an Linienmitten, Spiegeln und Muster,
- Bibliothek als Datei im Datenordner (heute im Speicher der Oberfläche),
- helles Thema, Linux und Android-Tablet.

## Sicherheit

Plasmaschneiden ist gefährlich. Die Stromquelle arbeitet mit hoher Spannung, die Zündung erzeugt Hochfrequenz, die Elektronik in der Nähe stören kann, und beim Schneiden entstehen Funken, glühende Teile, Rauch und UV-Licht. Brandgefahr besteht auch nach dem Schnitt.

- Die Maschine braucht einen **NOT-AUS, der nicht von Software abhängt** und Stromquelle und Antriebe hart abschaltet. Kerf ersetzt ihn nicht. Pause und Stopp in der App hängen am WLAN.
- Kerf ist ein Hobbyprojekt, nicht an einer fertigen Maschine erprobt und ohne jede Zertifizierung. Prüfe jeden Job in der Vorschau und fahre den Umriss ab, bevor du zündest.
- Halte dich an die Sicherheitshinweise von Hypertherm und an die Regeln für elektrische Anlagen.

Benutzung auf eigene Gefahr.

## Lizenz

MIT, siehe [LICENSE](LICENSE).
