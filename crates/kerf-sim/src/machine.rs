//! Simulated machine: state, positions and a motion queue, advanced in fixed time steps.
//!
//! Behaviour follows FluidNC v4 as far as Kerf relies on it: boots in `Alarm`, `$X` unlocks,
//! `$H` homes, jog and G0/G1 moves run at their feed rate, `!`/`~` hold and resume, Ctrl-X
//! during motion raises `ALARM:3`. G-code is locked out in alarm (`error:9`).

use crate::gcode::{self, Word};
use std::collections::{BTreeMap, VecDeque};

/// Machine coordinate range per axis (see `Corgi/config.yaml`): X/Y home at their minimum
/// (`mpos_mm: 0`), Z homes at the top, so Z runs from -100 to 0.
pub const MIN: [f64; 3] = [0.0, 0.0, -100.0];
pub const MAX: [f64; 3] = [1000.0, 1500.0, 0.0];
/// Machine Z where the floating head touches the sheet when probing.
pub const SHEET_Z: f64 = -80.0;
const RAPID_MM_MIN: f64 = 8000.0;
const HOMING_MM_MIN: f64 = 1500.0;
/// An SD job reads ahead until this many motions are queued, like the planner buffer.
const SD_LOOKAHEAD: usize = 4;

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
    Probe,
    Dwell,
    /// Switches an output when the queue reaches it (M3/M5, M62/M63 are synchronised).
    Output(Output),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Output {
    Torch(bool),
    ThcEnable(bool),
}

#[derive(Debug, Clone, Copy)]
struct Motion {
    target: [f64; 3],
    mm_per_min: f64,
    kind: Kind,
    /// Remaining seconds of a `G4` dwell.
    wait: f64,
}

#[derive(Debug)]
pub struct Machine {
    pub state: State,
    pub mpos: [f64; 3],
    pub wco: [f64; 3],
    relative: bool,
    /// Modal motion: 0, 1, 2 or 3 (G0/G1/G2/G3).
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
}

/// Lines the machine wants to tell every client without being asked (alarms, messages).
pub type Broadcast = Vec<String>;

impl Default for Machine {
    fn default() -> Self {
        Self {
            state: State::Alarm,
            mpos: [0.0; 3],
            wco: [0.0; 3],
            relative: false,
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
        }
    }
}

impl Machine {
    /// Executes one command line and returns the response lines for the sender.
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
        match gcode::words(line) {
            Some(words) => self.gcode(&words),
            None => vec!["error:1".into()],
        }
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
                    target: [0.0; 3],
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
                "[MSG:Machine: CNC-Plasma 1000x1500 (Simulator)]".into(),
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
                let name = path.trim().trim_start_matches("/sd").trim_start_matches('/');
                if self.sd_files.remove(name).is_some() {
                    vec!["ok".into()]
                } else {
                    vec![format!("[MSG:ERR: File not found: {path}]"), "error:60".into()]
                }
            }
            _ => vec!["ok".into()],
        }
    }

    fn sd_run(&mut self, path: &str) -> Vec<String> {
        if self.state == State::Alarm {
            return vec!["error:9".into()];
        }
        if self.busy() || self.sd_job.is_some() {
            return vec!["error:8".into()];
        }
        let name = path.trim().trim_start_matches("/sd").trim_start_matches('/');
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
        while self.queue.len() < SD_LOOKAHEAD {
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
            let clean = strip_comment(&line);
            if clean.is_empty() || clean == "%" {
                continue;
            }
            let answer = self.execute(&clean);
            if let Some(err) = answer.iter().find(|l| l.starts_with("error:")) {
                out.push(err.clone());
                out.push("[MSG:ERR: SD job aborted]".into());
                self.sd_job = None;
                break;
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
        let Some(feed) = gcode::get(&words, 'F') else {
            return vec!["error:22".into()];
        };
        let relative =
            gcode::has(&words, 'G', 91.0) || (self.relative && !gcode::has(&words, 'G', 90.0));
        let target = self.target(&words, relative);
        self.enqueue(Motion {
            target,
            mm_per_min: feed,
            kind: Kind::Jog,
            wait: 0.0,
        });
        vec!["ok".into()]
    }

    fn gcode(&mut self, words: &[Word]) -> Vec<String> {
        if gcode::has(words, 'G', 90.0) {
            self.relative = false;
        }
        if gcode::has(words, 'G', 91.0) {
            self.relative = true;
        }
        if let Some(f) = gcode::get(words, 'F') {
            self.feed = f;
        }
        for code in 0..=3u8 {
            if gcode::has(words, 'G', f64::from(code)) {
                self.motion = code;
            }
        }
        // Outputs. M3/M5 and M62/M63 wait for the moves before them; M64/M65 act at once.
        let p0 = gcode::get(words, 'P').unwrap_or(0.0) == 0.0;
        let outputs = [
            (gcode::has(words, 'M', 3.0) || gcode::has(words, 'M', 4.0), Output::Torch(true), true),
            (gcode::has(words, 'M', 5.0), Output::Torch(false), true),
            (p0 && gcode::has(words, 'M', 62.0), Output::ThcEnable(true), true),
            (p0 && gcode::has(words, 'M', 63.0), Output::ThcEnable(false), true),
            (p0 && gcode::has(words, 'M', 64.0), Output::ThcEnable(true), false),
            (p0 && gcode::has(words, 'M', 65.0), Output::ThcEnable(false), false),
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
            } else {
                self.apply(out);
            }
        }
        if gcode::has(words, 'G', 10.0) && gcode::get(words, 'L') == Some(20.0) {
            // Set work offset so the current position reads as the given value.
            for (i, axis) in ['X', 'Y', 'Z'].into_iter().enumerate() {
                if let Some(v) = gcode::get(words, axis) {
                    self.wco[i] = self.queued_end()[i] - v;
                }
            }
            self.reports = 0; // like Grbl: the next report carries the new WCO
            return vec!["ok".into()];
        }
        let has_axis = ['X', 'Y', 'Z']
            .iter()
            .any(|&a| gcode::get(words, a).is_some());
        if gcode::has(words, 'G', 38.2) {
            let target = self.target(words, self.relative);
            let stop_z = target[2].max(SHEET_Z);
            self.enqueue(Motion {
                target: [target[0], target[1], stop_z],
                mm_per_min: self.feed,
                kind: Kind::Probe,
                wait: 0.0,
            });
        } else if gcode::has(words, 'G', 4.0) {
            let secs = gcode::get(words, 'P').unwrap_or(0.0).max(0.0);
            self.enqueue(Motion {
                target: self.queued_end(),
                mm_per_min: 0.0,
                kind: Kind::Dwell,
                wait: secs,
            });
        } else if has_axis {
            let machine_coords = gcode::has(words, 'G', 53.0);
            let rapid = machine_coords || self.motion == 0;
            if !rapid && self.feed <= 0.0 {
                return vec!["error:22".into()];
            }
            let start = self.queued_end();
            let target = if machine_coords {
                let mut t = start;
                for (i, axis) in ['X', 'Y', 'Z'].into_iter().enumerate() {
                    if let Some(v) = gcode::get(words, axis) {
                        t[i] = v;
                    }
                }
                t
            } else {
                self.target(words, self.relative)
            };
            let mut speed = if rapid { RAPID_MM_MIN } else { self.feed };
            if !rapid && matches!(self.motion, 2 | 3) {
                // Arcs move straight to the end point here, at a speed that keeps the arc's duration.
                if let Some(len) = arc_length(words, start, target, self.motion == 3) {
                    let chord = (target[0] - start[0]).hypot(target[1] - start[1]);
                    if chord < 1e-9 {
                        // Full circle: the position does not change, so wait for the arc's time.
                        self.enqueue(Motion {
                            target,
                            mm_per_min: 0.0,
                            kind: Kind::Dwell,
                            wait: len / self.feed * 60.0,
                        });
                        return vec!["ok".into()];
                    }
                    speed *= chord / len;
                }
            }
            self.enqueue(Motion {
                target,
                mm_per_min: speed,
                kind: Kind::Feed,
                wait: 0.0,
            });
        }
        vec!["ok".into()]
    }

    /// Absolute machine target for the axis words, from the end of the queued motion.
    fn target(&self, words: &[Word], relative: bool) -> [f64; 3] {
        let start = self.queued_end();
        let mut t = start;
        for (i, axis) in ['X', 'Y', 'Z'].into_iter().enumerate() {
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

    fn enqueue(&mut self, m: Motion) {
        self.queue.push_back(m);
        if self.state == State::Idle {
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

    fn busy(&self) -> bool {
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
                let was_moving = (self.busy() || self.sd_job.is_some()) && self.state != State::Jog;
                self.current = None;
                self.queue.clear();
                self.sd_job = None;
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

    /// Advances motion by `dt` seconds.
    pub fn tick(&mut self, dt: f64) -> Broadcast {
        let mut out = Vec::new();
        if self.state == State::Alarm {
            self.sd_job = None;
            self.torch = false;
            self.thc_enable = false;
        }
        if self.state == State::Hold || self.state == State::Alarm {
            return out;
        }
        out.extend(self.sd_feed());
        if self.current.is_none() {
            self.current = self.queue.pop_front();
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
            return out;
        }
        if m.kind == Kind::Dwell {
            m.wait -= dt;
            self.current = (m.wait > 0.0).then_some(m);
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
        } else {
            for (i, d) in delta.iter().enumerate() {
                self.mpos[i] += d / dist * step;
            }
        }
        if let Some(axis) =
            (0..3).find(|&i| self.mpos[i] < MIN[i] - 1e-6 || self.mpos[i] > MAX[i] + 1e-6)
        {
            self.current = None;
            self.queue.clear();
            self.state = State::Alarm;
            out.push("ALARM:2".into());
            out.push(format!(
                "[MSG:ERR: Soft limit on {} axis]",
                ['X', 'Y', 'Z'][axis]
            ));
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
        format!(
            "[GC:G0 G54 G17 G21 {dist} G94 M5 M9 T0 F{:.0} S0]",
            self.feed
        )
    }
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

/// Length of a G2/G3 given with I/J; `None` for R arcs (they move as a chord).
fn arc_length(words: &[Word], start: [f64; 3], end: [f64; 3], ccw: bool) -> Option<f64> {
    let i = gcode::get(words, 'I').unwrap_or(0.0);
    let j = gcode::get(words, 'J').unwrap_or(0.0);
    if i == 0.0 && j == 0.0 {
        return None;
    }
    let (cx, cy) = (start[0] + i, start[1] + j);
    let a0 = (start[1] - cy).atan2(start[0] - cx);
    let a1 = (end[1] - cy).atan2(end[0] - cx);
    let mut sweep = if ccw { a1 - a0 } else { a0 - a1 };
    while sweep <= 1e-9 {
        sweep += std::f64::consts::TAU;
    }
    Some(i.hypot(j) * sweep)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(m: &mut Machine, secs: f64) {
        for _ in 0..(secs / 0.01) as usize {
            m.tick(0.01);
        }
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
        assert!(m.execute("$SD/Run=/missing.nc").contains(&"error:60".to_owned()));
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
        m.execute("G38.2 Z-200 F3000");
        run(&mut m, 10.0);
        assert_eq!(m.mpos, [500.0, 400.0, SHEET_Z]);
        assert_eq!(m.wco[..2], [500.0, 400.0]);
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
            "M3 S1000",
            "G4 P0.5",
            "G1 Z-1 F500",
            "M62 P0",
            "G2 X100 Y100 I10 J0 F6000",
            "X150",
            "M63 P0",
            "M5",
            "G0 Z0",
        ] {
            assert_eq!(m.execute(line), vec!["ok"], "{line}");
        }
        // Full circle r=10 at 6000 mm/min ≈ 0.63 s; everything well under 10 s.
        run(&mut m, 10.0);
        assert_eq!(m.state, State::Idle);
        assert!(
            (m.mpos[0] - 150.0).abs() < 1e-6,
            "modal G1 continued: {:?}",
            m.mpos
        );
        assert!(
            (m.mpos[2] - SHEET_Z).abs() < 1e-6,
            "G0 Z0 is work zero = sheet"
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
        m.execute("G0 X-5");
        run(&mut m, 1.0);
        assert_eq!(m.state, State::Alarm);
    }
}
