<img src="assets/icon.svg" width="64" alt="">

# Kerf

Draw a part, lay it out on the sheet, cut it: one desktop app for a CNC plasma table with FluidNC. In English and German, made for touch.

**[Try it in the browser](https://tomtf.github.io/kerf/)**, no machine needed.

![Cut view: eight parts on the sheet, with pierce points and cut order](docs/screenshots/cut-sheet.png)

> **Not proven yet:** Kerf has run against its simulator and a controller without mechanics. Nothing has been cut with it so far.

## What it does

- **Draw** parts from templates, sketches, text, DXF or SVG files. Free shapes such as animals are one contour, changed at its corners.
- **Cut:** arrange parts on the sheet, with lead-ins, kerf compensation and a cut table.
- **Machine:** preview the job, set up step by step, cut, and resume after a stop.
- **Simulator** built in, to try all of it without a machine.
- **Dark or light**, or as the system.
- **AI support, if you want it:** describe a part in words or with a photo of your sketch, straight from the phone if you like, check the proposal, take it as a sketch. Off until you switch it on, with your own key for Anthropic, OpenAI, Google or xAI, or a model on your own computer.

## Hardware

| | |
|---|---|
| Controller | FluidNC on Wi-Fi |
| Plasma source | Hypertherm Powermax45, 65, 85 and 105 SYNC with cut charts, others with estimated values to adjust |
| Optional | [THC](https://github.com/TomTF/thc), laser crosshair, arc OK |

Kerf was built for an Elecrow Corgi, 1500 × 1000 mm. For another machine, create a [machine profile](https://github.com/TomTF/kerf/wiki/Machine-profile) on the first start.

## Install

Download the Windows installer from the [releases](https://github.com/TomTF/kerf/releases) (early test version). Other systems are not tested.

To build it yourself, see [Development](https://github.com/TomTF/kerf/wiki/Development).

## Safety

Plasma cutting is dangerous. The machine needs an **E-stop that works without software**. Pause and Stop in Kerf depend on Wi-Fi and do not replace it. Check every job in the preview. Use at your own risk.

## More

Everything else is in the [wiki](https://github.com/TomTF/kerf/wiki). License: [MIT](LICENSE).
