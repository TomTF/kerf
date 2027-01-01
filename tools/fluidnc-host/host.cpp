// The real FluidNC on a PC, around a simulated plasma table.
//
//     fluidnc-host CONFIG.yaml PROGRAM.nc [options]
//
// FluidNC runs unchanged: channel, G-code parser, planner, stepper, probing, PlasmaSpindle and
// user outputs. This file is what the ESP32 and the table are to it: a clock, tasks, pins, motors,
// the switch of the floating head and the arc. The clock is simulated, so a job of ten minutes
// takes seconds and always runs the same.
//
// It sends the program line by line, waiting for every answer, and prints what happens at the
// table (not what the program says should happen), one event per line:
//
//     sent N CODE         line N of the program was answered: 0 = ok, else FluidNC's error number
//     say TEXT            what FluidNC printed
//     at T X Y H WHAT     time (s), position (mm), height of the torch tip over the sheet (mm):
//                           torch_on torch_off arc_on arc_off thc_on thc_off touch
//                           ohmic  the shield of the torch has contact
//                           stand  the motors stopped
//                           go     … and started again
//                           pos    on the way
//     end WHY T X Y H STATE
//                         WHY: done, error, alarm, timeout
//
// Options: --sheet=Z      machine Z where the torch tip touches the sheet (-80)
//          --slope=A,B    the sheet rises A mm per mm of X and B per mm of Y
//          --switch=MM    way of the floating head until its switch closes (1.5)
//          --ohmic=MM     ohmic sensing: the shield of the torch is a second contact on
//                         toolsetter_pin, closed once it is pressed on by this much (0: at the
//                         touch). After a probe and after the way back to its contact the sender
//                         waits until the machine stands and asks for a status report.
//          --arc-delay=S  seconds from torch on to arc OK (0.3); negative: it never lights
//          --max-time=S   give up after this simulated time (36000)

#include "Channel.h"
#include "Driver/Console.h"
#include "Driver/NVS.h"
#include "Driver/StepTimer.h"
#include "Driver/delay_usecs.h"
#include "Driver/fluidnc_gpio.h"
#include "Driver/localfs.h"
#include "Driver/restart.h"
#include "Driver/step_engine.h"
#include "FluidPath.h"
#include "Pins/GPIOPinDetail.h"
#include "Protocol.h"
#include "Report.h"
#include "Stepping.h"
#include "Machine/MachineConfig.h"
#include "System.h"

#include <cmath>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <map>
#include <sstream>
#include <string>
#include <ucontext.h>
#include <unistd.h>
#include <vector>

// ---------------------------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------------------------

/// The clock counts in ticks of FluidNC's stepper timer.
static const uint64_t TICKS_PER_S  = 20000000;
static const uint64_t TICKS_PER_MS = TICKS_PER_S / 1000;
/// How long FluidNC takes for one round of its waiting loops.
static const uint64_t ROUND = TICKS_PER_MS / 20;
/// The arc reaches the sheet from this height at most (mm).
static const double ARC_REACH = 8.0;

struct Wire {
    int  num    = -1;
    bool invert = false;
};

static struct {
    double sheet = -80, slope_x = 0, slope_y = 0;
    double switch_way = 1.5, arc_delay = 0.3, max_time = 36000;
    double ohmic_lag = -1;  // negative: none
    Wire   probe, ohmic, arc_ok, torch, thc;

    bool     is_torch = false, is_arc = false, is_thc = false, is_touch = false, is_ohmic = false;
    uint64_t torch_since = 0;
    double   last[3]     = { 1e9, 1e9, 1e9 };
} table;

static uint64_t now     = 0;
static uint64_t started = 0;  // the program's first line
static bool     level[MAX_N_GPIO];

static double seconds() {
    return double(now - started) / TICKS_PER_S;
}

struct Place {
    double x, y, h;
};

static Place place() {
    auto   mm = [](axis_t a) { return Stepping::getSteps(a) / double(Axes::_axis[a]->_stepsPerMm); };
    double x = mm(X_AXIS), y = mm(Y_AXIS);
    return { x, y, mm(Z_AXIS) - table.sheet - table.slope_x * x - table.slope_y * y };
}

static bool program = false;  // it runs: the lines before are not reported

static void at(const char* what) {
    if (!program) {
        return;
    }
    Place p       = place();
    table.last[0] = p.x;
    table.last[1] = p.y;
    table.last[2] = p.h;
    printf("at %.4f %.3f %.3f %.3f %s\n", seconds(), p.x, p.y, p.h, what);
}

static void set_input(const Wire& pin, bool active) {
    if (pin.num >= 0) {
        level[pin.num] = active ^ pin.invert;
    }
}

/// The torch and the head switch after a step or some time.
static void update_table() {
    if (!config || !config->_axes) {
        return;
    }
    Place p     = place();
    bool  touch = p.h <= -table.switch_way;
    if (touch != table.is_touch) {
        table.is_touch = touch;
        set_input(table.probe, touch);
        if (touch) {
            at("touch");
        }
    }
    bool ohmic = table.ohmic_lag >= 0 && p.h <= -table.ohmic_lag;
    if (ohmic != table.is_ohmic) {
        table.is_ohmic = ohmic;
        set_input(table.ohmic, ohmic);
        if (ohmic) {
            at("ohmic");
        }
    }
    bool arc = table.is_torch && (table.is_arc || (table.arc_delay >= 0 && p.h <= ARC_REACH &&
                                                   now - table.torch_since >= table.arc_delay * TICKS_PER_S));
    if (arc != table.is_arc) {
        table.is_arc = arc;
        set_input(table.arc_ok, arc);
        at(arc ? "arc_on" : "arc_off");
    }
    double way = table.is_torch ? 0.2 : 1.0;
    if (std::hypot(p.x - table.last[0], p.y - table.last[1]) >= way || std::fabs(p.h - table.last[2]) >= 0.1) {
        at("pos");
    }
}

void gpio_write(pinnum_t pin, bool value) {
    level[pin] = value;
    if (pin == table.torch.num) {
        bool on = value ^ table.torch.invert;
        if (on != table.is_torch) {
            table.is_torch    = on;
            table.torch_since = now;
            at(on ? "torch_on" : "torch_off");
            update_table();
        }
    }
    if (pin == table.thc.num) {
        bool on = value ^ table.thc.invert;
        if (on != table.is_thc) {
            table.is_thc = on;
            at(on ? "thc_on" : "thc_off");
        }
    }
}
bool gpio_read(pinnum_t pin) {
    return level[pin];
}
void gpio_mode(pinnum_t, bool, bool, bool, bool, bool) {}
void gpio_drive_strength(pinnum_t, uint8_t) {}
void gpio_route(pinnum_t, uint32_t) {}

// ---------------------------------------------------------------------------------------------
// Stepper timer and clock
// ---------------------------------------------------------------------------------------------

static bool (*pulse)(void) = nullptr;
static bool     timer_on   = false;
static uint64_t timer_at   = 0;
static uint32_t period     = 1;

static void stop_timer() {
    if (timer_on) {
        timer_on = false;
        at("stand");
    }
}

static void advance_to(uint64_t t) {
    while (timer_on && timer_at <= t) {
        now = timer_at;
        if (pulse()) {  // may set the period until the next one
            timer_at = now + period;
        } else {
            stop_timer();
        }
        update_table();
    }
    now = t;
    update_table();
    if (seconds() > table.max_time) {
        printf("end timeout %.4f 0 0 0 -\n", seconds());
        fflush(stdout);
        _exit(0);
    }
}

extern "C" {
static uint32_t engine_init(uint32_t, uint32_t pulse_us, uint32_t, bool (*fn)(void)) {
    pulse = fn;
    return pulse_us;
}
static uint32_t engine_step_pin(pinnum_t pin, bool) {
    return pin;
}
static void     engine_set(pinnum_t pin, bool value) {}
static void     engine_nothing() {}
static bool     engine_unstep() { return true; }
static uint32_t engine_rate() { return 125000; }
static void     engine_ticks(uint32_t ticks) { period = ticks ? ticks : 1; }
static void     engine_start() {
    if (!timer_on) {
        timer_on = true;
        timer_at = now + 1;
        at("go");
    }
}
static void engine_stop() {
    stop_timer();
}
static step_engine_t engine = { "Timed",        engine_init,   engine_step_pin, engine_set,   engine_nothing, engine_nothing,
                                engine_set,     engine_nothing, engine_unstep,   engine_nothing, engine_rate,  engine_ticks,
                                engine_start,   engine_stop,   nullptr };
REGISTER_STEP_ENGINE(Timed, &engine);

uint32_t ticks_per_us = TICKS_PER_S / 1000000;
void     timing_init() {}
int32_t  usToCpuTicks(int32_t us) { return us * ticks_per_us; }
int32_t  getCpuTicks() { return int32_t(now); }
int32_t  usToEndTicks(int32_t us) { return getCpuTicks() + usToCpuTicks(us); }
void     spinUntil(int32_t end) {
    int32_t left = end - getCpuTicks();
    if (left > 0) {
        advance_to(now + left);
    }
}
void delay_us(int32_t us) { advance_to(now + usToCpuTicks(us)); }
}

// ---------------------------------------------------------------------------------------------
// Tasks: they take turns, one at a time, whenever one waits
// ---------------------------------------------------------------------------------------------

struct Task {
    ucontext_t     ctx;
    uint64_t       wake = 0;
    TaskFunction_t fn   = nullptr;
    void*          arg  = nullptr;
};
static std::vector<Task*> tasks { new Task() };  // the first one is main()
static size_t             running = 0;

/// Lets the next task run whose time has come; the clock runs on until there is one.
static void take_turns() {
    for (;;) {
        for (size_t i = 1; i <= tasks.size(); i++) {
            size_t n = (running + i) % tasks.size();
            if (tasks[n]->wake <= now) {
                Task* from = tasks[running];
                running    = n;
                if (tasks[n] != from) {
                    swapcontext(&from->ctx, &tasks[n]->ctx);
                }
                return;
            }
        }
        uint64_t next = UINT64_MAX;
        for (Task* t : tasks) {
            next = std::min(next, t->wake);
        }
        advance_to(next);
    }
}

static void task_entry() {
    Task* t = tasks[running];
    t->fn(t->arg);
    t->wake = UINT64_MAX;
    take_turns();
}

BaseType_t xTaskCreatePinnedToCore(
    TaskFunction_t fn, const char* const, const uint32_t, void* const arg, UBaseType_t, TaskHandle_t* const handle, const BaseType_t) {
    const size_t STACK = 1 << 20;
    Task*        t     = new Task();
    t->fn              = fn;
    t->arg             = arg;
    t->wake            = now;
    getcontext(&t->ctx);
    t->ctx.uc_stack.ss_sp   = malloc(STACK);
    t->ctx.uc_stack.ss_size = STACK;
    makecontext(&t->ctx, task_entry, 0);
    tasks.push_back(t);
    if (handle) {
        *handle = t;
    }
    return pdTRUE;
}

void vTaskDelay(const TickType_t ticks) {
    tasks[running]->wake = now + std::max<uint64_t>(ticks, 1) * TICKS_PER_MS;
    take_turns();
}
void vTaskDelayUntil(TickType_t* const last, const TickType_t step) {
    *last += step;
    TickType_t t = xTaskGetTickCount();
    vTaskDelay(*last > t ? *last - t : 1);
}
TickType_t xTaskGetTickCount() {
    return now / TICKS_PER_MS;
}
unsigned long millis() {
    return xTaskGetTickCount();
}
unsigned long micros() {
    return now / ticks_per_us;
}
void delay(uint32_t ms) {
    vTaskDelay(ms);
}
void delayMicroseconds(uint32_t us) {
    delay_us(us);
}

// ---------------------------------------------------------------------------------------------
// Queues
// ---------------------------------------------------------------------------------------------

static size_t after(QueueHandle_t q, size_t index) {
    return (index + q->entrySize) % q->data.size();
}

QueueHandle_t xQueueGenericCreate(const UBaseType_t length, const UBaseType_t size, const uint8_t) {
    auto q         = new QueueHandle();
    q->entrySize   = size;
    q->numberItems = length;
    q->data.resize(size * (length + 1));
    return q;
}

BaseType_t xQueueGenericReceive(QueueHandle_t q, void* const item, TickType_t ticks, const BaseType_t peek) {
    for (TickType_t t = 0; q->readIndex == q->writeIndex; t++) {
        if (ticks != portMAX_DELAY && t >= ticks) {
            // FluidNC waits for motion by asking its event queue again and again, without a pause.
            if (running == 0) {
                advance_to(now + ROUND);
                tasks[0]->wake = now;
                take_turns();
            }
            return errQUEUE_EMPTY;
        }
        vTaskDelay(1);
    }
    memcpy(item, q->data.data() + q->readIndex, q->entrySize);
    if (!peek) {
        q->readIndex = after(q, q->readIndex);
    }
    return pdTRUE;
}

BaseType_t xQueueGenericSend(QueueHandle_t q, const void* const item, TickType_t ticks, BaseType_t) {
    for (TickType_t t = 0; after(q, q->writeIndex) == q->readIndex; t++) {
        if (ticks != portMAX_DELAY && t >= ticks) {
            return errQUEUE_FULL;
        }
        vTaskDelay(1);
    }
    memcpy(q->data.data() + q->writeIndex, item, q->entrySize);
    q->writeIndex = after(q, q->writeIndex);
    return pdTRUE;
}

BaseType_t xQueueGenericSendFromISR(QueueHandle_t q, const void* const item, BaseType_t* const, const BaseType_t pos) {
    return xQueueGenericSend(q, item, 0, pos);
}
BaseType_t xQueueGenericReset(QueueHandle_t q, BaseType_t) {
    q->readIndex = q->writeIndex = 0;
    return pdTRUE;
}
UBaseType_t uxQueueMessagesWaiting(const QueueHandle_t q) {
    return (q->writeIndex + q->data.size() - q->readIndex) % q->data.size() / q->entrySize;
}

// ---------------------------------------------------------------------------------------------
// Input pins: like FluidNC's esp32/gpio.cpp, polled by its polling task
// ---------------------------------------------------------------------------------------------

static struct {
    void* arg    = nullptr;
    bool  invert = false;
    bool  sent   = false;
} inputs[MAX_N_GPIO];

void gpio_set_event(int32_t pin, void* arg, bool invert) {
    inputs[pin] = { arg, invert, !(level[pin] ^ invert) };
}
void gpio_clear_event(int32_t pin) {
    inputs[pin].arg = nullptr;
}
void poll_gpios() {
    for (int pin = 0; pin < MAX_N_GPIO; pin++) {
        auto& in     = inputs[pin];
        bool  active = level[pin] ^ in.invert;
        if (in.arg && active != in.sent) {
            in.sent = active;
            protocol_send_event_from_ISR(active ? &pinActiveEvent : &pinInactiveEvent, in.arg);
        }
    }
}

namespace Pins {
    PinCapabilities GPIOPinDetail::GetDefaultCapabilities(pinnum_t index) {
        auto in = PinCapabilities::Native | PinCapabilities::Input | PinCapabilities::ISR;
        if (index >= 34 && index <= 39) {
            return in;  // the ESP32 can only read these
        }
        return in | PinCapabilities::Output | PinCapabilities::PullUp | PinCapabilities::PullDown | PinCapabilities::PWM;
    }
}

// ---------------------------------------------------------------------------------------------
// Files and settings
// ---------------------------------------------------------------------------------------------

static std::map<std::string, std::string> nvs;

NVS::NVS(const char*) {}
static bool nvs_get(const char* key, void* value, size_t* length) {
    auto it = nvs.find(key);
    if (it == nvs.end() || it->second.size() > *length) {
        *length = 0;
        return true;
    }
    *length = it->second.size();
    memcpy(value, it->second.data(), *length);
    return false;
}
static bool nvs_set(const char* key, const void* value, size_t length) {
    nvs[key] = std::string(static_cast<const char*>(value), length);
    return false;
}
bool NVS::get_blob(const char* key, void* value, size_t* length) { return nvs_get(key, value, length); }
bool NVS::get_str(const char* key, char* value, size_t* length) { return nvs_get(key, value, length); }
bool NVS::get_i8(const char* key, int8_t* value) { size_t n = 1; return nvs_get(key, value, &n); }
bool NVS::get_i32(const char* key, int32_t* value) { size_t n = 4; return nvs_get(key, value, &n); }
bool NVS::set_blob(const char* key, const void* value, size_t length) { return nvs_set(key, value, length); }
bool NVS::set_str(const char* key, const char* value) { return nvs_set(key, value, strlen(value) + 1); }
bool NVS::set_i8(const char* key, int8_t value) { return nvs_set(key, &value, 1); }
bool NVS::set_i32(const char* key, int32_t value) { return nvs_set(key, &value, 4); }
bool NVS::erase_key(const char* key) { return !nvs.erase(key); }
bool NVS::erase_all() { nvs.clear(); return false; }
bool NVS::get_stats(size_t& used, size_t& free, size_t& total) { used = free = total = 0; return true; }

bool           localfs_format(const std::string) { return false; }
bool           localfs_mount() { return true; }
void           localfs_unmount() {}
std::uintmax_t localfs_size() { return 200000; }

bool sd_init_slot(uint32_t, pinnum_t, pinnum_t, pinnum_t) { return true; }
void sd_deinit_slot() {}
void sd_unmount() {}
std::error_code sd_mount(uint32_t) { return std::make_error_code(std::errc::no_such_file_or_directory); }

bool restart_was_panic() { return false; }

// ---------------------------------------------------------------------------------------------
// The sender
// ---------------------------------------------------------------------------------------------

static void finish(const char* why) {
    Place p = place();
    printf("end %s %.4f %.3f %.3f %.3f %s\n", why, seconds(), p.x, p.y, p.h, state_name());
    fflush(stdout);
    _exit(0);
}
void restart() {
    finish("alarm");
}

class Sender : public Channel {
    std::vector<std::string> _lines;
    size_t                   _next    = 0;
    size_t                   _prelude = 0;  // lines of our own before the program
    bool                     _waiting = false;
    int                      _quiet   = 0;
    int                      _look    = 0;  // rounds at rest until a report is asked for
    std::string              _text;

public:
    Sender() : Channel("sender") {}

    void load(std::istream& in) {
        // Like the operator before a job: unlock, and set zero on the sheet's corner.
        _lines   = { "$X", "G21 G90 G94", "G38.2 Z-95 F1000", "G10 L20 P1 X0 Y0 Z" + std::to_string(-table.switch_way), "G4 P0.01" };
        _prelude = _lines.size();
        for (std::string line; std::getline(in, line);) {
            while (!line.empty() && (line.back() == '\r' || line.back() == ' ')) {
                line.pop_back();
            }
            _lines.push_back(line);
        }
    }

    Error pollLine(char* line) override {
        if (!line) {
            return Error::NoData;
        }
        if (state_is(State::Alarm) || state_is(State::Critical) || state_is(State::ConfigAlarm)) {
            if (_next > 1 && !_waiting && ++_quiet > 5) {
                finish("alarm");
            }
            if (_next > 1) {
                return Error::NoData;
            }
        }
        if (_waiting) {
            return Error::NoData;
        }
        if (_look) {
            if (state_is(State::Idle) && --_look == 0) {
                report_realtime_status(*this);
            }
            return Error::NoData;
        }
        if (_next == _lines.size()) {
            if (state_is(State::Idle) && ++_quiet > 5) {
                finish("done");
            }
            return Error::NoData;
        }
        if (_next == _prelude) {
            started = now;
            program = true;
        }
        if (table.ohmic_lag >= 0 && program &&
            (_lines[_next].rfind("G38.2", 0) == 0 || _lines[_next].rfind("G53 G0 Z#5063", 0) == 0)) {
            _look = 20;
        }
        push(_lines[_next++]);
        push('\n');
        _waiting = true;
        return Channel::pollLine(line);
    }

    void ack(Error status) override {
        _waiting = false;
        if (_next > _prelude) {
            ::printf("sent %zu %d\n", _next - _prelude, int(status));
        }
        if (status != Error::Ok) {
            if (_next <= _prelude) {
                ::printf("say error %d in '%s' before the program\n", int(status), _lines[_next - 1].c_str());
            }
            // Moves accepted before still run on; the job is over all the same.
            finish(state_is(State::Alarm) || state_is(State::Critical) ? "alarm" : "error");
        }
    }

    size_t write(uint8_t c) override {
        if (c == '\n') {
            ::printf("say %s\n", _text.c_str());
            _text.clear();
        } else if (c != '\r') {
            _text += char(c);
        }
        return 1;
    }
    void flushRx() override {}
};

static Sender sender;
Channel&      Console = sender;

// ---------------------------------------------------------------------------------------------

/// The machine's configuration for this build: the same machine, but the outputs of the Corgi's
/// I2S shift register are ordinary pins (i2so.N → gpio.40+N), and the SD card is left out.
static std::string host_config(std::istream& in) {
    std::ostringstream out;
    bool               skip = false;
    std::string        section;
    for (std::string line; std::getline(in, line);) {
        if (!line.empty() && line.back() == '\r') {
            line.pop_back();
        }
        if (!line.empty() && line[0] != ' ' && line[0] != '#') {
            section = line.substr(0, line.find(':'));
            skip    = section == "i2so" || section == "spi" || section == "sdcard";
        }
        if (skip) {
            continue;
        }
        size_t text = line.find_first_not_of(' ');
        if (text == std::string::npos || line[text] == '#') {
            continue;
        }
        if (line.compare(text, 7, "engine:") == 0) {
            line = line.substr(0, text) + "engine: Timed";
        }
        for (size_t p; (p = line.find("i2so.")) != std::string::npos;) {
            size_t used;
            int    n = std::stoi(line.substr(p + 5), &used);
            line.replace(p, 5 + used, "gpio." + std::to_string(40 + n));
        }
        // The pins the table is wired to.
        auto wire = [&](const char* key, Wire& pin) {
            size_t p = line.find("gpio.");
            if (line.compare(text, strlen(key), key) == 0 && p != std::string::npos) {
                pin.num    = std::stoi(line.substr(p + 5));
                pin.invert = line.find(":low") != std::string::npos;
                set_input(pin, false);
            }
        };
        if (section == "probe") {
            wire("pin:", table.probe);
            wire("toolsetter_pin:", table.ohmic);
        }
        if (section == "PlasmaSpindle") {
            wire("arc_ok_pin:", table.arc_ok);
            wire("enable_pin:", table.torch);
        }
        if (section == "user_outputs" && table.thc.num < 0) {
            wire(line.substr(text, line.find(":", text) - text + 1).c_str(), table.thc);  // the first one: the THC
        }
        out << line << "\n";
    }
    return out.str();
}

extern void setup();
extern void loop();

int main(int argc, char** argv) {
    std::vector<std::string> files;
    for (int i = 1; i < argc; i++) {
        std::string arg   = argv[i];
        auto        value = [&](const char* name, double& to) {
            size_t n = strlen(name);
            if (arg.compare(0, n, name) == 0) {
                to = atof(arg.c_str() + n);
                return true;
            }
            return false;
        };
        if (arg.compare(0, 8, "--slope=") == 0) {
            sscanf(arg.c_str() + 8, "%lf,%lf", &table.slope_x, &table.slope_y);
        } else if (!value("--sheet=", table.sheet) && !value("--switch=", table.switch_way) &&
                   !value("--ohmic=", table.ohmic_lag) &&
                   !value("--arc-delay=", table.arc_delay) && !value("--max-time=", table.max_time)) {
            files.push_back(arg);
        }
    }
    std::ifstream config_file(files.size() == 2 ? files[0] : ""), program(files.size() == 2 ? files[1] : "");
    if (!config_file || !program) {
        fprintf(stderr, "usage: fluidnc-host CONFIG.yaml PROGRAM.nc [options]\n");
        return 2;
    }

    char dir[] = "/tmp/fluidnc-host-XXXXXX";
    if (!mkdtemp(dir)) {
        return 2;
    }
    std::string path = std::string(dir) + "/config.yaml";
    std::ofstream(path) << host_config(config_file);
    LocalFS.prefix = strdup(dir);
    sender.load(program);
    allChannels.registration(&sender);

    setup();
    unlink(path.c_str());
    rmdir(dir);
    for (;;) {
        loop();
    }
}
