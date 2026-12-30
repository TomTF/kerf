<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/kerf-dark.svg">
    <img src="docs/images/kerf-light.svg" width="460" alt="Kerf: plasma, draw, cut">
  </picture>
</h1>

<p align="center"><b>Draw a part, lay it out on the sheet, cut it.</b></p>

<p align="center">
  One desktop app for a CNC plasma table with FluidNC. In English and German, made for touch.
</p>

<p align="center">
  <b><a href="https://tomtf.github.io/kerf/">Try&nbsp;it&nbsp;in&nbsp;the&nbsp;browser</a></b> &nbsp;·&nbsp;
  <a href="https://github.com/TomTF/kerf/releases">Download&nbsp;for&nbsp;Windows</a> &nbsp;·&nbsp;
  <a href="https://github.com/TomTF/kerf/wiki">Wiki</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/images/cutting-still-dark.webp">
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/cutting-still-light.webp">
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/cutting-dark.webp">
    <img src="docs/images/cutting-light.webp" alt="Kerf cuts a sheet in the simulator: a horse, gears, snowflakes, a coat rack and the letters KERF, one contour after the other">
  </picture>
  <br>
  <sub>A sheet of 15 parts in the built-in simulator, sped up.</sub>
</p>

> [!NOTE]
> **Not proven yet:** Kerf has run against its simulator and a controller without mechanics. Nothing has been cut with it so far.

## From a sketch on paper to the part

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/sketch-to-part-dark.webp">
    <img src="docs/images/sketch-to-part-light.webp" alt="A bracket sketched by hand, its photo on the phone, and the proposal Kerf draws from it with all sizes">
  </picture>
  <br>
  <sub>The proposal in this picture is a prepared example.</sub>
</p>

Take a photo of your sketch with the phone, or describe the part in words, typed or dictated. Kerf draws a proposal, you check the sizes and take it as a sketch.

This AI support is in the Windows app only, not in the browser demo: nobody should type a key into a web page. It is off until you switch it on. It works with your own key for Anthropic, OpenAI, Google or xAI, or with a model on your own computer. Drawing by hand always works without it, and so does a [photo on the printed sheet](https://github.com/TomTF/kerf/wiki/Draw#photo).

## What it does

- **Draw** parts from templates, sketches, text, DXF or SVG files. Open ends in a file are marked in the picture and repaired on request. Free shapes such as animals are one contour, changed at its corners.
- **Copy a flat part from a photo**: lay it on a printed sheet and take a picture. Kerf finds outline and holes and measures them, you check the sizes. Worked out on your own computer, without AI.
- **Draw on paper**: the same sheet takes a drawing with a pen. Kerf follows the middle of the stroke, smooths it and closes small gaps.
- **Draw roughly with a finger**: strokes become lines, arcs, circles, rectangles and slots, then Kerf asks for the sizes one after the other. Corners, mirroring, screw holes, trimming and moving an outline are a tap away.
- **3D models** as STEP files, from any CAD program: Fusion, SolidWorks, Inventor, FreeCAD and others. Flat parts come with their thickness. Of any other part you choose faces to cut, or its outline.
- **Bent sheet laid flat:** Kerf unfolds a bent part from its 3D model, also one drawn with sharp corners, with bend lines, the distances for the press brake and notches at the edge. A test strip shows how your sheet really bends, and Kerf keeps the K factor.
- **Files from anywhere** (Windows app): this PC, USB sticks, OneDrive, Google Drive and FTP servers, all browsed the same way with pictures of the drawings. OneDrive and Google Drive need no sign-in, Kerf reads the folder their Windows program keeps. If a server is off, the files opened last are still there. Kerf only reads.
- **Onshape** (Windows app): with your own API key, pick a document by its picture and fetch parts and sketches without a file. Sheet metal comes as its flat pattern.
- **Cut:** arrange parts on the sheet, with lead-ins, kerf compensation and a cut table.
- **Machine:** preview the job, set up step by step, cut, and resume after a stop.
- **History:** every job is remembered with its parts, sheet and cut values. Find a part again by name or size, change it or cut it once more, or only what a stopped job left over.
- **Backup:** Kerf saves everything to a folder of your choice by itself, a USB stick or a cloud folder for example, and brings it back on a new PC. API keys are never in it.
- **Simulator** built in, to try all of it without a machine.
- **Dark or light**, or as the system.

## Hardware

- **Controller:** FluidNC on Wi-Fi
- **Plasma source:** Hypertherm Powermax45, 65, 85 and 105 SYNC with cut charts, others with estimated values to adjust
- **Optional:** [THC](https://github.com/TomTF/thc), laser crosshair, arc OK

Kerf was built for an Elecrow Corgi, 1500 × 1000 mm. For another machine, create a [machine profile](https://github.com/TomTF/kerf/wiki/Machine-profile) on the first start.

## Install

Download the Windows installer from the [releases](https://github.com/TomTF/kerf/releases) (early test version). Other systems are not tested.

To build it yourself, see [Development](https://github.com/TomTF/kerf/wiki/Development).

## Safety

> [!WARNING]
> Plasma cutting is dangerous. The machine needs an **E-stop that works without software**. Pause and Stop in Kerf depend on Wi-Fi and do not replace it. Check every job in the preview. Use at your own risk.

## More

Everything else is in the [wiki](https://github.com/TomTF/kerf/wiki). License: [MIT](LICENSE).
