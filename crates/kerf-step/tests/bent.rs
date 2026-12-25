//! Bent sheets laid flat. The files were made with Open CASCADE from numbers, so what comes out
//! can be worked out by hand: flat pieces plus angle × (inner radius + K × thickness) for each bend.

use kerf_cam::solid::{Kind, Note, StudioPart};
use kerf_cam::unfold::{Bent, Flat, Mark, k_factor};
use kerf_step::model;
use std::f64::consts::PI;

fn read(name: &str) -> StudioPart {
    let path = format!("{}/tests/files/{name}.step", env!("CARGO_MANIFEST_DIR"));
    let mut parts = model(&std::fs::read_to_string(path).unwrap())
        .unwrap()
        .parts();
    assert_eq!(parts.len(), 1, "{name}");
    parts.remove(0)
}

#[track_caller]
fn near(a: &[f64], b: &[f64]) {
    let same = a.len() == b.len() && a.iter().zip(b).all(|(x, y)| (x - y).abs() < 0.002);
    assert!(same, "{a:?} is not {b:?}");
}

fn size(f: &Flat) -> [f64; 2] {
    let b = f.shape.outer.bbox();
    [b.width(), b.height()]
}

fn flat(b: &Bent, mark: Mark) -> Flat {
    b.flat(&b.estimated(), mark).unwrap()
}

/// What a bend of 90° takes of the sheet.
fn quarter(r: f64, t: f64, k: f64) -> f64 {
    PI / 2.0 * (r + k * t)
}

#[test]
fn a_u_profile_has_its_length_and_bend_lines() {
    let p = read("u_profile");
    let b = p.bent.unwrap();
    let a = quarter(3.0, 3.0, 0.33);
    let f = flat(&b, Mark::None);
    let (leg, base) = (34.0 + a / 2.0, 68.0 + a);
    near(&size(&f), &[2.0 * leg + base, 120.0]);
    near(&f.across.at, &[0.0, leg, leg + base, 2.0 * leg + base]);
    near(&f.across.legs, &[40.0, 80.0, 40.0]);
    assert!(f.up.at.is_empty());
    assert_eq!((f.bends.len(), f.shape.holes.len()), (2, 3));
    assert!(
        f.bends
            .iter()
            .all(|l| l.up && (l.angle - 90.0).abs() < 1e-6)
    );
    // The sheet that was measured: only the bends change.
    let measured = b.flat(&[0.38], Mark::None).unwrap();
    let a = quarter(3.0, 3.0, 0.38);
    near(&size(&measured), &[136.0 + 2.0 * a, 120.0]);
    near(&measured.across.legs, &[40.0, 80.0, 40.0]);
}

/// Turned in space, one bend towards the eye and one away, by 45° and by 120°.
#[test]
fn other_angles_and_both_directions() {
    let b = read("bent_open").bent.unwrap();
    let f = flat(&b, Mark::None);
    let bow = |deg: f64| f64::to_radians(deg) * (3.0 + 0.4 * 1.5);
    let mut s = size(&f);
    s.sort_by(f64::total_cmp);
    near(&s, &[100.0, 125.0 + bow(45.0) + bow(120.0)]);
    let mut angles: Vec<(i64, bool)> = (f.bends.iter())
        .map(|l| (l.angle.round() as i64, l.up))
        .collect();
    angles.sort_unstable();
    assert!(angles[0].0 == 45 && angles[1].0 == 120 && angles[0].1 != angles[1].1);
    let chain = if f.up.legs.is_empty() { f.across } else { f.up };
    // Up to 90° to the corner of the outsides, beyond that to the outermost place.
    let corner = 4.5 * f64::to_radians(22.5).tan();
    near(&chain.legs, &[40.0 + corner, 60.0 + corner + 4.5, 29.5]);
}

#[test]
fn a_tray_opens_to_four_sides() {
    let b = read("bent_tray").bent.unwrap();
    let f = flat(&b, Mark::Notches);
    let a = quarter(2.0, 2.0, 0.33);
    near(&size(&f), &[140.0 + 2.0 * a, 100.0 + 2.0 * a]);
    near(&f.across.legs, &[24.0, 108.0, 24.0]);
    near(&f.up.legs, &[24.0, 68.0, 24.0]);
    // Close to the corners the notches are smaller, but there.
    assert!(f.bends.len() == 4 && f.bends.iter().all(|l| l.marked));
    let plain = flat(&b, Mark::None).shape.outer.area().abs();
    let less = plain - f.shape.outer.area().abs();
    assert!(less > 8.0 * 1.2 * 1.2 && less < 8.0 * 4.0, "{less}");
}

#[test]
fn a_cut_out_in_the_bend_breaks_its_line() {
    let b = read("bent_across").bent.unwrap();
    let f = flat(&b, Mark::Dots);
    assert_eq!((f.bends.len(), f.bends[0].parts.len()), (1, 2));
    // On each piece of the line, off the rim, and none in the opening.
    assert!(f.dots.len() >= 2 && f.bends[0].marked);
    assert!((f.dots.iter()).all(|p| f.shape.outer.contains(p.0, p.1)));
}

/// Two plates that meet in an edge, 50 and 30 mm outside: laid flat as the bend a press makes,
/// with the outer sizes it was drawn with.
#[test]
fn a_corner_drawn_sharp_is_laid_flat_as_a_bend() {
    let b = read("bent_sharp").bent.unwrap();
    assert_eq!(
        (b.radii.len(), b.radii[0].r, b.radii[0].sharp),
        (1, 2.0, true)
    );
    let f = flat(&b, Mark::Notches);
    near(&size(&f), &[40.0, 46.0 + 26.0 + quarter(2.0, 2.0, 0.33)]);
    near(&f.up.legs, &[50.0, 30.0]);
    assert_eq!((f.bends.len(), f.shape.holes.len()), (1, 2));
    assert!(f.bends[0].marked && f.bends[0].sharp && (f.bends[0].angle - 90.0).abs() < 1e-6);
    // The holes keep their distance from the outer ends: 25 of 50 and 18 of 30.
    let b = |i: usize| f.shape.holes[i].bbox();
    let mut at: Vec<f64> = (0..2).map(|i| (b(i).min_y + b(i).max_y) / 2.0).collect();
    at.sort_by(f64::total_cmp);
    let from_the_end = [at[0], size(&f)[1] - at[1]];
    near(&from_the_end, &[25.0, 12.0]);
}

/// Sharp inside, round outside, and the rims rounded on one side only: the cut is the larger one.
#[test]
fn a_mount_with_rounded_rims() {
    let p = read("bent_mount");
    assert_eq!(&p.notes[..], &[Note::Slanted]);
    let b = p.bent.unwrap();
    let f = flat(&b, Mark::None);
    near(&size(&f), &[64.0, 121.0 + quarter(3.0, 3.0, 0.33)]);
    near(&f.up.legs, &[68.0, 65.0]);
    // Of the countersunk holes the narrow end.
    let mut wide: Vec<f64> = f.shape.holes.iter().map(|h| h.bbox().width()).collect();
    wide.sort_by(f64::total_cmp);
    assert_eq!(wide.len(), 9);
    assert!(
        wide[4..8].iter().all(|w| (w - 6.0).abs() < 0.02),
        "{wide:?}"
    );
    assert!((wide[8] - 38.0).abs() < 0.02);
}

#[test]
fn what_cannot_be_laid_flat_says_why() {
    for (name, why) in [
        ("bent_tube", Note::BentClosed),
        ("bent_uneven", Note::BentUneven),
        ("bent_laps", Note::BentOverlap),
        ("bent_lips", Note::BentRelief),
    ] {
        let p = read(name);
        assert_eq!((p.kind, &p.notes[..]), (Kind::Solid, &[why][..]), "{name}");
        // A side of it can be cut all the same.
        assert!(p.bent.is_none() && p.proposed.is_some());
    }
}

/// DIN 6935: 0.33 where the radius is as large as the sheet is thick, never beyond the middle.
#[test]
fn the_estimated_k() {
    assert_eq!(k_factor(3.0, 3.0), 0.33);
    assert_eq!(k_factor(1.0, 2.0), 0.25);
    assert_eq!(k_factor(50.0, 2.0), 0.5);
    assert_eq!(k_factor(0.05, 5.0), 0.0);
}
