//! The simulated machine and THC for the web view without the desktop app: the devices of
//! `kerf-sim`, answering in the messages `kerf-fluidnc` reads from a controller. Time only passes
//! in `tick`; the TypeScript side (`ui/src/lib/backend/sim.ts`) is the clock and streams the job.

use kerf_fluidnc::status::Position;
use kerf_fluidnc::{Message, Realtime};
use kerf_sim::machine::{Config, Machine};
use kerf_sim::thc::Thc;
use serde_json::{Value, json};
use std::collections::VecDeque;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct MachineSim {
    machine: Machine,
    thc: Thc,
    /// Lines that arrived while the machine held an earlier one; FluidNC leaves them unread.
    waiting: VecDeque<String>,
    /// Reports carry the work offset only now and then.
    wco: Option<Position>,
}

/// Every method that lets the machine speak returns its events as a JSON list, in order
/// (`MachineEvent[]`), alarms before the answer as FluidNC prints them.
#[wasm_bindgen]
impl MachineSim {
    /// `config`: the machine of the profile (`SimConfig`); what cannot be read is the default.
    #[wasm_bindgen(constructor)]
    pub fn new(config: &str) -> Self {
        let config: Config = serde_json::from_str(config).unwrap_or_default();
        Self {
            machine: Machine::new(config),
            thc: Thc::new(config.sheet_z()),
            waiting: VecDeque::new(),
            wco: None,
        }
    }

    /// One command line.
    pub fn send(&mut self, line: &str) -> String {
        self.waiting.push_back(line.to_owned());
        let mut alarms = Vec::new();
        let answers = self.read_waiting(&mut alarms);
        self.events(alarms, answers)
    }

    /// A realtime command by its name (`feedHold`, `reset`, …).
    pub fn realtime(&mut self, command: &str) -> String {
        let Ok(command) = serde_json::from_value::<Realtime>(json!(command)) else {
            return "[]".into();
        };
        if command == Realtime::StatusReport {
            return self.status();
        }
        let mut alarms = self.machine.realtime(command.byte());
        // A reset may have ended the hold: read on.
        let answers = self.read_waiting(&mut alarms);
        self.events(alarms, answers)
    }

    /// Lets `dt` seconds pass; small steps (10 ms), as every one ends at most one move.
    pub fn tick(&mut self, dt: f64) -> String {
        let mut alarms = self.machine.tick(dt);
        let mut answers = self.machine.take_answers();
        let (torch, enable, z) = (
            self.machine.torch,
            self.machine.thc_enable,
            self.machine.mpos[2],
        );
        self.thc.tick(dt, torch, enable, z);
        answers.extend(self.read_waiting(&mut alarms));
        self.events(alarms, answers)
    }

    /// The status report (`?`).
    pub fn status(&mut self) -> String {
        let report = self.machine.status();
        self.events(Vec::new(), vec![report])
    }

    /// The THC's report, as it sends it.
    #[wasm_bindgen(js_name = thcStatus)]
    pub fn thc_status(&self) -> String {
        self.thc.status()
    }

    /// The THC's answer to `{"cmd":"get"|"set",…}`; nothing for anything else.
    #[wasm_bindgen(js_name = thcRequest)]
    pub fn thc_request(&mut self, text: &str) -> Option<String> {
        self.thc.request(text)
    }
}

impl MachineSim {
    /// Executes waiting lines until the machine holds one (its `ok` comes later).
    fn read_waiting(&mut self, alarms: &mut Vec<String>) -> Vec<String> {
        let mut out = Vec::new();
        while !self.machine.holds_answer() {
            let Some(line) = self.waiting.pop_front() else {
                break;
            };
            out.extend(self.machine.execute(&line));
            alarms.extend(self.machine.take_broadcast());
        }
        out
    }

    fn events(&mut self, alarms: Vec<String>, answers: Vec<String>) -> String {
        let all: Vec<Value> = alarms
            .iter()
            .chain(&answers)
            .map(|line| match Message::parse(line) {
                Ok(Message::Status(mut s)) => {
                    self.wco = s.fill_positions(self.wco);
                    json!({ "type": "message", "value": Message::Status(s) })
                }
                Ok(m) => json!({ "type": "message", "value": m }),
                Err(_) => json!({ "type": "unparsed", "value": line }),
            })
            .collect();
        Value::Array(all).to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(events: &str) -> Vec<Value> {
        serde_json::from_str(events).unwrap()
    }

    #[test]
    fn drives_a_line_at_its_feed() {
        let mut sim = MachineSim::new("{}");
        assert_eq!(
            read(&sim.send("$X")).last().unwrap()["value"]["type"],
            json!("ok")
        );
        sim.send("G90 G1 X10 F600");
        for _ in 0..50 {
            sim.tick(0.01);
        }
        let half = read(&sim.status());
        let status = &half[0]["value"]["value"];
        assert_eq!(status["state"], json!({ "kind": "run" }));
        assert!((status["mpos"]["x"].as_f64().unwrap() - 5.0).abs() < 0.11);
        assert_eq!(status["wpos"], status["mpos"]);
    }

    #[test]
    fn holds_the_answer_of_a_dwell_and_reads_on_after_it() {
        let mut sim = MachineSim::new("{}");
        sim.send("$X");
        assert!(read(&sim.send("G4 P0.05")).is_empty());
        assert!(read(&sim.send("G21")).is_empty());
        let oks: usize = (0..20).map(|_| read(&sim.tick(0.01)).len()).sum();
        assert_eq!(oks, 2);
    }

    #[test]
    fn a_reset_while_moving_raises_the_alarm() {
        let mut sim = MachineSim::new("{}");
        sim.send("$X");
        sim.send("G1 X100 F600");
        sim.tick(0.01);
        assert_eq!(
            read(&sim.realtime("reset"))[0]["value"],
            json!({ "type": "alarm", "value": 3 })
        );
    }
}
