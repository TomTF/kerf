//! Part templates: plates, rounds, rings, flanges, slots, gussets, angles.
//!
//! Every template gives a [`Shape`] with its bounding box starting at (0, 0). Dimensions in mm.

use crate::Shape;
use crate::geom::{Contour, QUARTER, Vertex};
use kerf_i18n::pick;
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Template {
    /// Rectangle with corner radius `r` (0 = sharp).
    Rect {
        w: f64,
        h: f64,
        r: f64,
    },
    Circle {
        d: f64,
    },
    Ring {
        d: f64,
        d_in: f64,
    },
    /// Round flange with centre bore and `n` holes of `hole_d` on the pitch circle `pcd`.
    Flange {
        d: f64,
        d_in: f64,
        n: u32,
        pcd: f64,
        hole_d: f64,
    },
    /// Plate with `nx` × `ny` holes, their centres `inset` from the edges.
    HolePlate {
        w: f64,
        h: f64,
        r: f64,
        hole_d: f64,
        inset: f64,
        nx: u32,
        ny: u32,
    },
    /// Stadium (slot) of overall length `l` and width `w`.
    Slot {
        l: f64,
        w: f64,
    },
    /// Right-angled gusset with legs `a` (x) and `b` (y), the inner corner clipped by `c`.
    Gusset {
        a: f64,
        b: f64,
        c: f64,
    },
    /// L-shaped profile: legs `a` (x) and `b` (y), width `t`.
    Angle {
        a: f64,
        b: f64,
        t: f64,
    },
    /// A drawn or imported shape (DXF), taken as it is.
    Custom {
        shape: Shape,
    },
}

/// `v` must be a number above 0; `name` in German and English.
fn pos((de, en): (&str, &str), v: f64) -> Result<(), String> {
    if v.is_finite() && v > 0.0 {
        Ok(())
    } else {
        Err(pick(
            format!("{de} muss größer als 0 sein"),
            format!("{en} must be greater than 0"),
        ))
    }
}

fn poly(pts: &[(f64, f64)]) -> Contour {
    Contour {
        verts: pts.iter().map(|&(x, y)| Vertex::new(x, y, 0.0)).collect(),
    }
}

/// Rounded rectangle from (x, y), counter-clockwise.
fn rounded_rect(x: f64, y: f64, w: f64, h: f64, r: f64) -> Contour {
    if r <= 0.0 {
        return poly(&[(x, y), (x + w, y), (x + w, y + h), (x, y + h)]);
    }
    let v = |x, y, b| Vertex::new(x, y, b);
    Contour {
        verts: vec![
            v(x + r, y, 0.0),
            v(x + w - r, y, QUARTER),
            v(x + w, y + r, 0.0),
            v(x + w, y + h - r, QUARTER),
            v(x + w - r, y + h, 0.0),
            v(x + r, y + h, QUARTER),
            v(x, y + h - r, 0.0),
            v(x, y + r, QUARTER),
        ],
    }
}

impl Template {
    pub fn shape(&self) -> Result<Shape, String> {
        match *self {
            Template::Rect { w, h, r } => {
                pos(("Breite", "Width"), w)?;
                pos(("Höhe", "Height"), h)?;
                if r < 0.0 || 2.0 * r > w.min(h) {
                    return Err(pick(
                        "Eckenradius höchstens halbe Seitenlänge",
                        "Corner radius at most half the side length",
                    )
                    .into());
                }
                Ok(Shape {
                    outer: rounded_rect(0.0, 0.0, w, h, r),
                    holes: vec![],
                })
            }
            Template::Circle { d } => {
                pos(("Durchmesser", "Diameter"), d)?;
                Ok(Shape {
                    outer: Contour::circle(d / 2.0, d / 2.0, d / 2.0),
                    holes: vec![],
                })
            }
            Template::Ring { d, d_in } => {
                pos(("Außendurchmesser", "Outer diameter"), d)?;
                pos(("Innendurchmesser", "Inner diameter"), d_in)?;
                if d_in >= d - 2.0 {
                    return Err(pick(
                        "Innendurchmesser muss mindestens 2 mm kleiner sein",
                        "Inner diameter must be at least 2 mm smaller",
                    )
                    .into());
                }
                let c = d / 2.0;
                Ok(Shape {
                    outer: Contour::circle(c, c, c),
                    holes: vec![Contour::circle(c, c, d_in / 2.0)],
                })
            }
            Template::Flange {
                d,
                d_in,
                n,
                pcd,
                hole_d,
            } => {
                pos(("Außendurchmesser", "Outer diameter"), d)?;
                pos(("Lochkreis", "Pitch circle"), pcd)?;
                pos(("Lochdurchmesser", "Hole diameter"), hole_d)?;
                if n == 0 || n > 64 {
                    return Err(pick("Anzahl Löcher 1 bis 64", "Number of holes 1 to 64").into());
                }
                if pcd + hole_d > d - 2.0 {
                    return Err(
                        pick("Löcher reichen bis an den Rand", "Holes reach the edge").into(),
                    );
                }
                if d_in > 0.0 && d_in + 2.0 > pcd - hole_d {
                    return Err(pick(
                        "Bohrung reicht bis an die Löcher",
                        "Centre hole reaches the holes",
                    )
                    .into());
                }
                let gap = pcd * (PI / f64::from(n)).sin();
                if n > 1 && gap < hole_d + 2.0 {
                    return Err(pick(
                        "Löcher liegen zu dicht auf dem Lochkreis",
                        "Holes too close together on the pitch circle",
                    )
                    .into());
                }
                let c = d / 2.0;
                let mut holes = Vec::new();
                if d_in > 0.0 {
                    holes.push(Contour::circle(c, c, d_in / 2.0));
                }
                for i in 0..n {
                    let a = 2.0 * PI * f64::from(i) / f64::from(n) + PI / 2.0;
                    holes.push(Contour::circle(
                        c + pcd / 2.0 * a.cos(),
                        c + pcd / 2.0 * a.sin(),
                        hole_d / 2.0,
                    ));
                }
                Ok(Shape {
                    outer: Contour::circle(c, c, c),
                    holes,
                })
            }
            Template::HolePlate {
                w,
                h,
                r,
                hole_d,
                inset,
                nx,
                ny,
            } => {
                let base = Template::Rect { w, h, r }.shape()?;
                pos(("Lochdurchmesser", "Hole diameter"), hole_d)?;
                if nx == 0 || ny == 0 || nx > 50 || ny > 50 {
                    return Err(
                        pick("Löcher je Richtung 1 bis 50", "Holes per direction 1 to 50").into(),
                    );
                }
                if inset < hole_d / 2.0 + 1.0 {
                    return Err(pick(
                        "Randabstand zu klein für den Lochdurchmesser",
                        "Edge distance too small for the hole diameter",
                    )
                    .into());
                }
                let span = |len: f64, k: u32| {
                    if k == 1 {
                        0.0
                    } else {
                        (len - 2.0 * inset) / f64::from(k - 1)
                    }
                };
                let (sx, sy) = (span(w, nx), span(h, ny));
                if (nx > 1 && sx < hole_d + 2.0)
                    || (ny > 1 && sy < hole_d + 2.0)
                    || 2.0 * inset > w.min(h)
                {
                    return Err(pick(
                        "Löcher passen nicht auf die Platte",
                        "Holes do not fit on the plate",
                    )
                    .into());
                }
                let mut holes = Vec::new();
                for j in 0..ny {
                    for i in 0..nx {
                        let x = if nx == 1 {
                            w / 2.0
                        } else {
                            inset + sx * f64::from(i)
                        };
                        let y = if ny == 1 {
                            h / 2.0
                        } else {
                            inset + sy * f64::from(j)
                        };
                        holes.push(Contour::circle(x, y, hole_d / 2.0));
                    }
                }
                Ok(Shape {
                    outer: base.outer,
                    holes,
                })
            }
            Template::Slot { l, w } => {
                pos(("Länge", "Length"), l)?;
                pos(("Breite", "Width"), w)?;
                if l <= w {
                    return Err(pick(
                        "Länge muss größer als die Breite sein",
                        "Length must be greater than the width",
                    )
                    .into());
                }
                let r = w / 2.0;
                Ok(Shape {
                    outer: Contour {
                        verts: vec![
                            Vertex::new(r, 0.0, 0.0),
                            Vertex::new(l - r, 0.0, 1.0),
                            Vertex::new(l - r, w, 0.0),
                            Vertex::new(r, w, 1.0),
                        ],
                    },
                    holes: vec![],
                })
            }
            Template::Gusset { a, b, c } => {
                pos(("Schenkel a", "Leg a"), a)?;
                pos(("Schenkel b", "Leg b"), b)?;
                if c < 0.0 || c >= a.min(b) / 2.0 {
                    return Err(pick(
                        "Eckausschnitt höchstens halbe Schenkellänge",
                        "Corner cut-out at most half the leg length",
                    )
                    .into());
                }
                let pts: Vec<(f64, f64)> = if c > 0.0 {
                    vec![(c, 0.0), (a, 0.0), (0.0, b), (0.0, c)]
                } else {
                    vec![(0.0, 0.0), (a, 0.0), (0.0, b)]
                };
                Ok(Shape {
                    outer: poly(&pts),
                    holes: vec![],
                })
            }
            Template::Custom { ref shape } => {
                let ok = |c: &Contour| {
                    c.verts.len() >= 2
                        && c.verts
                            .iter()
                            .all(|v| v.x.is_finite() && v.y.is_finite() && v.b.is_finite())
                };
                if !ok(&shape.outer)
                    || !shape.holes.iter().all(ok)
                    || shape.outer.area().abs() < 1e-6
                {
                    return Err(pick(
                        "Die Form hat keine gültige Außenkontur",
                        "The shape has no valid outline",
                    )
                    .into());
                }
                Ok(shape.clone())
            }
            Template::Angle { a, b, t } => {
                pos(("Schenkel a", "Leg a"), a)?;
                pos(("Schenkel b", "Leg b"), b)?;
                pos(("Breite", "Width"), t)?;
                if t >= a.min(b) {
                    return Err(pick(
                        "Breite muss kleiner als die Schenkel sein",
                        "Width must be smaller than the legs",
                    )
                    .into());
                }
                Ok(Shape {
                    outer: poly(&[(0.0, 0.0), (a, 0.0), (a, t), (t, t), (t, b), (0.0, b)]),
                    holes: vec![],
                })
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Lang;

    #[test]
    fn errors_in_the_set_language() {
        let t = Template::Circle { d: 0.0 };
        assert_eq!(t.shape().unwrap_err(), "Durchmesser muss größer als 0 sein");
        assert_eq!(
            kerf_i18n::scoped(Lang::En, || t.shape().unwrap_err()),
            "Diameter must be greater than 0"
        );
        let unit = |lang| {
            kerf_i18n::scoped(lang, || {
                crate::dxf::import("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n").unwrap_err()
            })
        };
        assert!(unit(Lang::De).starts_with("Die Zeichnung enthält keine Elemente"));
        assert!(unit(Lang::En).starts_with("The drawing has no elements"));
    }

    #[test]
    fn areas() {
        let r = Template::Rect {
            w: 100.0,
            h: 50.0,
            r: 10.0,
        }
        .shape()
        .unwrap();
        assert!((r.outer.area() - (5000.0 - (4.0 - PI) * 100.0)).abs() < 1e-6);
        let ring = Template::Ring {
            d: 100.0,
            d_in: 50.0,
        }
        .shape()
        .unwrap();
        assert_eq!(ring.holes.len(), 1);
        let f = Template::Flange {
            d: 200.0,
            d_in: 60.0,
            n: 6,
            pcd: 150.0,
            hole_d: 14.0,
        }
        .shape()
        .unwrap();
        assert_eq!(f.holes.len(), 7);
        let s = Template::Slot { l: 60.0, w: 20.0 }.shape().unwrap();
        assert!((s.outer.area() - (40.0 * 20.0 + PI * 100.0)).abs() < 1e-6);
        let a = Template::Angle {
            a: 50.0,
            b: 40.0,
            t: 10.0,
        }
        .shape()
        .unwrap();
        assert!((a.outer.area() - (500.0 + 300.0)).abs() < 1e-9);
        let p = Template::HolePlate {
            w: 200.0,
            h: 100.0,
            r: 0.0,
            hole_d: 10.0,
            inset: 15.0,
            nx: 3,
            ny: 2,
        }
        .shape()
        .unwrap();
        assert_eq!(p.holes.len(), 6);
        assert!(p.outer.bbox().min_x == 0.0 && p.outer.bbox().max_y == 100.0);
    }

    #[test]
    fn reads_json_from_the_ui() {
        let t: Template = serde_json::from_str(
            r#"{"kind":"holePlate","w":100,"h":50,"r":0,"holeD":8,"inset":12,"nx":2,"ny":2}"#,
        )
        .unwrap();
        assert_eq!(t.shape().unwrap().holes.len(), 4);
    }

    #[test]
    fn refuses_impossible_dimensions() {
        assert!(
            Template::Rect {
                w: 10.0,
                h: 10.0,
                r: 6.0
            }
            .shape()
            .is_err()
        );
        assert!(
            Template::Ring {
                d: 50.0,
                d_in: 49.0
            }
            .shape()
            .is_err()
        );
        assert!(
            Template::Flange {
                d: 100.0,
                d_in: 0.0,
                n: 12,
                pcd: 80.0,
                hole_d: 20.0
            }
            .shape()
            .is_err()
        );
        assert!(Template::Circle { d: -1.0 }.shape().is_err());
    }
}
