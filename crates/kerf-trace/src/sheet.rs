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
/// Length of the line to check the print by (mm).
pub const CHECK: f64 = 150.0;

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

/// Paper to print on, in mm, lying.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Paper {
    A4,
    Letter,
}

/// The sheets as a PDF, one page each. `words`: what stands on a page, given its number.
pub fn pdf(paper: Paper, sheets: &[usize], words: impl Fn(usize) -> [String; 2]) -> Vec<u8> {
    let (w, h) = match paper {
        Paper::A4 => (297.0, 210.0),
        Paper::Letter => (279.4, 215.9),
    };
    let codes = codes();
    let pt = |mm: f64| mm * 72.0 / 25.4;
    let (x0, y0) = ((w - WIDTH) / 2.0, (h - HEIGHT) / 2.0);
    let mut parts: Vec<Vec<u8>> = Vec::new();
    let kids: Vec<String> = (0..sheets.len())
        .map(|i| format!("{} 0 R", 4 + 2 * i))
        .collect();
    parts.push(
        b"<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>".to_vec(),
    );
    parts.push(
        format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            kids.join(" "),
            sheets.len()
        )
        .into_bytes(),
    );
    parts.push(
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
            .to_vec(),
    );
    for (i, &s) in sheets.iter().enumerate() {
        let mut c = String::from("0 g\n");
        for m in 0..MARKS {
            let [x, y] = place(m);
            for row in 0..7 {
                // Fields side by side as one box: no hairlines between them.
                let dark = |col: usize| {
                    black(
                        &codes,
                        s,
                        [
                            x + (col as f64 + 0.5) * 2.5,
                            y + MARK - (row as f64 + 0.5) * 2.5,
                        ],
                    )
                };
                let mut col = 0;
                while col < 7 {
                    let from = col;
                    while col < 7 && dark(col) {
                        col += 1;
                    }
                    if col > from {
                        c += &format!(
                            "{:.3} {:.3} {:.3} {:.3} re\n",
                            pt(x0 + x + from as f64 * 2.5),
                            pt(y0 + y + MARK - (row + 1) as f64 * 2.5),
                            pt((col - from) as f64 * 2.5),
                            pt(2.5)
                        );
                    } else {
                        col += 1;
                    }
                }
            }
        }
        c += "f\n0.45 g\n";
        for (k, line) in words(s + 1).iter().enumerate() {
            // Between the marks of the lower row, where nothing is measured.
            let text: Vec<u8> = line
                .chars()
                .flat_map(|q| match q {
                    '(' | ')' | '\\' => vec![b'\\', q as u8],
                    q if (q as u32) < 256 => vec![q as u32 as u8],
                    '–' => vec![0x96],
                    '„' => vec![0x84],
                    '“' => vec![0x93],
                    '”' => vec![0x94],
                    _ => vec![b'?'],
                })
                .collect();
            let hex: String = text.iter().map(|b| format!("{b:02x}")).collect();
            let gap = (WIDTH - MARK) / 4.0;
            c += &format!(
                "BT /F1 8 Tf {:.3} {:.3} Td <{hex}> Tj ET\n",
                pt(x0 + MARK + 3.0 + gap * k as f64),
                pt(y0 + 2.0)
            );
        }
        parts.push(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {:.3} {:.3}] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>",
                pt(w),
                pt(h),
                5 + 2 * i
            )
            .into_bytes(),
        );
        parts.push(format!("<< /Length {} >>\nstream\n{c}endstream", c.len()).into_bytes());
    }
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut at = Vec::new();
    for (i, p) in parts.iter().enumerate() {
        at.push(out.len());
        out.extend(format!("{} 0 obj\n", i + 1).bytes());
        out.extend(p);
        out.extend(b"\nendobj\n");
    }
    let table = out.len();
    out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", parts.len() + 1).bytes());
    for a in at {
        out.extend(format!("{a:010} 00000 n \n").bytes());
    }
    out.extend(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n",
            parts.len() + 1
        )
        .bytes(),
    );
    out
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
