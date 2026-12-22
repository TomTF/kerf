This is the machine Kerf was built for. Its values are the built-in [machine profile](Machine-profile); for another machine, choose or create your own profile.

| Part | What |
|---|---|
| Controller | Elecrow Corgi (ESP32) with FluidNC v4.0.3, on Wi-Fi |
| Plasma | Hypertherm Powermax 45 SYNC, hand torch in a holder, machine torch planned |
| Height control | self-built THC with ESP32, separate repo: [TomTF/thc](https://github.com/TomTF/thc) |
| Height sensing | floating head with a switch on the probe input |
| Laser | cross-line laser module (650 nm, 5 V) on the Z carriage beside the torch, for corners, free sheet shapes and hole references. Not fitted yet; the offset is entered under Settings |
| Operation | Windows touch laptop, 1280 × 800 (also works with 1024 × 768 and 1920 × 1080) |

## FluidNC config

The machine's config is in [`docs/fluidnc/config.yaml`](https://github.com/TomTF/kerf/blob/main/docs/fluidnc/config.yaml) as a template. Wi-Fi credentials and IP are not in it; set those in FluidNC as usual with the `$Sta/...` settings. What Kerf expects from it:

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

## THC

The THC is a separate device with an ESP32 that measures the arc voltage and corrects the Z axis. It regulates on its own, even without Wi-Fi; Kerf only sets the target value and shows the live values. Schematics, firmware and build are in the repo [TomTF/thc](https://github.com/TomTF/thc). Kerf also runs without a THC; the height then comes only from probing before each contour.
