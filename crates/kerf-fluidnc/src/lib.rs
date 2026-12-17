//! FluidNC protocol support for Kerf.
//!
//! - [`message`]: classifies the lines FluidNC sends (`ok`, `error:N`, `ALARM:N`, `[MSG:…]`, status reports).
//! - [`status`]: parses status reports (`<Idle|MPos:…|FS:…>`) into [`MachineStatus`].
//! - [`client`]: WebSocket connection to FluidNC (real controller or `kerf-sim`).

pub mod client;
pub mod message;
pub mod realtime;
pub mod status;

pub use client::{Connection, ConnectionError, Event};
pub use message::Message;
pub use realtime::Realtime;
pub use status::{MachineState, MachineStatus, Pins};
