// FluidNC's description of the PC, with more pins: the Corgi's I2S outputs (i2so.0–23) become
// gpio.40–63, see `host_config` in host.cpp.
#pragma once
#include_next <Platform.h>
#undef MAX_N_GPIO
#define MAX_N_GPIO 64
