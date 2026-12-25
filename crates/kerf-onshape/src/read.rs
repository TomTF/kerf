//! What Onshape answers about a Part Studio, in the words of `kerf_cam::model`. Onshape counts in
//! metres; the bodies come as "body details" (faces, edges, curves) and beside them as triangles
//! ("tessellated faces"). The answers of a large one hold 200 MB, so only what is needed is read,
//! and the bodies side by side.

use kerf_cam::model::{Body, Curve, Edge, Face, Mesh, Model, Pattern, Surface, V3, unit};
use kerf_cam::sketches::Sketch;
use kerf_cam::work::each;
use serde::Deserialize;
use serde::de::{Deserializer, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde_json::value::RawValue;
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::f64::consts::TAU;
use std::fmt;

/// `{ parts, bodies, flat, mesh }`, each as Onshape answered.
#[derive(Deserialize)]
struct Answers<'a> {
    #[serde(default, borrow)]
    parts: Option<&'a RawValue>,
    #[serde(default, borrow)]
    bodies: Option<&'a RawValue>,
    /// The same of the flat patterns.
    #[serde(default, borrow)]
    flat: Option<&'a RawValue>,
    #[serde(default, borrow)]
    mesh: Option<&'a RawValue>,
}

/// A list of bodies, each still to be read.
#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct Bodies<'a> {
    #[serde(borrow, deserialize_with = "or_none")]
    bodies: Vec<&'a RawValue>,
    /// The corners of all triangles, which only number them.
    #[serde(deserialize_with = "or_none")]
    facet_points: Vec<Xyz>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct PartIn {
    #[serde(deserialize_with = "or_none")]
    part_id: String,
    name: Option<String>,
    #[serde(deserialize_with = "or_none")]
    is_flattened_body: bool,
    unflattened_part_id: Option<String>,
}

/// Only which it is.
#[derive(Deserialize, Default)]
#[serde(default)]
struct Id {
    #[serde(deserialize_with = "or_none")]
    id: String,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct BodyIn {
    #[serde(deserialize_with = "or_none")]
    id: String,
    #[serde(rename = "type", deserialize_with = "or_none")]
    kind: String,
    properties: Option<Named>,
    #[serde(deserialize_with = "or_none")]
    faces: Vec<FaceIn>,
    #[serde(deserialize_with = "or_none")]
    edges: Vec<EdgeIn>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Named {
    name: Option<String>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct FaceIn {
    #[serde(deserialize_with = "or_none")]
    id: String,
    area: Option<f64>,
    orientation: Option<bool>,
    surface: Option<SurfaceIn>,
    #[serde(deserialize_with = "or_none")]
    loops: Vec<LoopIn>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct SurfaceIn {
    #[serde(rename = "type", deserialize_with = "or_none")]
    kind: String,
    origin: Xyz,
    normal: Xyz,
    axis: Xyz,
    radius: Option<f64>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct LoopIn {
    #[serde(deserialize_with = "or_none")]
    coedges: Vec<CoedgeIn>,
}
#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CoedgeIn {
    #[serde(deserialize_with = "or_none")]
    edge_id: String,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct EdgeIn {
    #[serde(deserialize_with = "or_none")]
    id: String,
    curve: Option<CurveIn>,
    geometry: Option<RunIn>,
}
#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct CurveIn {
    #[serde(rename = "type", deserialize_with = "or_none")]
    kind: String,
    origin: Xyz,
    normal: Xyz,
    major_axis: Xyz,
    radius: Option<f64>,
    major_radius: Option<f64>,
    minor_radius: Option<f64>,
    degree: Option<usize>,
    #[serde(deserialize_with = "or_none")]
    knots: Vec<f64>,
    /// Three numbers a point, four with weights.
    #[serde(deserialize_with = "or_none")]
    control_points: Vec<f64>,
    is_rational: Option<bool>,
}
#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct RunIn {
    start_point: Xyz,
    quarter_point: Xyz,
    mid_point: Xyz,
    end_point: Xyz,
    length: Option<f64>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct MeshIn {
    #[serde(deserialize_with = "or_none")]
    facet_points: Vec<Xyz>,
    #[serde(deserialize_with = "or_none")]
    faces: Vec<MeshFace>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct MeshFace {
    #[serde(deserialize_with = "or_none")]
    id: String,
    #[serde(deserialize_with = "or_none")]
    facets: Vec<Facet>,
}
#[derive(Deserialize, Default)]
#[serde(default)]
struct Facet {
    #[serde(deserialize_with = "or_none")]
    vertices: Vec<Xyz>,
    #[serde(deserialize_with = "or_none")]
    indices: Vec<usize>,
    normal: Xyz,
}

/// Null is the same as nothing.
fn or_none<'de, D: Deserializer<'de>, T: Deserialize<'de> + Default>(d: D) -> Result<T, D::Error> {
    Ok(Option::deserialize(d)?.unwrap_or_default())
}

/// Three numbers by name or in a row, a flat point two; anything else is none.
#[derive(Debug, Clone, Copy, Default)]
struct Xyz(Option<V3>);

impl<'de> Deserialize<'de> for Xyz {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        d.deserialize_any(XyzVisitor)
    }
}
struct XyzVisitor;
impl<'de> Visitor<'de> for XyzVisitor {
    type Value = Xyz;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a point")
    }
    fn visit_unit<E>(self) -> Result<Xyz, E> {
        Ok(Xyz(None))
    }
    fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<Xyz, A::Error> {
        let mut out = [None; 3];
        while let Some(k) = m.next_key::<&str>()? {
            match k {
                "x" => out[0] = m.next_value()?,
                "y" => out[1] = m.next_value()?,
                "z" => out[2] = m.next_value()?,
                _ => {
                    m.next_value::<IgnoredAny>()?;
                }
            }
        }
        Ok(Xyz(point(out)))
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut s: A) -> Result<Xyz, A::Error> {
        let mut out = [None, None, Some(0.0)];
        let mut i = 0;
        while let Some(c) = s.next_element::<Option<f64>>()? {
            if i < 3 {
                out[i] = c;
            }
            i += 1;
        }
        Ok(Xyz(point(out)))
    }
}
fn point(c: [Option<f64>; 3]) -> Option<V3> {
    Some([c[0]?, c[1]?, c[2]?])
}

fn mm(m: f64) -> f64 {
    m * 1000.0
}
impl Xyz {
    fn mm(self) -> Option<V3> {
        self.0.map(|p| p.map(mm))
    }
    fn way(self) -> Option<V3> {
        self.0.and_then(unit)
    }
}
fn radius(r: Option<f64>) -> Option<f64> {
    r.map(mm).filter(|r| *r > 1e-6)
}
fn is(a: &str, b: &str) -> bool {
    a.eq_ignore_ascii_case(b)
}

impl CurveIn {
    fn read(&self) -> Option<Curve> {
        let kind = &*self.kind;
        Some(if is(kind, "LINE") {
            Curve::Line
        } else if is(kind, "CIRCLE") {
            Curve::Circle {
                origin: self.origin.mm()?,
                normal: self.normal.way()?,
                radius: radius(self.radius)?,
            }
        } else if is(kind, "ELLIPSE") {
            Curve::Ellipse {
                origin: self.origin.mm()?,
                axis: self.major_axis.way()?,
                major: radius(self.major_radius)?,
                minor: radius(self.minor_radius)?,
            }
        } else if is(kind, "BCURVE") {
            let weighted = self.is_rational == Some(true);
            let size = if weighted { 4 } else { 3 };
            let rows = self.control_points.chunks_exact(size);
            if !rows.remainder().is_empty() {
                return None;
            }
            Curve::Spline {
                degree: self.degree?,
                knots: self.knots.clone(),
                points: rows.clone().map(|c| [c[0], c[1], c[2]].map(mm)).collect(),
                weights: rows.filter_map(|c| c.get(3).copied()).collect(),
                multiplied: true,
            }
        } else {
            return None;
        })
    }
}

impl EdgeIn {
    fn read(&self) -> Edge {
        let none = RunIn::default();
        let g = self.geometry.as_ref().unwrap_or(&none);
        Edge {
            curve: (self.curve.as_ref())
                .and_then(CurveIn::read)
                .unwrap_or(Curve::Unknown),
            start: g.start_point.mm(),
            end: g.end_point.mm(),
            mid: g.mid_point.mm(),
            quarter: g.quarter_point.mm(),
            length: g.length.map(mm).filter(|l| *l >= 0.0),
        }
    }
}

impl SurfaceIn {
    /// `out`: the normal it states points away from the material.
    fn read(&self, out: bool) -> Option<Surface> {
        if is(&self.kind, "PLANE") {
            let n = self.normal.way()?;
            Some(Surface::Plane {
                origin: self.origin.mm()?,
                normal: if out { n } else { n.map(|c| -c) },
            })
        } else if is(&self.kind, "CYLINDER") {
            Some(Surface::Cylinder {
                origin: self.origin.mm()?,
                axis: self.axis.way()?,
                radius: radius(self.radius)?,
            })
        } else {
            None
        }
    }
}

impl BodyIn {
    fn read(self, name: String, mesh: Option<(MeshIn, &[Xyz])>, pattern: Pattern) -> Body {
        let place: HashMap<&str, usize> = (self.edges.iter().enumerate())
            .map(|(i, e)| (&*e.id, i))
            .collect();
        let mut faces: Vec<Face> = (self.faces.into_iter())
            .map(|f| Face {
                surface: (f.surface.as_ref())
                    .and_then(|s| s.read(f.orientation != Some(false)))
                    .unwrap_or(Surface::Other),
                // Square metres.
                area: f.area.unwrap_or(0.0) * 1e6,
                border: (f.loops.iter().flat_map(|l| &l.coedges))
                    .map(|c| place.get(&*c.edge_id).copied())
                    .collect(),
                id: f.id,
            })
            .collect();
        Body {
            name,
            mesh: mesh.and_then(|(m, shared)| m.read(shared, &mut faces)),
            faces,
            edges: self.edges.iter().map(EdgeIn::read).collect(),
            pattern,
            id: self.id,
            unread: false,
        }
    }
}

impl MeshIn {
    /// `shared`: the points of all bodies, for an answer that only numbers them.
    fn read(self, shared: &[Xyz], faces: &mut Vec<Face>) -> Option<Mesh> {
        let own = self.facet_points;
        let pool = if own.is_empty() { shared } else { &own };
        let mut place: HashMap<String, usize> = (faces.iter().enumerate())
            .map(|(i, f)| (f.id.clone(), i))
            .collect();
        let mut tris = vec![];
        for f in self.faces {
            let face = *place.entry(f.id).or_insert_with_key(|id| {
                faces.push(Face {
                    id: id.clone(),
                    surface: Surface::Other,
                    area: 0.0,
                    border: None,
                });
                faces.len() - 1
            });
            for t in f.facets {
                let p: Vec<V3> = if t.vertices.is_empty() {
                    let at = |i: &usize| pool.get(*i)?.mm();
                    t.indices.iter().filter_map(at).collect()
                } else {
                    t.vertices.iter().filter_map(|v| v.mm()).collect()
                };
                let Ok(mut p) = <[V3; 3]>::try_from(p) else {
                    continue;
                };
                // Onshape can say which side is out; without that the way round does.
                let e = |k: usize| -> V3 { std::array::from_fn(|i| p[k][i] - p[0][i]) };
                let (a, b) = (e(1), e(2));
                let turn = [
                    a[1] * b[2] - a[2] * b[1],
                    a[2] * b[0] - a[0] * b[2],
                    a[0] * b[1] - a[1] * b[0],
                ];
                if (t.normal.0).is_some_and(|n| (0..3).map(|i| n[i] * turn[i]).sum::<f64>() < 0.0) {
                    p.swap(1, 2);
                }
                tris.push((face, p));
            }
        }
        Mesh::of(tris)
    }
}

fn read<'a, T: Deserialize<'a> + Default>(raw: Option<&'a RawValue>) -> Result<T, String> {
    let some = raw.map(|r| serde_json::from_str::<Option<T>>(r.get()));
    let some = some.transpose().map_err(|e| e.to_string())?;
    Ok(some.flatten().unwrap_or_default())
}

/// The bodies in the answers about a Part Studio (see [`crate::Onshape::studio`]), in the order
/// Onshape lists them.
pub fn model(text: &str) -> Result<Model, String> {
    let a: Answers = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let parts: Vec<PartIn> = read(a.parts)?;
    let bodies: Bodies = read(a.bodies)?;
    let flat: Bodies = read(a.flat)?;
    // The list alone, or with the points beside it.
    let mesh: Bodies = match a.mesh {
        Some(m) if m.get().starts_with('[') => Bodies {
            bodies: read(a.mesh)?,
            facet_points: vec![],
        },
        m => read(m)?,
    };
    let of_part: HashMap<&str, &PartIn> = parts.iter().map(|p| (&*p.part_id, p)).collect();
    let ids = |b: &[&'_ RawValue]| -> Vec<String> {
        each(b, |b| {
            serde_json::from_str::<Id>(b.get()).unwrap_or_default().id
        })
    };
    let (body_ids, flat_ids, mesh_ids) =
        (ids(&bodies.bodies), ids(&flat.bodies), ids(&mesh.bodies));
    let meshes: HashMap<&str, &RawValue> = (mesh_ids.iter().map(|i| &**i))
        .zip(mesh.bodies.iter().copied())
        .collect();
    // Of each bent sheet its flat pattern.
    let patterns: HashMap<&str, &RawValue> = (flat_ids.iter().zip(&flat.bodies))
        .chain(body_ids.iter().zip(&bodies.bodies))
        .filter_map(|(id, b)| {
            let p = of_part.get(&**id).filter(|p| p.is_flattened_body)?;
            Some((p.unflattened_part_id.as_deref()?, *b))
        })
        .collect();
    let sheets: HashSet<&str> = (parts.iter())
        .filter(|p| p.is_flattened_body)
        .filter_map(|p| p.unflattened_part_id.as_deref())
        .collect();
    let wanted: Vec<(&str, &RawValue)> = (body_ids.iter().map(|i| &**i))
        .zip(bodies.bodies.iter().copied())
        .filter(|(id, _)| !of_part.get(id).is_some_and(|p| p.is_flattened_body))
        .collect();
    let shared = mesh.facet_points;
    let whole = |id: &str, raw: &RawValue, name: String| -> serde_json::Result<Option<Body>> {
        let body: BodyIn = serde_json::from_str(raw.get())?;
        if !is(&body.kind, "SOLID") {
            return Ok(None);
        }
        let pattern = match patterns.get(id) {
            Some(p) => {
                let p: BodyIn = serde_json::from_str(p.get())?;
                Pattern::Flat(Box::new(p.read(String::new(), None, Pattern::None)))
            }
            None if sheets.contains(id) => Pattern::Missing,
            None => Pattern::None,
        };
        let mesh = (meshes.get(id))
            .map(|m| serde_json::from_str::<MeshIn>(m.get()))
            .transpose()?;
        let own = body.properties.as_ref().and_then(|p| p.name.clone());
        let name = Some(name).filter(|n| !n.is_empty()).or(own);
        let mesh = mesh.map(|m| (m, &*shared));
        Ok(Some(body.read(name.unwrap_or_default(), mesh, pattern)))
    };
    let read = each(&wanted, |(id, raw)| {
        if id.is_empty() {
            return None;
        }
        let name = of_part.get(id).and_then(|p| p.name.clone());
        let name = name.unwrap_or_default();
        // One that cannot be read is said, and the others are there.
        whole(id, raw, name.clone()).unwrap_or_else(|_| {
            Some(Body {
                id: (*id).to_owned(),
                name,
                unread: true,
                ..Body::default()
            })
        })
    });
    Ok(Model {
        bodies: read.into_iter().flatten().collect(),
    })
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}
fn vector(v: &Value) -> Option<V3> {
    serde_json::from_str::<Xyz>(&v.to_string()).ok()?.0
}

/// The sketches in the answer to [`crate::Onshape::sketches`], in Onshape's order.
pub fn sketches(answer: &Value) -> Vec<Sketch> {
    let read = |s: &Value| {
        let drawn = |e: &&Value| {
            let kind = e["entityType"].as_str().unwrap_or_default();
            e["isConstruction"] != true && !is(kind, "point") && !is(kind, "line")
        };
        Some(Sketch {
            id: s["featureId"].as_str()?.to_owned(),
            name: s["sketch"].as_str().unwrap_or_default().to_owned(),
            curves: (list(&s["geomEntities"]).iter())
                .filter(drawn)
                .map(|e| {
                    curve(e).unwrap_or(Edge {
                        curve: Curve::Unknown,
                        start: None,
                        end: None,
                        mid: None,
                        quarter: None,
                        length: None,
                    })
                })
                .collect(),
        })
    };
    list(&answer["sketches"]).iter().filter_map(read).collect()
}

/// A sketch entity, written the way the edge of a body is.
fn curve(e: &Value) -> Option<Edge> {
    let kind = e["entityType"].as_str()?.to_ascii_lowercase();
    let mut length = e["curveLength"].clone();
    let mut mid = e["midPoint"].clone();
    let radius = e["radius"].as_f64();
    let curve = match kind.as_str() {
        "linesegment" => json!({ "type": "LINE" }),
        "circle" | "arc" => {
            if kind == "circle" {
                length = json!(radius? * TAU);
            } else if vector(&mid).is_none() {
                mid = json!(middle(e)?);
            }
            json!({ "type": "CIRCLE", "origin": e["center"], "radius": radius, "normal": [0.0, 0.0, 1.0] })
        }
        "ellipse" | "ellipticarc" => json!({
            "type": "ELLIPSE", "origin": e["center"], "majorAxis": e["direction"],
            "majorRadius": e["majorRadius"], "minorRadius": e["minorRadius"],
        }),
        "spline" | "splinesegment" => {
            let rational = e["rational"] == true;
            let mut flat = vec![];
            for c in list(&e["controlPoints"]) {
                let p = vector(c)?;
                flat.extend([p[0], p[1], 0.0]);
                if rational {
                    // Beside the two coordinates.
                    flat.push(c["w"].as_f64().or(list(c).last().and_then(Value::as_f64))?);
                }
            }
            json!({ "type": "BCURVE", "degree": e["degree"], "knots": e["knots"], "controlPoints": flat, "isRational": rational })
        }
        // Drawn through points: Onshape does not say by which rule.
        _ => return None,
    };
    let edge = json!({ "curve": curve, "geometry": {
        "startPoint": e["startPoint"], "quarterPoint": e["quarterPoint"], "midPoint": mid,
        "endPoint": e["endPoint"], "length": length,
    } });
    let edge: EdgeIn = serde_json::from_str(&edge.to_string()).ok()?;
    Some(edge.read())
}

/// The middle of an arc that names only its ends and its way round.
fn middle(e: &Value) -> Option<[f64; 2]> {
    let [c, a, z] = ["center", "startPoint", "endPoint"].map(|k| vector(&e[k]));
    let (c, a, z) = (c?, a?, z?);
    let w = |p: [f64; 3]| (p[1] - c[1]).atan2(p[0] - c[0]);
    let clockwise = e["clockwise"] == true;
    let (from, to) = if clockwise {
        (w(z), w(a))
    } else {
        (w(a), w(z))
    };
    let m = from + (to - from).rem_euclid(TAU) / 2.0;
    let r = e["radius"].as_f64()?;
    Some([c[0] + r * m.cos(), c[1] + r * m.sin()])
}
