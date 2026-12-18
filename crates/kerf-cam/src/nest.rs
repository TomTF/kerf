//! Automatic arrangement on the sheet: rows by height (shelf packing) with margin and gap.
//! Good enough for a handful of plates and rounds; parts can be moved by hand afterwards.
//! A sheet of any shape (a measured rest piece) is a polygon: the same rows, each part slid along
//! its row until it lies inside the polygon and at least the margin from its edge.
//! A sheet that was cut already keeps its cut areas as rectangles no new part may overlap
//! (`arrange_around`, Design-Konzept section 4).

use crate::cam::placed;
use crate::geom::{Contour, point_on};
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

/// Steps (mm) a part slides along its row, and a row up, on a polygon sheet.
const SLIDE: f64 = 5.0;

/// A part as a polygon at one rotation: its points with the bounding box starting at (0, 0).
struct Outline {
    pts: Vec<(f64, f64)>,
    w: f64,
    h: f64,
}

fn outline_of(s: &Shape, rot: f64) -> Outline {
    let c = placed(
        s,
        &Placement {
            shape: s.clone(),
            x: 0.0,
            y: 0.0,
            rot,
            name: String::new(),
        },
    )
    .outer;
    let b = c.bbox();
    Outline {
        pts: polygon_points(&c),
        w: b.width(),
        h: b.height(),
    }
}

/// The contour as a polygon: arcs in steps of at most 5°, so a chord lies at most 0.4 ‰ of the
/// radius inside its arc.
fn polygon_points(c: &Contour) -> Vec<(f64, f64)> {
    let n = c.verts.len();
    let mut out = Vec::new();
    for (i, a) in c.verts.iter().enumerate() {
        out.push((a.x, a.y));
        if a.b != 0.0 {
            let b = c.verts[(i + 1) % n];
            let sweep = (4.0 * a.b.atan()).abs().to_degrees();
            let k = (sweep / 5.0).ceil().max(2.0) as usize;
            out.extend((1..k).map(|j| point_on(*a, b, j as f64 / k as f64)));
        }
    }
    out
}

/// Even-odd test: `p` lies inside the polygon (either direction).
fn inside_polygon(p: (f64, f64), poly: &[(f64, f64)]) -> bool {
    let mut inside = false;
    let mut j = poly.len() - 1;
    for (i, &a) in poly.iter().enumerate() {
        let b = poly[j];
        if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
            inside = !inside;
        }
        j = i;
    }
    inside
}

fn cross(o: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    (a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0)
}

fn point_seg_dist(p: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let l2 = dx * dx + dy * dy;
    let t = if l2 == 0.0 {
        0.0
    } else {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / l2).clamp(0.0, 1.0)
    };
    (p.0 - a.0 - dx * t).hypot(p.1 - a.1 - dy * t)
}

/// Shortest distance between the segments a–b and c–d; 0 when they cross.
fn seg_dist(a: (f64, f64), b: (f64, f64), c: (f64, f64), d: (f64, f64)) -> f64 {
    let (d1, d2) = (cross(c, d, a), cross(c, d, b));
    let (d3, d4) = (cross(a, b, c), cross(a, b, d));
    if ((d1 > 0.0) != (d2 > 0.0)) && ((d3 > 0.0) != (d4 > 0.0)) && d1 != 0.0 && d3 != 0.0 {
        return 0.0;
    }
    point_seg_dist(a, c, d)
        .min(point_seg_dist(b, c, d))
        .min(point_seg_dist(c, a, b))
        .min(point_seg_dist(d, a, b))
}

/// The part's polygon, moved by (x, y), lies inside `poly` and at least `margin` from its edges.
fn fits(part: &[(f64, f64)], x: f64, y: f64, poly: &[(f64, f64)], margin: f64) -> bool {
    let at = |i: usize| {
        let p = part[i % part.len()];
        (p.0 + x, p.1 + y)
    };
    if !(0..part.len()).all(|i| inside_polygon(at(i), poly)) {
        return false;
    }
    let need = margin.max(1e-9) - 1e-9;
    (0..part.len()).all(|i| {
        let (a, b) = (at(i), at(i + 1));
        (0..poly.len()).all(|k| seg_dist(a, b, poly[k], poly[(k + 1) % poly.len()]) >= need)
    })
}

/// Like `arrange`, on a sheet shaped as the polygon `outline` (sheet coordinates); `sheet.w` and
/// `sheet.h` are not used. Each row starts at the polygon's left and lowest point inside the
/// margin; a part slides right along its row until it fits, and a row slides up while it is
/// empty. A part that does not fit at its flat rotation tries the other one.
pub fn arrange_in(
    shapes: &[(Shape, String)],
    sheet: &Sheet,
    outline: &[[f64; 2]],
    rotate: bool,
) -> (Vec<Placement>, Vec<usize>) {
    slide_in(shapes, sheet, outline, &[], rotate, false)
}

/// An area of the sheet that is cut already (sheet coordinates, mm), with the safety distance
/// around it: no new part's box may overlap it. Touching is allowed, the distance is inside.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Used {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

impl Used {
    /// The box at (x, y) of size w × h overlaps this area (more than a touch).
    fn overlaps(&self, x: f64, y: f64, w: f64, h: f64) -> bool {
        const E: f64 = 1e-9;
        x < self.max_x - E && self.min_x < x + w - E && y < self.max_y - E && self.min_y < y + h - E
    }
}

/// `arrange` (rectangle, `outline` None) or `arrange_in` (polygon) on a sheet with cut areas:
/// each part keeps its box out of every `used` area and slides on to the right of it, so new
/// parts still go as near to the corner as they can. Without used areas exactly `arrange` or
/// `arrange_in`.
pub fn arrange_around(
    shapes: &[(Shape, String)],
    sheet: &Sheet,
    outline: Option<&[[f64; 2]]>,
    used: &[Used],
    rotate: bool,
) -> (Vec<Placement>, Vec<usize>) {
    match outline {
        Some(o) => slide_in(shapes, sheet, o, used, rotate, false),
        None if used.is_empty() => arrange(shapes, sheet, rotate),
        None => {
            let rect = [
                [0.0, 0.0],
                [sheet.w, 0.0],
                [sheet.w, sheet.h],
                [0.0, sheet.h],
            ];
            slide_in(shapes, sheet, &rect, used, rotate, true)
        }
    }
}

/// The rows of `arrange_in`, keeping out of the `used` areas: a part whose box overlaps one jumps
/// to its right edge instead of sliding in steps. `rect`: the outline is the sheet's rectangle, so
/// a box within the margin fits as it is (no polygon test per step).
fn slide_in(
    shapes: &[(Shape, String)],
    sheet: &Sheet,
    outline: &[[f64; 2]],
    used: &[Used],
    rotate: bool,
    rect: bool,
) -> (Vec<Placement>, Vec<usize>) {
    let poly: Vec<(f64, f64)> = outline.iter().map(|p| (p[0], p[1])).collect();
    if poly.len() < 3 {
        return (Vec::new(), (0..shapes.len()).collect());
    }
    let min_x = poly.iter().map(|p| p.0).fold(f64::INFINITY, f64::min);
    let min_y = poly.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
    let max_x = poly.iter().map(|p| p.0).fold(f64::NEG_INFINITY, f64::max);
    let max_y = poly.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);
    let left = min_x + sheet.margin;

    // Long parts flat, then the highest first, as on a rectangle.
    let mut items: Vec<(usize, Vec<(f64, Outline)>)> = shapes
        .iter()
        .enumerate()
        .map(|(i, (s, _))| {
            let flat = outline_of(s, 0.0);
            if !rotate {
                return (i, vec![(0.0, flat)]);
            }
            let turned = outline_of(s, 90.0);
            if flat.h > flat.w {
                (i, vec![(90.0, turned), (0.0, flat)])
            } else {
                (i, vec![(0.0, flat), (90.0, turned)])
            }
        })
        .collect();
    items.sort_by(|a, b| b.1[0].1.h.total_cmp(&a.1[0].1.h));

    // The row: its bottom, where the next part may start, and its height so far.
    let mut row = (min_y + sheet.margin, left, 0.0f64);
    let find = |o: &Outline, (mut y, mut x0, mut rh): (f64, f64, f64)| {
        // Larger than the room inside the margin: no place to look for.
        if o.w > max_x - min_x - 2.0 * sheet.margin + 1e-9
            || o.h > max_y - min_y - 2.0 * sheet.margin + 1e-9
        {
            return None;
        }
        while y + o.h <= max_y - sheet.margin + 1e-9 {
            let mut x = x0;
            while x + o.w <= max_x - sheet.margin + 1e-9 {
                let past = used
                    .iter()
                    .filter(|u| u.overlaps(x, y, o.w, o.h))
                    .map(|u| u.max_x)
                    .fold(f64::NEG_INFINITY, f64::max);
                if past > x {
                    x = past;
                    continue;
                }
                // On the rectangle the loops keep the box inside the margin already.
                if rect || fits(&o.pts, x, y, &poly, sheet.margin) {
                    return Some((x, y, (y, x + o.w + sheet.gap, rh.max(o.h))));
                }
                x += SLIDE;
            }
            if rh > 0.0 {
                y += rh + sheet.gap;
                rh = 0.0;
            } else {
                y += SLIDE;
            }
            x0 = left;
        }
        None
    };
    let mut out = Vec::new();
    let mut missing = Vec::new();
    for (i, tries) in items {
        match tries
            .iter()
            .find_map(|(rot, o)| find(o, row).map(|r| (*rot, r)))
        {
            Some((rot, (x, y, next))) => {
                row = next;
                out.push(Placement {
                    shape: shapes[i].0.clone(),
                    x,
                    y,
                    rot,
                    name: shapes[i].1.clone(),
                });
            }
            None => missing.push(i),
        }
    }
    (out, missing)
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

    fn squares(n: usize) -> Vec<(Shape, String)> {
        let sq = Template::Rect {
            w: 100.0,
            h: 100.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        (0..n).map(|i| (sq.clone(), format!("S{i}"))).collect()
    }

    fn sheet(margin: f64) -> Sheet {
        Sheet {
            w: 0.0,
            h: 0.0,
            margin,
            gap: 10.0,
        }
    }

    /// Every placed square lies inside the polygon, the margin from its edges, and apart by the gap.
    fn all_inside(placed: &[Placement], poly: &[[f64; 2]], margin: f64) {
        let poly: Vec<(f64, f64)> = poly.iter().map(|p| (p[0], p[1])).collect();
        for p in placed {
            let o = outline_of(&p.shape, p.rot);
            assert!(
                fits(&o.pts, p.x, p.y, &poly, margin - 1e-6),
                "{} at {} {}",
                p.name,
                p.x,
                p.y
            );
        }
        for (i, a) in placed.iter().enumerate() {
            for b in &placed[i + 1..] {
                let apart = a.x + 100.0 + 10.0 <= b.x + 1e-9
                    || b.x + 100.0 + 10.0 <= a.x + 1e-9
                    || a.y + 100.0 + 10.0 <= b.y + 1e-9
                    || b.y + 100.0 + 10.0 <= a.y + 1e-9;
                assert!(apart, "{} and {} too close", a.name, b.name);
            }
        }
    }

    #[test]
    fn rectangle_outline_arranges_like_the_rectangle() {
        let shapes: Vec<_> = (0..7)
            .map(|i| {
                let plate = Template::Rect {
                    w: 100.0,
                    h: 60.0,
                    r: 0.0,
                }
                .shape()
                .unwrap();
                (plate, format!("P{i}"))
            })
            .collect();
        let rect = Sheet {
            w: 300.0,
            h: 200.0,
            margin: 10.0,
            gap: 10.0,
        };
        let outline = [[0.0, 0.0], [300.0, 0.0], [300.0, 200.0], [0.0, 200.0]];
        let (a, left_a) = arrange(&shapes, &rect, false);
        let (b, left_b) = arrange_in(&shapes, &rect, &outline, false);
        assert_eq!(left_a, left_b);
        let at = |v: &[Placement]| {
            v.iter()
                .map(|p| (p.name.clone(), p.x, p.y))
                .collect::<Vec<_>>()
        };
        assert_eq!(at(&a), at(&b));
    }

    #[test]
    fn l_shaped_sheet_keeps_out_of_the_notch() {
        // 400 × 400 with the upper right 250 × 250 cut away.
        let l = [
            [0.0, 0.0],
            [400.0, 0.0],
            [400.0, 150.0],
            [150.0, 150.0],
            [150.0, 400.0],
            [0.0, 400.0],
        ];
        let (placed, left) = arrange_in(&squares(7), &sheet(10.0), &l, false);
        // Three along the lower arm, then one each in the two rows of the upper arm.
        assert_eq!(placed.len(), 5);
        assert_eq!(left.len(), 2);
        all_inside(&placed, &l, 10.0);
        assert!(
            placed
                .iter()
                .all(|p| p.x + 100.0 <= 140.0 + 1e-9 || p.y + 100.0 <= 140.0 + 1e-9)
        );
    }

    #[test]
    fn triangle_uses_the_slanted_edge() {
        let tri = [[0.0, 0.0], [600.0, 0.0], [0.0, 600.0]];
        let (placed, left) = arrange_in(&squares(12), &sheet(10.0), &tri, false);
        // Rows of 4, 3, 2 and 1 under the slanted edge, each the margin from it.
        assert_eq!(placed.len(), 10);
        assert_eq!(left.len(), 2);
        all_inside(&placed, &tri, 10.0);
        // A square needs 10 mm from the slanted edge, not only to lie inside it.
        let sq = outline_of(&squares(1)[0].0, 0.0);
        let poly = [(0.0, 0.0), (600.0, 0.0), (0.0, 600.0)];
        assert!(!fits(&sq.pts, 300.0, 95.0, &poly, 10.0));
        assert!(fits(&sq.pts, 300.0, 80.0, &poly, 10.0));
    }

    #[test]
    fn a_long_part_turns_to_fit_an_upright_shape() {
        // 160 wide, 500 high: a 300 × 100 plate fits only turned by 90°.
        let upright = [[0.0, 0.0], [160.0, 0.0], [160.0, 500.0], [0.0, 500.0]];
        let plate = Template::Rect {
            w: 300.0,
            h: 100.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        let shapes = vec![(plate, "P".to_string())];
        let (placed, left) = arrange_in(&shapes, &sheet(10.0), &upright, true);
        assert!(left.is_empty());
        assert_eq!(placed[0].rot, 90.0);
        let poly: Vec<(f64, f64)> = upright.iter().map(|p| (p[0], p[1])).collect();
        let o = outline_of(&placed[0].shape, placed[0].rot);
        assert!(fits(&o.pts, placed[0].x, placed[0].y, &poly, 10.0 - 1e-6));
        // Without turning it stays out.
        let (none, left) = arrange_in(&shapes, &sheet(10.0), &upright, false);
        assert!(none.is_empty());
        assert_eq!(left, vec![0]);
    }

    fn used(min_x: f64, min_y: f64, max_x: f64, max_y: f64) -> Used {
        Used {
            min_x,
            min_y,
            max_x,
            max_y,
        }
    }

    /// No placed square's box overlaps a used area.
    fn clear_of(placed: &[Placement], areas: &[Used]) {
        for p in placed {
            let o = outline_of(&p.shape, p.rot);
            for u in areas {
                assert!(
                    !u.overlaps(p.x, p.y, o.w, o.h),
                    "{} at {} {} on {u:?}",
                    p.name,
                    p.x,
                    p.y
                );
            }
        }
    }

    #[test]
    fn without_used_areas_nothing_changes() {
        let rect = Sheet {
            w: 300.0,
            h: 200.0,
            margin: 10.0,
            gap: 10.0,
        };
        let at = |v: &[Placement]| {
            v.iter()
                .map(|p| (p.name.clone(), p.x, p.y, p.rot))
                .collect::<Vec<_>>()
        };
        let (a, left_a) = arrange(&squares(7), &rect, true);
        let (b, left_b) = arrange_around(&squares(7), &rect, None, &[], true);
        assert_eq!((at(&a), left_a), (at(&b), left_b));
        let tri = [[0.0, 0.0], [600.0, 0.0], [0.0, 600.0]];
        let (a, left_a) = arrange_in(&squares(12), &sheet(10.0), &tri, false);
        let (b, left_b) = arrange_around(&squares(12), &sheet(10.0), Some(&tri), &[], false);
        assert_eq!((at(&a), left_a), (at(&b), left_b));
    }

    #[test]
    fn a_used_corner_moves_new_parts_beside_it() {
        // The parts cut before stood at the corner: 250 × 150 with their safety distance.
        let rect = Sheet {
            w: 1000.0,
            h: 500.0,
            margin: 10.0,
            gap: 10.0,
        };
        let areas = [used(0.0, 0.0, 250.0, 150.0)];
        let (placed, left) = arrange_around(&squares(3), &rect, None, &areas, false);
        assert!(left.is_empty());
        clear_of(&placed, &areas);
        // Right beside the cut area, in the lowest row, as near to the corner as there is room.
        let at: Vec<_> = placed.iter().map(|p| (p.x, p.y)).collect();
        assert_eq!(at, vec![(250.0, 10.0), (360.0, 10.0), (470.0, 10.0)]);
    }

    #[test]
    fn parts_fill_in_around_several_used_areas() {
        // Two cut parts in the lowest row leave a hole between them a square fits into.
        let rect = Sheet {
            w: 600.0,
            h: 400.0,
            margin: 10.0,
            gap: 10.0,
        };
        let areas = [used(0.0, 0.0, 130.0, 130.0), used(250.0, 0.0, 600.0, 130.0)];
        let (placed, left) = arrange_around(&squares(5), &rect, None, &areas, false);
        assert!(left.is_empty());
        clear_of(&placed, &areas);
        assert_eq!((placed[0].x, placed[0].y), (130.0, 10.0));
        // The next ones go up a row, apart from each other and inside the margin.
        let rect = [[0.0, 0.0], [600.0, 0.0], [600.0, 400.0], [0.0, 400.0]];
        all_inside(&placed, &rect, 10.0);
    }

    #[test]
    fn a_polygon_sheet_keeps_out_of_used_areas_and_its_edges() {
        let tri = [[0.0, 0.0], [600.0, 0.0], [0.0, 600.0]];
        let areas = [used(0.0, 0.0, 240.0, 240.0)];
        let (placed, left) = arrange_around(&squares(12), &sheet(10.0), Some(&tri), &areas, false);
        assert!(!placed.is_empty());
        all_inside(&placed, &tri, 10.0);
        clear_of(&placed, &areas);
        // Fewer than on the empty triangle (10), the cut corner is gone.
        assert!(placed.len() < 10, "{}", placed.len());
        assert_eq!(placed.len() + left.len(), 12);
    }

    #[test]
    fn a_large_rest_sheet_is_arranged_fast() {
        let rect = Sheet {
            w: 1500.0,
            h: 3000.0,
            margin: 10.0,
            gap: 10.0,
        };
        let areas = [
            used(0.0, 0.0, 700.0, 400.0),
            used(0.0, 400.0, 300.0, 1600.0),
            used(900.0, 0.0, 1500.0, 250.0),
        ];
        let mut shapes = squares(30);
        // One part larger than the room inside the margin is left out at once.
        let big = Template::Rect {
            w: 1600.0,
            h: 3100.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        shapes.push((big, "big".into()));
        let start = std::time::Instant::now();
        let (placed, left) = arrange_around(&shapes, &rect, None, &areas, true);
        let took = start.elapsed();
        assert_eq!(placed.len(), 30);
        assert_eq!(left, vec![30]);
        clear_of(&placed, &areas);
        for p in &placed {
            assert!(
                p.x >= 10.0 - 1e-9
                    && p.y >= 10.0 - 1e-9
                    && p.x + 100.0 <= 1490.0 + 1e-9
                    && p.y + 100.0 <= 2990.0 + 1e-9
            );
        }
        // A debug build too: the rectangle needs no polygon test per 5 mm step.
        assert!(took.as_millis() < 500, "{took:?}");
    }

    #[test]
    fn a_traced_shape_with_used_areas_keeps_the_margin_to_every_edge() {
        // The preview shape of Schneiden (S3), the flange and a gusset of the demo cut there.
        let shape = [
            [0.0, 660.0],
            [520.0, 700.0],
            [780.0, 420.0],
            [680.0, 0.0],
            [272.0, 34.0],
            [0.0, 220.0],
        ];
        let areas = [
            used(330.0, 120.0, 600.0, 390.0),
            used(60.0, 300.0, 300.0, 520.0),
        ];
        let plate = Template::Rect {
            w: 200.0,
            h: 100.0,
            r: 8.0,
        }
        .shape()
        .unwrap();
        let shapes: Vec<(Shape, String)> =
            (0..4).map(|i| (plate.clone(), format!("P{i}"))).collect();
        let (placed, _) = arrange_around(&shapes, &sheet(10.0), Some(&shape), &areas, true);
        assert!(!placed.is_empty());
        let poly: Vec<(f64, f64)> = shape.iter().map(|p| (p[0], p[1])).collect();
        for p in &placed {
            let o = outline_of(&p.shape, p.rot);
            assert!(
                fits(&o.pts, p.x, p.y, &poly, 10.0 - 1e-6),
                "{} at {} {}",
                p.name,
                p.x,
                p.y
            );
            for u in &areas {
                assert!(
                    !u.overlaps(p.x, p.y, o.w, o.h),
                    "{} at {} {}",
                    p.name,
                    p.x,
                    p.y
                );
            }
        }
    }

    #[test]
    fn a_sheet_cut_all_over_leaves_every_part_out() {
        let rect = Sheet {
            w: 500.0,
            h: 300.0,
            margin: 10.0,
            gap: 10.0,
        };
        let areas = [used(0.0, 0.0, 500.0, 300.0)];
        let (placed, left) = arrange_around(&squares(4), &rect, None, &areas, true);
        assert!(placed.is_empty());
        assert_eq!(left, vec![0, 1, 2, 3]);
        let l = [[0.0, 0.0], [400.0, 0.0], [400.0, 400.0], [0.0, 400.0]];
        let (placed, left) = arrange_around(
            &squares(2),
            &sheet(10.0),
            Some(&l),
            &[used(0.0, 0.0, 400.0, 400.0)],
            true,
        );
        assert!(placed.is_empty());
        assert_eq!(left, vec![0, 1]);
    }

    #[test]
    fn a_part_too_big_for_the_shape_stays_out() {
        let tri = [[0.0, 0.0], [150.0, 0.0], [0.0, 150.0]];
        let (placed, left) = arrange_in(&squares(1), &sheet(10.0), &tri, true);
        assert!(placed.is_empty());
        assert_eq!(left, vec![0]);
    }
}
