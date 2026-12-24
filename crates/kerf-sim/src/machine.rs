//! Simulated machine: state, positions and a motion queue, advanced in fixed time steps.
//!
//! Behaviour follows FluidNC v4 as far as Kerf relies on it: boots in `Alarm`, `$X` unlocks,
//! `$H` homes, jog and G0/G1 moves run at their feed rate, `!`/`~` hold and resume, Ctrl-X
//! during motion raises `ALARM:3`. G-code is locked out in alarm (`error:9`).
//!
//! It rejects what the controller rejects, so a bad program fails here and not on the plate:
//! - codes FluidNC does not know (`error:20`), two codes of one modal group (`error:21`), a
//!   repeated word (`error:25`), G53 with an arc (`error:30`), axis words after G80 (`error:31`);
//! - arcs as Grbl's parser checks them (see [`arc_geometry`]);
//! - with soft limits on: a target outside the travel raises `ALARM:2` before anything moves,
//!   arcs checked over their whole sweep, probe targets too; a jog is cut short at the limit
//!   instead (FluidNC v4 `constrain_jog`; Grbl 1.1 answered `error:15`);
//! - a probe that reaches its target without contact raises `ALARM:5`, one that starts on the
//!   sheet `ALARM:4`;
//! - after a probe the parser position comes from the step counters (FluidNC
//!   `gc_sync_position`): on the step grid of [`Machine::steps_per_mm`], so an arc that follows
//!   without X and Y restated starts off its programmed point and can fail the arc check.
//!
//! `G4` and the torch switching on (`M3`/`M4`, the PlasmaSpindle waits for arc OK) hold their
//! `ok` like FluidNC: the moves before them run out (`Run`), then the machine stands and reports
//! `Idle` until the dwell or the arc delay is over, and only then answers and reads on. The torch
//! switching off (`M5`, `M2`, `M30`) holds its `ok` until the moves before it are done. `G38.2`
//! holds its `ok` until the probe touched (`Run` meanwhile); a probe that fails gets none, only
//! its alarm.
//!
//! With ohmic sensing wired ([`Machine::ohmic`], off by default) there is a second contact: the
//! shield of the torch touches the sheet the switch travel above the place where the switch
//! closes. A probe then stops at the first of the two and runs on while it brakes
//! ([`OVERRUN_PER_FEED`]), and the reports name the contacts that are closed (`Pn:`).
//!
//! Not modelled: acceleration, G18/G19 arcs, G28/G30/G92 (accepted, nothing moves), tool length.

use crate::gcode::{self, Word};
use serde::Deserialize;
use std::collections::{BTreeMap, VecDeque};
use std::f64::consts::{FRAC_PI_2, TAU};

/// The machine that is simulated. [`Config::default`] is the one Kerf was built for
/// (`Corgi/config.yaml`): X/Y home at their minimum (`mpos_mm: 0`), Z homes at the top, so Z runs
/// from -100 to 0. X is the long axis with the two motors (1500 mm, to the right as the operator
/// stands at the long side), Y the gantry (1000 mm, to the back): right-handed with Z up
/// (Hardware-ToDo H21, 21.12.2026). Kerf's machine profile gives another one.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    /// Machine coordinate range per axis.
    pub min: [f64; 3],
    pub max: [f64; 3],
    pub rapid_mm_min: f64,
    /// Steps per mm; a probe ends on this grid.
    pub steps_per_mm: [f64; 3],
    /// The digital output that enables the THC (`M62 P…`).
    pub thc_output: u8,
}

/// Machine Z where the floating head touches the sheet when probing, on the default machine.
pub const SHEET_Z: f64 = -80.0;
/// Steps per mm of X, Y and Z in `Corgi/config.yaml`: X/Y move in 0.075 mm steps.
pub const STEPS_PER_MM: [f64; 3] = [13.333, 13.333, 320.0];
/// How far (mm) a probe runs on after the contact, per mm/min of its feed: FluidNC first empties
/// its step buffer, 2.3 mm at F1000 (kerf-cam's `tests/fluidnc_firmware.rs`).
const OVERRUN_PER_FEED: f64 = 0.0023;
const HOMING_MM_MIN: f64 = 1500.0;

impl Default for Config {
    fn default() -> Self {
        Self {
            min: [0.0, 0.0, -100.0],
            max: [1500.0, 1000.0, 0.0],
            rapid_mm_min: 8000.0,
            steps_per_mm: STEPS_PER_MM,
            thc_output: 0,
        }
    }
}

impl Config {
    /// Machine Z of the sheet: a fifth of the Z travel above its lower end.
    pub fn sheet_z(&self) -> f64 {
        self.min[2] + 0.2 * (self.max[2] - self.min[2])
    }

    /// Where homing ends: X and Y at their minimum, Z at the top.
    fn home(&self) -> [f64; 3] {
        [self.min[0], self.min[1], self.max[2]]
    }
}

/// The ohmic contact between the shield of the torch and the sheet.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Ohmic {
    /// Way (mm) the torch presses on until the contact conducts: 0 on bare metal, more on paint or
    /// scale. Endless: it never does.
    pub lag: f64,
    /// Way (mm) from the touch until the switch of the floating head closes.
    pub switch_travel: f64,
}

/// An SD job reads ahead until this many motions are queued, like the planner buffer.
const SD_LOOKAHEAD: usize = 4;
const AXES: [char; 3] = ['X', 'Y', 'Z'];

/// G codes FluidNC v4 accepts, by modal group: anything else is `error:20`, two of one group in
/// a block `error:21`.
const G_GROUPS: &[&[f64]] = &[
    // Non-modal.
    &[4.0, 10.0, 28.0, 28.1, 30.0, 30.1, 53.0, 92.0, 92.1],
    // Motion.
    &[0.0, 1.0, 2.0, 3.0, 38.2, 38.3, 38.4, 38.5, 80.0],
    &[17.0, 18.0, 19.0],
    &[90.0, 91.0],
    &[91.1],
    &[93.0, 94.0],
    &[20.0, 21.0],
    // Cutter compensation: only "off".
    &[40.0],
    &[43.1, 49.0],
    &[54.0, 55.0, 56.0, 57.0, 58.0, 59.0],
    // Path control: only exact path.
    &[61.0],
];
const M_GROUPS: &[&[f64]] = &[
    &[0.0, 1.0, 2.0, 30.0],
    &[3.0, 4.0, 5.0],
    &[6.0],
    &[7.0, 9.0],
    &[8.0, 9.0],
    &[56.0],
    &[62.0, 63.0, 64.0, 65.0],
    &[67.0, 68.0],
];
/// Word letters FluidNC takes on a 3-axis machine.
const LETTERS: &str = "GMXYZIJKFPSLNRT";

/// A job running from the simulated SD card.
#[derive(Debug)]
struct SdJob {
    name: String,
    lines: Vec<String>,
    next: usize,
    bytes_read: usize,
    bytes_total: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Idle,
    Run,
    Hold,
    Jog,
    Home,
    Alarm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Feed,
    Jog,
    Home,
    Probe(Probe),
    /// `G4`, or the wait for arc OK after the torch switched on: stands, reports `Idle` and
    /// answers the held line when over.
    Dwell,
    /// Switches an output when the queue reaches it (M3/M5, M62/M63 are synchronised).
    Output(Output),
}

/// How a probe move ends; known when it is queued, since the sheet does not move.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Probe {
    /// Touches the sheet at the motion's target.
    Contact,
    /// Reaches the programmed target without touching: `ALARM:5`.
    NoContact,
    /// Already on the sheet when it starts: `ALARM:4`.
    AlreadyOn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Output {
    Torch(bool),
    ThcEnable(bool),
}

/// Who waits for the `ok` of a held line (`G4`, `M3`, `M5`, `G38.2`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Holder {
    /// The client that sent it; the answer goes out through [`Machine::take_answers`].
    Sender,
    /// The SD job, which reads its next line then; FluidNC answers file lines to nobody.
    SdJob,
}

#[derive(Debug, Clone, Copy)]
struct Motion {
    target: [f64; 3],
    mm_per_min: f64,
    kind: Kind,
    /// Remaining seconds of a dwell or a full circle.
    wait: f64,
}

impl Motion {
    /// Its end lets the `ok` of its line go out.
    fn answers(&self) -> bool {
        matches!(self.kind, Kind::Dwell | Kind::Probe(_))
    }
}

/// Centre and radius of an arc in the XY plane, machine coordinates.
#[derive(Debug, Clone, Copy)]
struct Arc {
    center: [f64; 2],
    radius: f64,
}

#[derive(Debug)]
pub struct Machine {
    pub state: State,
    pub mpos: [f64; 3],
    pub wco: [f64; 3],
    /// Soft limits on all axes (FluidNC `soft_limits: true`). `Corgi/config.yaml` has them off
    /// today; the simulator checks them because Kerf's travel checks assume them.
    pub soft_limits: bool,
    /// Steps per mm per axis; a probe ends on this grid ([`STEPS_PER_MM`] by default).
    pub steps_per_mm: [f64; 3],
    /// Ohmic sensing on the second probe input; `None`: nothing is wired there.
    pub ohmic: Option<Ohmic>,
    config: Config,
    relative: bool,
    /// G20: words are in inches.
    inches: bool,
    /// Modal motion: 0, 1, 2, 3 (G0…G3) or 80 (G80, no motion).
    motion: u8,
    feed: f64,
    current: Option<Motion>,
    queue: VecDeque<Motion>,
    pub feed_override: u16,
    reports: u32,
    /// Files on the simulated SD card (name without leading slash).
    pub sd_files: BTreeMap<String, String>,
    sd_job: Option<SdJob>,
    /// Spindle output = plasma torch on (M3/M4 … M5).
    pub torch: bool,
    /// Digital output 0 = THC enable (M62/M64 P0 … M63/M65 P0).
    pub thc_enable: bool,
    /// Alarm lines raised while executing a line; sent to every client with the next tick.
    outbox: Broadcast,
    /// A line whose `ok` waits for its dwell; FluidNC reads nothing else meanwhile.
    held: Option<Holder>,
    /// Machine position of the last probe contact (`#5061`…`#5063`).
    probed: [f64; 3],
    /// `ok`s of held lines that are over, for the client that sent them.
    answers: Vec<String>,
}

/// Lines the machine wants to tell every client without being asked (alarms, messages).
pub type Broadcast = Vec<String>;

impl Default for Machine {
    fn default() -> Self {
        Self::new(Config::default())
    }
}

impl Machine {
    /// Locked after power-on, standing where homing would leave it.
    pub fn new(config: Config) -> Self {
        Self {
            state: State::Alarm,
            mpos: config.home(),
            wco: [0.0; 3],
            soft_limits: true,
            steps_per_mm: config.steps_per_mm,
            ohmic: None,
            config,
            relative: false,
            inches: false,
            motion: 0,
            feed: 0.0, // like Grbl: G1 without any F is error:22
            current: None,
            queue: VecDeque::new(),
            feed_override: 100,
            reports: 0,
            sd_files: BTreeMap::new(),
            sd_job: None,
            torch: false,
            thc_enable: false,
            outbox: Vec::new(),
            held: None,
            probed: [0.0; 3],
            answers: Vec::new(),
        }
    }

    /// Executes one command line and returns the response lines for the sender. A line that
    /// raises an alarm gets no answer; the alarm goes to every client.
    pub fn execute(&mut self, line: &str) -> Vec<String> {
        let line = line.trim();
        if line.is_empty() {
            return vec!["ok".into()];
        }
        if line.starts_with('[') {
            return self.esp_command(line);
        }
        if let Some(cmd) = line.strip_prefix('$') {
            return self.dollar(cmd);
        }
        if self.state == State::Alarm {
            return vec!["error:9".into()];
        }
        let was_held = self.held.is_some();
        match gcode::words(&self.probe_parameters(line)) {
            Some(words) => match self.gcode(&words) {
                // The `ok` comes with take_answers once the dwell is over.
                Ok(_) if !was_held && self.held.is_some() => Vec::new(),
                Ok(answer) => answer,
                Err(code) => vec![format!("error:{code}")],
            },
            None => vec!["error:1".into()],
        }
    }

    /// `#5061`…`#5063` (machine position of the last probe contact) replaced by their values, in
    /// the units in force. FluidNC's other parameters are not modelled: `error:1`.
    fn probe_parameters(&self, line: &str) -> String {
        let mut out = strip_comment(line);
        for (i, mm) in self.probed.into_iter().enumerate() {
            let v = if self.inches { mm / 25.4 } else { mm };
            out = out.replace(&format!("#{}", 5061 + i), &format!("{v:.6}"));
        }
        out
    }

    fn dollar(&mut self, cmd: &str) -> Vec<String> {
        let (name, value) = cmd
            .split_once('=')
            .map_or((cmd, None), |(n, v)| (n, Some(v)));
        match (name, value) {
            ("X", None) => {
                if self.state == State::Alarm {
                    self.state = State::Idle;
                }
                vec!["[MSG:INFO: Caution: Unlocked]".into(), "ok".into()]
            }
            ("H", None) => {
                if self.busy() {
                    return vec!["error:8".into()];
                }
                self.state = State::Home;
                self.current = Some(Motion {
                    target: self.config.home(),
                    mm_per_min: HOMING_MM_MIN,
                    kind: Kind::Home,
                    wait: 0.0,
                });
                vec!["ok".into()]
            }
            ("J", Some(rest)) => self.jog(rest),
            ("I", None) | ("Build/Info", None) => vec![
                "[VER:4.0 FluidNC v4.0.3 (kerf-sim) :]".into(),
                "[OPT:PHS]".into(),
                format!(
                    "[MSG:Machine: CNC-Plasma {}x{} (Simulator)]",
                    self.config.max[0] - self.config.min[0],
                    self.config.max[1] - self.config.min[1]
                ),
                "ok".into(),
            ],
            ("G", None) => vec![self.gc_state(), "ok".into()],
            ("SD/List", None) => {
                let mut out: Vec<String> = self
                    .sd_files
                    .iter()
                    .map(|(n, t)| format!("[FILE: /sd/{n}|SIZE:{}]", t.len()))
                    .collect();
                out.push("ok".into());
                out
            }
            ("SD/Run", Some(path)) => self.sd_run(path),
            ("SD/Delete", Some(path)) => {
                let name = path
                    .trim()
                    .trim_start_matches("/sd")
                    .trim_start_matches('/');
                if self.sd_files.remove(name).is_some() {
                    vec!["ok".into()]
                } else {
                    vec![
                        format!("[MSG:ERR: File not found: {path}]"),
                        "error:60".into(),
                    ]
                }
            }
            ("/probe/toolsetter_pin", None) => vec![
                format!(
                    "$/probe/toolsetter_pin={}",
                    if self.ohmic.is_some() {
                        "gpio.2:low:pu"
                    } else {
                        "NO_PIN"
                    }
                ),
                "ok".into(),
            ],
            // Only the simulator has it: wires the ohmic contact or takes it off.
            ("Sim/Ohmic", Some(v)) => {
                let mut n = v.split(',').map(|n| n.trim().parse::<f64>());
                self.ohmic = match (n.next(), n.next()) {
                    (Some(Ok(lag)), Some(Ok(switch_travel))) => Some(Ohmic { lag, switch_travel }),
                    _ => None,
                };
                vec!["ok".into()]
            }
            _ => vec!["ok".into()],
        }
    }

    /// Whether the ohmic contact and the switch of the floating head are closed with Z at `z`.
    fn contacts(&self, z: f64) -> (bool, bool) {
        /// Both let go a little above the place where they closed, as real ones do.
        const PLAY: f64 = 0.02;
        let switch = self.config.sheet_z();
        let ohmic = self
            .ohmic
            .is_some_and(|o| z <= switch + o.switch_travel - o.lag + PLAY);
        (ohmic, z <= switch + PLAY)
    }

    /// Machine Z where a probe stops: at the first contact.
    fn contact_z(&self) -> f64 {
        let switch = self.config.sheet_z();
        self.ohmic
            .map_or(switch, |o| switch.max(switch + o.switch_travel - o.lag))
    }

    fn sd_run(&mut self, path: &str) -> Vec<String> {
        if self.state == State::Alarm {
            return vec!["error:9".into()];
        }
        if self.busy() || self.sd_job.is_some() {
            return vec!["error:8".into()];
        }
        let name = path
            .trim()
            .trim_start_matches("/sd")
            .trim_start_matches('/');
        let Some(text) = self.sd_files.get(name) else {
            return vec![
                format!("[MSG:ERR: File not found: {path}]"),
                "error:60".into(),
            ];
        };
        self.sd_job = Some(SdJob {
            name: name.to_owned(),
            lines: text.lines().map(str::to_owned).collect(),
            next: 0,
            bytes_read: 0,
            bytes_total: text.len().max(1),
        });
        vec!["ok".into()]
    }

    /// Feeds SD lines into the queue while it is short. Returns lines to broadcast.
    fn sd_feed(&mut self) -> Broadcast {
        let mut out = Vec::new();
        while self.queue.len() < SD_LOOKAHEAD && self.held.is_none() {
            let Some(job) = &mut self.sd_job else { break };
            let Some(line) = job.lines.get(job.next).cloned() else {
                let name = job.name.clone();
                if !self.busy() {
                    out.push(format!("[MSG:INFO: /sd/{name} file job succeeded]"));
                    self.sd_job = None;
                }
                break;
            };
            job.next += 1;
            job.bytes_read += line.len() + 1;
            let number = job.next;
            let name = job.name.clone();
            let clean = strip_comment(&line);
            if clean.is_empty() || clean == "%" {
                continue;
            }
            let answer = self.execute(&clean);
            if self.held.is_some() {
                self.held = Some(Holder::SdJob);
            }
            let code = answer
                .iter()
                .find_map(|l| l.strip_prefix("error:")?.parse::<u16>().ok());
            if let Some(code) = code {
                // Like FluidNC's file job (`InputFile::ack`): no `error:N` line, a message with
                // the line number instead; an unsupported command is skipped, anything else
                // ends the job.
                out.push(format!("[MSG:ERR: {code} in /sd/{name} at line {number}]"));
                if code == 20 {
                    continue;
                }
                self.sd_job = None;
                break;
            }
            if self.state == State::Alarm {
                break; // the alarm already ended the job
            }
        }
        out
    }

    fn esp_command(&self, line: &str) -> Vec<String> {
        if line.starts_with("[ESP800]") {
            let info = serde_json::json!({
                "cmd": "800", "status": "ok",
                "data": { "FWVersion": "v4.0.3", "FWTarget": "FluidNC", "WebSocketPort": "80",
                          "HostName": "kerf-sim", "Axisletters": "XYZ", "SDConnection": "direct" }
            });
            vec![info.to_string()]
        } else {
            vec!["error:3".into()]
        }
    }

    fn jog(&mut self, rest: &str) -> Vec<String> {
        if self.state == State::Alarm {
            return vec!["error:9".into()];
        }
        if !matches!(self.state, State::Idle | State::Jog) {
            return vec!["error:8".into()];
        }
        let Some(words) = gcode::words(rest) else {
            return vec!["error:1".into()];
        };
        let inches =
            gcode::has(&words, 'G', 20.0) || (self.inches && !gcode::has(&words, 'G', 21.0));
        let words = in_mm(&words, inches);
        let Some(feed) = gcode::get(&words, 'F') else {
            return vec!["error:22".into()];
        };
        let relative =
            gcode::has(&words, 'G', 91.0) || (self.relative && !gcode::has(&words, 'G', 90.0));
        let start = self.queued_end();
        let mut target = self.target(&words, relative);
        if self.soft_limits {
            // Like FluidNC v4: the jog stops at the limit; outside the travel it may only go back in.
            for i in 0..3 {
                target[i] = target[i].clamp(
                    self.config.min[i].min(start[i]),
                    self.config.max[i].max(start[i]),
                );
            }
        }
        if target != start {
            self.enqueue(Motion {
                target,
                mm_per_min: feed,
                kind: Kind::Jog,
                wait: 0.0,
            });
        }
        vec!["ok".into()]
    }

    fn gcode(&mut self, words: &[Word]) -> Result<Vec<String>, u16> {
        check_block(words)?;
        if gcode::has(words, 'G', 20.0) {
            self.inches = true;
        }
        if gcode::has(words, 'G', 21.0) {
            self.inches = false;
        }
        let words = &in_mm(words, self.inches)[..];
        if gcode::has(words, 'G', 90.0) {
            self.relative = false;
        }
        if gcode::has(words, 'G', 91.0) {
            self.relative = true;
        }
        if let Some(f) = gcode::get(words, 'F') {
            self.feed = f;
        }
        for code in [0u8, 1, 2, 3, 80] {
            if gcode::has(words, 'G', f64::from(code)) {
                self.motion = code;
            }
        }
        // Outputs. M3/M5 and M62/M63 wait for the moves before them; M64/M65 act at once.
        let thc = gcode::get(words, 'P').unwrap_or(0.0) == f64::from(self.config.thc_output);
        let end = gcode::has(words, 'M', 2.0) || gcode::has(words, 'M', 30.0);
        let outputs = [
            (
                gcode::has(words, 'M', 3.0) || gcode::has(words, 'M', 4.0),
                Output::Torch(true),
                true,
            ),
            (
                gcode::has(words, 'M', 5.0) || end,
                Output::Torch(false),
                true,
            ),
            (
                thc && gcode::has(words, 'M', 62.0),
                Output::ThcEnable(true),
                true,
            ),
            (
                thc && gcode::has(words, 'M', 63.0),
                Output::ThcEnable(false),
                true,
            ),
            (
                thc && gcode::has(words, 'M', 64.0),
                Output::ThcEnable(true),
                false,
            ),
            (
                thc && gcode::has(words, 'M', 65.0),
                Output::ThcEnable(false),
                false,
            ),
        ];
        for (set, out, synced) in outputs {
            if !set {
                continue;
            }
            if synced && self.busy() {
                self.enqueue(Motion {
                    target: self.queued_end(),
                    mm_per_min: 0.0,
                    kind: Kind::Output(out),
                    wait: 0.0,
                });
                if out == Output::Torch(false) {
                    self.held = Some(Holder::Sender);
                }
            } else {
                self.apply(out);
            }
        }
        if gcode::has(words, 'M', 3.0) || gcode::has(words, 'M', 4.0) {
            // The PlasmaSpindle waits for arc OK (`arc_wait_ms`); the simulated arc needs this.
            self.hold(crate::thc::ARC_DELAY);
        }
        if end {
            self.relative = false; // M2/M30 restore G90 like Grbl
        }
        if gcode::has(words, 'G', 10.0) {
            // G10 L20: the given values are where the current position is; G10 L2: the offset
            // itself. Neither moves.
            let l = gcode::get(words, 'L');
            for (i, axis) in AXES.into_iter().enumerate() {
                if let Some(v) = gcode::get(words, axis) {
                    match l {
                        Some(20.0) => self.wco[i] = self.queued_end()[i] - v,
                        Some(2.0) => self.wco[i] = v,
                        _ => {}
                    }
                }
            }
            self.reports = 0; // like Grbl: the next report carries the new WCO
            return Ok(vec!["ok".into()]);
        }
        if [28.0, 28.1, 30.0, 30.1, 92.0, 92.1]
            .iter()
            .any(|&c| gcode::has(words, 'G', c))
        {
            return Ok(vec!["ok".into()]); // not modelled; at least nothing moves wrongly
        }
        let has_axis = AXES.iter().any(|&a| gcode::get(words, a).is_some());
        if gcode::has(words, 'G', 38.2) {
            return Ok(self.probe(words));
        }
        if gcode::has(words, 'G', 4.0) {
            self.hold(gcode::get(words, 'P').unwrap_or(0.0).max(0.0));
            return Ok(vec!["ok".into()]);
        }
        let explicit_arc = gcode::has(words, 'G', 2.0) || gcode::has(words, 'G', 3.0);
        if !has_axis && !explicit_arc {
            return Ok(vec!["ok".into()]);
        }
        if self.motion == 80 {
            return Err(31);
        }
        let machine_coords = gcode::has(words, 'G', 53.0);
        if machine_coords && !matches!(self.motion, 0 | 1) {
            return Err(30);
        }
        let rapid = self.motion == 0;
        if !rapid && self.feed <= 0.0 {
            return Err(22);
        }
        let start = self.queued_end();
        let target = if machine_coords {
            let mut t = start;
            for (i, axis) in AXES.into_iter().enumerate() {
                if let Some(v) = gcode::get(words, axis) {
                    t[i] = v;
                }
            }
            t
        } else {
            self.target(words, self.relative)
        };
        if matches!(self.motion, 2 | 3) {
            let ccw = self.motion == 3;
            let arc = arc_geometry(words, start, target, ccw)?;
            if self.out_of_travel(&arc_box(arc, start, target, ccw)) {
                return Ok(self.soft_limit_alarm());
            }
            // Like Grbl's `mc_arc`: short straight segments whose chord stays within the arc
            // tolerance, so the head follows the circle (and a full circle goes round).
            let swept = sweep(arc, start, target, ccw);
            let a0 = (start[1] - arc.center[1]).atan2(start[0] - arc.center[0]);
            let n = arc_segments(arc.radius, swept);
            let dir = if ccw { 1.0 } else { -1.0 };
            for k in 1..=n {
                let point = if k == n {
                    target
                } else {
                    let f = k as f64 / n as f64;
                    let theta = a0 + dir * swept * f;
                    [
                        arc.center[0] + arc.radius * theta.cos(),
                        arc.center[1] + arc.radius * theta.sin(),
                        start[2] + (target[2] - start[2]) * f,
                    ]
                };
                self.enqueue(Motion {
                    target: point,
                    mm_per_min: self.feed,
                    kind: Kind::Feed,
                    wait: 0.0,
                });
            }
            return Ok(vec!["ok".into()]);
        }
        if self.out_of_travel(&[start, target]) {
            return Ok(self.soft_limit_alarm());
        }
        self.enqueue(Motion {
            target,
            mm_per_min: if rapid {
                self.config.rapid_mm_min
            } else {
                self.feed
            },
            kind: Kind::Feed,
            wait: 0.0,
        });
        Ok(vec!["ok".into()])
    }

    /// `G38.2`: towards the target until the head touches the sheet.
    fn probe(&mut self, words: &[Word]) -> Vec<String> {
        let start = self.queued_end();
        let target = self.target(words, self.relative);
        // FluidNC checks the probe target like any move (`mc_linear`), before probing.
        if self.out_of_travel(&[target]) {
            return self.soft_limit_alarm();
        }
        let sheet = self.contact_z();
        let (target, end) = if start[2] <= sheet + 1e-6 {
            (start, Probe::AlreadyOn)
        } else if target[2] <= sheet {
            let t = (start[2] - sheet) / (start[2] - target[2]);
            let at = |i: usize| start[i] + (target[i] - start[i]) * t;
            // It stops on a step, and the parser takes that position over.
            let step = |i: usize, v: f64| {
                let spm = self.steps_per_mm[i];
                if spm > 0.0 {
                    (v * spm).round() / spm
                } else {
                    v
                }
            };
            (
                [step(0, at(0)), step(1, at(1)), step(2, sheet)],
                Probe::Contact,
            )
        } else {
            (target, Probe::NoContact)
        };
        self.enqueue(Motion {
            target,
            mm_per_min: self.feed,
            kind: Kind::Probe(end),
            wait: 0.0,
        });
        self.held = Some(Holder::Sender);
        vec!["ok".into()]
    }

    /// True if soft limits are on and any point lies outside the travel.
    fn out_of_travel(&self, points: &[[f64; 3]]) -> bool {
        let (min, max) = (self.config.min, self.config.max);
        self.soft_limits
            && points
                .iter()
                .any(|p| (0..3).any(|i| p[i] < min[i] - 1e-6 || p[i] > max[i] + 1e-6))
    }

    /// FluidNC stops (a feed hold, then a reset) and locks before the move starts. The line gets
    /// no `ok`.
    fn soft_limit_alarm(&mut self) -> Vec<String> {
        self.alarm(2, Some("[MSG:ERR: Soft limit, target outside the travel]"));
        Vec::new()
    }

    /// Stops everything, switches the outputs off and locks the machine.
    fn alarm(&mut self, code: u16, message: Option<&str>) {
        self.current = None;
        self.queue.clear();
        self.sd_job = None;
        self.held = None;
        self.answers.clear();
        self.torch = false;
        self.thc_enable = false;
        self.state = State::Alarm;
        self.outbox.push(format!("ALARM:{code}"));
        self.outbox.extend(message.map(str::to_owned));
    }

    /// Absolute machine target for the axis words, from the end of the queued motion.
    fn target(&self, words: &[Word], relative: bool) -> [f64; 3] {
        let start = self.queued_end();
        let mut t = start;
        for (i, axis) in AXES.into_iter().enumerate() {
            if let Some(v) = gcode::get(words, axis) {
                t[i] = if relative {
                    start[i] + v
                } else {
                    v + self.wco[i]
                };
            }
        }
        t
    }

    fn queued_end(&self) -> [f64; 3] {
        self.queue
            .back()
            .or(self.current.as_ref())
            .map_or(self.mpos, |m| m.target)
    }

    /// Queues a dwell of `secs` and holds the line's `ok` until it is over.
    fn hold(&mut self, secs: f64) {
        self.enqueue(Motion {
            target: self.queued_end(),
            mm_per_min: 0.0,
            kind: Kind::Dwell,
            wait: secs,
        });
        self.held = Some(Holder::Sender);
    }

    /// Ends the hold of the line waiting for its `ok`; the client that sent it gets the answer.
    fn release(&mut self) {
        if self.held.take() == Some(Holder::Sender) {
            self.answers.push("ok".into());
        }
    }

    /// True while a line waits for its `ok`; FluidNC reads no further line meanwhile.
    pub fn holds_answer(&self) -> bool {
        self.held.is_some()
    }

    /// The `ok`s of held lines that are over, for the client that sent them.
    pub fn take_answers(&mut self) -> Vec<String> {
        std::mem::take(&mut self.answers)
    }

    fn enqueue(&mut self, m: Motion) {
        self.queue.push_back(m);
        if self.state == State::Idle && m.kind != Kind::Dwell {
            self.state = if m.kind == Kind::Jog {
                State::Jog
            } else {
                State::Run
            };
        }
    }

    fn apply(&mut self, out: Output) {
        match out {
            Output::Torch(on) => self.torch = on,
            Output::ThcEnable(on) => self.thc_enable = on,
        }
    }

    pub fn busy(&self) -> bool {
        self.current.is_some() || !self.queue.is_empty()
    }

    /// Realtime byte handling. Returns lines to broadcast (e.g. an alarm).
    pub fn realtime(&mut self, byte: u8) -> Broadcast {
        match byte {
            b'!' if matches!(self.state, State::Run | State::Jog) => self.state = State::Hold,
            b'~' if self.state == State::Hold => {
                self.state = if self.current.map(|m| m.kind) == Some(Kind::Jog) {
                    State::Jog
                } else {
                    State::Run
                };
            }
            // Feed override like Grbl: 10 … 200 %.
            0x90..=0x92 => {
                self.feed_override = match byte {
                    0x90 => 100,
                    0x91 => (self.feed_override + 10).min(200),
                    _ => self.feed_override.saturating_sub(10).max(10),
                };
                self.reports = 5; // like Grbl: the next report carries the new override
            }
            0x85 if self.state == State::Jog => {
                self.current = None;
                self.queue.retain(|m| m.kind != Kind::Jog);
                self.state = State::Idle;
            }
            0x18 => {
                // Like FluidNC's mc_reset: any motion, a jog included, may have lost steps.
                let was_moving = self.busy() || self.sd_job.is_some();
                self.current = None;
                self.queue.clear();
                self.sd_job = None;
                // The held line is dropped unanswered.
                self.held = None;
                self.answers.clear();
                // A reset switches the spindle and the digital outputs off.
                self.torch = false;
                self.thc_enable = false;
                if was_moving {
                    self.state = State::Alarm;
                    return vec!["ALARM:3".into()];
                }
                if self.state != State::Alarm {
                    self.state = State::Idle;
                }
            }
            _ => {}
        }
        Vec::new()
    }

    /// Alarm lines raised by [`Machine::execute`], for every client; [`Machine::tick`] sends
    /// any left over.
    pub fn take_broadcast(&mut self) -> Broadcast {
        std::mem::take(&mut self.outbox)
    }

    /// Advances motion by `dt` seconds.
    pub fn tick(&mut self, dt: f64) -> Broadcast {
        let mut out = std::mem::take(&mut self.outbox);
        if self.state == State::Alarm {
            self.sd_job = None;
            self.torch = false;
            self.thc_enable = false;
        }
        if self.state == State::Hold || self.state == State::Alarm {
            return out;
        }
        out.extend(self.sd_feed());
        out.append(&mut self.outbox);
        if self.current.is_none() {
            self.current = self.queue.pop_front();
            // FluidNC dwells after the planner ran empty: the machine stands, so it is idle.
            match self.current.map(|m| m.kind) {
                Some(Kind::Dwell) if self.state == State::Run => self.state = State::Idle,
                Some(Kind::Feed | Kind::Probe(_)) if self.state == State::Idle => {
                    self.state = State::Run;
                }
                _ => {}
            }
            if self
                .current
                .is_some_and(|m| m.kind == Kind::Probe(Probe::AlreadyOn))
            {
                self.alarm(4, Some("[MSG:ERR: Probe already triggered]"));
                out.append(&mut self.outbox);
                return out;
            }
        }
        let Some(mut m) = self.current else {
            if matches!(self.state, State::Run | State::Jog | State::Home) {
                self.state = State::Idle;
            }
            return out;
        };
        if let Kind::Output(o) = m.kind {
            self.apply(o);
            self.current = None;
            // A dwell or probe of the same line answers for it.
            if o == Output::Torch(false) && !self.queue.iter().any(Motion::answers) {
                self.release();
            }
            return out;
        }
        if m.kind == Kind::Dwell {
            m.wait -= dt;
            self.current = (m.wait > 0.0).then_some(m);
            if self.current.is_none() && m.kind == Kind::Dwell {
                self.release();
            }
            return out;
        }
        let speed = m.mm_per_min / 60.0
            * if m.kind == Kind::Feed {
                f64::from(self.feed_override) / 100.0
            } else {
                1.0
            };
        let delta: Vec<f64> = (0..3).map(|i| m.target[i] - self.mpos[i]).collect();
        let dist = delta.iter().map(|d| d * d).sum::<f64>().sqrt();
        let step = speed * dt;
        if dist <= step {
            self.mpos = m.target;
            self.current = None;
            match m.kind {
                Kind::Probe(Probe::NoContact) => {
                    self.alarm(5, Some("[MSG:ERR: Probe did not touch]"));
                    out.append(&mut self.outbox);
                }
                Kind::Probe(Probe::Contact) => {
                    self.probed = self.mpos;
                    if self.ohmic.is_some() {
                        let on = m.mm_per_min * OVERRUN_PER_FEED;
                        self.mpos[2] = (self.mpos[2] - on).max(self.config.min[2]);
                    }
                    self.release();
                }
                // The rest of the tick goes on into the next feed move, as the planner blends
                // them: without it, every short arc segment would lose up to one tick.
                Kind::Feed if speed > 0.0 => {
                    let rest = dt - dist / speed;
                    if rest > 1e-9 && self.queue.front().is_some_and(|n| n.kind == Kind::Feed) {
                        out.extend(self.tick(rest));
                    }
                }
                _ => {}
            }
        } else {
            for (i, d) in delta.iter().enumerate() {
                self.mpos[i] += d / dist * step;
            }
        }
        out
    }

    /// One status report line; `WCO` is sent every tenth report like FluidNC.
    pub fn status(&mut self) -> String {
        let state = match self.state {
            State::Idle => "Idle",
            State::Run => "Run",
            State::Hold => "Hold:0",
            State::Jog => "Jog",
            State::Home => "Home",
            State::Alarm => "Alarm",
        };
        let feed = self.current.map_or(0.0, |m| m.mm_per_min);
        let [x, y, z] = self.mpos;
        let mut s = format!("<{state}|MPos:{x:.3},{y:.3},{z:.3}|FS:{feed:.0},0");
        if self.ohmic.is_some() {
            let pins = match self.contacts(z) {
                (true, true) => "|Pn:PT",
                (true, false) => "|Pn:T",
                (false, true) => "|Pn:P",
                (false, false) => "",
            };
            s.push_str(pins);
        }
        if self.reports.is_multiple_of(10) {
            let [a, b, c] = self.wco;
            s.push_str(&format!("|WCO:{a:.3},{b:.3},{c:.3}"));
        }
        if let Some(job) = &self.sd_job {
            let pct = 100.0 * job.bytes_read as f64 / job.bytes_total as f64;
            s.push_str(&format!("|SD:{pct:.2},/sd/{}", job.name));
        }
        if self.reports % 10 == 5 {
            s.push_str(&format!("|Ov:{},100,100", self.feed_override));
        }
        self.reports = self.reports.wrapping_add(1);
        s.push('>');
        s
    }

    fn gc_state(&self) -> String {
        let dist = if self.relative { "G91" } else { "G90" };
        let units = if self.inches { "G20" } else { "G21" };
        format!(
            "[GC:G0 G54 G17 {units} {dist} G94 M5 M9 T0 F{:.0} S0]",
            self.feed
        )
    }
}

/// Codes FluidNC does not know, two codes of one modal group, a repeated word.
fn check_block(words: &[Word]) -> Result<(), u16> {
    let mut seen = String::new();
    for w in words {
        if !LETTERS.contains(w.letter) {
            return Err(20);
        }
        if !matches!(w.letter, 'G' | 'M') {
            if seen.contains(w.letter) {
                return Err(25);
            }
            seen.push(w.letter);
        }
    }
    let is = |w: &Word, letter: char, c: f64| w.letter == letter && (c - w.value).abs() < 1e-6;
    for (letter, groups) in [('G', G_GROUPS), ('M', M_GROUPS)] {
        for w in words.iter().filter(|w| w.letter == letter) {
            if !groups.iter().any(|g| g.iter().any(|&c| is(w, letter, c))) {
                return Err(20);
            }
        }
        for g in groups {
            let n = words
                .iter()
                .filter(|w| g.iter().any(|&c| is(w, letter, c)))
                .count();
            if n > 1 {
                return Err(21);
            }
        }
    }
    Ok(())
}

/// The words with lengths and feed in millimetres.
fn in_mm(words: &[Word], inches: bool) -> Vec<Word> {
    words
        .iter()
        .map(|&w| Word {
            value: if inches && "XYZIJKRF".contains(w.letter) {
                w.value * 25.4
            } else {
                w.value
            },
            ..w
        })
        .collect()
}

/// Grbl's arc checks as FluidNC v4 runs them (`GCode.cpp`, 32-bit floats, XY plane):
/// - no X or Y: `error:32`;
/// - R form: end = start `error:33`, R shorter than half the chord `error:34`, R with I/J
///   `error:36`;
/// - I/J form: neither given `error:35`; with `dr` = |end radius − start radius|,
///   `error:33` when `dr > max(0.005, 0.001·r)` or `dr > 0.5` (mm).
///
/// Assumption: FluidNC v4.0.3 kept this code from Grbl 1.1 (it did through v3.x; Kerf's G-code
/// audit uses the same rule). Not yet seen on the Corgi.
fn arc_geometry(words: &[Word], start: [f64; 3], end: [f64; 3], ccw: bool) -> Result<Arc, u16> {
    let given = |c| gcode::get(words, c).is_some();
    if !given('X') && !given('Y') {
        return Err(32);
    }
    let x = end[0] as f32 - start[0] as f32;
    let y = end[1] as f32 - start[1] as f32;
    let (i, j, r) = if let Some(r) = gcode::get(words, 'R') {
        if given('I') || given('J') {
            return Err(36);
        }
        if x == 0.0 && y == 0.0 {
            return Err(33);
        }
        let mut r = r as f32;
        let h = 4.0 * r * r - x * x - y * y;
        if h < 0.0 {
            return Err(34);
        }
        let mut h = -h.sqrt() / (x * x + y * y).sqrt();
        if ccw {
            h = -h;
        }
        if r < 0.0 {
            // Negative R: the long way round.
            h = -h;
            r = -r;
        }
        (0.5 * (x - y * h), 0.5 * (y + x * h), r)
    } else {
        if !given('I') && !given('J') {
            return Err(35);
        }
        let i = gcode::get(words, 'I').unwrap_or(0.0) as f32;
        let j = gcode::get(words, 'J').unwrap_or(0.0) as f32;
        let r = (i * i + j * j).sqrt();
        let target_r = ((x - i) * (x - i) + (y - j) * (y - j)).sqrt();
        let dr = (target_r - r).abs();
        if dr > 0.005 && (dr > 0.5 || dr > 0.001 * r) {
            return Err(33);
        }
        (i, j, r)
    };
    Ok(Arc {
        center: [start[0] + f64::from(i), start[1] + f64::from(j)],
        radius: f64::from(r),
    })
}

/// FluidNC's default `arc_tolerance_mm`: how far a segment's chord may stray from the circle.
const ARC_TOLERANCE_MM: f64 = 0.002;

/// Number of straight segments for an arc of `radius` sweeping `swept` radians (at least one).
fn arc_segments(radius: f64, swept: f64) -> usize {
    let step = 2.0 * (1.0 - ARC_TOLERANCE_MM / radius.max(ARC_TOLERANCE_MM)).acos();
    if step <= 0.0 || !step.is_finite() {
        return 1;
    }
    ((swept / step).ceil() as usize).clamp(1, 10_000)
}

/// Swept angle (radians, positive) from start to end, like Grbl's `mc_arc`: equal points are a
/// full circle.
fn sweep(arc: Arc, start: [f64; 3], end: [f64; 3], ccw: bool) -> f64 {
    let a0 = (start[1] - arc.center[1]).atan2(start[0] - arc.center[0]);
    let a1 = (end[1] - arc.center[1]).atan2(end[0] - arc.center[0]);
    let s = if ccw { a1 - a0 } else { a0 - a1 }.rem_euclid(TAU);
    if s < 5e-7 { s + TAU } else { s }
}

/// Start, end and every axis extreme the arc passes, for the soft limit check.
fn arc_box(arc: Arc, start: [f64; 3], end: [f64; 3], ccw: bool) -> Vec<[f64; 3]> {
    let a0 = (start[1] - arc.center[1]).atan2(start[0] - arc.center[0]);
    let s = sweep(arc, start, end, ccw);
    let mut points = vec![start, end];
    for k in 0..4 {
        let theta = f64::from(k) * FRAC_PI_2;
        let along = if ccw { theta - a0 } else { a0 - theta }.rem_euclid(TAU);
        if along <= s {
            points.push([
                arc.center[0] + arc.radius * theta.cos(),
                arc.center[1] + arc.radius * theta.sin(),
                start[2],
            ]);
        }
    }
    points
}

fn strip_comment(line: &str) -> String {
    let line = line.split(';').next().unwrap_or_default();
    let mut out = String::with_capacity(line.len());
    let mut depth = 0;
    for c in line.chars() {
        match c {
            '(' => depth += 1,
            ')' if depth > 0 => depth -= 1,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out.trim().to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(m: &mut Machine, secs: f64) {
        for _ in 0..(secs / 0.01) as usize {
            m.tick(0.01);
        }
    }

    /// Sends `line` like a streaming client: a held line is answered once its dwell is over.
    fn send(m: &mut Machine, line: &str) -> Vec<String> {
        let mut answer = m.execute(line);
        for _ in 0..100_000 {
            if !m.holds_answer() {
                break;
            }
            m.tick(0.01);
        }
        answer.extend(m.take_answers());
        answer
    }

    #[test]
    fn runs_a_job_from_the_sd_card() {
        let mut m = Machine::default();
        m.sd_files.insert(
            "kerf-job.nc".into(),
            "%\n(Test)\nG90 G21\nG1 X10 F6000 (Kante)\nG1 Y10\nM30\n%\n".into(),
        );
        assert!(m.execute("$SD/List")[0].contains("kerf-job.nc"));
        assert_eq!(m.execute("$SD/Run=/kerf-job.nc"), vec!["error:9"]);
        m.execute("$X");
        assert_eq!(m.execute("$SD/Run=/kerf-job.nc"), vec!["ok"]);
        m.tick(0.01);
        assert!(m.status().contains("|SD:"));
        let mut said = Vec::new();
        for _ in 0..300 {
            said.extend(m.tick(0.01));
        }
        assert_eq!(m.mpos, [10.0, 10.0, 0.0]);
        assert!(said.iter().any(|l| l.contains("job succeeded")), "{said:?}");
        assert!(!m.status().contains("|SD:"));
        assert_eq!(m.state, State::Idle);
        assert!(
            m.execute("$SD/Run=/missing.nc")
                .contains(&"error:60".to_owned())
        );
    }

    #[test]
    fn outputs_switch_in_order_with_the_moves() {
        let mut m = Machine::default();
        m.execute("$X");
        m.execute("G1 X10 F600");
        m.execute("M3");
        m.execute("M62 P0");
        assert!(!m.torch && !m.thc_enable, "waits for the move");
        for _ in 0..200 {
            m.tick(0.01);
        }
        assert!(m.torch && m.thc_enable);
        m.execute("M65 P0");
        assert!(!m.thc_enable, "M65 acts at once");
        m.realtime(0x18);
        assert!(!m.torch);
    }

    #[test]
    fn reset_stops_an_sd_job() {
        let mut m = Machine::default();
        m.sd_files.insert("a.nc".into(), "G1 X500 F1000\n".into());
        m.execute("$X");
        m.execute("$SD/Run=/a.nc");
        run(&mut m, 0.5);
        assert_eq!(m.realtime(0x18), vec!["ALARM:3"]);
        assert!(!m.status().contains("|SD:"));
    }

    #[test]
    fn boots_locked_and_unlocks() {
        let mut m = Machine::default();
        assert_eq!(m.execute("G0 X10"), vec!["error:9"]);
        assert_eq!(m.execute("$X").last().unwrap(), "ok");
        assert_eq!(m.state, State::Idle);
    }

    #[test]
    fn jog_moves_and_returns_to_idle() {
        let mut m = Machine::default();
        m.execute("$X");
        m.execute("$J=G91 X10 F6000");
        assert_eq!(m.state, State::Jog);
        run(&mut m, 0.2);
        assert_eq!(m.state, State::Idle);
        assert!((m.mpos[0] - 10.0).abs() < 1e-9);
    }

    #[test]
    fn reset_during_cut_raises_alarm_3() {
        let mut m = Machine::default();
        m.execute("$X");
        m.execute("G1 X100 F600");
        run(&mut m, 0.1);
        assert_eq!(m.realtime(0x18), vec!["ALARM:3"]);
        assert_eq!(m.state, State::Alarm);
    }

    #[test]
    fn hold_freezes_motion() {
        let mut m = Machine::default();
        m.execute("$X");
        m.execute("G1 X100 F6000");
        run(&mut m, 0.1);
        m.realtime(b'!');
        let x = m.mpos[0];
        run(&mut m, 0.5);
        assert_eq!(m.mpos[0], x);
        m.realtime(b'~');
        run(&mut m, 2.0);
        assert!((m.mpos[0] - 100.0).abs() < 1e-9);
    }

    #[test]
    fn work_offset_and_probe() {
        let mut m = Machine::default();
        m.execute("$X");
        m.execute("G0 X500 Y400");
        m.execute("G10 L20 P0 X0 Y0");
        assert!(
            m.execute("G38.2 Z-90 F3000").is_empty(),
            "answered when it touched"
        );
        run(&mut m, 0.1);
        assert!(m.status().starts_with("<Run") && m.take_answers().is_empty());
        run(&mut m, 10.0);
        assert_eq!(m.take_answers(), vec!["ok"]);
        // The probe stops on the step grid (0.075 mm on X/Y): within half a step.
        for (i, want) in [500.0, 400.0, SHEET_Z].into_iter().enumerate() {
            let spm = STEPS_PER_MM[i];
            assert!((m.mpos[i] - want).abs() <= 0.5 / spm + 1e-9, "{:?}", m.mpos);
            assert!(((m.mpos[i] * spm).round() - m.mpos[i] * spm).abs() < 1e-6);
        }
        assert_eq!(m.wco[..2], [500.0, 400.0]);
    }

    #[test]
    fn arc_right_after_a_probe_starts_on_the_step_grid() {
        let sequence = |restate: &str, spm: [f64; 3]| {
            let mut m = Machine {
                steps_per_mm: spm,
                ..Default::default()
            };
            m.execute("$X");
            let mut last = Vec::new();
            for line in [
                "G90 G21",
                "G0 X100 Y100",
                "G38.2 Z-90 F3000",
                "G10 L20 P1 Z0",
                restate,
                "M3 S1000",
                "G1 Z-1 F500",
                "G2 X100 Y100 I4 J0 F6000",
            ] {
                last = m.execute(line);
            }
            last
        };
        // X100 Y100 is 0.0375 / 0.015 mm off the grid; the r = 4 arc then misses by 0.035 mm.
        assert_eq!(sequence("G0 Z3.8", STEPS_PER_MM), vec!["error:33"]);
        assert_eq!(sequence("G0 X100 Y100 Z3.8", STEPS_PER_MM), vec!["ok"]);
        assert_eq!(sequence("G0 Z3.8", [0.0; 3]), vec!["ok"], "without steps");
    }

    #[test]
    fn runs_a_plasma_sequence_with_arc_and_dwell() {
        let mut m = Machine::default();
        m.execute("$X");
        for line in [
            "G90 G21",
            "G0 X100 Y100",
            "G38.2 Z-90 F3000",
            "G10 L20 P1 Z0",
            "G0 X100 Y100 Z3",
            "M3 S1000",
            "G4 P0.5",
            "G1 Z-1 F500",
            "M62 P0",
            "G2 X100 Y100 I10 J0 F6000",
            "G1 X150",
            "M63 P0",
            "M5",
            "G0 Z0",
        ] {
            assert_eq!(send(&mut m, line), vec!["ok"], "{line}");
        }
        // Full circle r=10 at 6000 mm/min ≈ 0.63 s; everything well under 10 s.
        run(&mut m, 10.0);
        assert_eq!(m.state, State::Idle);
        assert!(
            (m.mpos[0] - 150.0).abs() < 1e-6,
            "G1 after the arc: {:?}",
            m.mpos
        );
        assert!(
            (m.mpos[2] - SHEET_Z).abs() < 1e-6,
            "G0 Z0 is work zero = sheet"
        );
    }

    /// FluidNC answers `G4` and `M3` only when the dwell or the arc delay is over, and stands
    /// idle meanwhile; the moves before them still run.
    #[test]
    fn dwell_and_torch_on_hold_the_answer_and_report_idle() {
        let mut m = unlocked();
        assert_eq!(m.execute("G1 X10 F600"), vec!["ok"]);
        assert!(m.execute("G4 P0.5").is_empty(), "no ok yet");
        assert!(m.status().starts_with("<Run"), "the move before still runs");
        run(&mut m, 1.2);
        assert!((m.mpos[0] - 10.0).abs() < 1e-9);
        assert!(m.status().starts_with("<Idle"), "dwelling: {}", m.status());
        assert!(m.holds_answer() && m.take_answers().is_empty());
        run(&mut m, 0.4);
        assert_eq!(m.take_answers(), vec!["ok"]);
        assert!(!m.holds_answer());

        assert!(m.execute("M3 S1000").is_empty());
        assert!(m.torch, "on at once, then it waits for arc OK");
        assert!(m.status().starts_with("<Idle"));
        run(&mut m, crate::thc::ARC_DELAY + 0.02);
        assert_eq!(m.take_answers(), vec!["ok"]);

        // A reset drops the held line unanswered.
        m.execute("G4 P5");
        m.realtime(0x18);
        run(&mut m, 0.1);
        assert!(!m.holds_answer() && m.take_answers().is_empty());
    }

    /// So a contour counts as cut only once its cut is over (`openContour` in the UI).
    #[test]
    fn torch_off_holds_the_answer_until_the_cut_is_over() {
        let mut m = unlocked();
        m.execute("M3 S1000");
        run(&mut m, crate::thc::ARC_DELAY + 0.02);
        m.take_answers();
        assert_eq!(m.execute("G1 X10 F600"), vec!["ok"]);
        assert!(m.execute("M5").is_empty(), "no ok yet");
        run(&mut m, 0.5);
        assert!(m.torch && m.holds_answer() && m.take_answers().is_empty());
        run(&mut m, 0.6);
        assert!(!m.torch && !m.holds_answer());
        assert_eq!(m.take_answers(), vec!["ok"]);

        // Standing still there is nothing to wait for.
        assert_eq!(m.execute("M5"), vec!["ok"]);
    }

    #[test]
    fn sd_job_waits_for_its_dwell() {
        let mut m = unlocked();
        m.sd_files
            .insert("a.nc".into(), "G4 P0.5\nG1 X5 F6000\n".into());
        m.execute("$SD/Run=/a.nc");
        run(&mut m, 0.3);
        assert_eq!(m.mpos[0], 0.0, "the move waits for the dwell");
        assert!(m.status().starts_with("<Idle") && m.take_answers().is_empty());
        run(&mut m, 0.5);
        assert!((m.mpos[0] - 5.0).abs() < 1e-9);
        assert!(
            m.take_answers().is_empty(),
            "file lines are answered to nobody"
        );
    }

    #[test]
    fn feed_moves_need_a_feed_rate() {
        let mut m = Machine::default();
        m.execute("$X");
        assert_eq!(m.execute("G1 X10"), vec!["error:22"]);
    }

    #[test]
    fn soft_limit_alarm() {
        let mut m = Machine::default();
        m.execute("$X");
        assert!(m.execute("G0 X-5").is_empty(), "no ok for the line");
        assert_eq!(m.state, State::Alarm, "before anything moved");
        assert_eq!(m.tick(0.01)[0], "ALARM:2");
        assert_eq!(m.mpos, [0.0; 3]);
    }

    fn unlocked() -> Machine {
        let mut m = Machine::default();
        m.execute("$X");
        m
    }

    /// Runs until idle or alarm; returns everything broadcast meanwhile.
    fn settle(m: &mut Machine) -> Vec<String> {
        let mut said = Vec::new();
        for _ in 0..3000 {
            said.extend(m.tick(0.01));
            if matches!(m.state, State::Idle | State::Alarm) && !m.busy() {
                break;
            }
        }
        said
    }

    #[test]
    fn arcs_are_checked_like_fluidnc() {
        let mut m = unlocked();
        m.execute("G0 X100 Y100");
        settle(&mut m);
        let answer = |m: &mut Machine, line: &str| m.execute(line).join(" ");
        // Start radius 4, end radius 6.
        assert_eq!(answer(&mut m, "G2 X110 Y100 I4 J0 F1000"), "error:33");
        // Chord 10 > 2·R.
        assert_eq!(answer(&mut m, "G2 X110 Y100 R2 F1000"), "error:34");
        assert_eq!(answer(&mut m, "G2 X110 Y100 F1000"), "error:35");
        assert_eq!(answer(&mut m, "G2 Z-5 I5 J0 F1000"), "error:32");
        assert_eq!(answer(&mut m, "G2 X110 Y100 R5 I5 F1000"), "error:36");
        assert_eq!(answer(&mut m, "G2 X100 Y100 R5 F1000"), "error:33");
        // Nothing of that moved or queued anything.
        assert_eq!(m.state, State::Idle);
        assert_eq!(answer(&mut m, "G2 X110 Y100 I5 J0 F1000"), "ok");
        assert_eq!(answer(&mut m, "G3 X100 Y100 R-5"), "ok");
        settle(&mut m);
        assert!((m.mpos[0] - 100.0).abs() < 1e-9 && m.state == State::Idle);
    }

    /// An arc is followed on its circle, not cut straight across: every reported position on
    /// the way lies on the circle (within the segment tolerance), for G2, G3 and a full circle.
    #[test]
    fn arcs_follow_the_circle() {
        for (line, end) in [
            ("G2 X110 Y100 I5 J0 F600", [110.0, 100.0]),
            ("G3 X110 Y100 I5 J0 F600", [110.0, 100.0]),
            ("G2 X100 Y100 I5 J0 F600", [100.0, 100.0]),
        ] {
            let mut m = unlocked();
            m.execute("G0 X100 Y100");
            settle(&mut m);
            assert_eq!(m.execute(line).join(" "), "ok");
            let mut far = 0.0_f64;
            let mut steps = 0;
            while m.busy() && steps < 100_000 {
                m.tick(0.01);
                steps += 1;
                let r = (m.mpos[0] - 105.0).hypot(m.mpos[1] - 100.0);
                assert!(
                    (r - 5.0).abs() < 0.01,
                    "{line}: off the circle at {:?}",
                    m.mpos
                );
                far = far.max((m.mpos[1] - 100.0).abs());
            }
            assert!(far > 4.9, "{line}: never left the chord ({far})");
            assert!((m.mpos[0] - end[0]).abs() < 1e-9 && (m.mpos[1] - end[1]).abs() < 1e-9);
            // Duration: half circle = 15.7 mm at 600 mm/min = 1.57 s, full circle twice that.
            let want = if end[0] > 105.0 { 0.5 } else { 1.0 } * std::f64::consts::TAU * 5.0 / 10.0;
            let got = steps as f64 * 0.01;
            assert!(
                (got - want).abs() < 0.05,
                "{line}: took {got} s, want {want} s"
            );
        }
    }

    /// FluidNC's tolerance: |end radius − start radius| up to max(0.005 mm, 0.1 % of r), and
    /// never more than 0.5 mm.
    #[test]
    fn arc_radius_tolerance() {
        let check = |r: f64, dr: f64| {
            let mut m = unlocked();
            m.soft_limits = false; // the big arcs leave the table
            m.execute("G0 X0 Y500");
            settle(&mut m);
            // Half circle from (0, 500) around (r, 500), end radius r + dr.
            m.execute(&format!("G2 X{} Y500 I{r} J0 F3000", 2.0 * r + dr))
                .join(" ")
        };
        assert_eq!(check(1.0, 0.0045), "ok");
        assert_eq!(check(1.0, 0.0055), "error:33");
        assert_eq!(check(100.0, 0.09), "ok", "0.1 % of 100 mm");
        assert_eq!(check(100.0, 0.11), "error:33");
        assert_eq!(check(450.0, 0.44), "ok");
        assert_eq!(check(450.0, 0.46), "error:33", "0.1 % of 450 mm");
        // 0.1 % of 600 mm would be 0.6 mm, but more than 0.5 mm is always too much.
        assert_eq!(check(600.0, 0.49), "ok");
        assert_eq!(check(600.0, 0.51), "error:33");
    }

    #[test]
    fn arcs_are_checked_against_the_travel_over_their_sweep() {
        let mut m = unlocked();
        m.execute("G0 X500 Y995");
        settle(&mut m);
        // Clockwise from the left of the centre: over the top, apex Y 1005.
        assert!(m.execute("G2 X520 Y995 I10 J0 F3000").is_empty());
        assert_eq!(m.state, State::Alarm);
        assert_eq!(m.tick(0.01)[0], "ALARM:2");
        assert_eq!(m.mpos, [500.0, 995.0, 0.0]);
        // Counter-clockwise the same arc goes below the centre: fine.
        let mut m = unlocked();
        m.execute("G0 X500 Y995");
        assert_eq!(m.execute("G3 X520 Y995 I10 J0 F3000"), vec!["ok"]);
        settle(&mut m);
        assert_eq!(m.state, State::Idle);
        assert!((m.mpos[0] - 520.0).abs() < 1e-9);
    }

    #[test]
    fn moves_outside_the_travel_alarm_before_moving() {
        let mut m = unlocked();
        m.execute("G1 X100 F6000");
        run(&mut m, 0.2);
        let x = m.mpos[0];
        assert!(m.execute("G0 Y1100").is_empty());
        let said = m.tick(0.01);
        assert_eq!(said[0], "ALARM:2", "{said:?}");
        assert_eq!(m.mpos[0], x, "the move before stops too");
        assert_eq!(m.execute("G0 X10"), vec!["error:9"]);
        // Without soft limits (today's Corgi config) the controller takes it.
        let mut m = unlocked();
        m.soft_limits = false;
        assert_eq!(m.execute("G0 Y1100"), vec!["ok"]);
    }

    #[test]
    fn jogs_stop_at_the_soft_limit() {
        let mut m = unlocked();
        assert_eq!(m.execute("$J=G91 X-5 F1000"), vec!["ok"]);
        assert_eq!(m.state, State::Idle, "nothing to move");
        assert_eq!(m.execute("$J=G90 X1700 F60000"), vec!["ok"]);
        settle(&mut m);
        assert_eq!(m.mpos[0], 1500.0);
        assert_eq!(m.state, State::Idle);
        // Outside the travel (soft limits switched on late) a jog may only go back in.
        let mut m = unlocked();
        m.mpos = [1510.0, 0.0, 0.0];
        m.execute("$J=G91 X5 F1000");
        assert_eq!(m.state, State::Idle);
        m.execute("$J=G91 X-20 F60000");
        settle(&mut m);
        assert_eq!(m.mpos[0], 1490.0);
    }

    #[test]
    fn reset_during_a_jog_raises_alarm_3() {
        let mut m = unlocked();
        m.execute("$J=G91 X100 F1000");
        run(&mut m, 0.1);
        assert_eq!(m.realtime(0x18), vec!["ALARM:3"]);
        // A jog cancel instead stops without an alarm.
        let mut m = unlocked();
        m.execute("$J=G91 X100 F1000");
        run(&mut m, 0.1);
        assert!(m.realtime(0x85).is_empty());
        assert_eq!(m.state, State::Idle);
    }

    #[test]
    fn probe_without_contact_raises_alarm_5() {
        let mut m = unlocked();
        assert!(m.execute("G38.2 Z-50 F3000").is_empty(), "held");
        let said = settle(&mut m);
        assert!(said.contains(&"ALARM:5".to_owned()), "{said:?}");
        assert!(m.take_answers().is_empty(), "a failed probe gets no ok");
        assert_eq!(m.state, State::Alarm);
        assert_eq!(m.mpos[2], -50.0);
    }

    #[test]
    fn a_line_may_name_the_probe_contact() {
        let mut m = unlocked();
        for line in [
            "G38.2 Z-90 F3000",
            "G0 Z-20",
            "G20",
            "G53 G0 Z#5063 (#5063)",
        ] {
            let answer = m.execute(line);
            assert!(!answer.iter().any(|a| a.starts_with("error")), "{answer:?}");
            settle(&mut m);
        }
        assert!((m.mpos[2] - SHEET_Z).abs() < 1e-3, "{:?}", m.mpos);
        assert_eq!(m.execute("G0 Z#5064"), vec!["error:1"], "not modelled");
    }

    #[test]
    fn probe_on_the_sheet_raises_alarm_4() {
        let mut m = unlocked();
        m.execute("G38.2 Z-90 F3000");
        settle(&mut m);
        assert_eq!(m.mpos[2], SHEET_Z);
        assert_eq!(m.take_answers(), vec!["ok"], "the first one touched");
        assert!(m.execute("G38.2 Z-90 F3000").is_empty());
        let said = settle(&mut m);
        assert!(m.take_answers().is_empty());
        assert_eq!(
            said.first().map(String::as_str),
            Some("ALARM:4"),
            "{said:?}"
        );
    }

    /// "Z antasten" as the UI sends it (ui/src/lib/jog.ts `probeZero`, switch travel 1.5 mm),
    /// from just below the top of the travel, where Z stands after homing.
    #[test]
    fn z_probe_puts_the_work_zero_on_the_sheet() {
        let mut m = unlocked();
        m.execute("G0 X300 Y200 Z-1");
        settle(&mut m);
        assert_eq!(m.wco, [0.0; 3], "Z0 still at the top");
        for line in [
            "G91 G21",
            "G38.2 Z-98.5 F300",
            "G53 G0 Z#5063",
            "G10 L20 P1 Z-1.5",
            "G90 G54",
            "G0 Z5",
        ] {
            assert_eq!(send(&mut m, line), vec!["ok"], "{line}");
        }
        let said = settle(&mut m);
        assert!(said.is_empty(), "{said:?}");
        assert_eq!(m.state, State::Idle);
        // Where the switch triggers is Z -1.5: Z0 lies the switch travel above it.
        assert!((m.wco[2] - (SHEET_Z + 1.5)).abs() < 1e-9, "{:?}", m.wco);
        assert!((m.mpos[2] - (m.wco[2] + 5.0)).abs() < 1e-9, "{:?}", m.mpos);
        assert_eq!(m.wco[..2], [0.0, 0.0], "X/Y untouched");
        // X/Y stay, but for the step grid the probe ends on.
        for (i, want) in [300.0, 200.0].into_iter().enumerate() {
            assert!(
                (m.mpos[i] - want).abs() <= 0.5 / STEPS_PER_MM[i],
                "{:?}",
                m.mpos
            );
        }
    }

    #[test]
    fn probe_target_outside_the_travel_raises_alarm_2() {
        let mut m = unlocked();
        assert!(m.execute("G38.2 Z-120 F3000").is_empty());
        assert_eq!(m.tick(0.01)[0], "ALARM:2");
        assert_eq!(m.mpos[2], 0.0);
    }

    #[test]
    fn unknown_and_conflicting_codes() {
        let mut m = unlocked();
        for (line, want) in [
            ("G0 G1 X5", "error:21"),
            ("G90 G91", "error:21"),
            ("M3 M5", "error:21"),
            ("G41 D1", "error:20"),
            ("G64", "error:20"),
            ("M99", "error:20"),
            ("G1 X5 X6 F100", "error:25"),
            ("G53 G2 X5 I1", "error:30"),
            ("G80 X5", "error:31"),
        ] {
            assert_eq!(m.execute(line), vec![want], "{line}");
        }
        assert_eq!(m.state, State::Idle);
        assert_eq!(m.execute("G0"), vec!["ok"], "G80 ends with a motion code");
        for line in [
            "G90 G21 G17 G94 G54",
            "G40 G49 G61",
            "M7 M8",
            "M9",
            "G53 G0 Z0",
        ] {
            assert_eq!(m.execute(line), vec!["ok"], "{line}");
        }
    }

    #[test]
    fn drill_mark_tour_step_moves_up_then_slowly_sideways() {
        // "Bohrpunkte markieren" (ui/src/lib/drill-marks.ts, tourStep): machine coordinates, G1.
        let mut m = unlocked();
        for line in ["G90 G21", "G53 G0 Z-1", "G53 G1 X190 Y115 F2000"] {
            assert_eq!(send(&mut m, line), vec!["ok"], "{line}");
        }
        settle(&mut m);
        assert_eq!((m.mpos[0], m.mpos[1], m.mpos[2]), (190.0, 115.0, -1.0));
    }

    #[test]
    fn g10_sets_offsets_without_moving() {
        let mut m = unlocked();
        m.execute("G0 X100");
        settle(&mut m);
        m.execute("G10 L20 P1 X0");
        assert_eq!(m.wco[0], 100.0);
        assert_eq!(m.execute("G10 L2 P1 X5.8"), vec!["ok"]);
        assert_eq!(m.wco[0], 5.8);
        assert_eq!(m.state, State::Idle);
        assert_eq!(m.mpos[0], 100.0);
    }

    #[test]
    fn inches_are_converted() {
        let mut m = unlocked();
        m.execute("G20 G0 X1");
        settle(&mut m);
        assert!((m.mpos[0] - 25.4).abs() < 1e-9);
        m.execute("G21 G0 X1");
        settle(&mut m);
        assert!((m.mpos[0] - 1.0).abs() < 1e-9);
    }

    #[test]
    fn program_end_switches_the_torch_off() {
        let mut m = unlocked();
        send(&mut m, "M3");
        assert!(m.torch);
        send(&mut m, "M30");
        assert!(!m.torch);
    }

    #[test]
    fn sd_job_error_names_the_line() {
        let mut m = unlocked();
        m.sd_files.insert(
            "kerf-job.nc".into(),
            "G90 G21\nG1 X30 F6000\nG1 Y10 F0\nG0 X0\n".into(),
        );
        m.execute("$SD/Run=/kerf-job.nc");
        let said = settle(&mut m);
        assert!(
            said.contains(&"[MSG:ERR: 22 in /sd/kerf-job.nc at line 3]".to_owned()),
            "{said:?}"
        );
        assert!(!m.status().contains("|SD:"));
        // An unsupported command is skipped, the file runs on (FluidNC does that too).
        let mut m = unlocked();
        m.sd_files
            .insert("a.nc".into(), "G64\nG1 X5 F6000\n".into());
        m.execute("$SD/Run=/a.nc");
        let said = settle(&mut m);
        assert!(said.iter().any(|l| l.contains("20 in /sd/a.nc at line 1")));
        assert!((m.mpos[0] - 5.0).abs() < 1e-9, "{said:?}");
    }
}
