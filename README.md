# Kerf

CAD, CAM und Bedienpanel in einem: Teile zeichnen oder aus Onshape holen, Schnitte planen und den
CNC-Plasmatisch (FluidNC auf dem Elecrow Corgi, Hypertherm Powermax 45 SYNC, eigener ESP32-THC) direkt
von einem Touch-Laptop aus bedienen.

Konzept, Stufenplan und Hardware-Aufgaben liegen im Projektordner der Maschine
(`CNC Plasma/App/Konzept.md`, `CNC Plasma/Hardware-ToDo.md`).

## Aufbau

| Ordner | Inhalt |
|---|---|
| `crates/kerf-fluidnc` | FluidNC-Protokoll: Statusmeldungen, Meldungen, WebSocket-Verbindung |
| `crates/kerf-sim` | FluidNC-Simulator (WebSocket `webui-v3` + HTTP `/command`), verhält sich wie der Corgi |
| `src-tauri` | Tauri-App: Befehle zwischen Oberfläche und Rust-Kern |
| `ui` | Oberfläche (Svelte 5, TypeScript), Design-Tokens in `ui/src/lib/theme/tokens.css` |

## Entwickeln

Voraussetzungen: Rust (stable), Node 24.

```powershell
npm install
npm run tauri dev        # App mit Oberfläche; „Simulator“ im Bereich Maschine startet den eingebauten Simulator
npm run dev:ui           # nur Oberfläche im Browser, mit Platzhalter-Daten (?connect, ?view=draw)
npm run sim              # Simulator allein auf ws://127.0.0.1:8081/
```

Prüfungen (nacheinander, nicht parallel):

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets
npm run check
npm test
```
