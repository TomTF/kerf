# Kerf's programs on the real FluidNC

`npm run test:fluidnc` builds the FluidNC firmware for the PC and runs Kerf's G-code through it. Only the table around it is simulated: motors, the switch of the floating head, the arc.

Kerf's other G-code tests check against our own reading of FluidNC. A wrong belief about the controller would be in both the program and the test; here it shows.

**Needs** Linux, or Windows with WSL: `git`, `make`, `g++` 13. The first build takes one or two minutes and fetches FluidNC v4.0.3 into `~/.cache/kerf-fluidnc-host`. The tests take about 20 seconds. They are not part of a plain `cargo test` or `npm test`; GitHub runs them on every push (`.github/workflows/tests.yml`).

**What is checked** (`crates/kerf-cam/tests/fluidnc_firmware.rs`): FluidNC takes every line; the torch follows the planned way in the planned order; pierce and cut height, pierce delay, THC on and off; no low moves between cuts; soft limits; alarm without arc or sheet; the run time against Kerf's estimate.

The lines the UI writes itself (`ui/src/lib/job/firmware.test.ts`): "Z antasten" and the probe test, jogging, zeroing and its undo, moves to a point, the tour of the holes, the outline, the drill marks, the test hole for the laser; and jobs it changes: probes put in, turned, gone on with after a stop. With a second probe contact (`toolsetter_pin`, only in the test's copy of the config) also ohmic sensing: what the controller reports after a probe tells which contact it was, and the height is right for both. Before each run the controller is left in inches, relative, G55, so nothing may rely on the modes it finds.

Tests called `known_…` hold on to differences that are not fixed yet.

**What is not:** the electronics, the I2S output of the Corgi, the THC firmware, and what the arc does to the steel. The controller sees an ideal table without lost steps.

Run one program by hand (in Linux or WSL):

    target/fluidnc-host/fluidnc-host docs/fluidnc/config.yaml program.nc

The options and the output are described at the top of `host.cpp`. Nothing of FluidNC (GPLv3) is part of this repository or of Kerf.
