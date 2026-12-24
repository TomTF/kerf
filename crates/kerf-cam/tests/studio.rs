//! Parts of an Onshape Part Studio as cut outlines. The bodies are built here as Onshape describes
//! them in its published interface (metres, edges with start, middle, end and length); no answer
//! of a real document is among them, as those need an account.

use kerf_cam::solid::{Studio, StudioImport, import};
use serde_json::{Value, json};
use std::f64::consts::{PI, TAU};

type P = (f64, f64);
type V = [f64; 3];

/// An edge of an outline, drawn flat (mm).
#[derive(Clone)]
enum E {
    Line(P, P),
    /// Middle, radius, from and to (radians, counter-clockwise when rising).
    Arc(P, f64, f64, f64),
    Circle(P, f64),
    /// Degree, knots, control points with weight.
    Spline(usize, Vec<f64>, Vec<(f64, f64, f64)>, Weights),
    Ellipse(P, f64, f64, f64),
}
#[derive(Clone, Copy, PartialEq)]
enum Weights {
    None,
    Beside,
    Multiplied,
}
use E::*;

/// Where the flat drawing lies in space: `u` right, `v` up, `n` towards the eye.
#[derive(Clone, Copy)]
struct Frame(V, V, V);
const TOP: Frame = Frame([1., 0., 0.], [0., 1., 0.], [0., 0., 1.]);
const FRONT: Frame = Frame([1., 0., 0.], [0., 0., 1.], [0., -1., 0.]);
const RIGHT: Frame = Frame([0., 1., 0.], [0., 0., 1.], [1., 0., 0.]);

impl Frame {
    /// In metres, moved away from the origin.
    fn at(&self, p: P, z: f64) -> Value {
        let c = |i: usize| (self.0[i] * p.0 + self.1[i] * p.1 + self.2[i] * z + 17.0) / 1000.0;
        json!({ "btType": "BTVector3d-389", "x": c(0), "y": c(1), "z": c(2) })
    }
    fn dir(&self, p: P, z: f64) -> Value {
        let c = |i: usize| self.0[i] * p.0 + self.1[i] * p.1 + self.2[i] * z;
        json!({ "x": c(0), "y": c(1), "z": c(2) })
    }
}

fn on(e: &E, t: f64) -> P {
    match e {
        Line(a, z) => (a.0 + (z.0 - a.0) * t, a.1 + (z.1 - a.1) * t),
        Arc(c, r, f, g) => {
            let w = f + (g - f) * t;
            (c.0 + r * w.cos(), c.1 + r * w.sin())
        }
        Circle(c, r) => (c.0 + r * (TAU * t).cos(), c.1 + r * (TAU * t).sin()),
        Ellipse(c, a, b, w) => {
            let (x, y) = (a * (TAU * t).cos(), b * (TAU * t).sin());
            (
                c.0 + x * w.cos() - y * w.sin(),
                c.1 + x * w.sin() + y * w.cos(),
            )
        }
        // Only Bézier pieces here: de Casteljau, weighted.
        Spline(_, _, c, _) => {
            let mut d: Vec<_> = c.iter().map(|c| (c.0 * c.2, c.1 * c.2, c.2)).collect();
            while d.len() > 1 {
                let mix = |a: f64, b: f64| a + (b - a) * t;
                d = (d.windows(2))
                    .map(|w| {
                        (
                            mix(w[0].0, w[1].0),
                            mix(w[0].1, w[1].1),
                            mix(w[0].2, w[1].2),
                        )
                    })
                    .collect();
            }
            (d[0].0 / d[0].2, d[0].1 / d[0].2)
        }
    }
}

fn long(e: &E) -> f64 {
    let n = 20000;
    (0..n)
        .map(|k| {
            let (a, b) = (on(e, k as f64 / n as f64), on(e, (k + 1) as f64 / n as f64));
            (a.0 - b.0).hypot(a.1 - b.1)
        })
        .sum()
}

#[derive(Default)]
struct Body {
    edges: Vec<Value>,
    faces: Vec<Value>,
}

impl Body {
    /// `back`: the edge starts at its other end, as Onshape is free to say.
    fn edge(&mut self, f: Frame, e: &E, z: f64, back: bool) -> String {
        let id = format!("E{}", self.edges.len());
        let at = |t: f64| f.at(on(e, if back { 1.0 - t } else { t }), z);
        let curve = match e {
            Line(..) => json!({ "type": "LINE", "origin": at(0.0) }),
            Arc(c, r, ..) | Circle(c, r) => {
                json!({ "type": "CIRCLE", "origin": f.at(*c, z), "radius": r / 1000.0, "normal": f.dir((0., 0.), 1.0) })
            }
            Ellipse(c, a, b, w) => json!({
                "type": "ELLIPSE", "origin": f.at(*c, z), "majorRadius": a / 1000.0, "minorRadius": b / 1000.0,
                "majorAxis": f.dir((w.cos(), w.sin()), 0.0), "normal": f.dir((0., 0.), 1.0),
            }),
            Spline(p, knots, ctrl, w) => {
                let mut flat = vec![];
                for c in ctrl {
                    let q = f.at((c.0, c.1), z);
                    let k = if *w == Weights::Multiplied { c.2 } else { 1.0 };
                    flat.extend(["x", "y", "z"].map(|a| q[a].as_f64().unwrap() * k));
                    if *w != Weights::None {
                        flat.push(c.2);
                    }
                }
                json!({ "type": "BCURVE", "degree": p, "knots": knots, "controlPoints": flat,
                    "isRational": *w != Weights::None, "isPeriodic": false })
            }
        };
        self.edges.push(json!({
            "id": id, "curve": curve,
            "geometry": { "startPoint": at(0.0), "quarterPoint": at(0.25), "midPoint": at(0.5), "endPoint": at(1.0), "length": long(e) / 1000.0 },
        }));
        id
    }

    fn loop_of(ids: &[String], outer: bool) -> Value {
        let c: Vec<_> = ids
            .iter()
            .map(|i| json!({ "edgeId": i, "orientation": true }))
            .collect();
        json!({ "coedges": c, "isOuter": outer, "isInner": !outer })
    }

    fn plane(&mut self, f: Frame, z: f64, up: f64, area: f64, loops: Vec<Value>) {
        self.faces.push(json!({
            "id": format!("F{}", self.faces.len()), "area": area / 1e6, "loops": loops,
            "surface": { "type": "PLANE", "origin": f.at((0., 0.), z), "normal": f.dir((0., 0.), up) },
        }));
    }

    /// A ring of edges at two heights with a wall between; the ids at both.
    fn wall(&mut self, f: Frame, ring: &[E], z0: f64, z1: f64) -> [Vec<String>; 2] {
        let ids = [z0, z1].map(|z| {
            (ring.iter().enumerate())
                .map(|(i, e)| self.edge(f, e, z, i % 2 == 1))
                .collect::<Vec<_>>()
        });
        self.faces.push(json!({ "id": format!("F{}", self.faces.len()), "area": 1e-9, "surface": { "type": "CYLINDER" }, "loops": [Self::loop_of(&ids[0], true), Self::loop_of(&ids[1], false)] }));
        ids
    }

    /// A plate `t` thick with holes straight through.
    fn plate(f: Frame, t: f64, area: f64, outer: &[E], holes: &[Vec<E>]) -> Body {
        let mut b = Body::default();
        let o = b.wall(f, outer, 0.0, t);
        let h: Vec<_> = holes.iter().map(|h| b.wall(f, h, 0.0, t)).collect();
        for (k, z) in [0.0, t].into_iter().enumerate() {
            let mut loops = vec![Self::loop_of(&o[k], true)];
            loops.extend(h.iter().map(|h| Self::loop_of(&h[k], false)));
            b.plane(f, z, if k == 0 { -1.0 } else { 1.0 }, area, loops);
        }
        b
    }

    fn json(self, id: &str) -> Value {
        json!({ "id": id, "type": "SOLID", "faces": self.faces, "edges": self.edges, "properties": { "name": "aus dem Körper" } })
    }
}

fn read(bodies: Vec<Value>) -> StudioImport {
    let parts: Vec<_> = bodies
        .iter()
        .map(|b| json!({ "partId": b["id"], "name": format!("Teil {}", b["id"].as_str().unwrap()), "bodyType": "solid", "isFlattenedBody": false }))
        .collect();
    import(&Studio {
        parts: json!(parts),
        bodies: json!({ "bodies": bodies }),
        flat: Value::Null,
    })
}

fn rect(w: f64, h: f64) -> Vec<E> {
    let p = [(0., 0.), (w, 0.), (w, h), (0., h)];
    (0..4).map(|i| Line(p[i], p[(i + 1) % 4])).collect()
}

fn near(a: f64, b: f64, d: f64) {
    assert!((a - b).abs() < d, "{a} is not {b}");
}

/// Areas of the outline and its holes.
fn areas(r: &StudioImport, i: usize) -> (f64, Vec<f64>) {
    let s = &r.parts[i].part.shape;
    let mut h: Vec<f64> = s.holes.iter().map(|h| h.area().abs()).collect();
    h.sort_by(f64::total_cmp);
    (s.outer.area().abs(), h)
}

#[test]
fn a_plate_with_a_hole_comes_in_millimetres() {
    let r = read(vec![
        Body::plate(
            TOP,
            5.0,
            5000.0,
            &rect(100., 50.),
            &[vec![Circle((20., 30.), 6.)]],
        )
        .json("A"),
    ]);
    assert!(
        r.warnings.is_empty() && r.rest.notes.is_empty(),
        "{:?}",
        r.warnings
    );
    let p = &r.parts[0];
    assert_eq!(
        (p.name.as_str(), p.thickness, p.bent),
        ("Teil A", Some(5.0), false)
    );
    let b = p.part.shape.outer.bbox();
    near(b.max_x, 100.0, 1e-6);
    near(b.max_y, 50.0, 1e-6);
    near(b.min_x, 0.0, 1e-6);
    let hole = &p.part.shape.holes[0];
    near(hole.circle_diameter().unwrap(), 12.0, 1e-6);
    let h = hole.bbox();
    near((h.min_x + h.max_x) / 2.0, 20.0, 1e-6);
    near((h.min_y + h.max_y) / 2.0, 30.0, 1e-6);
}

/// Mirrored, the part would not fit: it is seen as in Onshape's view from that side.
#[test]
fn a_part_is_never_mirrored() {
    for f in [TOP, FRONT, RIGHT] {
        let r = read(vec![
            Body::plate(
                f,
                3.0,
                5000.0,
                &rect(100., 50.),
                &[vec![Circle((10., 40.), 3.)]],
            )
            .json("A"),
        ]);
        let h = r.parts[0].part.shape.holes[0].bbox();
        near((h.min_x + h.max_x) / 2.0, 10.0, 1e-6);
        near((h.min_y + h.max_y) / 2.0, 40.0, 1e-6);
        assert_eq!(r.parts[0].thickness, Some(3.0));
    }
}

#[test]
fn arcs_stay_arcs_also_beyond_a_half_circle() {
    // A keyhole plate: a three-quarter circle closed by two lines.
    let ring = vec![
        Arc((0., 0.), 20., -PI * 0.75, PI * 0.75),
        Line((20. * (PI * 0.75).cos(), 20. * (PI * 0.75).sin()), (0., 0.)),
        Line(
            (0., 0.),
            (20. * (PI * 0.75).cos(), -20. * (PI * 0.75).sin()),
        ),
    ];
    let r = read(vec![Body::plate(TOP, 4.0, 942.0, &ring, &[]).json("A")]);
    let c = &r.parts[0].part.shape.outer;
    near(c.area().abs(), PI * 400.0 * 0.75, 1e-3);
    assert!(c.verts.len() <= 5, "{}", c.verts.len());
}

#[test]
fn ellipses_and_splines_keep_their_shape() {
    let r = read(vec![
        Body::plate(TOP, 4.0, 2000.0, &[Ellipse((0., 0.), 40., 15., 0.4)], &[]).json("A"),
    ]);
    near(areas(&r, 0).0, PI * 600.0, 1.5);

    // A quarter circle as a weighted spline, closed by two lines; both ways of writing weights.
    let w = 0.5_f64.sqrt();
    for how in [Weights::Beside, Weights::Multiplied] {
        let ring = vec![
            Line((0., 0.), (30., 0.)),
            Spline(
                2,
                vec![0., 0., 0., 1., 1., 1.],
                vec![(30., 0., 1.), (30., 30., w), (0., 30., 1.)],
                how,
            ),
            Line((0., 30.), (0., 0.)),
        ];
        let r = read(vec![Body::plate(FRONT, 4.0, 700.0, &ring, &[]).json("A")]);
        assert!(r.warnings.is_empty(), "{:?}", r.warnings);
        near(areas(&r, 0).0, PI * 900.0 / 4.0, 1.0);
    }
    let wave = Spline(
        3,
        vec![0., 0., 0., 0., 1., 1., 1., 1.],
        vec![
            (60., 0., 1.),
            (90., 20., 1.),
            (30., 20., 1.),
            (60., 40., 1.),
        ],
        Weights::None,
    );
    let ring = vec![
        Line((0., 0.), (60., 0.)),
        wave,
        Line((60., 40.), (0., 40.)),
        Line((0., 40.), (0., 0.)),
    ];
    let r = read(vec![Body::plate(TOP, 4.0, 2400.0, &ring, &[]).json("A")]);
    near(areas(&r, 0).0, 2400.0, 1.0);
    assert!(r.parts[0].part.shape.outer.bbox().max_x > 65.0);
}

/// Onshape may give the whole spline and only a stretch of it as the edge.
#[test]
fn an_edge_can_be_a_stretch_of_its_spline() {
    let bezier = vec![(0., 0., 1.), (20., 40., 1.), (60., 40., 1.), (80., 0., 1.)];
    let whole = Spline(
        3,
        vec![0., 0., 0., 0., 1., 1., 1., 1.],
        bezier,
        Weights::None,
    );
    let (a, z) = (on(&whole, 0.2), on(&whole, 0.7));
    for back in [false, true] {
        let mut b = Body::default();
        let ids: [Vec<String>; 2] = [0.0, 6.0].map(|h| {
            let id = b.edge(TOP, &whole, h, false);
            let n = b.edges.len() - 1;
            let at = |t: f64| {
                TOP.at(
                    on(&whole, if back { 0.7 - 0.5 * t } else { 0.2 + 0.5 * t }),
                    h,
                )
            };
            // Its middle by length is not at half the parameter: any point of it will do.
            b.edges[n]["geometry"] =
                json!({ "startPoint": at(0.0), "midPoint": at(0.5), "endPoint": at(1.0) });
            vec![id, b.edge(TOP, &Line(z, a), h, false)]
        });
        for (k, h) in [0.0, 6.0].into_iter().enumerate() {
            b.plane(TOP, h, 1.0, 500.0, vec![Body::loop_of(&ids[k], true)]);
        }
        let r = read(vec![b.json("A")]);
        assert!(r.warnings.is_empty(), "{:?}", r.warnings);
        let c = &r.parts[0].part.shape.outer.bbox();
        near(c.width(), z.0 - a.0, 0.02);
        assert!(c.height() < 25.0);
    }
}

#[test]
fn pockets_are_left_out_and_countersinks_cut_to_their_hole() {
    // Top 6 mm: a pocket d 20, a countersink d 16 to d 8, one hole narrowing from both sides.
    let mut b = Body::default();
    let o = b.wall(TOP, &rect(120., 60.), 0.0, 6.0);
    let pocket = b.wall(TOP, &[Circle((20., 30.), 10.)], 3.0, 6.0);
    let (wide, narrow) = (
        b.edge(TOP, &Circle((60., 30.), 8.), 6.0, false),
        b.edge(TOP, &Circle((60., 30.), 4.), 0.0, false),
    );
    let waist = [0.0, 3.0, 6.0].map(|z| {
        b.edge(
            TOP,
            &Circle((100., 30.), if z == 3.0 { 5. } else { 6. }),
            z,
            false,
        )
    });
    let l = |i: &String| Body::loop_of(std::slice::from_ref(i), false);
    b.plane(
        TOP,
        0.0,
        -1.0,
        7000.0,
        vec![Body::loop_of(&o[0], true), l(&narrow), l(&waist[0])],
    );
    b.plane(
        TOP,
        6.0,
        1.0,
        6500.0,
        vec![
            Body::loop_of(&o[1], true),
            l(&pocket[1][0]),
            l(&wide),
            l(&waist[2]),
        ],
    );
    b.plane(TOP, 3.0, 1.0, 314.0, vec![Body::loop_of(&pocket[0], true)]);
    let r = read(vec![b.json("A")]);
    let (_, holes) = areas(&r, 0);
    assert_eq!(holes.len(), 2);
    near(holes[0], PI * 16.0, 1e-3);
    near(holes[1], PI * 25.0, 1e-3);
    assert_eq!(
        r.warnings,
        ["Vertiefungen gehen nicht durch und werden nicht geschnitten: Teil A"]
    );
}

#[test]
fn pockets_from_both_sides_are_no_hole() {
    let mut b = Body::default();
    let o = b.wall(TOP, &rect(60., 60.), 0.0, 6.0);
    let c = [Circle((30., 30.), 10.)];
    let (low, high) = (b.wall(TOP, &c, 0.0, 2.0), b.wall(TOP, &c, 4.0, 6.0));
    for (z, ids) in [(2.0, &low[1]), (4.0, &high[0])] {
        b.plane(TOP, z, 1.0, 314.0, vec![Body::loop_of(ids, true)]);
    }
    b.plane(
        TOP,
        0.0,
        -1.0,
        3300.0,
        vec![Body::loop_of(&o[0], true), Body::loop_of(&low[0], false)],
    );
    b.plane(
        TOP,
        6.0,
        1.0,
        3300.0,
        vec![Body::loop_of(&o[1], true), Body::loop_of(&high[1], false)],
    );
    let r = read(vec![b.json("A")]);
    assert!(areas(&r, 0).1.is_empty());
    assert_eq!(r.warnings.len(), 1);
}

/// A plate with a stud on it, and one with a slanted rim.
#[test]
fn what_is_not_flat_is_named_and_a_slanted_rim_is_cut_straight() {
    let mut stud = Body::plate(TOP, 5.0, 5000.0, &rect(100., 50.), &[]);
    let s = stud.wall(TOP, &[Circle((50., 25.), 5.)], 5.0, 25.0);
    stud.plane(TOP, 25.0, 1.0, 78.0, vec![Body::loop_of(&s[1], true)]);
    let mut rim = Body::default();
    let shifted: Vec<E> = rect(96., 46.)
        .into_iter()
        .map(|e| match e {
            Line(a, z) => Line((a.0 + 2., a.1 + 2.), (z.0 + 2., z.1 + 2.)),
            e => e,
        })
        .collect();
    let (low, high) = (
        rim.wall(TOP, &rect(100., 50.), 0.0, 3.0),
        rim.wall(TOP, &shifted, 5.0, 5.0),
    );
    rim.plane(TOP, 0.0, -1.0, 5000.0, vec![Body::loop_of(&low[0], true)]);
    rim.plane(TOP, 5.0, 1.0, 4416.0, vec![Body::loop_of(&high[1], true)]);
    let r = read(vec![stud.json("Bolzen"), rim.json("Fase")]);
    assert_eq!(r.rest.notes, ["Nicht flach: Teil Bolzen"]);
    assert_eq!(
        r.warnings,
        ["Schräge oder runde Kanten werden gerade geschnitten: Teil Fase"]
    );
    near(areas(&r, 0).0, 5000.0, 1e-3);
}

/// Round bars have flat ends, but are no sheets.
#[test]
fn a_shaft_is_no_sheet() {
    let c = |d: f64| [Circle((0., 0.), d / 2.0)];
    let mut stepped = Body::default();
    let thick = stepped.wall(TOP, &c(40.), 0.0, 30.0);
    let thin = stepped.wall(TOP, &c(30.), 30.0, 60.0);
    stepped.plane(TOP, 0.0, -1.0, 1256.0, vec![Body::loop_of(&thick[0], true)]);
    stepped.plane(
        TOP,
        30.0,
        1.0,
        550.0,
        vec![
            Body::loop_of(&thick[1], true),
            Body::loop_of(&thin[0], false),
        ],
    );
    stepped.plane(TOP, 60.0, 1.0, 706.0, vec![Body::loop_of(&thin[1], true)]);
    let mut lid = Body::default();
    let (low, high) = (
        lid.wall(TOP, &rect(100., 50.), 0.0, 3.0),
        lid.wall(TOP, &rect(98., 50.), 3.0, 5.0),
    );
    lid.plane(TOP, 0.0, -1.0, 5000.0, vec![Body::loop_of(&low[0], true)]);
    lid.plane(
        TOP,
        3.0,
        1.0,
        100.0,
        vec![Body::loop_of(&low[1], true), Body::loop_of(&high[0], false)],
    );
    lid.plane(TOP, 5.0, 1.0, 4900.0, vec![Body::loop_of(&high[1], true)]);
    let r = read(vec![
        stepped.json("A"),
        Body::plate(TOP, 150.0, 314.0, &c(20.), &[]).json("B"),
        lid.json("C"),
    ]);
    assert_eq!(r.rest.notes, ["Nicht flach: Teil A, Teil B, Teil C"]);
    assert!(r.parts.is_empty());
}

/// Of a bent sheet its flat pattern is taken; the bend lines split its faces but are not cut.
#[test]
fn a_bent_sheet_gives_its_flat_pattern() {
    let mut bent = Body::plate(TOP, 2.0, 2000.0, &rect(40., 50.), &[]);
    let up = bent.wall(RIGHT, &rect(50., 30.), 0.0, 2.0);
    bent.plane(RIGHT, 0.0, -1.0, 1500.0, vec![Body::loop_of(&up[0], true)]);
    let mut flat = Body::default();
    for z in [0.0, 2.0] {
        let e = |b: &mut Body, a: P, c: P| b.edge(TOP, &Line(a, c), z, false);
        let bend = e(&mut flat, (40., 0.), (40., 50.));
        let left = [
            ((0., 0.), (40., 0.)),
            ((40., 50.), (0., 50.)),
            ((0., 50.), (0., 0.)),
        ]
        .map(|(a, c)| e(&mut flat, a, c));
        let right = [
            ((40., 0.), (68., 0.)),
            ((68., 0.), (68., 50.)),
            ((68., 50.), (40., 50.)),
        ]
        .map(|(a, c)| e(&mut flat, a, c));
        for (side, area) in [(left, 2000.0), (right, 1400.0)] {
            let mut ids = side.to_vec();
            ids.push(bend.clone());
            flat.plane(TOP, z, 1.0, area, vec![Body::loop_of(&ids, true)]);
        }
    }
    let r = import(&Studio {
        parts: json!([
            { "partId": "B", "name": "Winkel", "isFlattenedBody": false },
            { "partId": "BF", "name": "Flat pattern of Winkel", "isFlattenedBody": true, "unflattenedPartId": "B" },
        ]),
        bodies: json!({ "bodies": [bent.json("B")] }),
        flat: json!({ "bodies": [flat.json("BF")] }),
    });
    assert_eq!(r.parts.len(), 1);
    assert_eq!(
        (
            r.parts[0].name.as_str(),
            r.parts[0].id.as_str(),
            r.parts[0].bent,
            r.parts[0].thickness
        ),
        ("Winkel", "B", true, Some(2.0))
    );
    near(areas(&r, 0).0, 68.0 * 50.0, 1e-3);
}

/// Without it the bent part is not cut as it stands.
#[test]
fn a_bent_sheet_without_its_flat_pattern_is_no_part() {
    let r = import(&Studio {
        parts: json!([
            { "partId": "B", "name": "Winkel", "isFlattenedBody": false },
            { "partId": "BF", "isFlattenedBody": true, "unflattenedPartId": "B" },
        ]),
        bodies: json!({ "bodies": [Body::plate(TOP, 2.0, 2000.0, &rect(40., 50.), &[]).json("B")] }),
        flat: Value::Null,
    });
    assert!(r.parts.is_empty());
    assert_eq!(r.warnings.len(), 1);
}

/// Better no part than a wrong one.
#[test]
fn a_curve_that_does_not_match_its_points_makes_the_part_unreadable() {
    let good = || {
        Body::plate(
            TOP,
            5.0,
            5000.0,
            &rect(100., 50.),
            &[vec![Circle((20., 30.), 6.)]],
        )
    };
    let broken: [fn(&mut Value); 6] = [
        |b| b["edges"][8]["curve"]["radius"] = json!(0.007),
        |b| b["edges"][8]["geometry"]["length"] = json!(0.03),
        |b| b["edges"][8]["curve"]["type"] = json!("ICURVE"),
        |b| b["edges"][4]["geometry"]["endPoint"]["x"] = json!(0.09),
        |b| b["edges"][8]["curve"] = Value::Null,
        |b| b["edges"][9]["geometry"]["midPoint"]["y"] = json!(0.5),
    ];
    assert_eq!(read(vec![good().json("A")]).parts.len(), 1);
    for (i, f) in broken.iter().enumerate() {
        let mut b = good().json("A");
        f(&mut b);
        let r = read(vec![b, good().json("B")]);
        assert_eq!(r.parts.len(), 1, "case {i}");
        assert_eq!(r.parts[0].id, "B");
        assert!(r.warnings.len() + r.rest.notes.len() == 1, "case {i}");
    }
}

#[test]
fn nonsense_gives_no_parts_and_no_crash() {
    for v in [
        json!(null),
        json!({}),
        json!([1, "a"]),
        json!({ "bodies": [{}, { "id": "A", "type": "SOLID" }, { "id": "B", "type": "SOLID", "faces": [{ "surface": { "type": "PLANE" } }], "edges": [{}] }] }),
    ] {
        let r = import(&Studio {
            parts: v.clone(),
            bodies: v,
            flat: Value::Null,
        });
        assert!(r.parts.is_empty());
    }
}

#[test]
fn parts_lie_side_by_side() {
    let one = |id: &str, w: f64| Body::plate(TOP, 5.0, w * 50.0, &rect(w, 50.), &[]).json(id);
    let r = read(vec![
        one("A", 100.),
        one("B", 60.),
        one("C", 80.),
        one("D", 30.),
    ]);
    let boxes: Vec<_> = r
        .parts
        .iter()
        .map(|p| {
            let b = p.part.shape.outer.bbox();
            (
                p.part.x,
                p.part.y,
                p.part.x + b.width(),
                p.part.y + b.height(),
            )
        })
        .collect();
    for i in 0..4 {
        for j in 0..i {
            let (a, b) = (boxes[i], boxes[j]);
            assert!(
                a.0 >= b.2 || b.0 >= a.2 || a.1 >= b.3 || b.1 >= a.3,
                "{i} on {j}"
            );
        }
    }
}
