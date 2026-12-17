//! Classification of the lines FluidNC sends.

use crate::status::{MachineStatus, StatusError};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum Message {
    Status(MachineStatus),
    Ok,
    /// `error:N`: the last command was rejected.
    Error(u16),
    /// `ALARM:N`: the controller is locked until unlocked (`$X`) or homed.
    Alarm(u16),
    /// `[MSG:…]` text, e.g. `[MSG:ERR: …]` or info lines.
    Info(String),
    /// `[GC:…]` active G-code modal state.
    GcodeState(String),
    /// Anything else (startup banner, `$` setting listings, …).
    Other(String),
}

impl Message {
    pub fn parse(line: &str) -> Result<Self, StatusError> {
        let line = line.trim();
        if line.starts_with('<') {
            return MachineStatus::parse(line).map(Self::Status);
        }
        if line == "ok" {
            return Ok(Self::Ok);
        }
        if let Some(code) = line.strip_prefix("error:").and_then(|c| c.parse().ok()) {
            return Ok(Self::Error(code));
        }
        if let Some(code) = line.strip_prefix("ALARM:").and_then(|c| c.parse().ok()) {
            return Ok(Self::Alarm(code));
        }
        if let Some(inner) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            if let Some(text) = inner.strip_prefix("MSG:") {
                return Ok(Self::Info(text.trim().to_owned()));
            }
            if let Some(gc) = inner.strip_prefix("GC:") {
                return Ok(Self::GcodeState(gc.to_owned()));
            }
        }
        Ok(Self::Other(line.to_owned()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_lines() {
        assert_eq!(Message::parse("ok").unwrap(), Message::Ok);
        assert_eq!(Message::parse("error:20").unwrap(), Message::Error(20));
        assert_eq!(Message::parse("ALARM:8").unwrap(), Message::Alarm(8));
        assert_eq!(
            Message::parse("[MSG:Machine: CNC-Plasma 1000x1500]").unwrap(),
            Message::Info("Machine: CNC-Plasma 1000x1500".into())
        );
        assert_eq!(
            Message::parse("[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0]\n").unwrap(),
            Message::GcodeState("G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0".into())
        );
        assert!(matches!(
            Message::parse("<Idle|MPos:0,0,0>").unwrap(),
            Message::Status(_)
        ));
        assert_eq!(
            Message::parse("Grbl 3.0").unwrap(),
            Message::Other("Grbl 3.0".into())
        );
    }
}
