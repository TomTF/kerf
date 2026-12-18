//! Messages of the THC WebSocket: flat JSON objects, flags as 0/1.

use kerf_i18n::pick;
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
    /// Display name in the device language (`AKTIV` or `ACTIVE`, `HOLD EN`): for showing only.
    /// Decide on `code` and `hold`, which are the same in every language.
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
    Settings {
        id: i64,
        result: Result<Settings, String>,
    },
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
            let id = obj
                .get("id")
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(-1);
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

/// True for a message that claims to be a status, readable or not.
pub fn is_status(text: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(text)
        .is_ok_and(|v| v.get("type").and_then(serde_json::Value::as_str) == Some("status"))
}

/// Whether the THC's answer to a `set` shows the values asked for. The pierce delay is whole
/// milliseconds there.
pub fn confirmed(asked: &Settings, answer: &Settings) -> Result<(), String> {
    for (k, v) in asked {
        let tolerance = if k == "pierceDelayMs" {
            0.5
        } else {
            1e-6 * v.abs().max(1.0)
        };
        match answer.get(k) {
            Some(got) if (got - v).abs() <= tolerance => {}
            _ => {
                return Err(pick(
                    format!("THC hat {k} nicht übernommen"),
                    format!("THC did not accept {k}"),
                ));
            }
        }
    }
    Ok(())
}

/// Checks values against [`SETTABLE`] before they go out; the THC checks again.
pub fn check(values: &Settings) -> Result<(), String> {
    if values.is_empty() {
        return Err(pick("keine Werte", "no values").into());
    }
    for (k, v) in values {
        let Some(&(_, lo, hi)) = SETTABLE.iter().find(|(name, _, _)| name == k) else {
            return Err(pick(
                format!("{k} ist über das Netz nicht einstellbar"),
                format!("{k} cannot be set over the network"),
            ));
        };
        if !v.is_finite() || *v < lo || *v > hi {
            return Err(pick(
                format!("{k} = {v} liegt außerhalb {lo} … {hi}"),
                format!("{k} = {v} is outside {lo} … {hi}"),
            ));
        }
    }
    Ok(())
}

/// `{"cmd":"set","id":…,"targetVolts":…}` or `{"cmd":"get","id":…}`.
pub fn request(id: i64, values: Option<&Settings>) -> String {
    let mut obj = serde_json::Map::new();
    obj.insert(
        "cmd".into(),
        (if values.is_some() { "set" } else { "get" }).into(),
    );
    obj.insert("id".into(), id.into());
    for (k, v) in values.into_iter().flatten() {
        obj.insert(k.clone(), (*v).into());
    }
    serde_json::Value::Object(obj).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::client::ThcError;
    use kerf_i18n::{Lang, scoped};

    #[test]
    fn messages_in_the_set_language() {
        let values: Settings = [("targetVolts".to_string(), 999.0)].into();
        let err = |lang| scoped(lang, || check(&values).unwrap_err());
        assert!(
            err(Lang::De).ends_with(" liegt außerhalb 50 … 220"),
            "{}",
            err(Lang::De)
        );
        assert!(
            err(Lang::En).ends_with(" is outside 50 … 220"),
            "{}",
            err(Lang::En)
        );
        let closed = |lang| scoped(lang, || ThcError::Closed.to_string());
        assert_eq!(closed(Lang::De), "Verbindung zum THC getrennt");
        assert_eq!(closed(Lang::En), "Connection to the THC lost");
    }

    #[test]
    fn reads_firmware_status() {
        // As written by remote.cpp formatStatus.
        let s = r#"{"type":"status","state":"HOLD EN","code":4,"hold":"EN","volts":118.4,"target":120.0,"offset":0.42,"en":0,"arc":1,"adc":1,"mux":0,"lost":0.00,"dvdt":3,"vxy":41.2,"rssi":-58,"up":123456}"#;
        let Some(Incoming::Status(st)) = parse(s) else {
            panic!()
        };
        assert_eq!(st.code, state::HOLD);
        assert!(!st.enable && st.arc_ok && st.adc_ok && !st.mux_fault);
        assert_eq!(st.hold, "EN");
    }

    #[test]
    fn reads_settings_answers() {
        let ok = r#"{"type":"settings","id":8,"ok":1,"targetVolts":128.5,"pierceDelayMs":500}"#;
        let Some(Incoming::Settings { id, result: Ok(s) }) = parse(ok) else {
            panic!()
        };
        assert_eq!(id, 8);
        assert_eq!(s["targetVolts"], 128.5);
        let err = r#"{"type":"settings","id":9,"ok":0,"error":"THC ist nicht aus"}"#;
        assert_eq!(
            parse(err),
            Some(Incoming::Settings {
                id: 9,
                result: Err("THC ist nicht aus".into())
            })
        );
    }

    #[test]
    fn checks_and_writes_requests() {
        let mut v = Settings::new();
        v.insert("targetVolts".into(), 128.5);
        assert!(check(&v).is_ok());
        assert_eq!(
            request(3, Some(&v)),
            r#"{"cmd":"set","id":3,"targetVolts":128.5}"#
        );
        assert_eq!(request(4, None), r#"{"cmd":"get","id":4}"#);
        v.insert("stepsPerMm".into(), 800.0);
        assert!(check(&v).is_err());
        let mut bad = Settings::new();
        bad.insert("targetVolts".into(), 400.0);
        assert!(check(&bad).is_err());
    }

    #[test]
    fn check_edges() {
        let one = |v: f64| Settings::from([("targetVolts".to_owned(), v)]);
        assert!(
            check(&one(50.0)).is_ok() && check(&one(220.0)).is_ok(),
            "inclusive"
        );
        assert!(check(&one(49.99)).is_err());
        assert!(check(&one(f64::NAN)).is_err());
        assert!(check(&one(f64::INFINITY)).is_err());
        assert!(check(&Settings::new()).is_err());
    }

    /// A firmware without `mux` (or with a flag as `true`) is not read with a made-up value.
    #[test]
    fn status_with_a_missing_field_is_not_read() {
        let no_mux = r#"{"type":"status","state":"AKTIV","code":3,"volts":120,"target":120,"offset":0,"en":1,"arc":1,"adc":1}"#;
        assert_eq!(parse(no_mux), None);
        assert!(is_status(no_mux));
        let bool_adc = r#"{"type":"status","state":"AUS","code":0,"volts":0,"target":120,"offset":0,"en":0,"arc":0,"adc":true,"mux":0}"#;
        assert_eq!(parse(bool_adc), None);
        assert!(!is_status(r#"{"type":"settings","id":1,"ok":1}"#));
    }

    #[test]
    fn set_is_confirmed_only_with_the_new_values() {
        let asked = Settings::from([
            ("targetVolts".to_owned(), 128.5),
            ("pierceDelayMs".to_owned(), 499.6),
        ]);
        let mut answer = Settings::from([
            ("targetVolts".to_owned(), 128.5),
            ("pierceDelayMs".to_owned(), 500.0),
            ("gain".to_owned(), 0.4),
        ]);
        assert!(confirmed(&asked, &answer).is_ok());
        answer.insert("targetVolts".into(), 120.0);
        assert_eq!(
            confirmed(&asked, &answer),
            Err("THC hat targetVolts nicht übernommen".into())
        );
        answer.remove("targetVolts");
        assert!(confirmed(&asked, &answer).is_err());
    }
}
