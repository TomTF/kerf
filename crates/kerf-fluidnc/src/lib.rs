//! FluidNC protocol support for Kerf.
//!
//! - [`message`]: classifies the lines FluidNC sends (`ok`, `error:N`, `ALARM:N`, `[MSG:…]`, status reports).
//! - [`status`]: parses status reports (`<Idle|MPos:…|FS:…>`) into [`MachineStatus`].
//! - [`client`]: WebSocket connection to FluidNC (real controller or `kerf-sim`).
//! - [`job`]: streams a job line by line, each line waiting for its `ok`.
//! - [`http`]: commands over HTTP, SD card upload, finding controllers in the network.

#[cfg(feature = "client")]
pub mod client;
#[cfg(feature = "client")]
pub mod http;
#[cfg(feature = "client")]
pub mod job;
pub mod message;
pub mod realtime;
pub mod status;

#[cfg(feature = "client")]
pub use client::{Connection, ConnectionError, Event};
pub use message::Message;
pub use realtime::Realtime;
pub use status::{MachineState, MachineStatus, Pins};
