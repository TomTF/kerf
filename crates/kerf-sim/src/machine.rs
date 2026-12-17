//! Simulated machine: state, positions and a motion queue, advanced in fixed time steps.
//!
//! Behaviour follows FluidNC v4 as far as Kerf relies on it: boots in `Alarm`, `$X` unlocks,
//! `$H` homes, jog and G0/G1 moves run at their feed rate, `!`/`~` hold and resume, Ctrl-X
//! during motion raises `ALARM:3`. G-code is locked out in alarm (`error:9`).

use crate::gcode::{self, Word};
use std::collections::VecDeque;

/// Machine coordinate range per axis (see `Corgi/config.yaml`): X/Y home at their minimum
/// (`mpos_mm: 0`), Z homes at the top, so Z runs from -100 to 0.
pub const MIN: [f64; 3] = [0.0, 0.0, -100.0];
pub const MAX: [f64; 3] = [1000.0, 1500.0, 0.0];
/// Machine Z where the floating head touches the sheet when probing.
pub const SHEET_Z: f64 = -80.0;
const RAPID_MM_MIN: f64 = 8000.0;
const HOMING_MM_MIN: f64 = 1500.0;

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
}

#[derive(Debug, Clone, Copy)]
struct Motion {
    target: [f64; 3],
    mm_per_min: f64,
    kind: Kind,
}

#[derive(Debug)]
pub struct Machine {
    pub state: State,
    pub mpos: [f64; 3],
    pub wco: [f64; 3],
    relative: bool,
    feed: f64,
    current: Option<Motion>,
    queue: VecDeque<Motion>,
    pub feed_override: u16,
    reports: u32,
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
            feed: 1000.0,
            current: None,
            queue: VecDeque::new(),
            feed_override: 100,
            reports: 0,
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
            ("SD/List", None) => vec!["[FILE: /sd/test.gcode|SIZE:1024]".into(), "ok".into()],
            _ => vec!["ok".into()],
        }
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
            });
        } else if has_axis {
            let rapid = gcode::has(words, 'G', 0.0);
            let target = self.target(words, self.relative);
            let speed = if rapid { RAPID_MM_MIN } else { self.feed };
            self.enqueue(Motion {
                target,
                mm_per_min: speed,
                kind: Kind::Feed,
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
            0x85 if self.state == State::Jog => {
                self.current = None;
                self.queue.retain(|m| m.kind != Kind::Jog);
                self.state = State::Idle;
            }
            0x18 => {
                let was_moving = self.busy() && self.state != State::Jog;
                self.current = None;
                self.queue.clear();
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
        if self.state == State::Hold || self.state == State::Alarm {
            return out;
        }
        if self.current.is_none() {
            self.current = self.queue.pop_front();
        }
        let Some(m) = self.current else {
            if matches!(self.state, State::Run | State::Jog | State::Home) {
                self.state = State::Idle;
            }
            return out;
        };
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

#[cfg(test)]
mod tests {
    use super::*;

    fn run(m: &mut Machine, secs: f64) {
        for _ in 0..(secs / 0.01) as usize {
            m.tick(0.01);
        }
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
    fn soft_limit_alarm() {
        let mut m = Machine::default();
        m.execute("$X");
        m.execute("G0 X-5");
        run(&mut m, 1.0);
        assert_eq!(m.state, State::Alarm);
    }
}
