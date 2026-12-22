//! Sample jobs for the G-code tests: materials, thicknesses and ways to start a cut.

use kerf_cam::cam::{CamOptions, EdgeHoles};
use kerf_cam::nest::{Sheet, arrange};
use kerf_cam::table::{CutParams, builtin};
use kerf_cam::templates::Template;
use kerf_cam::{Lang, Placement, Shape};

/// Name of the recorded program, parts, cut values and options.
pub type Job = (&'static str, Vec<Placement>, CutParams, CamOptions);

pub fn cut(cartridge: &str, material: &str, thickness: f64) -> CutParams {
    builtin()
        .into_iter()
        .find(|c| {
            c.torch == "Maschinenbrenner"
                && c.cartridge == cartridge
                && c.material == material
                && c.thickness == thickness
        })
        .unwrap()
}

/// The parts of the UI's `?demo` sheet on the full table, arranged as "Anordnen" does.
pub fn demo() -> Vec<Placement> {
    let hole_plate = Template::HolePlate {
        w: 200.0,
        h: 120.0,
        r: 10.0,
        hole_d: 14.0,
        inset: 20.0,
        nx: 2,
        ny: 2,
    };
    let flange = Template::Flange {
        d: 220.0,
        d_in: 80.0,
        n: 8,
        pcd: 170.0,
        hole_d: 14.0,
    };
    let gusset = Template::Gusset {
        a: 150.0,
        b: 150.0,
        c: 15.0,
    };
    let ring = Template::Ring {
        d: 120.0,
        d_in: 60.0,
    };
    let mut shapes: Vec<(Shape, String)> = Vec::new();
    for (t, name, n) in [
        (hole_plate, "Fußplatte", 2),
        (flange, "Flansch", 1),
        (gusset, "Knotenblech", 3),
        (ring, "Ring", 2),
    ] {
        for i in 1..=n {
            shapes.push((t.shape().unwrap(), format!("{name} {i}")));
        }
    }
    let sheet = Sheet {
        w: 1500.0,
        h: 1000.0,
        margin: 10.0,
        gap: 12.0,
    };
    let (parts, left) = arrange(&shapes, &sheet, true);
    assert!(left.is_empty());
    parts
}

fn sturdy() -> Vec<Placement> {
    let plate = Template::HolePlate {
        w: 300.0,
        h: 160.0,
        r: 10.0,
        hole_d: 30.0,
        inset: 60.0,
        nx: 2,
        ny: 1,
    };
    let at = |x: f64, y: f64, rot: f64, name: &str| Placement {
        shape: plate.shape().unwrap(),
        x,
        y,
        rot,
        name: name.into(),
    };
    vec![at(15.0, 15.0, 0.0, "Platte 1"), at(340.0, 15.0, 90.0, "")]
}

pub fn jobs() -> Vec<Job> {
    let full_sheet = Some(vec![
        (0.0, 0.0),
        (1500.0, 0.0),
        (1500.0, 1000.0),
        (0.0, 1000.0),
    ]);
    let o = CamOptions::default();
    let en = CamOptions {
        lang: Lang::En,
        ..o.clone()
    };
    let edge = CamOptions {
        sheet: full_sheet,
        ..o.clone()
    };
    vec![
        (
            "steel3-de.nc",
            demo(),
            cut("Standard", "Baustahl", 3.0),
            o.clone(),
        ),
        ("steel3-en.nc", demo(), cut("Standard", "Baustahl", 3.0), en),
        (
            "steel10.nc",
            sturdy(),
            cut("Standard", "Baustahl", 10.0),
            o.clone(),
        ),
        (
            "stainless12.nc",
            sturdy(),
            cut("Standard", "Edelstahl", 12.0),
            o.clone(),
        ),
        (
            "alu6.nc",
            demo(),
            cut("Standard", "Aluminium", 6.0),
            o.clone(),
        ),
        (
            "finecut1.nc",
            demo(),
            cut("FineCut", "Edelstahl", 1.0),
            o.clone(),
        ),
        (
            "finecut-slow2.nc",
            demo(),
            cut("FineCut langsam", "Baustahl", 2.0),
            o.clone(),
        ),
        (
            "edge20-drill.nc",
            sturdy(),
            cut("Standard", "Baustahl", 20.0),
            edge.clone(),
        ),
        (
            "edge20-skip.nc",
            sturdy(),
            cut("Standard", "Baustahl", 20.0),
            CamOptions {
                edge_holes: EdgeHoles::Skip,
                ..edge
            },
        ),
        (
            "holes-only.nc",
            sturdy(),
            cut("Standard", "Baustahl", 3.0),
            CamOptions {
                holes_only: true,
                ..o.clone()
            },
        ),
        (
            "own-options.nc",
            demo(),
            cut("Standard", "Baustahl", 3.0),
            CamOptions {
                lead_in: 5.0,
                lead_out: 0.0,
                probe_offset: 1.8,
                probe_start: 8.0,
                rapid_clearance: 0.0,
                torch_radius: 22.0,
                slat_spacing: 0.0,
                ..o
            },
        ),
    ]
}
