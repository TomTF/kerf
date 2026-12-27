//! Whole photos, made up with known sizes, small so they are quick.

#![allow(clippy::unwrap_used)]
mod made;

use kerf_trace::fit::{Edge, Seg};
use kerf_trace::outline::Ask;
use kerf_trace::photo::{Part, Photo};
use made::{Case, HOLE, Rng, shoot, usual};

fn small(name: &'static str) -> Case {
    Case {
        px: (1400, 1050),
        ..usual(name)
    }
}

fn read(c: &Case, scale: f64) -> Photo {
    let pic = shoot(c, &mut Rng(0x1234_5678_9abc));
    let rgba: Vec<u8> = pic
        .rgb
        .as_chunks::<3>()
        .0
        .iter()
        .flat_map(|p| [p[0], p[1], p[2], 255])
        .collect();
    Photo::read(&rgba, pic.w, pic.h, scale, None).unwrap_or_else(|n| panic!("{n} marks"))
}

/// Box of the outline, from its corners.
fn size(p: &Part) -> [f64; 2] {
    let Edge::Path { segs, .. } = &p.shapes[0].edge else {
        panic!("no outline")
    };
    let mut hi = [f64::MIN; 2];
    for s in segs {
        let (Seg::Line { a, b } | Seg::Arc { a, b, .. }) = s;
        for q in [a, b] {
            hi = [hi[0].max(q[0]), hi[1].max(q[1])];
        }
    }
    hi
}

fn right(p: &Part, scale: f64, close: f64) {
    let [w, h] = size(p);
    assert!((w - 160.0 * scale).abs() < close, "width {w}");
    assert!((h - 110.0 * scale).abs() < close, "height {h}");
    let holes: Vec<_> = p
        .shapes
        .iter()
        .filter_map(|s| match s.edge {
            Edge::Circle { c, r, .. } if s.hole => Some((c, r)),
            _ => None,
        })
        .collect();
    assert_eq!(holes.len(), 4);
    for (c, r) in holes {
        assert!((r * 2.0 - HOLE * scale).abs() < close, "hole {r}");
        // 20 from both edges, as the part lies level in its own directions.
        for (v, all) in [(c[0], 160.0), (c[1], 110.0)] {
            let d = f64::min(v, all * scale - v);
            assert!((d - 20.0 * scale).abs() < close, "hole at {c:?}");
        }
    }
    // The slot is the one other hole.
    assert_eq!(p.shapes.len(), 6);
}

#[test]
fn a_steel_part_with_its_shadow() {
    let c = Case {
        thick: 5.0,
        shadow: 0.6,
        tilt: 15.0,
        ..small("")
    };
    let photo = read(&c, 1.0);
    let p = photo
        .trace(Ask {
            thick: 5.0,
            ..Ask::default()
        })
        .unwrap();
    right(&p, 1.0, 0.35);
    assert!(p.guessed < 0.05, "guessed {}", p.guessed);
    // Without its thickness it comes out too large.
    let flat = photo.trace(Ask::default()).unwrap();
    assert!(size(&flat)[0] > 161.0);
    // Straight from above the part is dark in the middle of a side, the paper light beside it.
    let step = 0.5;
    let rgba = photo.flat(p.frame(), 5.0, [-10.0, 120.0], step, 40, 120);
    let at = |x: f64, y: f64| {
        let k = ((120.0 - y) / step) as usize * 40 + ((x + 10.0) / step) as usize;
        rgba[k * 4]
    };
    assert!(at(5.0, 65.0) < 130 && at(-8.0, 65.0) > 170);
}

#[test]
fn a_shrunk_print_is_made_up_for() {
    // The sheet came out at 97 %: what looks like 160 is 155.2.
    let p = read(&small(""), 0.97).trace(Ask::default()).unwrap();
    right(&p, 0.97, 0.35);
}

#[test]
fn a_shadow_as_dark_as_the_part_is_a_guess() {
    let c = Case {
        thick: 5.0,
        shadow: 0.6,
        top: [0.38, 0.39, 0.41],
        // Fine enough to tell the soft rim of a shadow from an edge.
        ..usual("")
    };
    let p = read(&c, 1.0)
        .trace(Ask {
            thick: 5.0,
            ..Ask::default()
        })
        .unwrap();
    assert!(p.guessed > 0.15, "guessed {}", p.guessed);
    assert!(!p.spots.is_empty());
}

#[test]
fn a_light_part_in_three_tones_with_a_darker_shadow_beside_it() {
    // As in a room with light from all sides: right beside the part the paper is darker than the
    // part, a little further on it is light again.
    let c = Case {
        top: [0.26, 0.29, 0.28],
        tones: [0.8, 1.35],
        close: 0.85,
        ..usual("")
    };
    let p = read(&c, 1.0).trace(Ask::default()).unwrap();
    right(&p, 1.0, 0.5);
    assert!(p.guessed < 0.1, "guessed {}", p.guessed);
}

#[test]
fn a_line_drawn_around_the_part() {
    let c = Case {
        pen: Some((0.5, 0.6, [0.1, 0.12, 0.45])),
        ..small("")
    };
    let p = read(&c, 1.0)
        .trace(Ask {
            pen: Some(0.6),
            ..Ask::default()
        })
        .unwrap();
    right(&p, 1.0, 0.25);
}

#[test]
fn no_sheet_no_part() {
    let gray = vec![128u8; 400 * 300 * 4];
    assert_eq!(Photo::read(&gray, 400, 300, 1.0, None).err(), Some(0));
}

#[test]
fn a_line_taken_in_its_middle() {
    // The pen ran 0.6 mm outside of the part, and inside of its holes.
    let c = Case {
        pen: Some((1.2, 0.6, [0.05, 0.05, 0.05])),
        ..small("")
    };
    let p = read(&c, 1.0)
        .trace(Ask {
            drawing: true,
            ..Ask::default()
        })
        .unwrap();
    let Edge::Path { .. } = p.shapes[0].edge else {
        panic!("no outline")
    };
    let line = &p.shapes[0].drawn.as_ref().unwrap().points;
    let wide = line.iter().map(|q| q[0]).fold(f64::MIN, f64::max)
        - line.iter().map(|q| q[0]).fold(f64::MAX, f64::min);
    let holes: Vec<f64> = p
        .shapes
        .iter()
        .filter_map(|s| match s.edge {
            Edge::Circle { r, .. } if s.hole => Some(2.0 * r),
            _ => None,
        })
        .collect();
    // It lies a little askew on the sheet, and stays so.
    let turn = c.part.turn;
    let own = 161.2 * turn.cos() + 111.2 * turn.sin().abs();
    assert!(
        wide < own + 0.3 && wide > 161.2 * turn.cos(),
        "wide {wide}, {own}"
    );
    assert_eq!((holes.len(), p.shapes.len(), p.open.len()), (4, 6, 0));
    assert!(
        holes.iter().all(|d| (d - (HOLE - 1.2)).abs() < 0.3),
        "{holes:?}"
    );
    assert!(p.spots.is_empty());
}

#[test]
fn marks_on_a_curled_sheet_are_no_open_lines() {
    for curl in [8.0, 12.0] {
        let c = Case {
            pen: Some((1.2, 0.6, [0.05, 0.05, 0.05])),
            curl,
            ..small("")
        };
        let p = read(&c, 1.0)
            .trace(Ask {
                drawing: true,
                ..Ask::default()
            })
            .unwrap();
        assert_eq!((p.shapes.len(), p.open.len()), (6, 0), "curl {curl}");
    }
}
