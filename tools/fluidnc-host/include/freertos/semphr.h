// A semaphore for the cooperative tasks of host.cpp.
#pragma once
#include <freertos/FreeRTOS.h>

struct HostSemaphore {
    bool free = false;
};
using SemaphoreHandle_t = HostSemaphore*;

inline SemaphoreHandle_t xSemaphoreCreateBinary() {
    return new HostSemaphore();
}
inline BaseType_t xSemaphoreGive(SemaphoreHandle_t s) {
    s->free = true;
    return 1;
}
inline BaseType_t xSemaphoreTake(SemaphoreHandle_t s, TickType_t ticks) {
    for (TickType_t t = 0; !s->free; t++) {
        if (ticks != portMAX_DELAY && t >= ticks) {
            return 0;
        }
        vTaskDelay(1);
    }
    s->free = false;
    return 1;
}
