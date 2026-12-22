You don't need a machine to try Kerf. The simulator (`crates/kerf-sim`) is built in: choose **Try without a machine** on the start card or **Switch to simulator** in the connection menu. It speaks the same interfaces as the controller (WebSocket `webui-v3`, `/command`, `/upload`) and behaves like FluidNC v4 as far as Kerf relies on it, with the travel, steps and speed of the [machine profile](Machine-profile):

- It starts in alarm, `$X` unlocks, `$H` homes, jogs and programs run at their feed rate, `!`, `~` and Ctrl-X work.
- It rejects what FluidNC rejects: unknown codes, two codes from one modal group, faulty arcs (arc check as in Grbl), with soft limits targets outside travel, probing without contact.
- It holds back responses like FluidNC does on `G4`, while waiting for arc OK after `M3` and while probing, and it snaps the position to the step grid after probing.
- It has a simulated SD card and a simulated THC on `/thc`, which is coupled to torch, THC enable and Z.

Not modelled: acceleration, G18/G19 arcs and G28/G30/G92. The simulator can also be started on its own (`npm run sim`, then `ws://127.0.0.1:8081/`). While it is connected, the top bar shows "Simulator · does not cut".

## Web demo

[tomtf.github.io/kerf](https://tomtf.github.io/kerf/) is the user interface without the desktop app:

- Drawing, the sheet layout, the CAM with its preview and the G-code are the real ones; the CAM core runs as WebAssembly in the browser.
- The machine is the same simulator as in the app (`kerf-sim` and its THC as WebAssembly, driven by `ui/src/lib/backend/sim.ts`). It has no SD card.
- It cannot reach a real machine: for that you need the desktop app.
- Text parts need a font file (TTF or OTF): a web page cannot read the fonts installed in Windows.
- On the first visit it asks for the machine. **Elecrow Corgi** is ready to use.
- Settings and parts stay in the browser's local storage. Nothing is sent anywhere.

The demo is the plain web build on the `gh-pages` branch, built with relative paths. To update it after a release, build it and push the result as the new state of that branch:

```powershell
npm run build:wasm
npx vite build --base ./ --outDir dist-pages   # lands in ui/dist-pages
```

Copy the contents of `ui/dist-pages` into a checkout of `gh-pages`, add an empty `.nojekyll`, commit, and push.
