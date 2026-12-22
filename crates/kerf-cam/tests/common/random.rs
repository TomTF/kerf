//! Random jobs for the endurance tests: parts, places, sheet, cut values and options as someone
//! could set them in the app. The same seed gives the same job, on every computer.

use kerf_cam::cam::{CamOptions, EdgeHoles, placed};
use kerf_cam::geom::{Contour, Vertex};
use kerf_cam::table::{CutParams, builtin};
use kerf_cam::templates::Template;
use kerf_cam::{Placement, Shape};

/// Splitmix64: small, and good enough here.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0x5DEE_CE66)
    }
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
    /// 0 ≤ x < 1
    pub fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    /// A length between `a` and `b`, to 0.1 mm.
    pub fn mm(&mut self, a: f64, b: f64) -> f64 {
        ((a + (b - a) * self.unit()) * 10.0).round() / 10.0
    }
    /// 0 ≤ i < n
    pub fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    pub fn chance(&mut self, p: f64) -> bool {
        self.unit() < p
    }
}

#[derive(Debug)]
pub struct RandomJob {
    pub parts: Vec<Placement>,
    pub cut: CutParams,
    pub options: CamOptions,
}

/// An outline drawn by hand: corners round a centre, some edges bulged in or out.
fn drawn(r: &mut Rng) -> Shape {
    let n = 3 + r.below(9);
    let size = r.mm(25.0, 90.0);
    let verts: Vec<Vertex> = (0..n)
        .map(|i| {
            let a = std::f64::consts::TAU * (i as f64 + 0.35 * r.unit()) / n as f64;
            let d = size * (0.55 + 0.45 * r.unit());
            let b = if r.chance(0.3) {
                0.3 * (r.unit() - 0.4)
            } else {
                0.0
            };
            let mm = |v: f64| (v * 1000.0).round() / 1000.0;
            Vertex::new(mm(d * a.cos()), mm(d * a.sin()), b)
        })
        .collect();
    let mut holes = Vec::new();
    if r.chance(0.5) {
        let c = r.mm(3.0, 0.25 * size);
        holes.push(Contour {
            verts: vec![Vertex::new(-c, 0.0, 1.0), Vertex::new(c, 0.0, 1.0)],
        });
    }
    Shape {
        outer: Contour { verts },
        holes,
    }
}

fn shape(r: &mut Rng) -> Shape {
    let t = match r.below(10) {
        0 => {
            let (w, h) = (r.mm(20.0, 260.0), r.mm(20.0, 200.0));
            let r = if r.chance(0.5) {
                0.0
            } else {
                r.mm(1.0, w.min(h) / 2.0 - 0.5)
            };
            Template::Rect { w, h, r }
        }
        1 => Template::Circle {
            d: r.mm(20.0, 200.0),
        },
        2 => {
            let d = r.mm(40.0, 260.0);
            Template::Ring {
                d,
                d_in: r.mm(8.0, d - 16.0),
            }
        }
        3 => {
            let d = r.mm(120.0, 260.0);
            Template::Flange {
                d,
                d_in: r.mm(20.0, d * 0.4),
                n: 3 + r.below(8) as u32,
                pcd: r.mm(d * 0.6, d * 0.75),
                hole_d: r.mm(6.0, 18.0),
            }
        }
        4 | 5 => {
            let (w, h) = (r.mm(80.0, 260.0), r.mm(80.0, 200.0));
            Template::HolePlate {
                w,
                h,
                r: if r.chance(0.5) { 0.0 } else { r.mm(2.0, 15.0) },
                hole_d: r.mm(5.0, 24.0),
                inset: 20.0,
                nx: 1 + r.below(2) as u32,
                ny: 1 + r.below(2) as u32,
            }
        }
        6 => {
            let w = r.mm(12.0, 50.0);
            Template::Slot {
                l: r.mm(w + 5.0, 200.0),
                w,
            }
        }
        7 => {
            let (a, b) = (r.mm(40.0, 200.0), r.mm(40.0, 200.0));
            Template::Gusset {
                a,
                b,
                c: r.mm(5.0, a.min(b) * 0.4),
            }
        }
        8 => {
            let (a, b) = (r.mm(50.0, 220.0), r.mm(50.0, 220.0));
            Template::Angle {
                a,
                b,
                t: r.mm(12.0, a.min(b) * 0.5),
            }
        }
        _ => return drawn(r),
    };
    t.shape().unwrap_or_else(|e| panic!("{e}"))
}

fn at(shape: Shape, x: f64, y: f64, rot: f64, name: String) -> Placement {
    Placement {
        shape,
        x,
        y,
        rot,
        name,
    }
}

/// The job of a seed. The parts lie on the sheet as the app allows it: with its clearance
/// (lead-in, kerf and crater) to each other and to the edge.
pub fn job(seed: u64) -> RandomJob {
    let r = &mut Rng::new(seed);
    let table: Vec<CutParams> = builtin()
        .into_iter()
        .filter(|c| c.torch == "Maschinenbrenner")
        .collect();
    let cut = table[r.below(table.len())].clone();
    let (w, h) = (r.mm(500.0, 1500.0), r.mm(400.0, 1000.0));
    let mut options = CamOptions {
        lead_in: r.mm(2.0, 7.0),
        lead_out: if r.chance(0.2) { 0.0 } else { r.mm(0.5, 4.0) },
        safe_z: r.mm(10.0, 25.0),
        rapid_clearance: [0.0, 5.0, 10.0, 10.0, 10.0, 20.0][r.below(6)],
        torch_radius: r.mm(10.0, 30.0),
        slat_spacing: [0.0, 40.0, 60.0, 100.0][r.below(4)],
        sheet: Some(vec![(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)]),
        ..CamOptions::default()
    };
    if r.chance(0.3) {
        options.hole_factor = r.mm(1.0, 6.0);
    }
    if r.chance(0.5) {
        options.edge_holes = EdgeHoles::Skip;
    }
    let clear = ((options.lead_in + cut.kerf + 1.5) * 10.0).ceil() / 10.0;
    let gap = clear.max(10.0) + if r.chance(0.5) { 0.0 } else { r.mm(0.0, 40.0) };

    // Rows from the bottom, each part turned any way.
    let mut parts: Vec<Placement> = Vec::new();
    let (mut x, mut y, mut row) = (gap, gap, 0.0_f64);
    let n = 2 + r.below(14);
    for k in 0..n {
        let s = shape(r);
        let rot = match r.below(3) {
            0 => 0.0,
            1 => 90.0 * r.below(4) as f64,
            _ => r.mm(0.0, 360.0),
        };
        let name = format!("Teil {}", k + 1);
        let b = placed(&s, &at(s.clone(), 0.0, 0.0, rot, String::new()))
            .outer
            .bbox();
        if x + b.width() + gap > w {
            (x, y, row) = (gap, y + row + gap, 0.0);
        }
        if x + b.width() + gap > w || y + b.height() + gap > h {
            continue;
        }
        parts.push(at(s, x - b.min_x, y - b.min_y, rot, name));
        // A disc in the hole of a ring, where there is room.
        let p = parts.last().unwrap().clone();
        if let [hole] = &placed(&p.shape, &p).holes[..]
            && let Some(d) = hole.circle_diameter()
            && d > 2.0 * gap + 20.0
            && r.chance(0.6)
        {
            let c = hole.bbox();
            let (cx, cy) = ((c.min_x + c.max_x) / 2.0, (c.min_y + c.max_y) / 2.0);
            let own = d - 2.0 * gap;
            let disc = Template::Circle { d: own }.shape().unwrap();
            let db = disc.outer.bbox();
            let (dx, dy) = (
                cx - (db.min_x + db.max_x) / 2.0,
                cy - (db.min_y + db.max_y) / 2.0,
            );
            parts.push(at(disc, dx, dy, 0.0, format!("Teil {} innen", k + 1)));
        }
        x += b.width() + gap;
        row = row.max(b.height());
    }
    // Drawn in any order: the order of the list must not matter.
    for i in (1..parts.len()).rev() {
        let j = r.below(i + 1);
        parts.swap(i, j);
    }
    RandomJob {
        parts,
        cut,
        options,
    }
}
