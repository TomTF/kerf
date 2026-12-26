//! Plasma CAM for Kerf: part templates, cut table, toolpaths and G-code.
//!
//! Units are millimetres throughout. The web view uses this crate through `kerf-wasm`.

pub mod cam;
pub mod dxf;
pub mod ends;
pub mod gcode;
pub mod geom;
pub mod machine;
pub mod mesh;
pub mod model;
pub mod motion;
pub mod nest;
mod order;
mod route;
pub mod sketch;
pub mod sketches;
pub mod solid;
pub mod svg;
pub mod table;
pub mod templates;
pub mod text;
pub mod unfold;
pub mod work;

use geom::Contour;
pub use kerf_i18n::Lang;
pub use route::way_round;
use serde::{Deserialize, Serialize};

/// A part: one outline and the holes in it, in part coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Shape {
    pub outer: Contour,
    #[serde(default)]
    pub holes: Vec<Contour>,
}

/// A part on the sheet: rotated by `rot` degrees, its bounding box starting at (x, y).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Placement {
    pub shape: Shape,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub rot: f64,
    #[serde(default)]
    pub name: String,
}
