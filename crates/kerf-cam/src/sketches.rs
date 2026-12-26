//! The sketches of a model as cut outlines. Each curve is drawn and checked as an edge of a body is
//! (`solid.rs`). A sketch with open ends also comes as a DXF drawing, so it goes the
//! same way as any other: its ends are marked, and closed on request.

use crate::dxf::{ImportedPart, Seg, join, sort_into_parts};
use crate::geom::{Contour, Vertex};
use crate::model::Edge;
use crate::solid::View;
use serde::Serialize;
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

/// A flat drawing as its source describes it, in x and y (mm).
#[derive(Debug, Clone, Default)]
pub struct Sketch {
    pub id: String,
    pub name: String,
    pub curves: Vec<Edge>,
}

/// What can be cut of a sketch; none if there is nothing in it.
pub fn read(s: &Sketch) -> Option<StudioSketch> {
    let view = View::facing([0.0, 0.0, 1.0])?;
    let (mut pieces, mut unread) = (vec![], 0);
    for e in &s.curves {
        match e.drawn(&view) {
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
        id: s.id.clone(),
        name: s.name.trim().to_owned(),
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
