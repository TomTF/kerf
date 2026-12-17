//! Single-byte realtime commands (Grbl/FluidNC). They act immediately and bypass the line buffer.

/// A realtime command, sent as one byte outside the normal command stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Realtime {
    /// `?` request a status report.
    StatusReport,
    /// `!` feed hold: decelerate and pause.
    FeedHold,
    /// `~` cycle start / resume after a hold.
    CycleStart,
    /// Ctrl-X soft reset. Stops motion at once; motion lost during a cycle raises an alarm.
    Reset,
    /// `0x85` cancel a running jog.
    JogCancel,
}

impl Realtime {
    pub const fn byte(self) -> u8 {
        match self {
            Self::StatusReport => b'?',
            Self::FeedHold => b'!',
            Self::CycleStart => b'~',
            Self::Reset => 0x18,
            Self::JogCancel => 0x85,
        }
    }

    pub const fn from_byte(b: u8) -> Option<Self> {
        match b {
            b'?' => Some(Self::StatusReport),
            b'!' => Some(Self::FeedHold),
            b'~' => Some(Self::CycleStart),
            0x18 => Some(Self::Reset),
            0x85 => Some(Self::JogCancel),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_roundtrip() {
        for rt in [
            Realtime::StatusReport,
            Realtime::FeedHold,
            Realtime::CycleStart,
            Realtime::Reset,
            Realtime::JogCancel,
        ] {
            assert_eq!(Realtime::from_byte(rt.byte()), Some(rt));
        }
        assert_eq!(Realtime::from_byte(b'G'), None);
    }
}
