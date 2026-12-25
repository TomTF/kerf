//! The bodies in a STEP file (AP203, AP214, AP242), in the words of `kerf_cam::model`. Fusion,
//! SolidWorks, Inventor, FreeCAD, Onshape and nearly every other CAD program write such files, so
//! this is the way in for all Kerf has no line to.
//!
//! A STEP file says of each face on which surface it lies and which edges go round it, exactly,
//! but has no triangles; `tile.rs` makes them. Of an assembly each body comes once, as it was
//! drawn: where it is built in says nothing about how it is cut.

mod curve;
mod part21;
mod surface;
mod tile;

use curve::{Frame, Path, Spline, far};
use kerf_cam::model::{Body, Curve, Edge, Face, Mesh, Model, Surface, V3, dot, turn};
use kerf_cam::work::each;
use part21::{Entity, File, Value};
use std::collections::HashMap;
use surface::{Area, Net};

/// Why there is no model.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    /// It is no STEP file.
    Other,
    /// It holds no body.
    Empty,
}

/// Everything in the file that is a body.
pub fn model(text: &str) -> Result<Model, Trouble> {
    let file = File::of(text).ok_or(Trouble::Other)?;
    let mut solids = file.all(&["MANIFOLD_SOLID_BREP", "BREP_WITH_VOIDS", "FACETED_BREP"]);
    if solids.is_empty() {
        solids = file.all(&["SHELL_BASED_SURFACE_MODEL"]);
    }
    if solids.is_empty() {
        return Err(Trouble::Empty);
    }
    let about = About::of(&file);
    let bodies = each(&solids, |(id, e)| {
        let unit = about.unit(*id);
        let read = Reader {
            file: &file,
            mm: unit.mm,
            rad: unit.rad,
        };
        let name = about.name(*id, e.at(0).text());
        let body = read.body(e).unwrap_or(Body {
            unread: true,
            ..Body::default()
        });
        Body {
            id: format!("#{id}"),
            name,
            ..body
        }
    });
    Ok(Model { bodies })
}

/// What one length and one angle of the file are.
#[derive(Debug, Clone, Copy)]
struct Unit {
    mm: f64,
    rad: f64,
}

/// What the file says about its bodies: their units and what they are called.
struct About {
    /// For each body where it stands (a "representation").
    place: HashMap<u64, u64>,
    units: HashMap<u64, Unit>,
    products: HashMap<u64, String>,
    /// How many bodies a place has.
    many: HashMap<u64, usize>,
}

impl About {
    fn of(file: &File) -> About {
        let mut a = About {
            place: HashMap::new(),
            units: HashMap::new(),
            products: HashMap::new(),
            many: HashMap::new(),
        };
        let mut contexts: HashMap<u64, Unit> = HashMap::new();
        for (id, r) in file.all(&[
            "ADVANCED_BREP_SHAPE_REPRESENTATION",
            "FACETED_BREP_SHAPE_REPRESENTATION",
            "MANIFOLD_SURFACE_SHAPE_REPRESENTATION",
            "SHAPE_REPRESENTATION",
        ]) {
            for body in r.at(1).ids() {
                a.place.insert(body, id);
            }
            if let Some(c) = r.at(2).id() {
                let u = *contexts.entry(c).or_insert_with(|| unit_of(file, c));
                a.units.insert(id, u);
            }
        }
        let next = |id: u64, i: usize| file.get(id)?.at(i).id();
        for (_, d) in file.all(&["SHAPE_DEFINITION_REPRESENTATION"]) {
            // Shape → definition → its version → the product.
            let product = d.at(0).id().and_then(|shape| {
                let product = next(next(next(shape, 2)?, 2)?, 2)?;
                let p = file.get(product)?;
                let name = [p.at(1), p.at(0)].map(|n| n.text().trim().to_owned());
                name.into_iter().find(|n| !n.is_empty())
            });
            if let (Some(name), Some(at)) = (product, d.at(1).id()) {
                a.products.insert(at, name);
            }
        }
        // The product can hang on an empty place that only says where the real one is.
        for (_, r) in file.all(&["SHAPE_REPRESENTATION_RELATIONSHIP"]) {
            if let (Some(p), Some(q)) = (r.at(2).id(), r.at(3).id()) {
                for (p, q) in [(p, q), (q, p)] {
                    if let Some(n) = a.products.get(&p).cloned() {
                        a.products.entry(q).or_insert(n);
                    }
                }
            }
        }
        for (body, at) in &a.place {
            let solid = file.get(*body).is_some_and(|e| e.name().contains("BREP"));
            *a.many.entry(*at).or_default() += usize::from(solid);
        }
        a
    }

    fn unit(&self, body: u64) -> Unit {
        let own = self.place.get(&body).and_then(|p| self.units.get(p));
        let any = own.or_else(|| self.units.values().next());
        any.copied().unwrap_or(Unit { mm: 1.0, rad: 1.0 })
    }

    /// A single body is called as its product; of several each has a name of its own, if the CAD
    /// gives them one.
    /// Empty if the file has none.
    fn name(&self, body: u64, own: &str) -> String {
        let said = |n: &&str| {
            // What a CAD core writes where nobody gave a name.
            !n.is_empty()
                && !n.eq_ignore_ascii_case("none")
                && !n.starts_with("Open CASCADE STEP translator")
        };
        let own = Some(own.trim()).filter(said);
        let place = self.place.get(&body);
        let product = (place.and_then(|p| self.products.get(p)))
            .map(|n| n.trim())
            .filter(said);
        let alone = place.and_then(|p| self.many.get(p)) == Some(&1);
        let name = if alone {
            product.or(own)
        } else {
            own.or(product)
        };
        name.unwrap_or_default().to_owned()
    }
}

fn unit_of(file: &File, context: u64) -> Unit {
    let mut out = Unit { mm: 1.0, rad: 1.0 };
    let context = file.get(context).unwrap_or_default();
    let units = context.part("GLOBAL_UNIT_ASSIGNED_CONTEXT");
    for id in units
        .and_then(|u| u.first())
        .into_iter()
        .flat_map(Value::ids)
    {
        let Some(u) = file.get(id) else { continue };
        if u.part("LENGTH_UNIT").is_some() {
            out.mm = size_of(file, &u, 0).map_or(1.0, |m| m * 1000.0);
        } else if u.part("PLANE_ANGLE_UNIT").is_some() {
            out.rad = size_of(file, &u, 0).unwrap_or(1.0);
        }
    }
    out
}

/// In metres or radians.
fn size_of(file: &File, u: &Entity, deep: usize) -> Option<f64> {
    if let Some(si) = u.part("SI_UNIT") {
        return Some(match si.first().map(Value::word) {
            Some("MICRO") => 1e-6,
            Some("MILLI") => 1e-3,
            Some("CENTI") => 1e-2,
            Some("DECI") => 1e-1,
            Some("KILO") => 1e3,
            _ => 1.0,
        });
    }
    // An inch is so many of something else.
    let of = file.get(u.part("CONVERSION_BASED_UNIT")?.get(1)?.id()?)?;
    let of = (of.part("LENGTH_MEASURE_WITH_UNIT"))
        .or_else(|| of.part("PLANE_ANGLE_MEASURE_WITH_UNIT"))
        .or_else(|| of.part("MEASURE_WITH_UNIT"))?;
    let other = file.get(of.get(1)?.id()?).filter(|_| deep < 5)?;
    Some(of.first()?.number()? * size_of(file, &other, deep + 1)?)
}

/// Nothing real lies farther away or is longer (mm).
const FAR: f64 = 1e7;

struct Reader<'a> {
    file: &'a File<'a>,
    mm: f64,
    rad: f64,
}

/// A face as it was read, without its triangles.
struct Draft {
    id: u64,
    area: Option<Area>,
    /// Its outside is the one of its surface.
    along: bool,
    /// Outside is where its shell says.
    out: bool,
    rims: Vec<Vec<V3>>,
    /// The edges round it by their place, and whether each goes the way it was drawn; none if one
    /// could not be read.
    border: Option<Vec<(usize, bool)>>,
}

impl Draft {
    fn done(self) -> (Face, Vec<[V3; 3]>) {
        let outside = self.along == self.out;
        let area = self.area.as_ref();
        let mut tris = area.map_or(vec![], |a| tile::tiles(a, self.along, &self.rims));
        if !outside {
            tris.iter_mut().for_each(|t| t.swap(1, 2));
        }
        let surface = match area {
            Some(Area::Plane(f)) => Surface::Plane {
                origin: f.o,
                normal: if outside { f.z } else { f.z.map(|c| -c) },
            },
            Some(Area::Cylinder { f, r, wider }) if *wider == 0.0 => Surface::Cylinder {
                origin: f.o,
                axis: f.z,
                radius: *r,
            },
            _ => Surface::Other,
        };
        let size = |t: &[V3; 3]| {
            let n = turn(t);
            dot(n, n).sqrt() / 2.0
        };
        let face = Face {
            id: format!("#{}", self.id),
            surface,
            area: tris.iter().map(size).sum(),
            border: self.border.map(|b| b.into_iter().map(|e| e.0).collect()),
        };
        (face, tris)
    }
}

/// Two faces go along the edge between them in opposite ways. Not every program keeps to that
/// where a rounding goes all the way round: such a face is turned to fit its neighbours, or its
/// triangles would cover what it leaves out.
fn set_right(faces: &mut [Draft]) {
    let mut uses: HashMap<usize, Vec<(usize, bool)>> = HashMap::new();
    for (i, f) in faces.iter().enumerate() {
        for (e, forth) in f.border.iter().flatten() {
            uses.entry(*e).or_default().push((i, *forth == f.out));
        }
    }
    let mut votes = vec![0i32; faces.len()];
    for u in uses.values() {
        if let [(a, p), (b, q)] = u[..]
            && a != b
        {
            let vote = if p == q { 1 } else { -1 };
            votes[a] += vote;
            votes[b] += vote;
        }
    }
    for (f, _) in faces.iter_mut().zip(votes).filter(|(_, v)| *v > 0) {
        f.rims.iter_mut().for_each(|r| r.reverse());
    }
}

/// An edge as it was read: for the model, and the points along it.
struct Run {
    edge: Edge,
    points: Vec<V3>,
}

impl Reader<'_> {
    fn get(&self, v: &Value) -> Option<Entity> {
        self.file.get(v.id()?)
    }
    fn numbers(&self, v: &Value) -> Option<V3> {
        let e = self.get(v)?;
        let c = e.at(1).numbers()?;
        Some([*c.first()?, *c.get(1)?, *c.get(2)?])
    }
    fn point(&self, v: &Value) -> Option<V3> {
        let p = self.numbers(v)?.map(|c| c * self.mm);
        p.iter().all(|c| c.abs() < FAR).then_some(p)
    }
    fn length(&self, v: &Value) -> Option<f64> {
        Some(v.number()? * self.mm).filter(|l| l.abs() < FAR)
    }
    fn frame(&self, v: &Value) -> Option<Frame> {
        let e = self.get(v)?;
        let z = self.numbers(e.at(2)).unwrap_or([0.0, 0.0, 1.0]);
        Frame::of(self.point(e.at(1))?, z, self.numbers(e.at(3)))
    }
    /// A direction with its length.
    fn way(&self, v: &Value) -> Option<V3> {
        let e = self.get(v)?;
        let d = kerf_cam::model::unit(self.numbers(e.at(1))?)?;
        let l = self.length(e.at(2)).filter(|l| *l > 0.0)?;
        Some(d.map(|c| c * l))
    }

    fn body(&self, e: &Entity) -> Option<Body> {
        // The shells with whether outside is where they say.
        let mut shells: Vec<(Entity, bool)> = vec![];
        if e.name() == "SHELL_BASED_SURFACE_MODEL" {
            shells.extend(
                e.at(1)
                    .ids()
                    .filter_map(|s| Some((self.file.get(s)?, true))),
            );
        } else {
            shells.push((self.get(e.at(1))?, true));
            for s in e.at(2).ids().filter_map(|s| self.file.get(s)) {
                // A hollow inside: ORIENTED_CLOSED_SHELL('', *, #shell, .F.).
                match self.get(s.at(2)) {
                    Some(inner) => shells.push((inner, s.at(3).yes())),
                    None => shells.push((s, true)),
                }
            }
        }
        let mut b = Body::default();
        let mut edges: HashMap<u64, (usize, Vec<V3>)> = HashMap::new();
        let mut faces = vec![];
        for (shell, out) in &shells {
            for id in shell.at(1).ids() {
                let face = self.file.get(id)?;
                faces.push(self.face(id, &face, *out, &mut b.edges, &mut edges));
            }
        }
        set_right(&mut faces);
        let mut tris = vec![];
        for f in faces {
            let (f, own) = f.done();
            tris.extend(own.into_iter().map(|t| (b.faces.len(), t)));
            b.faces.push(f);
        }
        b.mesh = Mesh::of(tris);
        (!b.faces.is_empty()).then_some(b)
    }

    fn face(
        &self,
        id: u64,
        e: &Entity,
        out: bool,
        edges: &mut Vec<Edge>,
        known: &mut HashMap<u64, (usize, Vec<V3>)>,
    ) -> Draft {
        let mut border = Some(vec![]);
        let mut rims: Vec<Vec<V3>> = vec![];
        for bound in e.at(1).ids().filter_map(|b| self.file.get(b)) {
            let Some(l) = self.get(bound.at(1)) else {
                border = None;
                continue;
            };
            let mut rim: Vec<V3> = vec![];
            match l.name() {
                "EDGE_LOOP" => {
                    for o in l.at(1).ids().filter_map(|o| self.file.get(o)) {
                        let run = o.at(3).id().and_then(|id| {
                            if let Some(k) = known.get(&id) {
                                return Some(k.clone());
                            }
                            let run = self.edge(&self.file.get(id)?)?;
                            edges.push(run.edge);
                            known.insert(id, (edges.len() - 1, run.points.clone()));
                            Some((edges.len() - 1, run.points))
                        });
                        let Some((place, mut points)) = run else {
                            border = None;
                            continue;
                        };
                        if let Some(b) = &mut border {
                            b.push((place, o.at(4).yes() == bound.at(2).yes()));
                        }
                        if !o.at(4).yes() {
                            points.reverse();
                        }
                        points.pop();
                        rim.extend(points);
                    }
                }
                "POLY_LOOP" => {
                    rim.extend(l.at(1).list().iter().filter_map(|p| self.point(p)));
                    border = None;
                }
                // The tip of a cone, the pole of a ball: no rim at all.
                _ => continue,
            }
            if !bound.at(2).yes() {
                rim.reverse();
            }
            rims.push(rim);
        }
        Draft {
            id,
            area: self.area(e.at(2), 0),
            along: e.at(3).yes(),
            out,
            rims,
            border,
        }
    }

    fn edge(&self, e: &Entity) -> Option<Run> {
        let end = |i: usize| self.point(self.get(e.at(i))?.at(1));
        let (a, z) = (end(1)?, end(2)?);
        let whole = e.at(1) == e.at(2) || far(a, z) < 1e-7;
        let forth = e.at(4).yes();
        let Some(path) = self.path(e.at(3), 0) else {
            // Straight is wrong, but what is not known says so.
            let edge = Edge {
                curve: Curve::Unknown,
                start: Some(a),
                end: Some(z),
                mid: None,
                quarter: None,
                length: None,
            };
            return Some(Run {
                edge,
                points: vec![a, z],
            });
        };
        let (from, to) = if forth { (a, z) } else { (z, a) };
        let mut lo = path.place(from);
        let mut hi = path.place(to);
        if let Some(p) = path.period() {
            // Always on; a whole one where the curve begins comes out as none at all.
            if whole {
                hi = lo + p;
            } else if hi <= lo + p * 1e-9 {
                hi += p;
            }
        } else if hi < lo {
            // An open one has only one way between two places.
            (lo, hi) = (hi, lo);
        }
        let steps = path.steps(lo, hi);
        let mut points: Vec<V3> = steps.iter().map(|t| path.around(*t)).collect();
        let last = points.len() - 1;
        if far(points[0], from) > far(points[last], from) && !whole {
            points.reverse();
        }
        (points[0], points[last]) = (from, to);
        if !forth {
            points.reverse();
        }
        let at = |k: f64| {
            let k = if forth { k } else { 1.0 - k };
            path.around(lo + (hi - lo) * k)
        };
        let length = match &path {
            Path::Line { .. } => far(a, z),
            Path::Ellipse { a, b, .. } if (a - b).abs() < 1e-9 => (hi - lo) * a,
            _ => {
                let p: Vec<V3> = (0..=400).map(|i| at(f64::from(i) / 400.0)).collect();
                p.windows(2).map(|w| far(w[0], w[1])).sum()
            }
        };
        let edge = Edge {
            curve: path.told(),
            start: Some(a),
            end: Some(if whole { a } else { z }),
            mid: Some(at(0.5)),
            quarter: Some(at(0.25)),
            length: Some(length),
        };
        Some(Run { edge, points })
    }

    fn path(&self, v: &Value, deep: usize) -> Option<Path> {
        let e = self.get(v).filter(|_| deep < 8)?;
        Some(match e.name() {
            "LINE" => Path::Line {
                o: self.point(e.at(1))?,
                d: self.way(e.at(2))?,
            },
            "CIRCLE" => {
                let r = self.length(e.at(2)).filter(|r| *r > 1e-9)?;
                Path::Ellipse {
                    f: self.frame(e.at(1))?,
                    a: r,
                    b: r,
                }
            }
            "ELLIPSE" => Path::Ellipse {
                f: self.frame(e.at(1))?,
                a: self.length(e.at(2)).filter(|r| *r > 1e-9)?,
                b: self.length(e.at(3)).filter(|r| *r > 1e-9)?,
            },
            // The curve itself comes first, then how it lies on the surfaces.
            "SURFACE_CURVE" | "SEAM_CURVE" | "INTERSECTION_CURVE" | "TRIMMED_CURVE" => {
                self.path(e.at(1), deep + 1)?
            }
            _ => Path::of(self.spline(&e)?),
        })
    }

    fn spline(&self, e: &Entity) -> Option<Spline> {
        // In one piece everything stands in a row, behind the name.
        let whole = e.name() == "B_SPLINE_CURVE_WITH_KNOTS";
        let (base, knots) = if whole {
            let p = e.part("B_SPLINE_CURVE_WITH_KNOTS")?;
            (p.get(1..6)?, p.get(6..8)?)
        } else {
            let k = e.part("B_SPLINE_CURVE_WITH_KNOTS")?;
            (e.part("B_SPLINE_CURVE")?, k.get(..2)?)
        };
        let weights = match e.part("RATIONAL_B_SPLINE_CURVE") {
            Some(w) => w.first()?.numbers()?,
            None => vec![],
        };
        let points = base.get(1)?.list().iter().map(|p| self.point(p));
        Spline::new(
            base.first()?.count()?,
            all_knots(knots.first()?, knots.get(1)?)?,
            points.collect::<Option<_>>()?,
            weights,
        )
    }

    fn area(&self, v: &Value, deep: usize) -> Option<Area> {
        let e = self.get(v).filter(|_| deep < 8)?;
        Some(match e.name() {
            "PLANE" => Area::Plane(self.frame(e.at(1))?),
            "CYLINDRICAL_SURFACE" => Area::Cylinder {
                f: self.frame(e.at(1))?,
                r: self.length(e.at(2)).filter(|r| *r > 1e-9)?,
                wider: 0.0,
            },
            "CONICAL_SURFACE" => Area::Cylinder {
                f: self.frame(e.at(1))?,
                r: self.length(e.at(2))?,
                wider: (e.at(3).number()? * self.rad).tan(),
            },
            "SPHERICAL_SURFACE" => Area::Sphere {
                f: self.frame(e.at(1))?,
                r: self.length(e.at(2)).filter(|r| *r > 1e-9)?,
            },
            "TOROIDAL_SURFACE" | "DEGENERATE_TOROIDAL_SURFACE" => Area::Torus {
                f: self.frame(e.at(1))?,
                big: self.length(e.at(2))?,
                small: self.length(e.at(3)).filter(|r| *r > 1e-9)?,
            },
            "SURFACE_OF_LINEAR_EXTRUSION" => Area::Drawn {
                c: self.path(e.at(1), 0)?,
                way: self.way(e.at(2))?,
            },
            "SURFACE_OF_REVOLUTION" => Area::Turned {
                c: self.path(e.at(1), 0)?,
                f: self.frame(e.at(2))?,
            },
            "OFFSET_SURFACE" => Area::Beside(
                Box::new(self.area(e.at(1), deep + 1)?),
                self.length(e.at(2))?,
            ),
            "RECTANGULAR_TRIMMED_SURFACE" | "CURVE_BOUNDED_SURFACE" => {
                self.area(e.at(1), deep + 1)?
            }
            _ => {
                let net = self.net(&e)?;
                // Some programs write everything as splines, the flat faces too.
                net.plane().map_or_else(|| Area::Spline(net), Area::Plane)
            }
        })
    }

    fn net(&self, e: &Entity) -> Option<Net> {
        let whole = e.name() == "B_SPLINE_SURFACE_WITH_KNOTS";
        let k = e.part("B_SPLINE_SURFACE_WITH_KNOTS")?;
        let (base, knots) = if whole {
            (k.get(1..8)?, k.get(8..12)?)
        } else {
            (e.part("B_SPLINE_SURFACE")?, k.get(..4)?)
        };
        let row = |r: &Value| r.list().iter().map(|p| self.point(p)).collect();
        let points: Vec<Vec<V3>> = (base.get(2)?.list().iter())
            .map(row)
            .collect::<Option<_>>()?;
        let weights = match e.part("RATIONAL_B_SPLINE_SURFACE") {
            Some(w) => (w.first()?.list().iter())
                .map(Value::numbers)
                .collect::<Option<_>>()?,
            None => points.iter().map(|r| vec![1.0; r.len()]).collect(),
        };
        let net = Net {
            degree: [base.first()?.count()?, base.get(1)?.count()?],
            knots: [
                all_knots(&knots[0], &knots[2])?,
                all_knots(&knots[1], &knots[3])?,
            ],
            points,
            weights,
        };
        net.sound().then_some(net)
    }
}

/// Each knot as often as it counts.
fn all_knots(times: &Value, knots: &Value) -> Option<Vec<f64>> {
    let (times, knots) = (times.numbers()?, knots.numbers()?);
    if times.len() != knots.len() || times.iter().any(|t| !(0.0..=30.0).contains(t)) {
        return None;
    }
    let each = times.iter().zip(&knots);
    Some(
        each.flat_map(|(n, k)| std::iter::repeat_n(*k, *n as usize))
            .collect(),
    )
}
