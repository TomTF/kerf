//! The programs of the built-in machine (template `corgi-powermax45.json`), byte for byte.
//!
//! The files under `tests/golden` were written by Kerf before it had machine profiles: with the
//! built-in profile every program must stay exactly as it was. After a change that is meant to
//! alter the G-code, write them again with `KERF_GOLDEN=write cargo test -p kerf-cam --test golden`
//! and look at the diff.

mod common;

use common::{cut, demo, jobs};
use kerf_cam::Placement;
use kerf_cam::cam::{CamOptions, plan};
use kerf_cam::gcode::program;
use kerf_cam::table::{CutParams, builtin};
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

fn written(parts: &[Placement], cut: &CutParams, o: &CamOptions) -> String {
    program("Vergleich", &plan(parts, cut, o), cut, o).unwrap()
}

#[test]
fn programs_as_before_the_profiles() {
    for (name, parts, cut, o) in jobs() {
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
