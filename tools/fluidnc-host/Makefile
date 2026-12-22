# Builds FluidNC for this computer, with the simulated hardware of host.cpp around it.
# Linux or WSL, g++ 13 or newer. Called by build.sh, which fetches the source first.

SRC   ?= ../../target/fluidnc-host/src
OUT   ?= ../../target/fluidnc-host
HERE  := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
FNC   := $(SRC)/FluidNC

CXX      ?= g++
CXXFLAGS := -std=gnu++20 -O2 -w -include $(HERE)include/compat.h -I$(HERE)include \
	-I$(FNC)/capture -I$(FNC)/include -I$(FNC)/src

# FluidNC's own list for a PC build (env:posix in its platformio.ini) …
CPP := $(shell cd $(FNC) && find src -name '*.cpp' \
	-not -path 'src/WebUI/*' -not -path 'src/tests/*' \
	-not -path 'src/Motors/Trinamic*' -not -path 'src/Motors/TMC*' -not -path 'src/Motors/*Servo.cpp' \
	-not -path 'src/Motors/Dynamixel2.cpp' -not -path 'src/Motors/Solenoid.cpp' \
	-not -path 'src/Spindles/VFD/*' \
	-not -name 'I2SOut.cpp' -not -name 'I2CBus.cpp' -not -name 'BTConfig.cpp' \
	-not -name 'DebugPinDetail.cpp' -not -name 'OLED*.cpp' -not -name 'SSD1306_I2C.cpp')
CPP += src/Spindles/VFD/VFDProtocol.cpp
# … and from its stand-ins for the ESP32 only those without a clock, pins or motors: those are
# in host.cpp.
CPP += $(addprefix capture/, AssertionFailed.cpp Print.cpp PwmPin.cpp StartupLog.cpp Stream.cpp \
	WString.cpp HuanyangSimulator.cpp backtrace.cpp fnc_uart.cpp gpio_dump.cpp i2s_out.cpp spi.cpp watchdog.cpp)

OBJ := $(CPP:%.cpp=$(OUT)/obj/%.o) $(OUT)/obj/host.o $(OUT)/obj/version.o

$(OUT)/fluidnc-host: $(OBJ)
	$(CXX) -o $@ $^ -lpthread

$(OUT)/obj/host.o: $(HERE)host.cpp $(wildcard $(HERE)include/*.h)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(OUT)/obj/version.o: $(OUT)/version.cpp
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(OUT)/obj/%.o: $(FNC)/%.cpp $(wildcard $(HERE)include/*.h)
	@mkdir -p $(dir $@)
	@echo $*
	@$(CXX) $(CXXFLAGS) -c -o $@ $<
