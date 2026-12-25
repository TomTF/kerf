//! STEP files written by another CAD core (Open CASCADE), which also says how large the bodies are.

use kerf_cam::model::{Mesh, Model, Surface, V3, cross, dot, turn};
use kerf_cam::solid::{Kind, Note, StudioPart};
use kerf_step::{Trouble, model};

fn text(name: &str) -> String {
    let path = format!("{}/tests/files/{name}.step", env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(path).unwrap()
}
fn read(name: &str) -> Model {
    model(&text(name)).unwrap()
}
fn near(a: f64, b: f64, d: f64, what: &str) {
    assert!((a - b).abs() < d, "{what}: {a} is not {b}");
}

/// Volume, surface and box of a body, all from its triangles.
fn sizes(m: &Mesh) -> (f64, f64, [f64; 6]) {
    let (mut volume, mut area) = (0.0, 0.0);
    let mut b = [f64::MAX, f64::MAX, f64::MAX, f64::MIN, f64::MIN, f64::MIN];
    for t in 0..m.tris.len() {
        let c: [V3; 3] = m.corners(t);
        let n = turn(&c);
        volume += dot(c[0], cross(c[1], c[2])) / 6.0;
        area += dot(n, n).sqrt() / 2.0;
        for p in c {
            for i in 0..3 {
                b[i] = b[i].min(p[i]);
                b[i + 3] = b[i + 3].max(p[i]);
            }
        }
    }
    (volume, area, b)
}

/// Name, volume, surface, box.
const KNOWN: [(&str, f64, f64, [f64; 6]); 10] = [
    (
        "cone",
        12566.4,
        3522.1,
        [-20.0, -20.0, 0.0, 20.0, 20.0, 30.0],
    ),
    (
        "sphere",
        33510.3,
        5026.5,
        [-20.0, -20.0, -20.0, 20.0, 20.0, 20.0],
    ),
    (
        "torus",
        37899.3,
        9474.8,
        [-38.0, -38.0, -8.0, 38.0, 38.0, 8.0],
    ),
    (
        "shaft",
        152726.2,
        19344.6,
        [0.0, -20.0, -20.0, 160.0, 20.0, 20.0],
    ),
    (
        "vase",
        64441.3,
        9588.5,
        [-26.1, -26.1, 0.0, 26.1, 26.1, 60.0],
    ),
    (
        "ball_cut",
        24097.8,
        5275.5,
        [-20.0, -20.0, -19.4, 20.0, 20.0, 8.0],
    ),
    ("loft", 98790.5, 13046.0, [0.0, 0.0, 0.0, 60.0, 60.0, 50.0]),
    (
        "ellipse",
        10053.1,
        5801.6,
        [-40.0, -20.0, 0.0, 40.0, 20.0, 4.0],
    ),
    (
        "u_profile",
        53408.5,
        37490.4,
        [0.0, 0.0, 0.0, 80.0, 120.0, 40.0],
    ),
    (
        "plate_inch",
        96261.8,
        42307.3,
        [0.0, 0.0, 0.0, 200.0, 100.0, 5.0],
    ),
];

/// Every kind of surface: a gap, a face too many or one turned inside out would show here.
#[test]
fn bodies_are_as_large_as_the_program_that_wrote_them_says() {
    for (name, volume, area, size) in KNOWN {
        let m = read(name);
        assert_eq!(m.bodies.len(), 1, "{name}");
        let (v, a, b) = sizes(m.bodies[0].mesh.as_ref().unwrap());
        near(v / volume, 1.0, 0.01, name);
        near(a / area, 1.0, 0.01, name);
        for (x, y) in b.into_iter().zip(size) {
            near(x, y, 0.1, name);
        }
    }
}

/// Other programs do not say which rim is the outer one, and break lines wherever they like.
#[test]
fn other_ways_to_write_the_same_file_change_nothing() {
    for (name, ..) in KNOWN {
        let good = text(name);
        let other = good
            .replace("FACE_OUTER_BOUND", "FACE_BOUND")
            .replace([' ', '\n', '\r'], "")
            .replace(',', ",\r\n ");
        let size = |t: &str| sizes(model(t).unwrap().bodies[0].mesh.as_ref().unwrap());
        let ((v, a, _), (w, b, _)) = (size(&good), size(&other));
        near(w / v, 1.0, 1e-9, name);
        near(b / a, 1.0, 1e-9, name);
    }
}

fn only(name: &str) -> StudioPart {
    let mut p = read(name).parts();
    assert_eq!(p.len(), 1);
    p.remove(0)
}

#[test]
fn a_plate_in_inches_is_cut_in_millimetres() {
    let p = only("plate_inch");
    assert_eq!((p.kind, p.cuts[0].thickness), (Kind::Flat, Some(5.0)));
    let s = &p.cuts[0].shape;
    let b = s.outer.bbox();
    near(b.width(), 200.0, 1e-6, "width");
    near(b.height(), 100.0, 1e-6, "height");
    let mut round: Vec<f64> = (s.holes.iter())
        .filter_map(|h| h.circle_diameter())
        .collect();
    round.sort_by(f64::total_cmp);
    assert_eq!((s.holes.len(), round.len()), (3, 2));
    near(round[0], 10.0, 1e-6, "hole");
    near(round[1], 20.0, 1e-6, "hole");
    // Four corners rounded with arcs, not with short lines.
    assert_eq!(s.outer.verts.len(), 12);
}

#[test]
fn a_bent_sheet_has_its_faces_and_says_where_it_is_bent() {
    let m = read("u_profile");
    let radii = m.bodies[0].faces.iter().filter_map(|f| match f.surface {
        Surface::Cylinder { radius, .. } => Some(radius.round() as i64),
        _ => None,
    });
    let mut radii: Vec<i64> = radii.collect();
    radii.sort_unstable();
    // Two bends from inside and outside, a hole of 12 and two of 8.
    assert_eq!(radii, [3, 3, 4, 4, 6, 6, 6]);
    let p = &m.parts()[0];
    assert_eq!((p.kind, p.notes.len()), (Kind::Bent, 0));
    assert_eq!(p.proposed.as_deref(), Some("unfold"));
    // Besides the flat form its faces can still be cut.
    let base = &p.cuts[1];
    assert_eq!(base.thickness, Some(3.0));
    near(base.shape.outer.bbox().width(), 68.0, 1e-6, "base");
}

#[test]
fn several_bodies_come_each_once_with_a_name() {
    let p = read("several").parts();
    assert_eq!(p.len(), 4);
    assert!(p.iter().all(|p| !p.name.is_empty() && !p.cuts.is_empty()));
    assert_eq!(p.iter().filter(|p| p.kind == Kind::Flat).count(), 3);
    assert_eq!(p[0].cuts[0].thickness, Some(4.0));
}

#[test]
fn a_name_the_cad_core_made_up_is_none() {
    let made_up = text("cone").replace("'cone 9'", "'Open CASCADE STEP translator 8.0 1'");
    assert_eq!(model(&made_up).unwrap().bodies[0].name, "");
}

#[test]
fn what_is_no_step_file_or_empty_is_said() {
    assert_eq!(model("0\nSECTION\n").unwrap_err(), Trouble::Other);
    let empty = "ISO-10303-21;HEADER;ENDSEC;DATA;#1=PLANE('',$);ENDSEC;END-ISO-10303-21;";
    assert_eq!(model(empty).unwrap_err(), Trouble::Empty);
}

/// Cut off, or with numbers and names exchanged: something comes out or a reason, and soon.
#[test]
fn damaged_files_do_no_harm() {
    for name in ["shaft", "ball_cut", "loft", "vase"] {
        let good = text(name);
        for k in 1..12 {
            let _ = model(&good[..good.len() * k / 12]).map(|m| m.parts());
        }
        for (from, to) in [
            ("CIRCLE(", "LINE("),
            ("LINE(", "CIRCLE("),
            ("PLANE(", "CYLINDRICAL_SURFACE("),
            ("SPHERICAL_SURFACE(", "TOROIDAL_SURFACE("),
            (",.T.", ",.F."),
            ("(0.,", "(1.E300,"),
            ("1.", "-0."),
            ("#1", "#2"),
            ("(4,", "(900000000,"),
        ] {
            let _ = model(&good.replace(from, to)).map(|m| m.parts());
        }
    }
    let gone = text("shaft").replace("TOROIDAL_SURFACE(", "UNHEARD_OF(");
    let p = model(&gone).unwrap().parts();
    assert!(!p[0].cuts.is_empty() && !p[0].notes.contains(&Note::Unread));
}
