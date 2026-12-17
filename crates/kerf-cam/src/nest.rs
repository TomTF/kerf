//! Automatic arrangement on the sheet: rows by height (shelf packing) with margin and gap.
//! Good enough for a handful of plates and rounds; parts can be moved by hand afterwards.

use crate::cam::placed;
use crate::{Placement, Shape};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub w: f64,
    pub h: f64,
    /// Distance from the sheet edge (mm).
    pub margin: f64,
    /// Distance between parts (mm); should exceed kerf plus lead-ins.
    pub gap: f64,
}

/// Returns the placements and the indices of the parts that did not fit.
pub fn arrange(
    shapes: &[(Shape, String)],
    sheet: &Sheet,
    rotate: bool,
) -> (Vec<Placement>, Vec<usize>) {
    let size = |s: &Shape, rot: f64| {
        let b = placed(
            s,
            &Placement {
                shape: s.clone(),
                x: 0.0,
                y: 0.0,
                rot,
                name: String::new(),
            },
        )
        .outer
        .bbox();
        (b.width(), b.height())
    };
    // Lay long parts flat: lower rows waste less.
    let mut items: Vec<(usize, f64, f64, f64)> = shapes
        .iter()
        .enumerate()
        .map(|(i, (s, _))| {
            let (w, h) = size(s, 0.0);
            if rotate && h > w {
                (i, 90.0, h, w)
            } else {
                (i, 0.0, w, h)
            }
        })
        .collect();
    items.sort_by(|a, b| b.3.total_cmp(&a.3));

    let (mut x, mut y, mut row_h) = (sheet.margin, sheet.margin, 0.0f64);
    let mut out = Vec::new();
    let mut left = Vec::new();
    for (i, rot, w, h) in items {
        if x + w > sheet.w - sheet.margin + 1e-9 && x > sheet.margin {
            x = sheet.margin;
            y += row_h + sheet.gap;
            row_h = 0.0;
        }
        if x + w > sheet.w - sheet.margin + 1e-9 || y + h > sheet.h - sheet.margin + 1e-9 {
            left.push(i);
            continue;
        }
        out.push(Placement {
            shape: shapes[i].0.clone(),
            x,
            y,
            rot,
            name: shapes[i].1.clone(),
        });
        x += w + sheet.gap;
        row_h = row_h.max(h);
    }
    (out, left)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::templates::Template;

    #[test]
    fn rows_and_overflow() {
        let sheet = Sheet {
            w: 300.0,
            h: 200.0,
            margin: 10.0,
            gap: 10.0,
        };
        let plate = Template::Rect {
            w: 100.0,
            h: 60.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        let shapes: Vec<_> = (0..7).map(|i| (plate.clone(), format!("P{i}"))).collect();
        let (placed, left) = arrange(&shapes, &sheet, false);
        // Two per row (a third would end at 330), rows at y = 10 and 80; a third row would end at 210.
        assert_eq!(placed.len(), 4);
        assert_eq!(left.len(), 3);
        for p in &placed {
            assert!(
                p.x >= 10.0
                    && p.y >= 10.0
                    && p.x + 100.0 <= 290.0 + 1e-9
                    && p.y + 60.0 <= 190.0 + 1e-9
            );
        }
    }

    #[test]
    fn turns_tall_parts() {
        let sheet = Sheet {
            w: 300.0,
            h: 100.0,
            margin: 0.0,
            gap: 0.0,
        };
        let tall = Template::Rect {
            w: 20.0,
            h: 250.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        let (placed, left) = arrange(&[(tall, String::new())], &sheet, true);
        assert!(left.is_empty());
        assert_eq!(placed[0].rot, 90.0);
    }
}
