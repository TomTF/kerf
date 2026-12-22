Everything Kerf has to know about a machine is in its **machine profile**: travel, speeds, equipment, plasma source. The CAM, the user interface and the simulator read the same one, so nothing in the code has to change for another machine.

The controller has to be **FluidNC**. Other controllers are not supported.

## Choosing a machine

On the first start Kerf asks which machine you run:

- **Elecrow Corgi 1500 × 1000, Powermax 45 SYNC**: the machine Kerf was built for, ready to use.
- **Another machine with FluidNC**: asks for the plasma source next, which fills in the cut values. Then only the axes are left to enter; they start with careful example values.
- **Load a profile from a file**.

If you used Kerf before there were profiles, it keeps the Corgi profile with your settings and does not ask.

Later you find all of it under **Settings**: machine profile, plasma source, axes, THC and laser crosshair each have their own entry. A profile can only be changed while Kerf is disconnected and no job runs or is interrupted.

## Setting up your own machine

1. Choose the **plasma source**.
2. Under **Axes**, **Take from config.yaml** reads travel, speed, acceleration, steps, junction deviation and arc OK from your FluidNC configuration. Kerf only reads the file.
3. Check the travel. It is given in machine coordinates, as the controller counts after homing. Kerf expects X to the right, Y to the back and Z up.
4. Switch on what the machine has: arc OK (under **Plasma source**), THC, laser crosshair.
5. Try a job in the simulator first; it uses the profile's travel, steps and speed.

## The values

| Part | Values |
|---|---|
| Machine | travel, top speed, acceleration and steps per mm for X, Y and Z; junction deviation; jog speeds |
| Equipment | THC and its output (`M62 P…`), laser crosshair, arc OK |
| Plasma source | name, nozzles or cartridges, own cut values, marking with plasma |
| Controller | short name, address |

Switch travel, probe feed, torch diameter and slat spacing belong to the profile too. You set them in **Cut › Lead-ins, holes, rapids**.

X and Y share one speed limit and one acceleration, those of the slower axis.

### Without a THC

Cut voltage, the THC display and the fourth set-up step are gone, and the G-code has no `M62`/`M63`. The height then comes only from probing before each contour. For a bevelled edge Kerf suggests a lower cut height instead of a lower voltage.

### Without a laser crosshair

You find corners, sheet shapes and references with the torch tip.

### Without arc OK

Switch **Arc OK** off in Kerf **and** take `arc_ok_pin` out of the FluidNC `config.yaml`. Otherwise `M3` waits for a signal that never comes. Kerf then adds 0.5 s for igniting to the pierce times from a chart and to estimated ones. In your own cut values, include it yourself. The 0.5 s is an assumption; check it with a test cut.

### Plasma source

With a preset there is nothing to enter. Cartridges, part numbers and cut values come from Hypertherm's cut charts (810500MU rev. 4):

| Plasma source | Cartridges |
|---|---|
| Powermax45 SYNC | Standard 428925, FineCut 428926 |
| Powermax65 SYNC | 65 A 428930, 45 A 428925, FineCut 428926 |
| Powermax85 SYNC | as the 65, and 85 A 428934 |
| Powermax105 SYNC | as the 85, and 105 A 428936 |

With the 65, 85 and 105 you choose material and thickness, and Kerf names the cartridge. You can take another one if the chart has it for this sheet. Two things to know:

- For sheets too thick to pierce, the chart has no waiting time at the edge. For the 65, 85 and 105 Kerf's value is an estimate.
- Marking drill points with plasma is only in the chart for the Powermax45 SYNC.

**Another one** is for every other plasma cutter. Enter its nozzles or cartridges with their current. From that Kerf **estimates** the cut values for mild steel, stainless steel and aluminium. The estimate is a curve through Hypertherm's charts, kept about 30 % slower. It does not know your torch, so make a test cut before the first part and change the values in **Cut › Material**. With several nozzles Kerf tells you when to change the nozzle or the current.

If the feed is clearly higher than the machine can go, Kerf says so beside the cut values. Use less current then.

To add a preset for another plasma cutter, add one file, see [`sources/README.md`](https://github.com/TomTF/kerf/blob/main/ui/src/lib/profile/sources/README.md).

Your own rows are never marked as checked until you confirm them after a test cut.

## Files

**Save as file** writes the profile as JSON, with your own cut values and the addresses in use. **Load from file** adds it as a new profile. Not in the file, because they are measured or kept on each device: the laser offset, and changes and "checked" marks on the cut values.

Address, laser offset and cut values are kept separately for each profile, changes to cut values also for each plasma source.
