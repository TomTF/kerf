<img src="assets/icon.svg" width="64" alt="">

# Kerf

Kerf is CAD, CAM and control panel in one desktop app (Tauri 2, Rust, Svelte 5) for a self-built CNC plasma table. You draw a part or open a DXF file, lay the parts out on the sheet, check the job in the preview and cut it, all from the same touch laptop. The machine behind it: FluidNC on the Elecrow Corgi, a Hypertherm Powermax 45 SYNC, a self-built torch height control (THC) with an ESP32 and a laser crosshair beside the torch. A built-in simulator lets you try everything without a machine.

**Try it in the browser:** [tomtf.github.io/kerf](https://tomtf.github.io/kerf/) is the web demo. Choose **Try without a machine** on the start card. A [simulated job](https://tomtf.github.io/kerf/?connect&demo&job=sheet&ready&view=machine) opens straight in the preview. More under [Web demo](#web-demo).

> **Language:** the user interface is in English and German. Switch it on the start screen or under Settings; by default it follows the system language. This README uses the English labels; the German UI shows the German names.

![Cut view: eight parts on the sheet, with pierce points and cut order](docs/screenshots/cut-sheet.png)

> **Status:** Kerf has been tested against the built-in simulator and the controller without mechanics, not yet on a fully built machine. Details under [Status](#status).

## Contents

- [Screenshots](#screenshots)
- [What Kerf does](#what-kerf-does)
- [Hardware](#hardware)
- [Simulator](#simulator)
- [Building and development](#building-and-development)
- [Status](#status)
- [Safety](#safety)
- [License](#license)

## Screenshots

| | |
|---|---|
| ![Draw: flange with a bolt circle pattern](docs/screenshots/draw-sketch.png) | ![Draw: holes only, with helper lines and the reference](docs/screenshots/draw-holes.png) |
| **Draw:** sketch with sizes and a bolt circle pattern | **Holes only:** holes for a part already on the table |
| ![Preview: the finished G-code is played back, with height profile and timeline](docs/screenshots/preview.png) | ![Machine: sheet step with a free shape taken with the laser crosshair](docs/screenshots/machine-free-shape.png) |
| **Preview:** plays back the program the machine will get | **Free sheet shape:** corners taken with the laser crosshair |
| ![Machine: all four set-up steps done, Start ready](docs/screenshots/machine-ready.png) | ![Machine: run display with contour 7 of 27, arc voltage and feed rate](docs/screenshots/machine-job-running.png) |
| **Machine:** set-up done, Start ready | **Running job:** contour, time left, arc voltage, feed ±10 % |

All screenshots were taken in the simulator (1280 × 800), with the UI in English.

## What Kerf does

The app has four areas in the left rail: **Draw**, **Cut**, **Machine** and **Library**, and **Settings** at its foot. The status bar at the bottom is always visible, with state, THC values, position, **Pause** and **Stop**. The UI is built for touch on 12–14 inch screens (buttons at least 48 px), with a dark theme. Colour carries one meaning each (red only for real faults, amber for things to look at, magenta for the laser). Views, dialogs and notices move in briefly (120–240 ms); position, jog, run display and Stop never wait for an animation, and "reduce motion" in the system turns it off.

### Draw

- **Templates**: rectangle with corner radius, disc, ring, flange with bolt circle, plate with holes, slot, gusset plate, angle bracket. Tap a dimension, use the number pad, the part updates right away.
- **Sketch**: the tools stand in a rail beside the drawing: select, line, rectangle, circle, arc through three points, **Dimension** and **Several**. Snapping to existing points and to the grid. Sizes (length, diameter, radius, angle, distance) and constraints (horizontal, vertical, equal, parallel, perpendicular, tangent). With **Dimension**, a tap on one element and a second tap on it opens its own size; a tap on another element opens the size between the two. Solved by a small solver of its own in TypeScript (Gauss-Newton with Levenberg-Marquardt damping), no third-party code. Elements that are not fully defined are dashed; the note under the drawing names the open size or the open outline and offers the fix. Undo and redo.
- **Patterns** from a circle, rectangle or slot: **Row** (spacing or edge to edge, along an axis or a line), **Grid** (also with offset rows) and **Bolt circle** (whole or part, start angle). The first element is the original, the copies follow it; single copies can be left out, **Dissolve pattern** turns them into plain elements. A check finds holes over the edge, webs under 5 mm and enclosed holes and offers fixes. Up to 2000 holes per pattern.
- **Holes only** ("Cutting: Part with outline · Holes only"): for holes in a part that already lies on the table. Every closed shape is a hole, lines can be helper lines (dashed, carry sizes, never cut), and the reference (front left corner) is the point you set with the laser crosshair at the machine.
- **Text:** system fonts or your own TTF/OTF file. As single letters or as a sign (plate with the text cut out, inner shapes as in "A" or "O" held by bridges). Warns about letters too close together, inner shapes too small and bridges too narrow.
- **DXF import:** lines, circles, arcs, polylines with arcs, splines and ellipses. The unit comes from `$INSUNITS`, gaps up to 0.1 mm are closed, holes are detected. Open contours and entities that were not read (text, dimensions) are reported. Parts from Onshape come in as DXF export for now.
- Name, quantity, **library** (folder symbol) and **Add to sheet** sit at the foot of the right column in every mode.
- **Library:** save parts from templates, sketches, text and DXF under a name, and place them on the sheet with a quantity. Parts from templates, sketches and text can be edited again later.

### Cut

- **Sheet:** size adjustable, drag and rotate parts, identical parts as one row with ×n. **Arrange** places the parts automatically in rows with spacing and margin. This is simple row packing, not nesting of free shapes; you can always push parts around by hand.
- **Free sheet shape:** a sheet can also be a polygon measured at the machine (see [Machine](#machine)). Arrange then places the parts inside it, with a 10 mm margin.
- **New sheet …** asks for a rectangle, a free shape or the last shape. **More parts from this sheet** (after a job) keeps sheet, corner and angle and locks every cut area plus a safety distance; cut areas are hatched, a tap frees one, **Same parts again** places the same parts beside the cut ones.
- **Webs** between holes and edges are checked against the sheet: at least 5 mm or the sheet thickness. A thin web holds the job and leads back to Draw.
- **Cut table** for the Powermax 45 SYNC, machine torch and hand torch, mild steel, stainless steel and aluminium: feed rate, pierce height, pierce delay, cut height, kerf width, arc voltage. The values come from the Hypertherm cut charts (810500MU rev. 4, 45 A, air, best-quality speed), plus the **FineCut** cartridge for thin mild and stainless steel up to 4 mm. Hypertherm calls them a starting point, so the app does too. Sheets too thick to pierce (mild steel 16–25 mm, stainless 16–20 mm, aluminium 12–16 mm) are cut with an **edge start**: every outline gets a straight lead-in from the sheet edge, the sheet is probed on that lead, and the torch fires at cut height over the edge and waits there. Holes are cut from drilled start holes (⌀ 8 mm, listed in Schneiden and in the program header) or left out ("outline only").
- **Cut data page:** every value of the cut in cut order with what it does, changed values marked, **Test cut good** and reset. After a job, **How was the cut?** shows four edge pictures; the matching suggestion (for example feed +10 %) is one tap **Apply**, with undo, saved for the material.
- **Kerf compensation** in the app; true arcs stay arcs (no G41/G42). Outer contours clockwise, holes counterclockwise.
- **Lead-in and lead-out** as a quarter arc toward the scrap side, only at outer corners or on edges, never at inner corners. Lead-ins avoid neighboring parts.
- **Small holes** (under 2.5 × sheet thickness): lead-in from the center, lower feed rate, THC off, overburn.
- **Order:** holes before the outer contour, nested parts from the inside out, short travel (nearest neighbor, improved with 2-opt and Or-opt, first on straight lines, then with the rapids as they will go: round parts already cut, fewest passes over a part first, then length).
- **Rapids round cut parts:** once an outline is cut, the part is free and can tip up. Later rapids go round it (and round slugs wider than the table slats) with the air set under Cut › "Lead-ins, holes, rapids" plus the torch radius, never closer than 2 mm, and stay on the sheet. Each detour point is its own `G0` with a comment (`(around contour 8)`). Where there is no room the rapid stays straight and the check says so.
- If parts are too close together, no job is created, and the app says why. Below the sheet: number of pierces, cut length and time.

### G-code

Kerf writes the sequence of the Fusion 360 plasma post V1.0.49, which the controller and the THC are set up for. Per contour:

```
G0 X.. Y..          to the pierce point
G0 Z6               probe start
G38.2 Z.. F..       probe the sheet (floating head)
G10 L20 P1 Z-1.5    Z0 = sheet surface (switch travel subtracted)
G0 X.. Y.. Z..      pierce height, X/Y set again
M3 S1000            torch on (FluidNC waits for arc OK)
G4 P..              pierce
G1 Z.. F..          down to cut height
...                 lead-in
M62 P0              THC on
G1/G2/G3 ...        contour
M63 P0              THC off, hold height
...                 lead-out
M5                  torch off
G0 Z15              safe height
```

- Kerf probes before **every** pierce. The probe only searches to just below the sheet, so the target stays within Z travel.
- After probing, X and Y are set again: FluidNC snaps the position to the step grid there, and the next arc would otherwise be rejected with `error:33`.
- Arcs are written as G2/G3 with I/J. Nearly straight or tiny arcs become lines, because they would fail the FluidNC arc check (32-bit floating point).
- The header is readable: material, thickness, current, torch, kerf, cut values, probing, lead-in, where the work zero is, number of pierces, cut length and time. Each contour has a comment such as `(Contour 3/27 - Flange DN80: round hole 2, D14)`. The comments follow the UI language: the same program made in German says `(Kontur 3/27 - Flansch DN80: Bohrung 2, D14)`.
- **ASCII only.** FluidNC reads every byte from 0x80 up as a realtime command, even inside a comment. Umlauts are spelled out (`Zuendhoehe`), control characters removed.
- The **time estimate** treats every move as a trapezoid with the accelerations and rapid rates from the config and the corner speed from junction deviation, plus the pierce delays. The G-code header and the display use the same calculation.
- G-code from Fusion (plasma post) can be opened, checked and cut the same way. A file that pierces without probing gets **Add probing**, which puts Kerf's probe sequence in front of each pierce. A file that does not fit on the measured sheet gets **Find a place** (turned by 0/90/180/270° and shifted, shown dashed first).

How this is tested:

- **G-code audit** (`crates/kerf-cam/tests/gcode_audit.rs`): a separate parser rebuilds every cut from the program text and compares it with the drawing: offset by half the kerf, direction, lead-ins only in scrap, distance between pierce points, holes before their contour, arc radii checked the way FluidNC checks them, and only words that FluidNC v4 knows. A run with random parts (fuzzing) found edge cases; the smallest of them are kept there as fixed tests.
- **Through the simulator** (`crates/kerf-sim/tests/kerf_cam_programs.rs`): Kerf's programs run line by line through the simulated controller, with arc check and with soft limits. Every line must be accepted; at the end the machine is idle and the torch is off.
- The planner checks the kerf offset itself. If it does not work out, the part is not cut, and the app warns.

### Preview

Before every real run you can play back the finished G-code, your own jobs as well as Fusion files: torch head, rapids, pierce points, Z profile, THC on/off, speed 1–50×, timeline with pierce marks. Automatic checks:

- all paths within travel (with the current work zero), Z zero plausible; while Z0 is still at the top of travel (the surface not probed yet), only X/Y are checked,
- probed before every pierce, THC off before `M5`, torch off at the end,
- inner contours before outer contours (hint),
- no rapid over cut parts (hint; for Kerf jobs it says there was no room to go round).

Errors block the start and take you to where they can be fixed: to the machine (work zero, Probe Z) or back to the sheet.

### Machine

The machine view is one set-up list with four steps, then **Start**. Only the next step is open; done steps fold into one line with **Again** or **Undo**.

1. **Home machine** (homing). **Unlock** after an alarm.
2. **Job**: the job from Cut or a G-code file, with **View preview**.
3. **Sheet**, with a picture of the sheet:
   - **Rectangle**: jog to the front left corner and tap **Corner here**. **Align** takes two points on the sheet edge (at least 50 mm apart); the rotation goes into the G-code. Over 15° asks first, over 45° is refused.
   - **Free shape**: jog the laser crosshair to each corner of an irregular sheet and tap **Point n here**, then **Close shape** (or come back to point 1). Crossing edges are flagged. **Use this shape** sets the work zero on its lower left corner.
   - **Probe surface** sets Z0 on the sheet. **Trace outline** runs the job's outline at safe height, torch off (optional).
   - **Mark drill points** (optional, only for jobs with start holes): either **plasma**, one dot per start hole with the FineCut cartridge 428926 at 9 A and 3.5 mm (Hypertherm marking chart), each point probed first; or the **laser crosshair**, which goes slowly from B1 to B2 … with the head all the way up, so you can centre-punch each one. After plasma marking the start dialog asks for the standard cartridge 428925 and the job's current. The dot dwell (0.3 s) is a first guess until it is tried on scrap.
   - For a hole pattern the step is **Part**: **Reference here** with the laser crosshair, then trace the holes with the laser (recommended) or go on without; the surface is probed at the first hole.
4. **Cut voltage**: **Set 137 V** puts the job's arc voltage on the THC. Without a THC link the step stays open, and cutting anyway asks first.

**Start** is green when all is done. Otherwise it names what is still open and jumps there, or it says why it is locked. Before the job runs, the set-up card asks once in plain words and names anything unusual (a skipped tour, a THC value that differs). If the same job was already cut with the same zero, it warns.

A zero counts only if it was set after homing and no run has used it since. A zero the controller still keeps from before (FluidNC stores it across power-off) shows as "old controller zero – set again". Each zero has **Undo**, which sets the old offset back with `G10 L2`, without moving.

Beside the list:

- **Position** (work and machine) with **Zero one axis**, and the **jog pad**: tap = one step (0.1 / 1 / 10 / 100 mm), hold = continuous jog, release = jog cancel. Continuous jogs target at most the end of travel, so a lost "release" does not drive past it.
- Tabs **Job** (large preview, one facts line, findings, laser offset state), **THC**, **Inputs** (limit switches X/Y/Z, float switch with **Test float switch**, feed hold button) and **Console**. While a job runs, the panel turns to THC on its own.
- **Laser offset check:** a test hole on a free spot of the sheet. The torch cuts it, the laser crosshair is moved onto it, and the offset is stored with the sheet thickness. Only on the real machine.

Running a job:

- **Transfer:** if the controller has a readable SD card, Kerf uploads the job (deletes the old file, checks the size after upload) and starts it there. A Wi-Fi dropout then does not stop the cut. Without an SD card, Kerf streams line by line over the WebSocket, each line waits for its `ok`. That is the fallback: if the connection drops, the job ends.
- **Run display:** preview with the current contour, contour n of m, time left, arc voltage, THC correction, feed override in 10 % steps, progress also in the status bar.
- **Pause** says what the machine does ("torch off · axes stopped · do not move the sheet"), read from the THC; amber if the torch is still enabled, red while an arc is seen.
- **Done:** **Next sheet, same stop** (asks for the same stop before Start), **More parts from this sheet**, **How was the cut?**, and **Keep for** *material* when the feed ran below 100 %. For hole patterns, **Next part** for a series.
- **Interrupted** (after Stop, an alarm or a lost connection): what is kept for resuming, **Resume from contour n** or another contour, homing or unlock first if needed, and **End job …** as the only way out. Work zero and sheet rotation stay locked meanwhile, also from the console. Kerf creates the remaining job with lift, approach, modal state and the full probe and pierce sequence; for SD jobs it starts one contour earlier when in doubt. Programs with `G91` cannot be resumed this way. The stop point survives a restart.
- **THC tab:** arc voltage, state, correction, faults. Cut voltage and the delay after piercing can be changed while the THC is off and no job runs; during a job they are shown as plain rows.
- **Console** for special cases: `$` commands and G-code directly, with history, a command picker and an explanation of each line in the UI language. `M3` (torch on) is left out of the picker on purpose. While a job runs, the console is display only.

![Connection lost while the THC still reports an arc](docs/screenshots/connection-lost-arc.png)

### Settings

The gear at the foot of the rail opens **Settings**, reachable connected or not:

- **Machine:** simulator or Corgi, the controller's address, **Search network**, **Connect**. Connecting never moves the machine and sends no `$X`, no reset and no feed hold.
- **THC:** its address (default `ws://thc-plasma.local:81/`). The THC connects together with the machine.
- **Laser crosshair on the torch:** offset X/Y between torch and crosshair, with **Check offset** (the test hole).
- **Language:** Deutsch or English.

![Settings: machine, THC, laser offset and language](docs/screenshots/settings.png)

### Behavior on errors

- **Stop** sends the reset (Ctrl-X) to FluidNC. The controller halts, and the `PlasmaSpindle` switches the torch off on every alarm (`off_on_alarm: true`). **Pause** is a feed hold, **Resume** is cycle start.
- A streamed job ends on `error:N`, on lost messages or on abort with a reset, not with a feed hold, so the torch does not keep burning.
- **Connection lost:** Kerf reconnects (after 1, 2, 4, 8, 15 s) and takes over a running SD job; afterwards it reports whether the file was read to the end. Disconnecting during an SD job asks: **Stop job and disconnect** or **Disconnect, job keeps running**. Kerf only reports "stopped" if the reset really went out.
- Reloading the window (F5, Ctrl+R) is blocked in the app, so a running job does not drop out of sight.
- **Arc alarm:** if the THC reports an arc (or reported one last) while the machine cannot be reached (connection gone or no message for 5 s), every view shows a red bar "THC reports arc ON – hit the E-stop at the machine". Shorter gaps of 3–5 s are only yellow; they happen on Wi-Fi while cutting.

## Hardware

Kerf is written for exactly this machine. If you build a different one, you have to adapt the values below, in the FluidNC config **and** in the code.

| Part | What |
|---|---|
| Controller | Elecrow Corgi (ESP32) with FluidNC v4.0.3, on Wi-Fi |
| Plasma | Hypertherm Powermax 45 SYNC, hand torch in a holder, machine torch planned |
| Height control | self-built THC with ESP32, separate repo: [TomTF/thc](https://github.com/TomTF/thc) |
| Height sensing | floating head with a switch on the probe input |
| Laser | cross-line laser module (650 nm, 5 V) on the Z carriage beside the torch, for corners, free sheet shapes and hole references. Not fitted yet; the offset is entered under Settings |
| Operation | Windows touch laptop, 1280 × 800 (also works with 1024 × 768 and 1920 × 1080) |

### FluidNC config

The machine's config is in [`docs/fluidnc/config.yaml`](docs/fluidnc/config.yaml) as a template. Wi-Fi credentials and IP are not in it; set those in FluidNC as usual with the `$Sta/...` settings. What Kerf expects from it:

| Item | Value in the template | What Kerf needs it for |
|---|---|---|
| Axes | X 1500 mm (the long axis, two motors, each with its own limit switch), Y 1000 mm (the gantry), Z 100 mm. Zero at the front left as the operator stands at the long side: X+ to the right, Y+ to the back, Z+ up (right-handed, as CAD and the parts expect) | Travel check, jog limits, preview; the table shows landscape. Machine Z runs from −100 to 0, Z homes at the top |
| Steps | X/Y 13.333 steps/mm, Z 320 steps/mm | After probing, the position lies on this grid (0.075 mm); checks and simulator calculate with it |
| Speed | max. X 8000, Y 10000, Z 2500 mm/min | Upper limit for the feed rate, rapid rate in the time estimate (Kerf uses 8000 for XY) |
| Acceleration | X 400, Y 500, Z 250 mm/s², `junction_deviation_mm: 0.01` | Time estimate (Kerf uses 400 for XY) |
| Soft limits | `soft_limits: false` | Still off in the template while not all limit switches are fitted. Kerf's programs stay within travel and also run with soft limits in the simulator |
| Probe | `probe: pin: gpio.35:low` | `G38.2` before every pierce, float switch travel 1.5 mm (`G10 L20 P1 Z-1.5`) |
| Plasma | `PlasmaSpindle` with `arc_ok_pin`, `arc_wait_ms: 3000`, `off_on_alarm: true` | `M3 S1000` waits for arc OK; the torch goes off on every alarm |
| THC on/off | `user_outputs: digital0_pin: gpio.4` | `M62 P0` = THC regulates, `M63 P0` = THC holds the height |
| Arcs | `arc_tolerance_mm: 0.002` | Kerf writes arcs so they pass the arc check |
| Feed hold button | not in the template yet | Kerf shows the input as soon as it is assigned (`control: feed_hold_pin`) |
| Laser on/off | not in the template yet | planned on the Corgi's second MOSFET output `gpio.12` (`user_outputs: digital1_pin`, `M62 P1` / `M63 P1`). Kerf does not switch it yet; until then a switch |

Connection to the controller:

- WebSocket `ws://<controller IP>/` (port 80, path `/`) with the subprotocol `webui-v3`, like the FluidNC WebUI v3. FluidNC sends the session ID as text and the Grbl output as binary messages.
- HTTP `GET /command?plain=<command>` for single commands and `POST /upload` for the upload to the SD card.
- The THC has its own WebSocket connection, by default `ws://thc-plasma.local:81/`.

### Where the code mirrors the config

If the machine changes, these places have to change with it:

- [`ui/src/lib/machine-limits.ts`](ui/src/lib/machine-limits.ts): travel, maximum speeds, acceleration, junction deviation.
- [`crates/kerf-cam/src/cam.rs`](crates/kerf-cam/src/cam.rs): `RAPID_RATE_XY`, `RAPID_RATE_Z`, `ACCEL_XY`, `ACCEL_Z`, `JUNCTION_DEVIATION` for the time estimate in the G-code.
- [`crates/kerf-sim/src/machine.rs`](crates/kerf-sim/src/machine.rs): travel (`MIN`, `MAX`) and `STEPS_PER_MM` of the simulator.
- [`ui/src/lib/job/checks.ts`](ui/src/lib/job/checks.ts): step grid after probing (13.333 steps/mm).
- [`crates/kerf-cam/src/table.rs`](crates/kerf-cam/src/table.rs): cut table, if a different plasma cutter is used.

### THC

The THC is a separate device with an ESP32 that measures the arc voltage and corrects the Z axis. It regulates on its own, even without Wi-Fi; Kerf only sets the target value and shows the live values. Schematics, firmware and build are in the repo [TomTF/thc](https://github.com/TomTF/thc). Kerf also runs without a THC; the height then comes only from probing before each contour.

## Simulator

You don't need a machine to try Kerf. The simulator (`crates/kerf-sim`) is built in: choose **Try without a machine** on the start card or **Switch to simulator** in the connection menu. It speaks the same interfaces as the controller (WebSocket `webui-v3`, `/command`, `/upload`) and behaves like FluidNC v4 as far as Kerf relies on it:

- It starts in alarm, `$X` unlocks, `$H` homes, jogs and programs run at their feed rate, `!`, `~` and Ctrl-X work.
- It rejects what FluidNC rejects: unknown codes, two codes from one modal group, faulty arcs (arc check as in Grbl), with soft limits targets outside travel, probing without contact.
- It holds back responses like FluidNC does on `G4`, while waiting for arc OK after `M3` and while probing, and it snaps the position to the step grid after probing.
- It has a simulated SD card and a simulated THC on `/thc`, which is coupled to torch, THC enable and Z.

Not modelled: acceleration, G18/G19 arcs and G28/G30/G92. The simulator can also be started on its own (`npm run sim`, then `ws://127.0.0.1:8081/`). While it is connected, the top bar shows "Simulator · does not cut".

### Web demo

[tomtf.github.io/kerf](https://tomtf.github.io/kerf/) is the user interface without the desktop app:

- Drawing, the sheet layout, the CAM with its preview and the G-code are the real ones; the CAM core runs as WebAssembly in the browser.
- The machine is a stand-in written in TypeScript, not `kerf-sim`. It answers roughly like the controller, but less strictly.
- It cannot reach a real machine: for that you need the desktop app.
- Settings and parts stay in the browser's local storage. Nothing is sent anywhere.

The demo is the plain web build on the `gh-pages` branch, built with relative paths. To update it after a release, build it and push the result as the new state of that branch:

```powershell
npm run build:wasm
npx vite build --base ./ --outDir dist-pages   # lands in ui/dist-pages
```

Copy the contents of `ui/dist-pages` into a checkout of `gh-pages`, add an empty `.nojekyll`, commit, and push.

## Building and development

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
npm run dev:ui           # UI only in the browser, with placeholder data (?connect, ?view=draw)
npm run sim              # simulator alone on ws://127.0.0.1:8081/
npm run tauri build      # build the release app
```

`dev:ui`, `build:ui`, `check` and `test` build the WebAssembly first on their own. After changes to `kerf-cam` or `kerf-wasm`, run `npm run build:wasm` again before calling `vite` or `vitest` directly.

Checks, better one after another than in parallel:

```powershell
cargo test --workspace
cargo clippy --workspace --all-targets
npm run check                   # svelte-check
npm test                        # vitest, all tests under ui/src
npx vitest run ui/src/lib/job   # only one part
```

### Layout

| Folder | Contents |
|---|---|
| `crates/kerf-fluidnc` | FluidNC protocol: status reports, messages, WebSocket connection, job streaming, HTTP commands, SD upload, device search |
| `crates/kerf-sim` | FluidNC simulator with SD card and THC simulator, behaves like the Corgi |
| `crates/kerf-thc` | Connection to the THC: protocol and client |
| `crates/kerf-cam` | CAM core: geometry, templates, text, DXF import, cut table, kerf compensation, lead-ins, order, arranging, G-code, time estimate |
| `crates/kerf-wasm` | `kerf-cam` as WebAssembly for the UI (JSON in and out) |
| `src-tauri` | Tauri app: commands between UI and Rust core, machine and THC session, system fonts |
| `ui/src/views` | the views Draw, Cut, Machine, Preview, Library, Settings |
| `ui/src/lib` | UI logic (job, preview, checks, sketch solver, connection, THC) and components; design tokens in `ui/src/lib/theme/tokens.css` |
| `assets` | app icon |
| `docs` | images for this README and the FluidNC config as a template |

## Status

Kerf has been tested against the built-in simulator and on the Corgi controller without mechanics attached (connection, status, commands, read only). **Nothing has been cut on a fully built machine yet.** The cut table holds Hypertherm's values from the cut charts; none of them has been checked with a test cut on this machine.

Checked only in the simulator, still open on the real controller:

- upload to the SD card and `$SD/Delete` on real FluidNC,
- some assumptions about FluidNC (responses on `G4`, `M3` and `G38.2`, position after probing),
- the Wi-Fi part of the THC firmware has so far only run in a test on the PC, not yet on the ESP32,
- the laser crosshair: module, mount and offset check (test hole) are not tried on the machine yet.

Not in yet:

- Onshape integration (until then DXF export from Onshape),
- SVG import,
- moving the lead-in start point by finger,
- saving and reusing remnant sheets,
- your own entries in the cut table (existing values can be changed),
- in the sketch: snapping to line midpoints, mirroring and patterns,
- library as a file in the data folder (today in the UI's storage),
- light theme, Linux and Android tablet.

## Safety

Plasma cutting is dangerous. The power source works with high voltage, the arc start produces high frequency that can disturb nearby electronics, and cutting produces sparks, glowing parts, fumes and UV light. There is a fire risk even after the cut.

- The machine needs an **E-stop that does not depend on software** and hard-disconnects the power source and the drives. Kerf does not replace it. Pause and Stop in the app depend on Wi-Fi.
- Kerf is a hobby project, not proven on a finished machine and without any certification. Check every job in the preview and trace the outline before you fire the torch.
- Follow Hypertherm's safety instructions and the rules for electrical installations.

Use at your own risk.

## License

MIT, see [LICENSE](LICENSE).
