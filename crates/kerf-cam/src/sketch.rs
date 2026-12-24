//! Free sketch: lines and arcs drawn in the app become parts. The app sends the segments with
//! their end points; touching ends are joined into closed contours, nested contours become
//! holes, as in a DXF drawing.

use crate::dxf::{Import, Seg, sort_into_parts};
use crate::ends::close_up;
use serde::Deserialize;

/// A segment from `a` to `z`; `b` is the bulge (0 = line, tan(sweep/4), positive = CCW).
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct SketchSeg {
    pub a: [f64; 2],
    pub z: [f64; 2],
    #[serde(default)]
    pub b: f64,
}

/// The parts the segments form. Fails if no closed contour comes out.
pub fn shapes(segs: &[SketchSeg]) -> Result<Import, String> {
    let ok = |v: &[f64; 2]| v.iter().all(|c| c.is_finite());
    let pieces: Vec<Vec<Seg>> = segs
        .iter()
        .filter(|s| ok(&s.a) && ok(&s.z) && s.b.is_finite())
        .filter(|s| (s.z[0] - s.a[0]).hypot(s.z[1] - s.a[1]) > 1e-9)
        .map(|s| {
            vec![Seg {
                a: (s.a[0], s.a[1]),
                z: (s.z[0], s.z[1]),
                b: s.b,
            }]
        })
        .collect();
    let mut warnings = Vec::new();
    let mut contours = Vec::new();
    let open = close_up(pieces, &mut contours, &mut warnings).len();
    if open > 0 {
        warnings.push(if open == 1 {
            kerf_i18n::pick(
                "Ein offener Linienzug wird nicht geschnitten: seine Enden treffen sich nicht",
                "An open polyline is not cut: its ends do not meet",
            )
            .into()
        } else {
            kerf_i18n::pick(
                format!("{open} offene Linienzüge werden nicht geschnitten: ihre Enden treffen sich nicht"),
                format!("{open} open polylines are not cut: their ends do not meet"),
            )
        });
    }
    if contours.is_empty() {
        return Err(kerf_i18n::pick(
            "Noch keine geschlossene Form: die Linien müssen sich an den Enden treffen",
            "No closed shape yet: the lines must meet at their ends",
        )
        .into());
    }
    Ok(Import {
        parts: sort_into_parts(contours),
        warnings,
        unit: "mm".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(a: [f64; 2], z: [f64; 2]) -> SketchSeg {
        SketchSeg { a, z, b: 0.0 }
    }

    #[test]
    fn a_square_with_a_round_hole() {
        let mut s = vec![
            line([0.0, 0.0], [100.0, 0.0]),
            line([100.0, 0.0], [100.0, 50.0]),
            // Drawn the other way round: still joins.
            line([0.0, 50.0], [100.0, 50.0]),
            line([0.0, 50.0], [0.0, 0.0]),
        ];
        // Circle as two half arcs.
        s.push(SketchSeg {
            a: [40.0, 25.0],
            z: [60.0, 25.0],
            b: 1.0,
        });
        s.push(SketchSeg {
            a: [60.0, 25.0],
            z: [40.0, 25.0],
            b: 1.0,
        });
        let r = shapes(&s).unwrap();
        assert_eq!(r.parts.len(), 1);
        assert_eq!(r.parts[0].shape.holes.len(), 1);
        assert!((r.parts[0].shape.outer.area() - 5000.0).abs() < 1e-6);
        assert!(r.warnings.is_empty());
    }

    #[test]
    fn open_lines_are_reported() {
        let s = [
            line([0.0, 0.0], [10.0, 0.0]),
            line([10.0, 0.0], [10.0, 10.0]),
        ];
        assert!(shapes(&s).is_err());
    }
}
