Kerf has been tested against the built-in simulator and on the Corgi controller without mechanics attached (connection, status, commands, read only). **Nothing has been cut on a fully built machine yet.** The cut table holds Hypertherm's values from the cut charts; none of them has been checked with a test cut on this machine.

Checked only in the simulator, still open on the real controller:

- upload to the SD card and `$SD/Delete` on real FluidNC,
- some assumptions about FluidNC (responses on `G4`, `M3` and `G38.2`, position after probing),
- the Wi-Fi part of the THC firmware has so far only run in a test on the PC, not yet on the ESP32,
- machine profiles for other machines: tried in the simulator only,
- the laser crosshair: module, mount and offset check (test hole) are not tried on the machine yet.

Not in yet:

- Onshape integration (until then DXF export from Onshape),
- SVG import,
- moving the lead-in start point by finger,
- saving and reusing remnant sheets,
- in the sketch: snapping to line midpoints and mirroring,
- library as a file in the data folder (today in the UI's storage),
- light theme, Linux and Android tablet.
