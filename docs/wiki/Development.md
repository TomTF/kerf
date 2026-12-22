Requirements:

- Rust (stable). `rust-toolchain.toml` pulls in `clippy`, `rustfmt` and the target `wasm32-unknown-unknown`.
- `wasm-bindgen-cli` in the version that `crates/kerf-wasm` uses: `cargo install wasm-bindgen-cli --version 0.2.130`
- Node 24
- The Tauri 2 prerequisites for your system (on Windows WebView2 and the MSVC build tools), see [v2.tauri.app/start/prerequisites](https://v2.tauri.app/start/prerequisites/).

Kerf is developed and used on Windows. Other systems are not tested.

All commands run in the repo root, including `vite` and `vitest`: `vite.config.ts` lives there and points to `ui/`. Run from `ui/`, `vite build` fails.

```powershell
npm install
npm run build:wasm       # CAM core (kerf-cam) as WebAssembly to ui/src/lib/wasm/pkg
npm run tauri dev        # app with UI; "Simulator" starts the built-in simulator
npm run dev:ui           # UI only in the browser, with the simulator as the machine (?connect: a stand-in for screenshots, ?view=draw)
npm run sim              # simulator alone on ws://127.0.0.1:8081/
npm run tauri build      # build the release app
```

`dev:ui`, `build:ui`, `check` and `test` build the WebAssembly first on their own. After changes to `kerf-cam`, `kerf-sim` or `kerf-wasm`, run `npm run build:wasm` again before calling `vite` or `vitest` directly.

Checks, better one after another than in parallel:

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets
npm run check                   # svelte-check
npm test                        # vitest, all tests under ui/src
npx vitest run ui/src/lib/job   # only one part
```

## Layout

| Folder | Contents |
|---|---|
| `crates/kerf-fluidnc` | FluidNC protocol: status reports, messages, WebSocket connection, job streaming, HTTP commands, SD upload, device search |
| `crates/kerf-sim` | FluidNC simulator with SD card and THC simulator; without the feature `server` only the simulated devices, for the browser |
| `crates/kerf-thc` | Connection to the THC: protocol and client |
| `crates/kerf-cam` | CAM core: geometry, templates, text, DXF import, cut table, kerf compensation, lead-ins, order, arranging, G-code, time estimate |
| `crates/kerf-wasm` | `kerf-cam` and the simulator as WebAssembly for the UI (JSON in and out) |
| `src-tauri` | Tauri app: commands between UI and Rust core, machine and THC session, system fonts |
| `ui/src/views` | the views Draw, Cut, Machine, Preview, Library, Settings |
| `ui/src/lib` | UI logic (job, preview, checks, sketch solver, connection, THC) and components; design tokens in `ui/src/lib/theme/tokens.css` |
| `assets` | app icon |
| `ui/src/lib/profile` | machine profile: format, templates, switching; plasma sources with their cut charts in `sources` |
| `docs` | screenshots and the FluidNC config as a template |
