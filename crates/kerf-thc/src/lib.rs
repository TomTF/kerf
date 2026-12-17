//! The torch height controller (THC) over Wi-Fi.
//!
//! The THC firmware (`THC/firmware`, `include/remote.h`) serves a WebSocket on port 81
//! (`ws://thc-plasma.local:81/`). It sends a status ten times a second and answers
//! `get`/`set` requests with all process settings. Settings are only accepted while the
//! THC is off (no cut running); the answer says why when not.
//!
//! [`protocol`] holds the messages, [`client`] the connection.

pub mod client;
pub mod protocol;

pub use client::{ThcClient, ThcError};
pub use protocol::{Settings, ThcStatus};
