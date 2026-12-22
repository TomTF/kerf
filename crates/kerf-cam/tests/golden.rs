//! The programs of the built-in machine (template `corgi-powermax45.json`), byte for byte.
//!
//! The files under `tests/golden` were written by Kerf before it had machine profiles: with the
//! built-in profile every program must stay exactly as it was. After a change that is meant to
//! alter the G-code, write them again with `KERF_GOLDEN=write cargo test -p kerf-cam --test golden`
//! and look at the diff.

use kerf_cam::cam::{CamOptions, EdgeHoles, plan};
use kerf_cam::gcode::program;
use kerf_cam::nest::{Sheet, arrange};
use kerf_cam::table::{CutParams, builtin};
use kerf_cam::templates::Template;
use kerf_cam::{Lang, Placement, Shape};
use std::path::PathBuf;

fn golden(name: &str, text: &str) {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("tests/golden")
        .join(name);
    if std::env::var("KERF_GOLDEN").is_ok_and(|v| v == "write") {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        return;
    }
    let want = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("{}: {e}", path.display()))
        .replace("\r\n", "\n");
    if want == text {
        return;
    }
    let line = want
        .lines()
        .zip(text.lines())
        .position(|(a, b)| a != b)
        .unwrap_or_else(|| want.lines().count().min(text.lines().count()));
    panic!(
        "{name} differs from line {}:\n  was: {:?}\n  now: {:?}",
        line + 1,
        want.lines().nth(line),
        text.lines().nth(line)
    );
}

fn cut(cartridge: &str, material: &str, thickness: f64) -> CutParams {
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
fn demo() -> Vec<Placement> {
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

fn written(parts: &[Placement], cut: &CutParams, o: &CamOptions) -> String {
    program("Vergleich", &plan(parts, cut, o), cut, o).unwrap()
}

#[test]
fn programs_as_before_the_profiles() {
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
    for (name, parts, cut, o) in [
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
    ] {
        golden(name, &written(&parts, &cut, &o));
    }
}

#[test]
fn cut_table_as_before_the_profiles() {
    let rows: Vec<String> = builtin()
        .iter()
        .map(|c| serde_json::to_string(c).unwrap())
        .collect();
    golden("powermax45-table.jsonl", &(rows.join("\n") + "\n"));
}

/// The defaults of the CAM are the machine of the UI's template: a call without a profile makes
/// the same program as one with it.
#[test]
fn the_defaults_are_the_template() {
    let text = include_str!("../../../ui/src/lib/profile/templates/corgi-powermax45.json");
    let t: serde_json::Value = serde_json::from_str(text).unwrap();
    let o = CamOptions::default();
    let m = o.machine;
    let at = |path: &str| t.pointer(path).and_then(|v| v.as_f64()).unwrap();
    let slower = |key: &str| at(&format!("/machine/{key}/x")).min(at(&format!("/machine/{key}/y")));
    assert_eq!(m.rate_xy, slower("maxRate"));
    assert_eq!(m.rate_z, at("/machine/maxRate/z"));
    assert_eq!(m.accel_xy, slower("accel"));
    assert_eq!(m.accel_z, at("/machine/accel/z"));
    assert_eq!(m.junction_deviation, at("/machine/junctionDeviation"));
    assert_eq!(m.thc, t["equipment"]["thc"].as_bool().unwrap());
    assert_eq!(f64::from(m.thc_output), at("/equipment/thcOutput"));
    assert_eq!(o.probe_offset, at("/equipment/probeOffset"));
    assert_eq!(o.probe_feed, at("/equipment/probeFeed"));
    assert_eq!(o.torch_radius, at("/equipment/torchRadius"));
    assert_eq!(o.slat_spacing, at("/equipment/slatSpacing"));
}

/// Without a THC the program is the same but for the lines that are about it.
#[test]
fn without_a_thc_only_its_lines_are_gone() {
    let cut = cut("Standard", "Baustahl", 3.0);
    let with = written(&demo(), &cut, &CamOptions::default());
    let mut o = CamOptions::default();
    o.machine.thc = false;
    let without = written(&demo(), &cut, &o);
    assert!(!without.contains("M62") && !without.contains("M63") && !without.contains("THC"));
    let moves = |g: &str| -> Vec<String> {
        g.lines()
            .filter(|l| !l.starts_with('(') && !l.starts_with("M62") && !l.starts_with("M63"))
            .map(str::to_owned)
            .collect()
    };
    assert_eq!(moves(&with), moves(&without));

    o.machine.thc = true;
    o.machine.thc_output = 2;
    let other = written(&demo(), &cut, &o);
    assert_eq!(
        other
            .replace("M62 P2", "M62 P0")
            .replace("M63 P2", "M63 P0"),
        with
    );
}

/// A slower machine takes longer; the moves stay the same.
#[test]
fn the_machine_sets_the_time() {
    let cut = cut("Standard", "Baustahl", 3.0);
    let mut o = CamOptions::default();
    let p = plan(&demo(), &cut, &o);
    let fast = kerf_cam::cam::estimate_seconds(&p, &cut, &o);
    o.machine.rate_xy = 4000.0;
    o.machine.accel_xy = 100.0;
    let slow = kerf_cam::cam::estimate_seconds(&p, &cut, &o);
    assert!(slow > fast * 1.05, "{fast} {slow}");
}
