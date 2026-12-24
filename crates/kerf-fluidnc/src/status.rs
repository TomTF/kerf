//! Status reports: `<Idle|MPos:1.000,2.000,3.000|FS:0,0|Pn:XY|WCO:0.000,0.000,0.000>`.
//!
//! FluidNC sends either `MPos` or `WPos`, and `WCO` (work coordinate offset) only every few reports.
//! [`MachineStatus::fill_positions`] completes the missing position from the last known `WCO`.

use serde::Serialize;
use std::str::FromStr;

/// Position of the X, Y and Z axes in millimetres. Further axes in a report are ignored.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize)]
pub struct Position {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl Position {
    fn sub(self, o: Self) -> Self {
        Self {
            x: self.x - o.x,
            y: self.y - o.y,
            z: self.z - o.z,
        }
    }
    fn add(self, o: Self) -> Self {
        Self {
            x: self.x + o.x,
            y: self.y + o.y,
            z: self.z + o.z,
        }
    }
}

impl FromStr for Position {
    type Err = StatusError;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let mut it = s.split(',').map(|v| v.trim().parse::<f64>());
        let mut next = || match it.next() {
            Some(Ok(v)) => Ok(v),
            _ => Err(StatusError::Field(s.to_owned())),
        };
        Ok(Self {
            x: next()?,
            y: next()?,
            z: next()?,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "code", rename_all = "camelCase")]
pub enum MachineState {
    Idle,
    Run,
    /// `Hold:0` = hold complete, `Hold:1` = decelerating.
    Hold(u8),
    Jog,
    Alarm,
    /// Safety door; the code tells the door phase.
    Door(u8),
    Check,
    Home,
    Sleep,
}

impl FromStr for MachineState {
    type Err = StatusError;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let (name, code) = match s.split_once(':') {
            Some((n, c)) => (
                n,
                c.parse::<u8>()
                    .map_err(|_| StatusError::State(s.to_owned()))?,
            ),
            None => (s, 0),
        };
        Ok(match name {
            "Idle" => Self::Idle,
            "Run" => Self::Run,
            "Hold" => Self::Hold(code),
            "Jog" => Self::Jog,
            "Alarm" => Self::Alarm,
            "Door" => Self::Door(code),
            "Check" => Self::Check,
            "Home" => Self::Home,
            "Sleep" => Self::Sleep,
            _ => return Err(StatusError::State(s.to_owned())),
        })
    }
}

/// Active input pins (`Pn:` field). A missing `Pn:` field means no pin is active.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pins {
    pub limit_x: bool,
    pub limit_y: bool,
    pub limit_z: bool,
    pub probe: bool,
    /// The second probe input (`toolsetter_pin`): the ohmic contact of the torch.
    pub toolsetter: bool,
    pub door: bool,
    pub hold: bool,
    pub reset: bool,
    pub cycle_start: bool,
}

impl Pins {
    fn parse(s: &str) -> Self {
        let mut p = Self::default();
        for c in s.chars() {
            match c {
                'X' => p.limit_x = true,
                'Y' => p.limit_y = true,
                'Z' => p.limit_z = true,
                'P' => p.probe = true,
                'T' => p.toolsetter = true,
                'D' => p.door = true,
                'H' => p.hold = true,
                'R' => p.reset = true,
                'S' => p.cycle_start = true,
                _ => {} // further axes / unknown pins are not relevant for Kerf
            }
        }
        p
    }
}

/// Feed, rapid and spindle overrides in percent (`Ov:` field).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Overrides {
    pub feed: u16,
    pub rapid: u16,
    pub spindle: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineStatus {
    pub state: MachineState,
    pub mpos: Option<Position>,
    pub wpos: Option<Position>,
    pub wco: Option<Position>,
    /// Current feed rate in mm/min.
    pub feed: f64,
    pub spindle: f64,
    pub pins: Pins,
    pub overrides: Option<Overrides>,
    /// Progress of a job running from the SD card (`SD:` field); absent otherwise.
    pub sd: Option<SdProgress>,
}

/// `SD:12.34,/sd/kerf-job.nc`: percent of the file read and its path.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SdProgress {
    pub percent: f64,
    pub file: String,
}

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum StatusError {
    #[error("not a status report: {0}")]
    NotAReport(String),
    #[error("unknown machine state: {0}")]
    State(String),
    #[error("malformed field: {0}")]
    Field(String),
}

impl MachineStatus {
    /// Parses one report line, with or without the surrounding `<` `>`.
    pub fn parse(line: &str) -> Result<Self, StatusError> {
        let inner = line
            .trim()
            .strip_prefix('<')
            .and_then(|s| s.strip_suffix('>'))
            .ok_or_else(|| StatusError::NotAReport(line.to_owned()))?;
        let mut fields = inner.split('|');
        let state = fields.next().unwrap_or_default().parse()?;
        let mut st = Self {
            state,
            mpos: None,
            wpos: None,
            wco: None,
            feed: 0.0,
            spindle: 0.0,
            pins: Pins::default(),
            overrides: None,
            sd: None,
        };
        for field in fields {
            let Some((key, val)) = field.split_once(':') else {
                continue;
            };
            match key {
                "MPos" => st.mpos = Some(val.parse()?),
                "WPos" => st.wpos = Some(val.parse()?),
                "WCO" => st.wco = Some(val.parse()?),
                "FS" | "F" => {
                    let mut it = val.split(',');
                    st.feed = parse_num(it.next(), field)?;
                    if let Some(s) = it.next() {
                        st.spindle = parse_num(Some(s), field)?;
                    }
                }
                "Pn" => st.pins = Pins::parse(val),
                "Ov" => {
                    let mut it = val.split(',');
                    let mut next = || parse_num(it.next(), field).map(|v| v as u16);
                    st.overrides = Some(Overrides {
                        feed: next()?,
                        rapid: next()?,
                        spindle: next()?,
                    });
                }
                "SD" => {
                    let (pct, file) = val.split_once(',').unwrap_or((val, ""));
                    st.sd = Some(SdProgress {
                        percent: parse_num(Some(pct), field)?,
                        file: file.to_owned(),
                    });
                }
                _ => {} // Bf, Ln, A, … not needed yet
            }
        }
        Ok(st)
    }

    /// Completes `mpos`/`wpos` using this report's `WCO`, else `last_wco`.
    /// Also fills `wco` itself, so every report carries the offset in effect.
    /// Returns the WCO in effect so the caller can keep it for the next report.
    pub fn fill_positions(&mut self, last_wco: Option<Position>) -> Option<Position> {
        let wco = self.wco.or(last_wco);
        self.wco = wco;
        if let Some(wco) = wco {
            match (self.mpos, self.wpos) {
                (Some(m), None) => self.wpos = Some(m.sub(wco)),
                (None, Some(w)) => self.mpos = Some(w.add(wco)),
                _ => {}
            }
        }
        wco
    }
}

fn parse_num(v: Option<&str>, field: &str) -> Result<f64, StatusError> {
    v.and_then(|s| s.trim().parse().ok())
        .ok_or_else(|| StatusError::Field(field.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Captured from the real Corgi (FluidNC v4.0.3) on 2026-12-17.
    const REAL: &str = "<Alarm|MPos:0.000,0.000,0.000|FS:0,0|Pn:XY|WCO:107.853,85.802,0.000>";

    #[test]
    fn parses_sd_progress() {
        let st =
            MachineStatus::parse("<Run|MPos:1,2,3|FS:2500,0|SD:42.50,/sd/kerf-job.nc>").unwrap();
        assert_eq!(
            st.sd,
            Some(SdProgress {
                percent: 42.5,
                file: "/sd/kerf-job.nc".into()
            })
        );
    }

    #[test]
    fn parses_real_report() {
        let mut s = MachineStatus::parse(REAL).unwrap();
        assert_eq!(s.state, MachineState::Alarm);
        assert!(s.pins.limit_x && s.pins.limit_y && !s.pins.limit_z);
        s.fill_positions(None);
        let w = s.wpos.unwrap();
        assert!((w.x + 107.853).abs() < 1e-9 && (w.y + 85.802).abs() < 1e-9);
    }

    #[test]
    fn substates_and_overrides() {
        let s = MachineStatus::parse("<Hold:1|WPos:1,2,3|FS:1500,1000|Ov:120,100,100>").unwrap();
        assert_eq!(s.state, MachineState::Hold(1));
        assert_eq!(s.feed, 1500.0);
        assert_eq!(
            s.overrides,
            Some(Overrides {
                feed: 120,
                rapid: 100,
                spindle: 100
            })
        );
    }

    #[test]
    fn keeps_last_wco() {
        let mut s = MachineStatus::parse("<Run|MPos:10,10,5|FS:100,0>").unwrap();
        let wco = s.fill_positions(Some(Position {
            x: 1.0,
            y: 2.0,
            z: 3.0,
        }));
        assert_eq!(
            wco,
            Some(Position {
                x: 1.0,
                y: 2.0,
                z: 3.0
            })
        );
        assert_eq!(
            s.wpos,
            Some(Position {
                x: 9.0,
                y: 8.0,
                z: 2.0
            })
        );
    }

    #[test]
    fn door_pins_and_other_states() {
        let s = MachineStatus::parse("<Door:1|MPos:0,0,0|Pn:PDHRS>").unwrap();
        assert_eq!(s.state, MachineState::Door(1));
        let p = s.pins;
        assert!(p.probe && p.door && p.hold && p.reset && p.cycle_start);
        assert!(!p.limit_x && !p.limit_y && !p.limit_z);
        for (text, state) in [
            ("Sleep", MachineState::Sleep),
            ("Check", MachineState::Check),
            ("Home", MachineState::Home),
            ("Hold", MachineState::Hold(0)),
        ] {
            let s = MachineStatus::parse(&format!("<{text}|MPos:0,0,0>")).unwrap();
            assert_eq!(s.state, state, "{text}");
        }
    }

    #[test]
    fn axes_beyond_z_are_ignored_but_fewer_are_an_error() {
        let s = MachineStatus::parse("<Idle|MPos:1,2,3,4>").unwrap();
        assert_eq!(
            s.mpos,
            Some(Position {
                x: 1.0,
                y: 2.0,
                z: 3.0
            })
        );
        assert!(matches!(
            MachineStatus::parse("<Idle|MPos:1,2>"),
            Err(StatusError::Field(_))
        ));
    }

    #[test]
    fn rejects_garbage() {
        assert!(matches!(
            MachineStatus::parse("ok"),
            Err(StatusError::NotAReport(_))
        ));
        assert!(matches!(
            MachineStatus::parse("<Dance|MPos:0,0,0>"),
            Err(StatusError::State(_))
        ));
        assert!(matches!(
            MachineStatus::parse("<Idle|MPos:0,x,0>"),
            Err(StatusError::Field(_))
        ));
    }
}
