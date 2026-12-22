The gear at the foot of the rail opens **Settings**, reachable connected or not. On the left are the topics with what is set now, on the right the one you chose:

- **Connection:** simulator or controller, the controller's address, **Search network**, **Connect**. Connecting never moves the machine and sends no `$X`, no reset and no feed hold.
- **Machine profile:** which machine Kerf works for, its name, a new one or a copy, profiles as files.
- **Plasma source:** the plasma cutter with its cartridges or nozzles, arc OK, marking with plasma.
- **Axes:** travel, speed, acceleration and jog speeds, by hand or from FluidNC's `config.yaml`.
- **THC:** whether there is one, its address and its output. The THC connects together with the machine.
- **Laser crosshair:** whether there is one, the offset X/Y between torch and crosshair, with **Check offset** (the test hole).
- **Language:** Deutsch or English.

Everything from the machine profile to the laser crosshair belongs to the machine in use, see [Machine profile](Machine-profile). While connected, most of it is locked.
