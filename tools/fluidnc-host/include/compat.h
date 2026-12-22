// Names of the ESP32 environment that FluidNC 4.0.3 uses and its own PC build does not define.
// Included before every source file, so FluidNC's source stays as it is.
#pragma once
#include <Platform.h>
#include <charconv>
#include <cstdint>

#define pdMS_TO_TICKS(ms) (ms)
#define MCU "host"
#define VARIANT "sim"

void delay(uint32_t ms);
