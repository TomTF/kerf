//! FluidNC simulator for developing Kerf without the machine.
//!
//! [`machine`] and [`thc`] are the simulated devices, advanced in time steps, without any I/O:
//! the web view runs them as WebAssembly (`kerf-wasm`). [`server`] (feature `server`) serves them
//! like the Corgi controller over WebSocket and HTTP; the desktop app uses that.

pub mod gcode;
pub mod machine;
#[cfg(feature = "server")]
pub mod scripted;
#[cfg(feature = "server")]
pub mod server;
pub mod thc;

#[cfg(feature = "server")]
pub use server::Simulator;
