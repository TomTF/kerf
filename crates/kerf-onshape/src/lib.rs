//! Onshape: the operator's documents, their Part Studios, and the shape of the parts in one.
//!
//! Only reads, only at `cad.onshape.com`, and only when asked: an Onshape account has a limited
//! number of calls a year (2,500 with a free one), so every answer says how many it took.
//! `read.rs` turns the answers into the models `kerf-cam` works out what can be cut from, the same
//! for every source. Without the feature `net` only that is here, for the web view.

#[cfg(feature = "net")]
mod net;
pub mod read;
#[cfg(feature = "net")]
pub use net::*;
