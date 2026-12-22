//! Simulated torch height controller (THC), speaking the protocol of the real one
//! (`THC/firmware/include/remote.h`): status JSON ten times a second, `get`/`set` requests.
//!
//! The model is deliberately simple: the arc lights 0.3 s after the torch output switches on
//! with the head near the sheet, the voltage grows with the arc length, and while active the
//! THC moves its own correction toward the set point (+ = up). It does not move the machine's Z.
//! States follow `thc_controller.cpp`: without enable the THC stays off (passthrough); HOLD
//! only comes from ACTIVE; at the end of the cut it drives the correction back (RETRACT).
//!
//! Like the firmware, `state` and the `error` texts come in the device language: here the one
//! set with `kerf_i18n`. `code` and `hold` are the same in both languages.

use crate::machine::SHEET_Z;
use kerf_i18n::pick;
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
pub const ARC_DELAY: f64 = 0.3;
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
    Retract,
}

impl Phase {
    fn code(self) -> u8 {
        match self {
            Phase::Off => 0,
            Phase::WaitArc => 1,
            Phase::Pierce => 2,
            Phase::Active => 3,
            Phase::Hold => 4,
            Phase::Retract => 5,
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
    /// Machine Z of the sheet.
    sheet_z: f64,
}

impl Default for Thc {
    fn default() -> Self {
        Self::new(SHEET_Z)
    }
}

impl Thc {
    /// A THC over a sheet at machine Z `sheet_z`.
    pub fn new(sheet_z: f64) -> Self {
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
            ("voltScale", 50.0),
        ];
        Self {
            settings: defaults
                .iter()
                .map(|&(k, v)| (k.to_owned(), json!(v)))
                .collect(),
            phase: Phase::Off,
            torch_on_for: 0.0,
            pierce_left: 0.0,
            volts: 0.0,
            offset: 0.0,
            arc: false,
            enable: false,
            up: 0.0,
            sheet_z,
        }
    }

    fn setting(&self, name: &str) -> f64 {
        self.settings
            .get(name)
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
    }

    /// Advances by `dt` seconds with the machine's torch and enable outputs and Z (machine mm).
    pub fn tick(&mut self, dt: f64, torch: bool, enable: bool, mz: f64) {
        self.up += dt;
        self.enable = enable;
        self.torch_on_for = if torch { self.torch_on_for + dt } else { 0.0 };
        // The correction lifts the torch (+ = up) on top of the machine's Z.
        let gap = (mz - self.sheet_z + self.offset).max(0.0);
        self.arc = self.torch_on_for >= ARC_DELAY && gap <= ARC_REACH;
        // A little ripple, so the display moves like a real arc.
        let ripple = (self.up * 37.0).sin() * 0.3;
        self.volts = if self.arc {
            VOLTS_BASE + VOLTS_PER_MM * gap + ripple
        } else {
            0.0
        };

        let was = self.phase;
        self.phase = match (self.arc, enable, was) {
            // End of cut while regulating: drive the correction back first.
            (false, _, Phase::Active | Phase::Hold | Phase::Retract)
                if self.offset.abs() > 1e-3 =>
            {
                Phase::Retract
            }
            (false, true, _) => Phase::WaitArc,
            (false, false, _) => Phase::Off,
            (true, false, Phase::Active | Phase::Hold) => Phase::Hold,
            (true, false, _) => Phase::Off, // cut without THC: passthrough
            (true, true, Phase::Active | Phase::Hold) => Phase::Active,
            (true, true, Phase::Pierce) if self.pierce_left <= 0.0 => Phase::Active,
            (true, true, Phase::Pierce) => Phase::Pierce,
            (true, true, _) => {
                self.pierce_left = self.setting("pierceDelayMs") / 1000.0;
                Phase::Pierce
            }
        };
        self.pierce_left -= dt;
        if self.phase == Phase::Active {
            let err = self.setting("targetVolts") - self.volts;
            if err.abs() > self.setting("deadbandVolts") {
                // Volts too low → arc too short → up (+). Speed limited like the stepper.
                let v = (err / VOLTS_PER_MM * self.setting("gain") * 10.0)
                    .clamp(-self.setting("maxSpeed"), self.setting("maxSpeed"));
                self.offset = (self.offset + v * dt)
                    .clamp(-self.setting("maxDownMm"), self.setting("maxOffsetMm"));
            }
        }
        if self.phase == Phase::Retract {
            let step = self.setting("maxSpeed") * dt;
            self.offset -= self.offset.clamp(-step, step);
        }
    }

    pub fn status(&self) -> String {
        // Names as in the firmware's texts.h (ST_OFF …).
        let (state, hold) = match self.phase {
            Phase::Off => (pick("AUS", "OFF"), ""),
            Phase::WaitArc => (pick("WARTE ARC", "WAIT ARC"), ""),
            Phase::Pierce => ("PIERCE", ""),
            Phase::Active => (pick("AKTIV", "ACTIVE"), ""),
            Phase::Hold => ("HOLD EN", "EN"),
            Phase::Retract => (pick("RUECKZUG", "RETRACT"), ""),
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
                    return Some(answer(Err(
                        pick("THC ist nicht aus", "THC is not off").into()
                    )));
                }
                let mut changes = Vec::new();
                for (k, v) in req
                    .iter()
                    .filter(|(k, _)| !matches!(k.as_str(), "cmd" | "id"))
                {
                    let Some(&(_, lo, hi)) = SETTABLE.iter().find(|(n, _, _)| n == k) else {
                        return Some(answer(Err(pick(
                            format!("{k} nicht einstellbar"),
                            format!("{k} cannot be set"),
                        ))));
                    };
                    match v.as_f64() {
                        // Like the firmware: the pierce delay is whole milliseconds.
                        Some(x) if (lo..=hi).contains(&x) => {
                            changes.push((
                                k.clone(),
                                if k == "pierceDelayMs" { x.round() } else { x },
                            ));
                        }
                        _ => {
                            return Some(answer(Err(pick(
                                format!("{k} außerhalb {lo} … {hi}"),
                                format!("{k} outside {lo} … {hi}"),
                            ))));
                        }
                    }
                }
                // All or nothing, like the firmware.
                for (k, x) in changes {
                    self.settings.insert(k, json!(x));
                }
                Some(answer(Ok(&self.settings)))
            }
            _ => Some(answer(Err(
                pick("unbekannter Befehl", "unknown command").into()
            ))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kerf_i18n::Lang;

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
        // 120 V wants about 2.8 mm of arc at 1.5 mm cut height: the correction lifts (+).
        assert!(t.offset > 0.5, "offset {}", t.offset);
        assert!((t.volts - 120.0).abs() < 2.0, "volts {}", t.volts);
        t.tick(0.1, true, false, cut_z);
        assert_eq!(t.phase, Phase::Hold);
        t.tick(0.1, true, true, cut_z);
        assert_eq!(
            t.phase,
            Phase::Active,
            "back from hold without a new pierce"
        );
        t.tick(0.1, false, false, cut_z);
        assert_eq!(t.phase, Phase::Retract);
        for _ in 0..50 {
            t.tick(0.1, false, false, cut_z);
        }
        assert_eq!(t.phase, Phase::Off);
        assert!(t.offset.abs() < 1e-3);
    }

    #[test]
    fn a_cut_without_enable_stays_off() {
        let mut t = Thc::default();
        for _ in 0..10 {
            t.tick(0.1, true, false, SHEET_Z + 1.5);
        }
        assert_eq!(t.phase, Phase::Off);
    }

    #[test]
    fn settings_only_while_off_and_in_range() {
        let mut t = Thc::default();
        let ok = t
            .request(r#"{"cmd":"set","id":1,"targetVolts":128.5}"#)
            .unwrap();
        assert!(ok.contains(r#""ok":1"#) && ok.contains("128.5"), "{ok}");
        let bad = t
            .request(r#"{"cmd":"set","id":2,"targetVolts":300,"gain":1}"#)
            .unwrap();
        assert!(bad.contains(r#""ok":0"#));
        assert_eq!(t.setting("gain"), 0.4, "all or nothing");
        let cal = t
            .request(r#"{"cmd":"set","id":3,"stepsPerMm":400}"#)
            .unwrap();
        assert!(cal.contains(r#""ok":0"#));
        t.tick(0.1, true, true, SHEET_Z + 1.0);
        let mut busy = |lang| {
            kerf_i18n::scoped(lang, || {
                t.request(r#"{"cmd":"set","id":4,"targetVolts":110}"#)
                    .unwrap()
            })
        };
        assert!(busy(Lang::De).contains("nicht aus"));
        assert!(busy(Lang::En).contains("is not off"));
    }

    #[test]
    fn state_in_the_device_language_codes_the_same() {
        let mut t = Thc::default();
        let status = |t: &Thc, lang| {
            let v: Value = serde_json::from_str(&kerf_i18n::scoped(lang, || t.status())).unwrap();
            (v["state"].clone(), v["code"].clone(), v["hold"].clone())
        };
        assert_eq!(status(&t, Lang::De), (json!("AUS"), json!(0), json!("")));
        assert_eq!(status(&t, Lang::En), (json!("OFF"), json!(0), json!("")));
        let cut_z = SHEET_Z + 1.5;
        for _ in 0..100 {
            t.tick(0.1, true, true, cut_z);
        }
        assert_eq!(status(&t, Lang::De), (json!("AKTIV"), json!(3), json!("")));
        assert_eq!(status(&t, Lang::En), (json!("ACTIVE"), json!(3), json!("")));
        t.tick(0.1, true, false, cut_z);
        assert_eq!(
            status(&t, Lang::De),
            (json!("HOLD EN"), json!(4), json!("EN"))
        );
        assert_eq!(
            status(&t, Lang::En),
            (json!("HOLD EN"), json!(4), json!("EN"))
        );
    }
}
