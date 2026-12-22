//! The cut values a job is planned with, and the chart of the built-in machine.
//!
//! The charts are data of the UI: one file per plasma source in `ui/src/lib/profile/sources` (the
//! README there says where the values come from). A job brings its row along, so the core needs no
//! chart; [`builtin`] reads the Powermax45 SYNC one for the tests.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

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

fn machine_torch() -> String {
    TORCHES[0].into()
}

fn standard_cartridge() -> String {
    CARTRIDGES[0].into()
}

pub const CARTRIDGES: [&str; 3] = ["Standard", "FineCut", "FineCut langsam"];

pub const TORCHES: [&str; 2] = ["Maschinenbrenner", "Handbrenner"];

/// One chart of a plasma source: what `columns` names per row, and what all rows share.
#[derive(Deserialize)]
struct Chart {
    consumable: String,
    columns: Vec<String>,
    rows: Vec<Vec<Value>>,
    #[serde(flatten)]
    same: Map<String, Value>,
}

#[derive(Deserialize)]
struct Source {
    torches: Vec<String>,
    tables: Vec<Chart>,
}

/// The chart of the Powermax45 SYNC.
///
/// # Panics
/// When the file does not fit; the tests read it.
#[must_use]
pub fn builtin() -> Vec<CutParams> {
    let text = include_str!("../../../ui/src/lib/profile/sources/powermax45-sync.json");
    let source: Source = serde_json::from_str(text).expect("powermax45-sync.json");
    let mut out = Vec::new();
    for torch in &source.torches {
        for t in &source.tables {
            for r in &t.rows {
                let mut row = t.same.clone();
                row.extend(t.columns.iter().cloned().zip(r.iter().cloned()));
                row.insert("torch".into(), torch.as_str().into());
                row.insert("cartridge".into(), t.consumable.as_str().into());
                row.insert("checked".into(), true.into());
                // No pierce at the edge: the torch fires at cut height and waits there.
                if !row.contains_key("pierceHeight") {
                    row.insert("pierceHeight".into(), row["cutHeight"].clone());
                }
                out.push(serde_json::from_value(row.into()).expect("powermax45-sync.json"));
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
