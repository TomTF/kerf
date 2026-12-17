//! Messages of the THC WebSocket: flat JSON objects, flags as 0/1.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Process settings that may be changed over the network, with their allowed range.
/// Same table as `kRanges` in the firmware's `remote.cpp`; calibration stays at the knob.
pub const SETTABLE: &[(&str, f64, f64)] = &[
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

/// THC states as numbered in the firmware (`ThcState`).
pub mod state {
    pub const OFF: u8 = 0;
    pub const WAIT_ARC: u8 = 1;
    pub const PIERCE: u8 = 2;
    pub const ACTIVE: u8 = 3;
    pub const HOLD: u8 = 4;
    pub const RETRACT: u8 = 5;
}

/// One status report, as the UI gets it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThcStatus {
    /// Display name from the firmware, e.g. `AKTIV` or `HOLD EN`.
    pub state: String,
    pub code: u8,
    /// Hold reason (`EN`, `DIVE`, `ECKE`, `SPG`, `ADC`), empty when none.
    pub hold: String,
    /// Filtered arc voltage (V).
    pub volts: f64,
    /// Set point (V).
    pub target: f64,
    /// Current THC correction (mm, + = up).
    pub offset: f64,
    /// Enable input (M62/M63 P0) and arc-OK input.
    pub enable: bool,
    pub arc_ok: bool,
    pub adc_ok: bool,
    pub mux_fault: bool,
    /// Correction lost after a fault (mm): Z must be referenced again.
    pub lost: f64,
    pub rssi: i32,
}

/// Status as the firmware writes it (flags as numbers).
#[derive(Debug, Deserialize)]
struct RawStatus {
    state: String,
    code: u8,
    #[serde(default)]
    hold: String,
    volts: f64,
    target: f64,
    offset: f64,
    en: u8,
    arc: u8,
    adc: u8,
    mux: u8,
    #[serde(default)]
    lost: f64,
    #[serde(default)]
    rssi: i32,
}

/// Settings as sent by the THC: name → value (see [`SETTABLE`], plus read-only calibration).
pub type Settings = BTreeMap<String, f64>;

/// What arrives from the THC.
#[derive(Debug, Clone, PartialEq)]
pub enum Incoming {
    Status(ThcStatus),
    /// Answer to `get`/`set`; `Err` carries the THC's reason.
    Settings { id: i64, result: Result<Settings, String> },
}

pub fn parse(text: &str) -> Option<Incoming> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    match v.get("type")?.as_str()? {
        "status" => {
            let r: RawStatus = serde_json::from_value(v).ok()?;
            Some(Incoming::Status(ThcStatus {
                state: r.state,
                code: r.code,
                hold: r.hold,
                volts: r.volts,
                target: r.target,
                offset: r.offset,
                enable: r.en != 0,
                arc_ok: r.arc != 0,
                adc_ok: r.adc != 0,
                mux_fault: r.mux != 0,
                lost: r.lost,
                rssi: r.rssi,
            }))
        }
        "settings" => {
            let obj = v.as_object()?;
            let id = obj.get("id").and_then(serde_json::Value::as_i64).unwrap_or(-1);
            let ok = obj.get("ok").and_then(serde_json::Value::as_i64) == Some(1);
            let result = if ok {
                Ok(obj
                    .iter()
                    .filter(|(k, _)| !matches!(k.as_str(), "type" | "id" | "ok"))
                    .filter_map(|(k, v)| Some((k.clone(), v.as_f64()?)))
                    .collect())
            } else {
                Err(obj
                    .get("error")
                    .and_then(|e| e.as_str())
                    .unwrap_or("unbekannter Fehler")
                    .to_owned())
            };
            Some(Incoming::Settings { id, result })
        }
        _ => None,
    }
}

/// Checks values against [`SETTABLE`] before they go out; the THC checks again.
pub fn check(values: &Settings) -> Result<(), String> {
    if values.is_empty() {
        return Err("keine Werte".into());
    }
    for (k, v) in values {
        let Some(&(_, lo, hi)) = SETTABLE.iter().find(|(name, _, _)| name == k) else {
            return Err(format!("{k} ist über das Netz nicht einstellbar"));
        };
        if !v.is_finite() || *v < lo || *v > hi {
            return Err(format!("{k} = {v} liegt außerhalb {lo} … {hi}"));
        }
    }
    Ok(())
}

/// `{"cmd":"set","id":…,"targetVolts":…}` or `{"cmd":"get","id":…}`.
pub fn request(id: i64, values: Option<&Settings>) -> String {
    let mut obj = serde_json::Map::new();
    obj.insert("cmd".into(), (if values.is_some() { "set" } else { "get" }).into());
    obj.insert("id".into(), id.into());
    for (k, v) in values.into_iter().flatten() {
        obj.insert(k.clone(), (*v).into());
    }
    serde_json::Value::Object(obj).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_firmware_status() {
        // As written by remote.cpp formatStatus.
        let s = r#"{"type":"status","state":"HOLD EN","code":4,"hold":"EN","volts":118.4,"target":120.0,"offset":0.42,"en":0,"arc":1,"adc":1,"mux":0,"lost":0.00,"dvdt":3,"vxy":41.2,"rssi":-58,"up":123456}"#;
        let Some(Incoming::Status(st)) = parse(s) else { panic!() };
        assert_eq!(st.code, state::HOLD);
        assert!(!st.enable && st.arc_ok && st.adc_ok && !st.mux_fault);
        assert_eq!(st.hold, "EN");
    }

    #[test]
    fn reads_settings_answers() {
        let ok = r#"{"type":"settings","id":8,"ok":1,"targetVolts":128.5,"pierceDelayMs":500}"#;
        let Some(Incoming::Settings { id, result: Ok(s) }) = parse(ok) else { panic!() };
        assert_eq!(id, 8);
        assert_eq!(s["targetVolts"], 128.5);
        let err = r#"{"type":"settings","id":9,"ok":0,"error":"THC ist nicht aus"}"#;
        assert_eq!(
            parse(err),
            Some(Incoming::Settings { id: 9, result: Err("THC ist nicht aus".into()) })
        );
    }

    #[test]
    fn checks_and_writes_requests() {
        let mut v = Settings::new();
        v.insert("targetVolts".into(), 128.5);
        assert!(check(&v).is_ok());
        assert_eq!(request(3, Some(&v)), r#"{"cmd":"set","id":3,"targetVolts":128.5}"#);
        assert_eq!(request(4, None), r#"{"cmd":"get","id":4}"#);
        v.insert("stepsPerMm".into(), 800.0);
        assert!(check(&v).is_err());
        let mut bad = Settings::new();
        bad.insert("targetVolts".into(), 400.0);
        assert!(check(&bad).is_err());
    }
}
