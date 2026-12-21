//! Cut table for the Powermax 45 SYNC, for the machine torch and the hand torch (Hardware-ToDo H7).
//!
//! Values from the Hypertherm "Powermax45/65/85/105 SYNC Cut Charts Guide" 810500MU, revision 4,
//! pages 53, 55 and 56: Powermax45 SYNC, 45 A, air, cartridge 428895 / 428925, best-quality
//! speed and its arc voltage. The guide calls them a starting point, so a test cut still decides.
//! Thicker sheet (mild steel 16–25 mm, stainless 16–20 mm, aluminium 12–16 mm) is in the chart with
//! "Edge Start": the torch cannot pierce it and has to start at the sheet edge. Those rows carry
//! `edge_start`: Kerf plans them with a lead-in from the sheet edge and start holes or outlines
//! only for the holes (cam.rs, Entwurf Kanten-Anschnitt). The hand torch has no chart of its own in that guide; it gets the same values. Users can
//! change entries and add their own.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CutParams {
    /// "Maschinenbrenner" or "Handbrenner".
    #[serde(default = "machine_torch")]
    pub torch: String,
    /// "Standard" (cartridge 428925), "FineCut" (cartridge 428926, High Speed chart) or
    /// "FineCut langsam" (same FineCut cartridge, Low Speed chart).
    /// Saved data without it is the standard cartridge.
    #[serde(default = "standard_cartridge")]
    pub cartridge: String,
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
    /// Too thick to pierce: the cut has to start at the sheet edge (chart: "Edge Start"). Then
    /// `pierce_delay` is the wait at the edge and `pierce_height` equals `cut_height`.
    #[serde(default)]
    pub edge_start: bool,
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
/// Edge start rows: thickness, speed, arc voltage, kerf, and the wait at the edge (seconds).
///
/// The chart gives no wait for an edge start. It is the chart's own pierce delay carried on: for
/// steel and stainless it rises in a straight line from 6 to 12 mm (0.6, 0.7, 0.8, 1.0 s, about
/// 0.065 s per mm), giving 1.2 / 1.5 / 1.8 s at 16 / 20 / 25 mm; aluminium rises 0.15 s per mm
/// (0.2, 0.5, 0.8 s at 6 to 10 mm), giving 1.1 / 1.7 s at 12 / 16 mm. At the edge the arc only has
/// to get through the edge, not through solid sheet, so these err on the safe side. Guide values
/// (Entwurf Kanten-Anschnitt, 21.12.2026): a test cut sets them.
type EdgeRow = (f64, f64, f64, f64, f64);
const MILD_EDGE: &[EdgeRow] = &[
    (16.0, 325.0, 153.0, 1.6, 1.2),
    (20.0, 170.0, 160.0, 2.0, 1.5),
    (25.0, 110.0, 166.0, 2.2, 1.8),
];
const STAINLESS_EDGE: &[EdgeRow] = &[
    (16.0, 250.0, 152.0, 1.7, 1.2),
    (20.0, 160.0, 157.0, 2.0, 1.5),
];
const ALU_EDGE: &[EdgeRow] = &[
    (12.0, 620.0, 153.0, 1.2, 1.1),
    (16.0, 350.0, 159.0, 1.1, 1.7),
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

fn standard_cartridge() -> String {
    CARTRIDGES[0].into()
}

pub const CARTRIDGES: [&str; 3] = ["Standard", "FineCut", "FineCut langsam"];

/// One row of a FineCut chart: thickness, current, cut height, pierce height, pierce delay,
/// speed, arc voltage, kerf.
type FineRow = (f64, f64, f64, f64, f64, f64, f64, f64);

const FINE_MILD_FAST: &[FineRow] = &[
    (0.5, 40.0, 3.5, 3.5, 0.0, 8900.0, 90.0, 0.9),
    (0.6, 40.0, 3.5, 3.5, 0.0, 8900.0, 91.0, 0.8),
    (0.8, 40.0, 3.5, 3.5, 0.0, 8900.0, 91.0, 0.7),
    (1.0, 40.0, 3.5, 3.5, 0.0, 8900.0, 91.0, 0.6),
    (1.5, 45.0, 3.5, 3.5, 0.2, 6500.0, 87.0, 0.7),
    (2.0, 45.0, 3.5, 3.5, 0.3, 5200.0, 89.0, 0.6),
    (3.0, 45.0, 3.5, 3.5, 0.4, 2750.0, 87.0, 0.8),
    (4.0, 45.0, 3.5, 3.5, 0.6, 2250.0, 91.0, 0.6),
];
const FINE_MILD_SLOW: &[FineRow] = &[
    (0.5, 30.0, 3.5, 3.5, 0.0, 3800.0, 96.0, 1.0),
    (0.6, 30.0, 3.5, 3.5, 0.0, 3800.0, 95.0, 1.0),
    (0.8, 35.0, 3.5, 3.5, 0.0, 3800.0, 93.0, 1.0),
    (1.0, 40.0, 3.5, 3.5, 0.0, 3800.0, 93.0, 1.0),
    (1.5, 40.0, 3.5, 3.5, 0.2, 3800.0, 89.0, 0.9),
    (2.0, 40.0, 3.5, 3.5, 0.3, 2370.0, 91.0, 1.1),
    (3.0, 45.0, 3.5, 3.5, 0.4, 2750.0, 87.0, 0.8),
    (4.0, 45.0, 3.5, 3.5, 0.6, 2250.0, 91.0, 0.6),
];
const FINE_STAINLESS_FAST: &[FineRow] = &[
    (0.5, 40.0, 0.5, 3.5, 0.0, 8900.0, 69.0, 0.6),
    (0.6, 40.0, 0.5, 3.5, 0.0, 8900.0, 63.0, 0.6),
    (0.8, 40.0, 0.5, 3.5, 0.0, 8900.0, 64.0, 0.5),
    (1.0, 40.0, 0.5, 3.5, 0.1, 8900.0, 64.0, 0.3),
    (1.5, 45.0, 0.5, 3.5, 0.3, 6300.0, 62.0, 0.4),
    (2.0, 45.0, 0.5, 3.5, 0.4, 4800.0, 61.0, 0.4),
    (3.0, 45.0, 0.5, 3.5, 0.5, 2550.0, 66.0, 0.7),
    (4.0, 45.0, 0.5, 3.5, 0.7, 1050.0, 73.0, 1.2),
];
const FINE_STAINLESS_SLOW: &[FineRow] = &[
    (0.5, 30.0, 0.5, 3.5, 0.0, 3800.0, 74.0, 0.8),
    (0.6, 30.0, 0.5, 3.5, 0.0, 3800.0, 71.0, 0.7),
    (0.8, 30.0, 0.5, 3.5, 0.0, 3800.0, 68.0, 0.6),
    (1.0, 40.0, 0.5, 3.5, 0.1, 3800.0, 68.0, 0.6),
    (1.5, 40.0, 0.5, 3.5, 0.3, 3600.0, 65.0, 0.5),
    (2.0, 40.0, 0.5, 3.5, 0.4, 2850.0, 64.0, 0.5),
    (3.0, 45.0, 0.5, 3.5, 0.5, 2550.0, 66.0, 0.7),
    (4.0, 45.0, 0.5, 3.5, 0.7, 1050.0, 73.0, 1.2),
];

pub const TORCHES: [&str; 2] = ["Maschinenbrenner", "Handbrenner"];

/// The built-in table.
pub fn builtin() -> Vec<CutParams> {
    let mut out = Vec::new();
    for torch in TORCHES {
        for (material, rows, edge) in [
            ("Baustahl", MILD, MILD_EDGE),
            ("Edelstahl", STAINLESS, STAINLESS_EDGE),
            ("Aluminium", ALU, ALU_EDGE),
        ] {
            for &(thickness, pierce_height, pierce_delay, feed, volts, kerf) in rows {
                out.push(CutParams {
                    torch: torch.into(),
                    cartridge: CARTRIDGES[0].into(),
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
                    edge_start: false,
                });
            }
            for &(thickness, feed, volts, kerf, wait) in edge {
                out.push(CutParams {
                    torch: torch.into(),
                    cartridge: CARTRIDGES[0].into(),
                    material: material.into(),
                    thickness,
                    current: 45.0,
                    feed,
                    // No pierce: the torch fires at cut height over the edge and waits there
                    // (`pierce_delay` is that wait).
                    pierce_height: CUT_HEIGHT,
                    pierce_delay: wait,
                    cut_height: CUT_HEIGHT,
                    kerf,
                    volts,
                    checked: true,
                    edge_start: true,
                });
            }
        }
        for (cartridge, material, rows) in [
            ("FineCut", "Baustahl", FINE_MILD_FAST),
            ("FineCut langsam", "Baustahl", FINE_MILD_SLOW),
            ("FineCut", "Edelstahl", FINE_STAINLESS_FAST),
            ("FineCut langsam", "Edelstahl", FINE_STAINLESS_SLOW),
        ] {
            for &(thickness, current, cut_height, pierce_height, pierce_delay, feed, volts, kerf) in
                rows
            {
                out.push(CutParams {
                    torch: torch.into(),
                    cartridge: cartridge.into(),
                    material: material.into(),
                    thickness,
                    current,
                    feed,
                    pierce_height,
                    pierce_delay,
                    cut_height,
                    kerf,
                    volts,
                    checked: true,
                    edge_start: false,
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
        assert_eq!(t.len(), 54 + 2 * 7 + 2 * 32);
        for p in &t {
            assert!(p.pierce_height >= p.cut_height && p.feed > 0.0 && p.kerf > 0.2 && p.checked);
            if p.cartridge == "Standard" && !p.edge_start {
                assert!(p.pierce_height > p.cut_height && p.kerf > 0.3 && p.current == 45.0);
            }
        }
    }

    #[test]
    fn finecut_rows_only_for_thin_steel() {
        let t = super::builtin();
        let fine: Vec<_> = t.iter().filter(|p| p.cartridge != "Standard").collect();
        assert_eq!(fine.len(), 64);
        assert!(
            fine.iter()
                .all(|p| p.material != "Aluminium" && p.thickness <= 4.0)
        );
        let r = fine
            .iter()
            .find(|p| {
                p.cartridge == "FineCut langsam" && p.material == "Edelstahl" && p.thickness == 0.8
            })
            .unwrap();
        assert_eq!(
            (r.current, r.feed, r.volts, r.kerf, r.cut_height),
            (30.0, 3800.0, 68.0, 0.6, 0.5)
        );
    }

    #[test]
    fn thick_sheet_is_edge_start() {
        let t = super::builtin();
        let edge: Vec<_> = t.iter().filter(|p| p.edge_start).collect();
        assert_eq!(edge.len(), 2 * 7);
        let r = t
            .iter()
            .find(|p| {
                p.torch == "Maschinenbrenner" && p.material == "Baustahl" && p.thickness == 25.0
            })
            .unwrap();
        assert!(r.edge_start);
        assert_eq!((r.feed, r.volts, r.kerf), (110.0, 166.0, 2.2));
        // 12 mm steel is still pierced, 12 mm aluminium is not.
        assert!(
            t.iter()
                .any(|p| p.material == "Baustahl" && p.thickness == 12.0 && !p.edge_start)
        );
        assert!(
            t.iter()
                .any(|p| p.material == "Aluminium" && p.thickness == 12.0 && p.edge_start)
        );
    }

    #[test]
    fn saved_data_without_cartridge_is_standard() {
        let mut v = serde_json::to_value(&super::builtin()[0]).unwrap();
        v.as_object_mut().unwrap().remove("cartridge");
        let p: super::CutParams = serde_json::from_value(v).unwrap();
        assert_eq!(p.cartridge, "Standard");
    }
}
