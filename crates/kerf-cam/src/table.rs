//! Cut table for the Powermax 45 SYNC, for the hand torch (bought) and the machine torch
//! (planned, Hardware-ToDo H7). Both use the same shielded 45 A cartridges, so the guide values
//! are the same for now.
//!
//! **Guide values, not checked against the operator manual yet** (Hardware-ToDo): every entry is
//! marked `checked: false`, and the app says so. Users can change entries and add their own.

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

const fn row(t: f64, feed: f64, delay: f64, kerf: f64, volts: f64) -> (f64, f64, f64, f64, f64) {
    (t, feed, delay, kerf, volts)
}

const MILD: &[(f64, f64, f64, f64, f64)] = &[
    row(1.5, 6500.0, 0.1, 1.3, 126.0),
    row(2.0, 5600.0, 0.2, 1.3, 126.0),
    row(3.0, 3800.0, 0.4, 1.4, 127.0),
    row(4.0, 2900.0, 0.5, 1.4, 128.0),
    row(5.0, 2300.0, 0.5, 1.5, 130.0),
    row(6.0, 1700.0, 0.6, 1.5, 131.0),
    row(8.0, 1150.0, 0.8, 1.6, 133.0),
    row(10.0, 820.0, 1.0, 1.7, 135.0),
    row(12.0, 560.0, 1.2, 1.8, 137.0),
];
const STAINLESS: &[(f64, f64, f64, f64, f64)] = &[
    row(1.5, 6000.0, 0.1, 1.3, 127.0),
    row(3.0, 3200.0, 0.4, 1.4, 129.0),
    row(6.0, 1300.0, 0.7, 1.6, 133.0),
    row(10.0, 600.0, 1.1, 1.8, 138.0),
];
const ALU: &[(f64, f64, f64, f64, f64)] = &[
    row(1.5, 7000.0, 0.1, 1.4, 130.0),
    row(3.0, 4200.0, 0.3, 1.5, 131.0),
    row(6.0, 1700.0, 0.6, 1.7, 135.0),
    row(10.0, 800.0, 1.0, 1.9, 140.0),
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
            for &(thickness, feed, pierce_delay, kerf, volts) in rows {
                out.push(CutParams {
                    torch: torch.into(),
                    material: material.into(),
                    thickness,
                    current: 45.0,
                    feed,
                    // Thicker sheet: pierce higher, the molten metal blows back further.
                    pierce_height: if thickness >= 8.0 { 4.5 } else { 3.8 },
                    pierce_delay,
                    cut_height: 1.5,
                    kerf,
                    volts,
                    checked: false,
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
        assert_eq!(t.len(), 34);
        for p in &t {
            assert!(p.pierce_height > p.cut_height && p.feed > 0.0 && p.kerf > 1.0 && !p.checked);
        }
    }
}
