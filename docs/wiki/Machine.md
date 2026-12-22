## Preview

Before every real run you can play back the finished G-code, your own jobs as well as Fusion files: torch head, rapids, pierce points, Z profile, THC on/off, speed 1–50×, timeline with pierce marks. Automatic checks:

- all paths within travel (with the current work zero), Z zero plausible; while Z0 is still at the top of travel (the surface not probed yet), only X/Y are checked,
- probed before every pierce, THC off before `M5`, torch off at the end,
- inner contours before outer contours (hint),
- no rapid over cut parts (hint; for Kerf jobs it says there was no room to go round).

Errors block the start and take you to where they can be fixed: to the machine (work zero, Probe Z) or back to the sheet.

## Set-up and running a job

The machine view is one set-up list with four steps, then **Start**. Only the next step is open; done steps fold into one line with **Again** or **Undo**.

1. **Home machine** (homing). **Unlock** after an alarm.
2. **Job**: the job from Cut or a G-code file, with **View preview**.
3. **Sheet**, with a picture of the sheet:
   - **Rectangle**: jog to the front left corner and tap **Corner here**. **Align** takes two points on the sheet edge (at least 50 mm apart); the rotation goes into the G-code. Over 15° asks first, over 45° is refused.
   - **Free shape**: jog the laser crosshair (without one, the torch tip) to each corner of an irregular sheet and tap **Point n here**, then **Close shape** (or come back to point 1). Crossing edges are flagged. **Use this shape** sets the work zero on its lower left corner.
   - **Probe surface** sets Z0 on the sheet. **Trace outline** runs the job's outline at safe height, torch off (optional).
   - **Mark drill points** (optional, only for jobs with start holes): either **plasma**, one dot per start hole with the FineCut cartridge 428926 at 9 A and 3.5 mm (Hypertherm marking chart), each point probed first; or the **laser crosshair**, which goes slowly from B1 to B2 … with the head all the way up, so you can centre-punch each one. Current, height and time per dot come from the [machine profile](Machine-profile); if neither plasma marking nor a laser crosshair is there, the point is not offered. After plasma marking the start dialog asks for the standard cartridge 428925 and the job's current. The dot dwell (0.3 s) is a first guess until it is tried on scrap.
   - For a hole pattern the step is **Part**: **Reference here** with the laser crosshair, then trace the holes with the laser (recommended) or go on without; the surface is probed at the first hole.
4. **Cut voltage** (only with a THC): **Set 137 V** puts the job's arc voltage on the THC. Without a THC link the step stays open, and cutting anyway asks first.

**Start** is green when all is done. Otherwise it names what is still open and jumps there, or it says why it is locked. Before the job runs, the set-up card asks once in plain words and names anything unusual (a skipped tour, a THC value that differs). If the same job was already cut with the same zero, it warns.

A zero counts only if it was set after homing and no run has used it since. A zero the controller still keeps from before (FluidNC stores it across power-off) shows as "old controller zero – set again". Each zero has **Undo**, which sets the old offset back with `G10 L2`, without moving.

Beside the list:

- **Position** (work and machine) with **Zero one axis**, and the **jog pad**: tap = one step (0.1 / 1 / 10 / 100 mm), hold = continuous jog, release = jog cancel. Continuous jogs target at most the end of travel, so a lost "release" does not drive past it.
- Tabs **Job** (large preview, one facts line, findings, laser offset state), **THC**, **Inputs** (limit switches X/Y/Z, float switch with **Test float switch**, feed hold button) and **Console**. While a job runs, the panel turns to THC on its own.
- **Laser offset check:** a test hole on a free spot of the sheet. The torch cuts it, the laser crosshair is moved onto it, and the offset is stored with the sheet thickness. Only on the real machine.

Running a job:

- **Transfer:** if the controller has a readable SD card, Kerf uploads the job (deletes the old file, checks the size after upload) and starts it there. A Wi-Fi dropout then does not stop the cut. Without an SD card, Kerf streams line by line over the WebSocket, each line waits for its `ok`. That is the fallback: if the connection drops, the job ends.
- **Run display:** preview with the current contour, contour n of m, time left, arc voltage, THC correction, feed override in 10 % steps, progress also in the status bar.
- **Pause** says what the machine does ("torch off · axes stopped · do not move the sheet"), read from the THC; amber if the torch is still enabled, red while an arc is seen.
- **Done:** **Next sheet, same stop** (asks for the same stop before Start), **More parts from this sheet**, **How was the cut?**, and **Keep for** *material* when the feed ran below 100 %. For hole patterns, **Next part** for a series.
- **Interrupted** (after Stop, an alarm or a lost connection): what is kept for resuming, **Resume from contour n** or another contour, homing or unlock first if needed, and **End job …** as the only way out. Work zero and sheet rotation stay locked meanwhile, also from the console. Kerf creates the remaining job with lift, approach, modal state and the full probe and pierce sequence; for SD jobs it starts one contour earlier when in doubt. Programs with `G91` cannot be resumed this way. The stop point survives a restart.
- **THC tab:** arc voltage, state, correction, faults. Cut voltage and the delay after piercing can be changed while the THC is off and no job runs; during a job they are shown as plain rows.
- **Console** for special cases: `$` commands and G-code directly, with history, a command picker and an explanation of each line in the UI language. `M3` (torch on) is left out of the picker on purpose. While a job runs, the console is display only.

![Connection lost while the THC still reports an arc](https://raw.githubusercontent.com/TomTF/kerf/main/docs/screenshots/connection-lost-arc.png)

## Behaviour on errors

- **Stop** sends the reset (Ctrl-X) to FluidNC. The controller halts, and the `PlasmaSpindle` switches the torch off on every alarm (`off_on_alarm: true`). **Pause** is a feed hold, **Resume** is cycle start.
- A streamed job ends on `error:N`, on lost messages or on abort with a reset, not with a feed hold, so the torch does not keep burning.
- **Connection lost:** Kerf reconnects (after 1, 2, 4, 8, 15 s) and takes over a running SD job; afterwards it reports whether the file was read to the end. Disconnecting during an SD job asks: **Stop job and disconnect** or **Disconnect, job keeps running**. Kerf only reports "stopped" if the reset really went out.
- Reloading the window (F5, Ctrl+R) is blocked in the app, so a running job does not drop out of sight.
- **Arc alarm:** if the THC reports an arc (or reported one last) while the machine cannot be reached (connection gone or no message for 5 s), every view shows a red bar "THC reports arc ON – hit the E-stop at the machine". Shorter gaps of 3–5 s are only yellow; they happen on Wi-Fi while cutting.
