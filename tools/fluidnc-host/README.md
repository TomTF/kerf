# Kerf's programs on the real FluidNC

`npm run test:fluidnc` builds the FluidNC firmware for the PC and runs Kerf's G-code through it. Only the table around it is simulated: motors, the switch of the floating head, the arc.

Kerf's other G-code tests check against our own reading of FluidNC. A wrong belief about the controller would be in both the program and the test; here it shows.

**Needs** Linux, or Windows with WSL: `git`, `make`, `g++` 13. The first build takes one or two minutes and fetches FluidNC v4.0.3 into `~/.cache/kerf-fluidnc-host`. The tests take about 15 seconds. They are not part of a plain `cargo test`.

**What is checked** (`crates/kerf-cam/tests/fluidnc_firmware.rs`): FluidNC takes every line; the torch follows the planned way in the planned order; pierce and cut height, pierce delay, THC on and off; no low moves between cuts; soft limits; alarm without arc or sheet; the run time against Kerf's estimate. Tests called `known_…` hold on to differences that are not fixed yet.

**What is not:** the electronics, the I2S output of the Corgi, the THC firmware, and what the arc does to the steel. The controller sees an ideal table without lost steps.

Run one program by hand (in Linux or WSL):

    target/fluidnc-host/fluidnc-host docs/fluidnc/config.yaml program.nc

The options and the output are described at the top of `host.cpp`. Nothing of FluidNC (GPLv3) is part of this repository or of Kerf.
