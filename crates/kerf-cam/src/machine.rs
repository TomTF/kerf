//! What the CAM has to know about the machine: its rates and accelerations for the time estimate
//! and the feed cap, and whether a THC has to be switched. The UI's machine profile
//! (`ui/src/lib/profile`) hands it over with every job; without one it is the machine Kerf was
//! built for (template `corgi-powermax45.json`, a test compares the two).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Machine {
    /// Rapid rate of X and Y (mm/min), the slower axis for both: `max_rate_mm_per_min`. FluidNC
    /// caps every move at it, so a cut feed above it would only be a number on paper.
    pub rate_xy: f64,
    /// Rapid rate of Z (mm/min).
    pub rate_z: f64,
    /// Acceleration of X and Y (mm/s²), the slower axis for both: `acceleration_mm_per_sec2`.
    pub accel_xy: f64,
    pub accel_z: f64,
    /// `junction_deviation_mm`: how fast the planner takes a corner.
    pub junction_deviation: f64,
    /// A THC follows the sheet: `M62`/`M63` around the contours and its set point in the head.
    pub thc: bool,
    /// The digital output that enables it (`M62 P…`).
    pub thc_output: u8,
}

impl Default for Machine {
    fn default() -> Self {
        // X, the long axis with two motors, is the slower one (Y: 10000 mm/min, 500 mm/s²).
        Self {
            rate_xy: 8000.0,
            rate_z: 2500.0,
            accel_xy: 400.0,
            accel_z: 250.0,
            junction_deviation: 0.01,
            thc: true,
            thc_output: 0,
        }
    }
}

impl Machine {
    /// True if every number can be computed with (a rate or acceleration of 0 never arrives).
    pub fn usable(&self) -> bool {
        [
            self.rate_xy,
            self.rate_z,
            self.accel_xy,
            self.accel_z,
            self.junction_deviation,
        ]
        .iter()
        .all(|v| v.is_finite() && *v > 0.0)
    }

    /// Highest rate per axis (mm/s).
    pub(crate) fn max_rate(&self) -> [f64; 3] {
        [self.rate_xy / 60.0, self.rate_xy / 60.0, self.rate_z / 60.0]
    }

    /// Acceleration per axis (mm/s²).
    pub(crate) fn max_accel(&self) -> [f64; 3] {
        [self.accel_xy, self.accel_xy, self.accel_z]
    }
}
