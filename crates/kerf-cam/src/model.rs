//! A model in space, wherever it comes from. A source (a CAD in the cloud, a file) says what it
//! knows of its bodies in these words, in millimetres; what can be cut of them is then worked out
//! the same way for all (`solid.rs`). None of the fields has to be filled: without curves the
//! triangles take their place, without triangles there is no picture and no outline.

use crate::work::each;
use std::collections::HashMap;

pub type V3 = [f64; 3];

/// Corners nearer than this are one (mm).
const WELD: f64 = 1e-4;

#[derive(Debug, Clone, Default)]
pub struct Model {
    pub bodies: Vec<Body>,
}

#[derive(Debug, Clone, Default)]
pub struct Body {
    /// The same as long as the part is, if the source knows such a thing.
    pub id: String,
    pub name: String,
    pub faces: Vec<Face>,
    pub edges: Vec<Edge>,
    pub mesh: Option<Mesh>,
    pub pattern: Pattern,
    /// The source had it, but nobody could make anything of its shape.
    pub unread: bool,
}

/// Whether the source knows it as bent sheet metal.
#[derive(Debug, Clone, Default)]
pub enum Pattern {
    #[default]
    None,
    /// It does, but its flat pattern did not come.
    Missing,
    Flat(Box<Body>),
}

#[derive(Debug, Clone)]
pub struct Face {
    pub id: String,
    pub surface: Surface,
    /// mm², 0 if unknown.
    pub area: f64,
    /// The edges round it by their place in [`Body::edges`], one it meets twice twice; none if
    /// they are not known.
    pub border: Option<Vec<usize>>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Surface {
    /// `normal` away from the material, as far as the source knows.
    Plane {
        origin: V3,
        normal: V3,
    },
    Cylinder {
        origin: V3,
        axis: V3,
        radius: f64,
    },
    Other,
}

/// An edge between two faces, and what is known of its run to check it by.
#[derive(Debug, Clone)]
pub struct Edge {
    pub curve: Curve,
    pub start: Option<V3>,
    pub end: Option<V3>,
    pub mid: Option<V3>,
    pub quarter: Option<V3>,
    pub length: Option<f64>,
}

#[derive(Debug, Clone)]
pub enum Curve {
    Line,
    Circle {
        origin: V3,
        normal: V3,
        radius: f64,
    },
    Ellipse {
        origin: V3,
        /// Along the longer radius.
        axis: V3,
        major: f64,
        minor: f64,
    },
    Spline {
        degree: usize,
        knots: Vec<f64>,
        points: Vec<V3>,
        /// Empty: all alike.
        weights: Vec<f64>,
        /// It is not said whether the points come multiplied with their weights: both are tried.
        multiplied: bool,
    },
    Unknown,
}

/// Triangles, counter-clockwise from outside. Corners within one face are shared.
#[derive(Debug, Clone, Default)]
pub struct Mesh {
    pub points: Vec<V3>,
    pub tris: Vec<[usize; 3]>,
    /// Which of [`Body::faces`] each belongs to, rising.
    pub face: Vec<usize>,
}

impl Mesh {
    /// From loose triangles with their face. Slivers without an area go.
    pub fn of(mut tris: Vec<(usize, [V3; 3])>) -> Option<Mesh> {
        tris.sort_by_key(|t| t.0);
        let mut out = Mesh::default();
        let mut known: HashMap<[i64; 3], usize> = HashMap::new();
        let mut last = usize::MAX;
        for (face, p) in tris {
            if face != last {
                known.clear();
                last = face;
            }
            if unit(turn(&p)).is_none() {
                continue;
            }
            let t = p.map(|p| {
                let key = p.map(|c| (c / WELD).round() as i64);
                *known.entry(key).or_insert_with(|| {
                    out.points.push(p);
                    out.points.len() - 1
                })
            });
            out.tris.push(t);
            out.face.push(face);
        }
        (!out.tris.is_empty()).then_some(out)
    }

    pub fn corners(&self, t: usize) -> [V3; 3] {
        self.tris[t].map(|i| self.points[i])
    }
}

/// Along the normal of a triangle, twice as long as its area.
pub(crate) fn turn(p: &[V3; 3]) -> V3 {
    cross(sub(p[1], p[0]), sub(p[2], p[0]))
}

pub(crate) fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub(crate) fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub(crate) fn cross(a: V3, b: V3) -> V3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub fn unit(a: V3) -> Option<V3> {
    let l = dot(a, a).sqrt();
    (l > 1e-12).then(|| a.map(|c| c / l))
}

impl Model {
    /// The parts in it and what can be cut of each.
    pub fn parts(&self) -> Vec<crate::solid::StudioPart> {
        each(&self.bodies, crate::solid::part)
    }
}
