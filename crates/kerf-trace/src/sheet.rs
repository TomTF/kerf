//! The printed sheet: where its marks are and what stands in them.
//!
//! The layout fits A4 and US Letter alike. **Printed sheets lie in workshops: neither the codes
//! nor the places may ever change**, a new layout needs codes of its own.

use crate::P2;

/// Side of a mark (mm): 7 fields of 2.5 mm, the outer ones black.
pub const MARK: f64 = 17.5;
/// The sheet's layout, from its lower left mark to its upper right one (mm).
pub const WIDTH: f64 = 263.0;
pub const HEIGHT: f64 = 194.0;
/// Marks on one sheet and how many different sheets there are.
pub const MARKS: usize = 14;
pub const SHEETS: usize = 4;

/// Lower left corner of mark `i` on its sheet.
pub fn place(i: usize) -> P2 {
    let (dx, dy) = ((WIDTH - MARK) / 4.0, (HEIGHT - MARK) / 3.0);
    match i {
        0..=4 => [i as f64 * dx, 0.0],
        5..=9 => [(i - 5) as f64 * dx, HEIGHT - MARK],
        10 | 11 => [0.0, (i - 9) as f64 * dy],
        _ => [WIDTH - MARK, (i - 11) as f64 * dy],
    }
}

/// Corners of mark `i`: upper left, upper right, lower right, lower left.
pub fn corners(i: usize) -> [P2; 4] {
    let [x, y] = place(i);
    [[x, y + MARK], [x + MARK, y + MARK], [x + MARK, y], [x, y]]
}

/// A code turned by a quarter, clockwise. Bit 0 is the upper left field, row by row.
pub fn turn(c: u32) -> u32 {
    let mut out = 0;
    for y in 0..5 {
        for x in 0..5 {
            if c >> (y * 5 + x) & 1 == 1 {
                out |= 1 << (x * 5 + 4 - y);
            }
        }
    }
    out
}

/// Fewest fields two codes differ in, however they are turned.
pub const APART: u32 = 8;

/// The codes of all marks, sheet by sheet. A set bit is white.
pub fn codes() -> Vec<u32> {
    let mut list: Vec<u32> = Vec::new();
    let mut seed = 0x4b45_5246u32;
    while list.len() < MARKS * SHEETS {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        let c = seed >> 7;
        let turns = [turn(c), turn(turn(c)), turn(turn(turn(c)))];
        // Neither nearly black nor nearly white.
        let balanced = (8..=17).contains(&c.count_ones());
        if balanced
            && turns.iter().all(|t| (t ^ c).count_ones() >= APART)
            && list.iter().all(|o| {
                (o ^ c).count_ones() >= APART && turns.iter().all(|t| (t ^ o).count_ones() >= APART)
            })
        {
            list.push(c);
        }
    }
    list
}

/// Whether the sheet is black at a place on it (mm from the lower left mark).
pub fn black(codes: &[u32], sheet: usize, p: P2) -> bool {
    for i in 0..MARKS {
        let [x, y] = place(i);
        let (u, v) = (p[0] - x, y + MARK - p[1]);
        if u >= 0.0 && v >= 0.0 && u < MARK && v < MARK {
            let (cx, cy) = ((u / 2.5) as usize, (v / 2.5) as usize);
            if cx == 0 || cy == 0 || cx == 6 || cy == 6 {
                return true;
            }
            return codes[sheet * MARKS + i] >> ((cy - 1) * 5 + cx - 1) & 1 == 0;
        }
    }
    false
}

/// The black boxes of a sheet, `[x, y, width, height]` in mm from the lower left mark: fields side
/// by side are one, so no hairlines show between them.
pub fn boxes(sheet: usize) -> Vec<[f64; 4]> {
    let codes = codes();
    let mut out = Vec::new();
    for m in 0..MARKS {
        let [x, y] = place(m);
        for row in 0..7 {
            let low = y + MARK - (row + 1) as f64 * 2.5;
            let dark =
                |col: usize| black(&codes, sheet, [x + (col as f64 + 0.5) * 2.5, low + 1.25]);
            let mut col = 0;
            while col < 7 {
                let from = col;
                while col < 7 && dark(col) {
                    col += 1;
                }
                if col > from {
                    out.push([x + from as f64 * 2.5, low, (col - from) as f64 * 2.5, 2.5]);
                } else {
                    col += 1;
                }
            }
        }
    }
    out
}

/// A sheet as an SVG path in mm, its upper left mark at 0, 0.
pub fn path(sheet: usize) -> String {
    boxes(sheet)
        .iter()
        .map(|[x, y, w, h]| format!("M{x} {}h{w}v{h}h-{w}z", HEIGHT - y - h))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sheets printed once are used for years.
    #[test]
    fn printed_codes_never_change() {
        let c = codes();
        assert_eq!(c.len(), 56);
        let sum = c.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, v| {
            (h ^ u64::from(*v)).wrapping_mul(0x100_0000_01b3)
        });
        assert_eq!(sum, SUM, "{sum:#x}");
    }
    const SUM: u64 = 0x0205_19ad_14f6_b4b7;

    #[test]
    fn four_quarters_are_a_whole_turn() {
        let c = codes()[3];
        assert_eq!(turn(turn(turn(turn(c)))), c);
    }

    /// A sheet drawn flat, seen from any side: every mark is read and lies where it was drawn.
    #[test]
    fn marks_are_read_whichever_way_the_sheet_lies() {
        let codes = codes();
        let (w, h) = (1400usize, 1400usize);
        for quarter in 0..4 {
            let a = f64::from(quarter) * std::f64::consts::FRAC_PI_2 + 0.1;
            let (sin, cos) = a.sin_cos();
            // Picture to sheet, 4 px per mm, y down.
            let to = |x: f64, y: f64| {
                let d = [(x - 700.0) / 4.0, (700.0 - y) / 4.0];
                [
                    WIDTH / 2.0 + d[0] * cos + d[1] * sin,
                    HEIGHT / 2.0 - d[0] * sin + d[1] * cos,
                ]
            };
            let mut v = Vec::with_capacity(w * h);
            for y in 0..h {
                for x in 0..w {
                    let mut s = 0.0;
                    for (u, t) in [(-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)] {
                        s += if black(&codes, 2, to(x as f64 + u, y as f64 + t)) {
                            7.0
                        } else {
                            57.0
                        };
                    }
                    v.push(s as f32);
                }
            }
            let found = crate::marks::find(&crate::picture::Plane { w, h, v });
            assert_eq!(found.len(), MARKS, "turned by {quarter} quarters");
            for m in &found {
                assert_eq!(m.sheet, 2);
                for (c, q) in corners(m.index).iter().zip(m.corners) {
                    let p = to(q[0], q[1]);
                    assert!(
                        (p[0] - c[0]).abs() < 0.1 && (p[1] - c[1]).abs() < 0.1,
                        "{p:?} {c:?}"
                    );
                }
            }
        }
    }
}
