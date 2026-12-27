//! A flat part from a photo ("Teil abfotografieren").
//!
//! The part lies on or beside a printed sheet with marks (`sheet`). `marks` finds them in the
//! photo, `camera` works out where the camera stood, `cut` tells the part from the paper and its
//! shadow, `outline` takes the part's edge in mm, `drawing` that of a line drawn by hand, and `fit` makes lines, arcs and circles of it.
//! No network and no model: plain geometry, the same
//! in the app and in the browser.

pub mod camera;
pub mod cut;
pub mod drawing;
pub mod fit;
pub mod marks;
pub mod outline;
pub mod photo;
pub mod picture;
pub mod sheet;

pub type P2 = [f64; 2];
