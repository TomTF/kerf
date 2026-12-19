//! Cut table for the Powermax 45 SYNC, for the machine torch and the hand torch (Hardware-ToDo H7).
//!
//! Values from the Hypertherm "Powermax45/65/85/105 SYNC Cut Charts Guide" 810500MU, revision 4,
//! pages 53, 55 and 56: Powermax45 SYNC, 45 A, air, cartridge 428895 / 428925, best-quality
//! speed and its arc voltage. The guide calls them a starting point, so a test cut still decides.
//! Thicker sheet than listed needs an edge start, which Kerf does not do, so those rows are left
//! out (mild steel 16–25 mm, stainless 16–20 mm, aluminium 12–16 mm). The hand torch has no chart of
//! its own in that guide; it gets the same values. Users can change entries and add their own.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CutParams {
    /// "Maschinenbrenner" or "Handbrenner".
    #[serde(default = "machine_torch")]
    pub torch: String,
    /// e.g. "Baustahl".
    pub material: String,
    /// Sheet thickness (mm).
    pub thickness: f64,
    /// Amps.
    pub current: f64,
    /// Cutting speed (mm/min).
    pub feed: f64,
    pub pierce_height: f64,
    /// Seconds.
    pub pierce_delay: f64,
    pub cut_height: f64,
    /// Kerf width (mm).
    pub kerf: f64,
    /// THC set point (V).
    pub volts: f64,
    /// Checked against the manual or a test cut.
    #[serde(default)]
    pub checked: bool,
}

/// One row of the chart: thickness, pierce height, pierce delay, speed, arc voltage, kerf.
type Row = (f64, f64, f64, f64, f64, f64);

/// Cut height (torch-to-work distance) is 3.2 mm on every row of the chart.
const CUT_HEIGHT: f64 = 3.2;

const MILD: &[Row] = &[
    (0.5, 3.8, 0.0, 8900.0, 137.0, 1.1),
    (1.0, 3.8, 0.1, 8900.0, 136.0, 0.8),
    (1.5, 3.8, 0.1, 8900.0, 137.0, 0.6),
    (2.0, 3.8, 0.2, 6700.0, 133.0, 0.6),
    (3.0, 3.8, 0.4, 3500.0, 137.0, 0.8),
    (4.0, 3.8, 0.4, 2300.0, 138.0, 1.0),
    (6.0, 3.8, 0.6, 1390.0, 140.0, 1.2),
    (8.0, 3.8, 0.7, 1000.0, 141.0, 1.3),
    (10.0, 3.8, 0.8, 780.0, 143.0, 1.4),
    (12.0, 3.8, 1.0, 540.0, 149.0, 1.6),
];
const STAINLESS: &[Row] = &[
    (0.5, 3.8, 0.0, 8900.0, 128.0, 1.0),
    (1.0, 3.8, 0.1, 8900.0, 136.0, 0.7),
    (1.5, 3.8, 0.1, 8900.0, 134.0, 0.4),
    (2.0, 3.8, 0.2, 5900.0, 136.0, 0.5),
    (3.0, 3.8, 0.4, 3100.0, 139.0, 0.9),
    (4.0, 3.8, 0.4, 2050.0, 139.0, 1.2),
    (6.0, 3.8, 0.6, 900.0, 143.0, 1.5),
    (8.0, 3.8, 0.7, 710.0, 144.0, 1.6),
    (10.0, 3.8, 0.8, 610.0, 146.0, 1.6),
    (12.0, 4.6, 1.0, 380.0, 149.0, 1.7),
];
const ALU: &[Row] = &[
    (1.0, 3.8, 0.0, 8300.0, 140.0, 1.5),
    (2.0, 3.8, 0.1, 6400.0, 139.0, 1.2),
    (3.0, 3.8, 0.1, 4400.0, 142.0, 1.1),
    (4.0, 3.8, 0.1, 3650.0, 143.0, 1.1),
    (6.0, 3.8, 0.2, 2050.0, 146.0, 1.0),
    (8.0, 3.8, 0.5, 1330.0, 147.0, 1.2),
    (10.0, 3.8, 0.8, 860.0, 148.0, 1.3),
];

fn machine_torch() -> String {
    TORCHES[0].into()
}

pub const TORCHES: [&str; 2] = ["Maschinenbrenner", "Handbrenner"];

/// The built-in table.
pub fn builtin() -> Vec<CutParams> {
    let mut out = Vec::new();
    for torch in TORCHES {
        for (material, rows) in [
            ("Baustahl", MILD),
            ("Edelstahl", STAINLESS),
            ("Aluminium", ALU),
        ] {
            for &(thickness, pierce_height, pierce_delay, feed, volts, kerf) in rows {
                out.push(CutParams {
                    torch: torch.into(),
                    material: material.into(),
                    thickness,
                    current: 45.0,
                    feed,
                    pierce_height,
                    pierce_delay,
                    cut_height: CUT_HEIGHT,
                    kerf,
                    volts,
                    checked: true,
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn plausible() {
        let t = super::builtin();
        assert_eq!(t.len(), 54);
        for p in &t {
            assert!(p.pierce_height > p.cut_height && p.feed > 0.0 && p.kerf > 0.3 && p.checked);
        }
    }
}
