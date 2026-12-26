//! Parts and sketches of an Onshape Part Studio as cut outlines. The bodies are built here as Onshape describes
//! them in its published interface (metres, edges with start, middle, end and length); no answer
//! of a real document is among them, as those need an account.

use base64::{Engine, prelude::BASE64_STANDARD};
use kerf_cam::Shape;
use kerf_cam::sketches::{self, StudioSketch};
use kerf_cam::solid::{Cut, Kind, Note, Side, StudioPart};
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

/// The answers about one Part Studio, as the app keeps them.
#[derive(serde::Serialize)]
struct Studio {
    parts: Value,
    bodies: Value,
    flat: Value,
    mesh: Value,
}

fn import(s: &Studio) -> Vec<StudioPart> {
    let text = serde_json::to_string(s).unwrap();
    kerf_onshape::read::model(&text).map_or(vec![], |m| m.parts())
}

fn read_sketches(answer: &Value) -> Vec<StudioSketch> {
    let all = kerf_onshape::read::sketches(answer);
    all.iter().filter_map(sketches::read).collect()
}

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
    /// The triangles, face by face.
    mesh: Vec<Value>,
}

/// An outline as points, as fine as Onshape is asked for.
fn points(ring: &[E]) -> Vec<P> {
    let n = |e: &E| if matches!(e, Line(..)) { 1 } else { 48 };
    (ring.iter())
        .flat_map(|e| (0..n(e)).map(move |k| on(e, k as f64 / n(e) as f64)))
        .collect()
}

/// Between all heights of the corners the area falls apart into strips, each two triangles.
fn strips(rings: &[Vec<P>]) -> Vec<[P; 3]> {
    let mut ys: Vec<f64> = rings.iter().flatten().map(|p| p.1).collect();
    ys.sort_by(f64::total_cmp);
    ys.dedup_by(|a, b| (*a - *b).abs() < 1e-9);
    let mut out = vec![];
    for w in ys.windows(2) {
        let (lo, hi, mid) = (w[0], w[1], (w[0] + w[1]) / 2.0);
        let mut cross: Vec<(f64, f64)> = (rings.iter())
            .flat_map(|r| (0..r.len()).map(move |i| (r[i], r[(i + 1) % r.len()])))
            .filter(|(a, b)| (a.1 < mid) != (b.1 < mid))
            .map(|(a, b)| {
                let x = |y: f64| a.0 + (b.0 - a.0) * (y - a.1) / (b.1 - a.1);
                (x(lo), x(hi))
            })
            .collect();
        cross.sort_by(|a, b| (a.0 + a.1).total_cmp(&(b.0 + b.1)));
        for c in cross.chunks(2) {
            let (a, b, d, e) = ((c[0].0, lo), (c[1].0, lo), (c[1].1, hi), (c[0].1, hi));
            out.extend([[a, b, d], [a, d, e]]);
        }
    }
    out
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

    fn facets(&mut self, face: usize, tris: Vec<[Value; 3]>, normal: Option<Value>) {
        let facets: Vec<_> = (tris.into_iter())
            .map(|v| match &normal {
                Some(n) => json!({ "vertices": v, "normal": n }),
                None => json!({ "vertices": v }),
            })
            .collect();
        self.mesh
            .push(json!({ "id": format!("F{face}"), "facets": facets }));
    }

    /// A body from `z0` to `z1` along the eye, with its triangles.
    fn prism(&mut self, f: Frame, z0: f64, z1: f64, outer: &[E], holes: &[Vec<E>]) {
        let rings: Vec<&[E]> = std::iter::once(outer)
            .chain(holes.iter().map(Vec::as_slice))
            .collect();
        let mut ids = vec![];
        for (k, ring) in rings.iter().enumerate() {
            let face = self.faces.len();
            ids.push(self.wall(f, ring, z0, z1));
            let p = points(ring);
            let tris = (0..p.len()).flat_map(|i| {
                let (a, b) = (p[i], p[(i + 1) % p.len()]);
                let (a, b) = if k == 0 { (a, b) } else { (b, a) };
                [
                    [f.at(a, z0), f.at(b, z0), f.at(b, z1)],
                    [f.at(a, z0), f.at(b, z1), f.at(a, z1)],
                ]
            });
            self.facets(face, tris.collect(), None);
        }
        let all: Vec<Vec<P>> = rings.iter().map(|r| points(r)).collect();
        let tris = strips(&all);
        let area: f64 = (tris.iter())
            .map(|[a, b, c]| ((b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0)) / 2.0)
            .sum();
        for (k, (z, up)) in [(z0, -1.0), (z1, 1.0)].into_iter().enumerate() {
            let face = self.faces.len();
            let loops = (ids.iter().enumerate()).map(|(i, r)| Self::loop_of(&r[k], i == 0));
            self.plane(f, z, up, area, loops.collect());
            // The way round is not to be relied on: the normal is.
            let tris = tris.iter().map(|t| t.map(|p| f.at(p, z)));
            self.facets(face, tris.collect(), Some(f.dir((0., 0.), up)));
        }
    }

    fn json(self, id: &str) -> Value {
        json!({ "id": id, "type": "SOLID", "faces": self.faces, "edges": self.edges, "properties": { "name": "aus dem Körper" } })
    }
}

/// With the triangles of the bodies, as Onshape sends them beside.
fn solid(b: Body, change: fn(&mut Value)) -> StudioPart {
    let mesh = json!([{ "id": "A", "faces": b.mesh }]);
    let mut body = b.json("A");
    change(&mut body);
    let mut r = import(&Studio {
        parts: json!([{ "partId": "A", "name": "Teil" }]),
        bodies: json!({ "bodies": [body] }),
        flat: Value::Null,
        mesh,
    });
    assert_eq!(r.len(), 1);
    r.remove(0)
}

fn cut<'a>(p: &'a StudioPart, key: &str) -> &'a Cut {
    p.cuts.iter().find(|c| c.key == key).unwrap()
}
/// The faces that look to one side.
fn looks(p: &StudioPart, s: Side) -> Vec<&Cut> {
    let faces = p.cuts.iter().filter(|c| c.key.starts_with("face:"));
    faces.filter(|c| c.side == Some(s)).collect()
}
fn size(s: &Shape) -> P {
    let b = s.outer.bbox();
    near(b.min_x, 0.0, 1e-9);
    near(b.min_y, 0.0, 1e-9);
    (b.width(), b.height())
}

fn read(bodies: Vec<Value>) -> Vec<StudioPart> {
    let parts: Vec<_> = bodies
        .iter()
        .map(|b| json!({ "partId": b["id"], "name": format!("Teil {}", b["id"].as_str().unwrap()), "bodyType": "solid", "isFlattenedBody": false }))
        .collect();
    import(&Studio {
        parts: json!(parts),
        bodies: json!({ "bodies": bodies }),
        flat: Value::Null,
        mesh: Value::Null,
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
fn areas(r: &[StudioPart], i: usize) -> (f64, Vec<f64>) {
    let s = &r[i].cuts[0].shape;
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
    let p = &r[0];
    assert!(p.notes.is_empty());
    assert_eq!(
        (p.name.as_str(), p.cuts[0].thickness, p.kind),
        ("Teil A", Some(5.0), Kind::Flat)
    );
    assert_eq!(p.proposed.as_deref(), Some("flat"));
    let b = p.cuts[0].shape.outer.bbox();
    near(b.max_x, 100.0, 1e-6);
    near(b.max_y, 50.0, 1e-6);
    near(b.min_x, 0.0, 1e-6);
    let hole = &p.cuts[0].shape.holes[0];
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
        let h = r[0].cuts[0].shape.holes[0].bbox();
        near((h.min_x + h.max_x) / 2.0, 10.0, 1e-6);
        near((h.min_y + h.max_y) / 2.0, 40.0, 1e-6);
        assert_eq!(r[0].cuts[0].thickness, Some(3.0));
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
    let c = &r[0].cuts[0].shape.outer;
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
        assert!(r[0].notes.is_empty(), "{:?}", r[0].notes);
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
    assert!(r[0].cuts[0].shape.outer.bbox().max_x > 65.0);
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
        assert!(r[0].notes.is_empty(), "{:?}", r[0].notes);
        let c = &r[0].cuts[0].shape.outer.bbox();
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
    assert_eq!(r[0].notes, [Note::Pockets]);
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
    assert_eq!(r[0].notes, [Note::Pockets]);
}

/// A plate with a stud on it, and one with a slanted rim.
#[test]
fn what_is_not_flat_is_said_and_a_slanted_rim_is_cut_straight() {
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
    assert_eq!((r[0].kind, r[1].kind), (Kind::Solid, Kind::Flat));
    assert_eq!(r[1].notes, [Note::Slanted]);
    near(areas(&r, 1).0, 5000.0, 1e-3);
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
    assert!(r.iter().all(|p| p.kind == Kind::Solid));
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
        mesh: Value::Null,
    });
    assert_eq!(r.len(), 1);
    assert_eq!(
        (
            r[0].name.as_str(),
            r[0].id.as_str(),
            r[0].kind,
            r[0].cuts[0].thickness
        ),
        ("Winkel", "B", Kind::Bent, Some(2.0))
    );
    near(areas(&r, 0).0, 68.0 * 50.0, 1e-3);
}

/// Without it the bent part is not taken for a flat one, and that is said.
#[test]
fn a_bent_sheet_without_its_flat_pattern_says_so() {
    let r = import(&Studio {
        parts: json!([
            { "partId": "B", "name": "Winkel", "isFlattenedBody": false },
            { "partId": "BF", "isFlattenedBody": true, "unflattenedPartId": "B" },
        ]),
        bodies: json!({ "bodies": [Body::plate(TOP, 2.0, 2000.0, &rect(40., 50.), &[]).json("B")] }),
        flat: Value::Null,
        mesh: Value::Null,
    });
    assert_eq!(
        (r[0].kind, &r[0].notes[..]),
        (Kind::Solid, &[Note::NoPattern][..])
    );
}

/// Then the triangles take its place: never a wrong shape.
#[test]
fn a_curve_that_does_not_match_its_points_is_not_used() {
    let broken: [fn(&mut Value); 6] = [
        |b| b["edges"][8]["curve"]["radius"] = json!(0.007),
        |b| b["edges"][8]["geometry"]["length"] = json!(0.03),
        |b| b["edges"][8]["curve"]["type"] = json!("ICURVE"),
        |b| b["edges"][4]["geometry"]["endPoint"]["x"] = json!(0.09),
        |b| b["edges"][8]["curve"] = Value::Null,
        |b| b["edges"][9]["geometry"]["midPoint"]["y"] = json!(0.5),
    ];
    for (i, f) in broken.into_iter().enumerate() {
        let mut b = Body::default();
        let hole = vec![Circle((20., 30.), 6.)];
        b.prism(TOP, 0.0, 5.0, &rect(100., 50.), &[hole]);
        let p = solid(b, f);
        assert_eq!((p.kind, &p.notes[..]), (Kind::Solid, &[Note::Unread][..]));
        for side in [Side::Top, Side::Bottom] {
            let c = looks(&p, side)[0];
            assert_eq!(size(&c.shape), (100.0, 50.0), "case {i}");
            near(c.shape.outer.area().abs(), 5000.0, 1e-6);
            near(c.shape.holes[0].area().abs(), PI * 36.0, 0.5);
            assert_eq!(c.thickness, Some(5.0));
        }
    }
}

/// A plate with a wall standing at its back, as a console: `l` long.
fn console() -> Body {
    let mut b = Body::default();
    let holes = [(18., 18.), (142., 18.), (18., 50.), (100., 50.)];
    let holes: Vec<_> = holes.map(|c| vec![Circle(c, 5.5)]).to_vec();
    b.prism(TOP, 0.0, 10.0, &rect(160., 100.), &holes);
    let wall = [
        (0., 0.),
        (160., 0.),
        (160., 40.),
        (105., 105.),
        (55., 105.),
        (0., 40.),
    ];
    let wall: Vec<E> = (0..6).map(|i| Line(wall[i], wall[(i + 1) % 6])).collect();
    b.prism(
        FRONT,
        -110.0,
        -100.0,
        &wall,
        &[vec![Circle((60., 72.), 17.)]],
    );
    b
}

#[test]
fn of_a_part_that_is_not_flat_each_face_can_be_cut() {
    let p = solid(console(), |_| ());
    assert_eq!((p.kind, p.notes.len()), (Kind::Solid, 0));
    // The largest first, of two alike the upper one.
    assert_eq!(p.proposed.as_deref(), Some(p.cuts[0].key.as_str()));
    let c = &p.cuts[0];
    assert_eq!((c.side, c.thickness), (Some(Side::Top), Some(10.0)));
    assert_eq!(size(&c.shape), (160.0, 100.0));
    assert_eq!(c.shape.holes.len(), 4);
    for h in &c.shape.holes {
        near(h.circle_diameter().unwrap(), 11.0, 1e-6);
    }
    let middle = |c: &Cut| {
        let b = c.shape.holes[0].bbox();
        ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0)
    };
    // From behind the wall is seen the other way round.
    for (side, x) in [(Side::Front, 60.0), (Side::Back, 100.0)] {
        let c = looks(&p, side)
            .into_iter()
            .find(|c| c.shape.holes.len() == 1)
            .unwrap();
        assert_eq!((size(&c.shape), c.thickness), ((160.0, 105.0), Some(10.0)));
        near(middle(c).0, x, 1e-6);
        near(middle(c).1, 72.0, 1e-6);
    }
    let t = p.mesh.as_ref().unwrap();
    let numbers = |s: &str| BASE64_STANDARD.decode(s).unwrap().len() / 4;
    assert_eq!(t.ends.len(), t.faces.len());
    assert!(t.ends.is_sorted());
    assert_eq!(numbers(&t.corners), t.ends.last().unwrap() * 3);
    assert_eq!(numbers(&t.points) % 3, 0);
}

#[test]
fn the_outline_has_only_holes_one_can_look_through() {
    let p = solid(console(), |_| ());
    let top = cut(&p, "view:top");
    assert_eq!((top.side, top.depth), (Some(Side::Top), Some(105.0)));
    let (w, h) = size(&top.shape);
    near(w, 160.0, 1e-3);
    near(h, 110.0, 1e-3);
    assert_eq!(top.shape.outer.verts.len(), 4);
    // Round again, not a chain of short lines.
    assert_eq!(top.shape.holes.len(), 4);
    for h in &top.shape.holes {
        near(h.circle_diameter().unwrap(), 11.0, 1e-3);
    }
    assert_eq!(cut(&p, "view:front").shape.holes.len(), 1);
    // From the right: an L.
    let side = cut(&p, "view:side");
    near(side.shape.outer.area().abs(), 100. * 10. + 105. * 10., 0.1);
    assert_eq!(side.shape.outer.verts.len(), 6);
}

#[test]
fn a_part_without_a_large_face_is_cut_by_its_outline() {
    let mut b = Body::default();
    b.prism(RIGHT, 0.0, 210.0, &[Circle((0., 0.), 20.)], &[]);
    b.prism(RIGHT, 210.0, 280.0, &[Circle((0., 0.), 12.)], &[]);
    let p = solid(b, |_| ());
    let c = cut(&p, p.proposed.as_ref().unwrap());
    assert!(c.key.starts_with("view:"));
    near(size(&c.shape).0, 280.0, 1e-3);
    near(size(&c.shape).1, 40.0, 0.05);
    let end = cut(&p, "view:side");
    near(end.shape.outer.circle_diameter().unwrap(), 40.0, 1e-3);
    // Half round, half straight: arcs only where there is one.
    let half = [
        Arc((0., 0.), 30., 0.0, PI),
        Line((-30., 0.), (-30., -40.)),
        Line((-30., -40.), (30., -40.)),
        Line((30., -40.), (30., 0.)),
    ];
    let mut b = Body::default();
    b.prism(TOP, 0.0, 5.0, &half, &[]);
    b.prism(TOP, 5.0, 60.0, &[Circle((0., 0.), 5.)], &[]);
    let p = solid(b, |_| ());
    let c = &cut(&p, "view:top").shape.outer;
    near(c.area().abs(), PI * 450.0 + 2400.0, 1e-2);
    assert!(c.verts.len() <= 6, "{}", c.verts.len());
}

/// The triangles can also come as numbers into one list of points.
#[test]
fn triangles_by_number_and_a_tube_whose_wall_is_measured() {
    let mut b = Body::default();
    let inner: Vec<E> = rect(52., 52.)
        .into_iter()
        .map(|e| match e {
            Line(a, z) => Line((a.0 + 4., a.1 + 4.), (z.0 + 4., z.1 + 4.)),
            e => e,
        })
        .collect();
    b.prism(RIGHT, 0.0, 210.0, &rect(60., 60.), &[inner]);
    // Its walls as faces of their own.
    let z = [0.0, 60.0];
    for (k, h) in z.into_iter().enumerate() {
        let ring = rect(210., 60.);
        let ids: Vec<_> = ring.iter().map(|e| b.edge(TOP, e, h, false)).collect();
        let up = if k == 0 { -1.0 } else { 1.0 };
        let face = b.faces.len();
        b.plane(TOP, h, up, 12600.0, vec![Body::loop_of(&ids, true)]);
        let p = points(&ring);
        let at = |i: usize| TOP.at(p[i], h);
        b.facets(
            face,
            vec![[at(0), at(1), at(2)], [at(0), at(2), at(3)]],
            Some(TOP.dir((0., 0.), up)),
        );
    }
    let mut points = vec![];
    for f in &mut b.mesh {
        for t in f["facets"].as_array_mut().unwrap() {
            let from = points.len();
            points.extend(t["vertices"].as_array().unwrap().clone());
            t["indices"] = json!([from, from + 1, from + 2]);
            t.as_object_mut().unwrap().remove("vertices");
        }
    }
    let mesh = json!({ "facetPoints": points, "bodies": [{ "id": "A", "faces": b.mesh }] });
    let r = import(&Studio {
        parts: Value::Null,
        bodies: json!({ "bodies": [b.json("A")] }),
        flat: Value::Null,
        mesh,
    });
    let c = cut(&r[0], r[0].proposed.as_ref().unwrap());
    assert_eq!((c.side, c.thickness), (Some(Side::Top), Some(4.0)));
    assert_eq!(size(&c.shape), (210.0, 60.0));
    assert_eq!(cut(&r[0], "view:side").shape.holes.len(), 1);
}

/// A small tube is thin enough to be a sheet, but there is room inside.
#[test]
fn a_tube_is_no_sheet_and_a_plate_with_a_pocket_is_one() {
    let four = |w: f64, h: f64, at: f64| -> Vec<E> {
        let p = [(at, at), (at + w, at), (at + w, at + h), (at, at + h)];
        (0..4).map(|i| Line(p[i], p[(i + 1) % 4])).collect()
    };
    let add = |b: &mut Body, z: f64, up: f64, ring: Vec<E>| {
        let ids: Vec<_> = ring.iter().map(|e| b.edge(TOP, e, z, false)).collect();
        let face = b.faces.len();
        b.plane(TOP, z, up, 1.0, vec![Body::loop_of(&ids, true)]);
        let p = points(&ring);
        let t = [[0, 1, 2], [0, 2, 3]].map(|t| t.map(|i| TOP.at(p[i], z)));
        b.facets(face, t.to_vec(), Some(TOP.dir((0., 0.), up)));
    };
    let mut tube = Body::default();
    add(&mut tube, 0.0, -1.0, four(200., 20., 0.));
    add(&mut tube, 2.0, 1.0, four(200., 16., 2.));
    add(&mut tube, 18.0, -1.0, four(200., 16., 2.));
    add(&mut tube, 20.0, 1.0, four(200., 20., 0.));
    let p = solid(tube, |_| ());
    assert_eq!(p.kind, Kind::Solid);
    assert_eq!(p.cuts[0].thickness, Some(2.0));
    let mut plate = Body::default();
    add(&mut plate, 0.0, -1.0, four(200., 20., 0.));
    add(&mut plate, 4.0, 1.0, four(150., 16., 2.));
    add(&mut plate, 20.0, 1.0, four(200., 20., 0.));
    // The top is open over the pocket: only what lies beside it is there.
    plate.mesh.pop();
    let p = [(152., 0.), (200., 0.), (200., 20.), (152., 20.)];
    let t = [[0, 1, 2], [0, 2, 3]].map(|t| t.map(|i| TOP.at(p[i], 20.0)));
    plate.facets(2, t.to_vec(), Some(TOP.dir((0., 0.), 1.0)));
    let p = solid(plate, |_| ());
    assert_eq!((p.kind, p.cuts[0].thickness), (Kind::Flat, Some(20.0)));
}

fn sketch(entities: Value) -> Vec<StudioSketch> {
    read_sketches(
        &json!({ "sketches": [{ "sketch": "Skizze 1", "featureId": "F", "geomEntities": entities }] }),
    )
}
fn straight(a: P, z: P) -> Value {
    json!({ "entityType": "lineSegment", "startPoint": [a.0 / 1e3, a.1 / 1e3], "endPoint": [z.0 / 1e3, z.1 / 1e3] })
}

#[test]
fn a_sketch_gives_its_closed_shapes() {
    let bow = |extra: Value| {
        let mut e = json!({ "entityType": "arc", "center": [0.03, 0.05], "radius": 0.03, "startPoint": [0.06, 0.05], "endPoint": [0.0, 0.05] });
        for (k, v) in extra.as_object().unwrap() {
            e[k] = v.clone();
        }
        json!([
            straight((0., 0.), (60., 0.)), straight((60., 0.), (60., 50.)), e, straight((0., 50.), (0., 0.)),
            { "entityType": "circle", "center": [0.03, 0.05], "radius": 0.01 },
            { "entityType": "circle", "center": [0.2, 0.05], "radius": 0.02 },
            { "entityType": "lineSegment", "isConstruction": true, "startPoint": [0, 0], "endPoint": [1, 1] },
            { "entityType": "point", "point": [0, 0] },
        ])
    };
    // The middle as Onshape gives it, or worked out from the way round.
    for (extra, area) in [
        (json!({ "midPoint": [0.03, 0.08] }), 3000.0 + PI * 450.0),
        (json!({ "clockwise": false }), 3000.0 + PI * 450.0),
        (json!({ "clockwise": true }), 3000.0 - PI * 450.0),
    ] {
        let r = sketch(bow(extra));
        let s = &r[0];
        assert_eq!(
            (s.name.as_str(), s.id.as_str(), s.unread),
            ("Skizze 1", "F", 0)
        );
        assert!(s.dxf.is_none() && s.lines.is_empty());
        let big = s.parts.iter().find(|p| p.x < 100.0).unwrap();
        near(big.shape.outer.area().abs(), area, 1e-3);
        assert!(s.parts.len() >= 2);
    }
    // A spline, checked against its own points.
    let r = sketch(json!([
        straight((0., 30.), (0., 0.)), straight((0., 0.), (30., 0.)),
        { "entityType": "spline", "degree": 2, "knots": [0, 0, 0, 1, 1, 1], "rational": true,
          "controlPoints": [[0.03, 0, 1], [0.03, 0.03, 0.5_f64.sqrt()], [0, 0.03, 1]],
          "startPoint": [0.03, 0], "endPoint": [0, 0.03], "curveLength": 0.03 * PI / 2.0 },
    ]));
    near(r[0].parts[0].shape.outer.area().abs(), PI * 225.0, 0.5);
}

#[test]
fn an_open_sketch_goes_on_as_a_drawing() {
    let r = sketch(json!([
        straight((0., 0.), (60., 0.)),
        straight((60., 0.), (60., 50.)),
        straight((60., 50.), (0., 50.)),
        straight((0., 50.), (0., 0.4)),
        { "entityType": "circle", "center": [0.03, 0.025], "radius": 0.01 },
    ]));
    let s = &r[0];
    assert_eq!((s.lines.len(), s.unread), (1, 0));
    let d = kerf_cam::dxf::import_in(s.dxf.as_ref().unwrap(), false, &Default::default()).unwrap();
    assert!(d.unit_stated);
    assert_eq!(d.rest.spots.len(), 1);
    // A curve through points, or nonsense: said, and nothing of it is cut.
    let r = sketch(json!([{ "entityType": "interpolatedSpline" }, straight((0., 0.), (60., 0.))]));
    assert_eq!((r[0].unread, r[0].dxf.is_none()), (1, true));
    assert!(sketch(json!([])).is_empty());
    assert!(sketch(json!([{ "entityType": "point" }, 5])).len() <= 1);
    assert!(read_sketches(&json!({ "sketches": 5 })).is_empty());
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
            bodies: v.clone(),
            flat: Value::Null,
            mesh: v,
        });
        assert!(r.iter().all(|p| p.cuts.is_empty() && p.proposed.is_none()));
    }
}

#[test]
fn one_body_nobody_can_read_does_not_take_the_others_along() {
    let good = Body::plate(TOP, 5.0, 5000.0, &rect(100., 50.), &[]).json("A");
    let odd = json!({ "id": "B", "type": "SOLID", "faces": 7 });
    let r = read(vec![odd, good]);
    assert_eq!((&*r[0].id, r[0].cuts.len()), ("B", 0));
    assert_eq!(r[0].notes, [Note::Unread]);
    assert_eq!((&*r[1].id, r[1].kind), ("A", Kind::Flat));
}
