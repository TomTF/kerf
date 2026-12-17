//! Simulated torch height controller (THC), speaking the protocol of the real one
//! (`THC/firmware/include/remote.h`): status JSON ten times a second, `get`/`set` requests.
//!
//! The model is deliberately simple: the arc lights 0.3 s after the torch output switches on
//! with the head near the sheet, the voltage grows with the arc length, and while active the
//! THC moves its own correction toward the set point. It does not move the machine's Z.

use crate::machine::SHEET_Z;
use serde_json::{Map, Value, json};

/// Settings the network may change, with their range; same table as the firmware.
const SETTABLE: &[(&str, f64, f64)] = &[
    ("targetVolts", 50.0, 220.0),
    ("deadbandVolts", 0.2, 10.0),
    ("gain", 0.05, 2.0),
    ("maxSpeed", 1.0, 50.0),
    ("pierceDelayMs", 0.0, 5000.0),
    ("maxOffsetMm", 1.0, 30.0),
    ("maxDownMm", 0.5, 10.0),
    ("antiDiveDvDt", 5.0, 500.0),
    ("cornerPct", 0.0, 100.0),
];

/// Seconds from torch on until arc OK.
const ARC_DELAY: f64 = 0.3;
/// Highest torch tip above the sheet at which the arc still transfers (mm).
const ARC_REACH: f64 = 8.0;
/// Volts at zero arc length and per mm of arc (roughly a Powermax 45 at 45 A).
const VOLTS_BASE: f64 = 95.0;
const VOLTS_PER_MM: f64 = 9.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Off,
    WaitArc,
    Pierce,
    Active,
    Hold,
}

impl Phase {
    fn code(self) -> u8 {
        match self {
            Phase::Off => 0,
            Phase::WaitArc => 1,
            Phase::Pierce => 2,
            Phase::Active => 3,
            Phase::Hold => 4,
        }
    }
}

#[derive(Debug)]
pub struct Thc {
    settings: Map<String, Value>,
    phase: Phase,
    torch_on_for: f64,
    pierce_left: f64,
    volts: f64,
    offset: f64,
    arc: bool,
    enable: bool,
    up: f64,
}

impl Default for Thc {
    fn default() -> Self {
        let defaults = [
            ("targetVolts", 120.0),
            ("deadbandVolts", 1.0),
            ("gain", 0.4),
            ("maxSpeed", 10.0),
            ("pierceDelayMs", 500.0),
            ("maxOffsetMm", 10.0),
            ("maxDownMm", 3.0),
            ("antiDiveDvDt", 60.0),
            ("cornerPct", 60.0),
            // Calibration is read-only over the network.
            ("stepsPerMm", 800.0),
            ("voltsDivider", 50.0),
        ];
        Self {
            settings: defaults.iter().map(|&(k, v)| (k.to_owned(), json!(v))).collect(),
            phase: Phase::Off,
            torch_on_for: 0.0,
            pierce_left: 0.0,
            volts: 0.0,
            offset: 0.0,
            arc: false,
            enable: false,
            up: 0.0,
        }
    }
}

impl Thc {
    fn setting(&self, name: &str) -> f64 {
        self.settings.get(name).and_then(Value::as_f64).unwrap_or(0.0)
    }

    /// Advances by `dt` seconds with the machine's torch and enable outputs and Z (machine mm).
    pub fn tick(&mut self, dt: f64, torch: bool, enable: bool, mz: f64) {
        self.up += dt;
        self.enable = enable;
        self.torch_on_for = if torch { self.torch_on_for + dt } else { 0.0 };
        let gap = (mz - SHEET_Z - self.offset).max(0.0);
        self.arc = self.torch_on_for >= ARC_DELAY && gap <= ARC_REACH;
        // A little ripple, so the display moves like a real arc.
        let ripple = (self.up * 37.0).sin() * 0.3;
        self.volts = if self.arc { VOLTS_BASE + VOLTS_PER_MM * gap + ripple } else { 0.0 };

        let was = self.phase;
        self.phase = match (self.arc, enable) {
            (false, true) => Phase::WaitArc,
            (false, false) => Phase::Off,
            (true, false) => Phase::Hold,
            (true, true) => match was {
                Phase::Active => Phase::Active,
                Phase::Pierce if self.pierce_left <= 0.0 => Phase::Active,
                Phase::Pierce => Phase::Pierce,
                _ => {
                    self.pierce_left = self.setting("pierceDelayMs") / 1000.0;
                    Phase::Pierce
                }
            },
        };
        self.pierce_left -= dt;
        if self.phase == Phase::Active {
            let err = self.setting("targetVolts") - self.volts;
            if err.abs() > self.setting("deadbandVolts") {
                // Volts too low → arc too short → up (+). Speed limited like the stepper.
                let v = (err / VOLTS_PER_MM * self.setting("gain") * 10.0)
                    .clamp(-self.setting("maxSpeed"), self.setting("maxSpeed"));
                self.offset = (self.offset - v * dt)
                    .clamp(-self.setting("maxDownMm"), self.setting("maxOffsetMm"));
            }
        }
        if self.phase == Phase::Off {
            self.offset = 0.0; // the firmware drives the correction back when the cut ends
        }
    }

    pub fn status(&self) -> String {
        let (state, hold) = match self.phase {
            Phase::Off => ("AUS", ""),
            Phase::WaitArc => ("WARTE LB", ""),
            Phase::Pierce => ("EINSTECH", ""),
            Phase::Active => ("AKTIV", ""),
            Phase::Hold => ("HOLD EN", "EN"),
        };
        json!({
            "type": "status",
            "state": state,
            "code": self.phase.code(),
            "hold": hold,
            "volts": (self.volts * 10.0).round() / 10.0,
            "target": self.setting("targetVolts"),
            "offset": (self.offset * 100.0).round() / 100.0,
            "en": u8::from(self.enable),
            "arc": u8::from(self.arc),
            "adc": 1,
            "mux": 0,
            "lost": 0.0,
            "dvdt": 0,
            "vxy": 0.0,
            "rssi": -55,
            "up": (self.up * 1000.0) as u64,
        })
        .to_string()
    }

    /// Answers one request (`{"cmd":"get"|"set","id":…}`); `None` for anything else.
    pub fn request(&mut self, text: &str) -> Option<String> {
        let req: Map<String, Value> = serde_json::from_str(text).ok()?;
        let id = req.get("id").cloned().unwrap_or(json!(-1));
        let answer = |result: Result<&Map<String, Value>, String>| {
            let mut out = Map::new();
            out.insert("type".into(), json!("settings"));
            out.insert("id".into(), id.clone());
            match result {
                Ok(values) => {
                    out.insert("ok".into(), json!(1));
                    out.extend(values.clone());
                }
                Err(e) => {
                    out.insert("ok".into(), json!(0));
                    out.insert("error".into(), json!(e));
                }
            }
            Value::Object(out).to_string()
        };
        match req.get("cmd")?.as_str()? {
            "get" => Some(answer(Ok(&self.settings))),
            "set" => {
                if self.phase != Phase::Off {
                    return Some(answer(Err("THC ist nicht aus".into())));
                }
                let mut changes = Vec::new();
                for (k, v) in req.iter().filter(|(k, _)| !matches!(k.as_str(), "cmd" | "id")) {
                    let Some(&(_, lo, hi)) = SETTABLE.iter().find(|(n, _, _)| n == k) else {
                        return Some(answer(Err(format!("{k} nicht einstellbar"))));
                    };
                    match v.as_f64() {
                        Some(x) if (lo..=hi).contains(&x) => changes.push((k.clone(), x)),
                        _ => return Some(answer(Err(format!("{k} außerhalb {lo} … {hi}")))),
                    }
                }
                // All or nothing, like the firmware.
                for (k, x) in changes {
                    self.settings.insert(k, json!(x));
                }
                Some(answer(Ok(&self.settings)))
            }
            _ => Some(answer(Err("unbekannter Befehl".into()))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_a_cut() {
        let mut t = Thc::default();
        let cut_z = SHEET_Z + 1.5;
        t.tick(0.1, true, true, cut_z);
        assert_eq!(t.phase, Phase::WaitArc);
        for _ in 0..5 {
            t.tick(0.1, true, true, cut_z);
        }
        assert_eq!(t.phase, Phase::Pierce);
        for _ in 0..100 {
            t.tick(0.1, true, true, cut_z);
        }
        assert_eq!(t.phase, Phase::Active);
        // 120 V wants about 2.8 mm of arc: the correction lifts the torch.
        assert!(t.offset < -0.5 || t.offset > 0.5, "offset {}", t.offset);
        assert!((t.volts - 120.0).abs() < 2.0, "volts {}", t.volts);
        t.tick(0.1, true, false, cut_z);
        assert_eq!(t.phase, Phase::Hold);
        t.tick(0.1, false, false, cut_z);
        assert_eq!(t.phase, Phase::Off);
        assert_eq!(t.offset, 0.0);
    }

    #[test]
    fn settings_only_while_off_and_in_range() {
        let mut t = Thc::default();
        let ok = t.request(r#"{"cmd":"set","id":1,"targetVolts":128.5}"#).unwrap();
        assert!(ok.contains(r#""ok":1"#) && ok.contains("128.5"), "{ok}");
        let bad = t.request(r#"{"cmd":"set","id":2,"targetVolts":300,"gain":1}"#).unwrap();
        assert!(bad.contains(r#""ok":0"#));
        assert_eq!(t.setting("gain"), 0.4, "all or nothing");
        let cal = t.request(r#"{"cmd":"set","id":3,"stepsPerMm":400}"#).unwrap();
        assert!(cal.contains(r#""ok":0"#));
        t.tick(0.1, true, true, SHEET_Z + 1.0);
        let busy = t.request(r#"{"cmd":"set","id":4,"targetVolts":110}"#).unwrap();
        assert!(busy.contains("nicht aus"), "{busy}");
    }
}
