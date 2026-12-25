//! The sketches of an Onshape Part Studio as cut outlines. Each curve is read and checked as an edge
//! of a body is (`solid.rs`). A sketch with open ends also comes as a DXF drawing, so it goes the
//! same way as any other: its ends are marked, and closed on request.

use crate::dxf::{ImportedPart, Seg, join, sort_into_parts};
use crate::geom::{Contour, Vertex};
use crate::solid::{Edge, View, is, list, number, vector};
use serde::Serialize;
use serde_json::{Value, json};
use std::f64::consts::TAU;
use std::fmt::Write;

/// Ends nearer than this are joined (mm).
const JOIN: f64 = 0.01;

#[derive(Debug, Clone, Serialize)]
pub struct StudioSketch {
    pub id: String,
    pub name: String,
    pub parts: Vec<ImportedPart>,
    /// What does not close, each open from its first to its last vertex.
    pub lines: Vec<Contour>,
    /// Curves Kerf cannot read; then nothing of the sketch is cut.
    pub unread: usize,
    /// The whole sketch as a drawing, if something is open.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dxf: Option<String>,
}

/// All sketches with something in them, in Onshape's order. `answer`: "get sketch info" with
/// geometry and curve points, flat.
pub fn read(answer: &Value) -> Vec<StudioSketch> {
    list(&answer["sketches"])
        .iter()
        .filter_map(sketch)
        .collect()
}

fn sketch(s: &Value) -> Option<StudioSketch> {
    let view = View::facing([0.0, 0.0, 1.0])?;
    let (mut pieces, mut unread) = (vec![], 0);
    for e in list(&s["geomEntities"]) {
        if e["isConstruction"] == true || ["point", "line"].iter().any(|k| is(&e["entityType"], k))
        {
            continue;
        }
        match curve(e).and_then(|c| Edge::of(&c).drawn(&view)) {
            Some(p) if !p.is_empty() => pieces.push(p),
            _ => unread += 1,
        }
    }
    if pieces.is_empty() && unread == 0 {
        return None;
    }
    let drawing = (unread == 0).then(|| dxf(&pieces));
    let (closed, open) = join(pieces, JOIN);
    let parts = sort_into_parts(closed);
    Some(StudioSketch {
        id: s["featureId"].as_str()?.to_owned(),
        name: s["sketch"].as_str().unwrap_or_default().trim().to_owned(),
        dxf: drawing.filter(|_| !open.is_empty()),
        lines: open.iter().map(|p| line(p)).collect(),
        parts,
        unread,
    })
}

fn line(piece: &[Seg]) -> Contour {
    let mut verts: Vec<Vertex> = (piece.iter())
        .map(|s| Vertex::new(s.a.0, s.a.1, s.b))
        .collect();
    if let Some(s) = piece.last() {
        verts.push(Vertex::new(s.z.0, s.z.1, 0.0));
    }
    Contour { verts }
}

/// A sketch entity the way the edge of a body is written.
fn curve(e: &Value) -> Option<Value> {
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
                    flat.push(number(&c["w"]).or(list(c).last().and_then(number))?);
                }
            }
            json!({ "type": "BCURVE", "degree": e["degree"], "knots": e["knots"], "controlPoints": flat, "isRational": rational })
        }
        // Drawn through points: Onshape does not say by which rule.
        _ => return None,
    };
    Some(json!({ "curve": curve, "geometry": {
        "startPoint": e["startPoint"], "quarterPoint": e["quarterPoint"], "midPoint": mid,
        "endPoint": e["endPoint"], "length": length,
    } }))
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

/// The pieces as polylines with their bulges, in mm.
fn dxf(pieces: &[Vec<Seg>]) -> String {
    let mut out = String::from(
        "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n",
    );
    for p in pieces {
        let v = line(p).verts;
        let _ = write!(out, "0\nLWPOLYLINE\n90\n{}\n70\n0\n", v.len());
        for v in v {
            let _ = write!(out, "10\n{:.6}\n20\n{:.6}\n42\n{:.9}\n", v.x, v.y, v.b);
        }
    }
    out + "0\nENDSEC\n0\nEOF\n"
}
