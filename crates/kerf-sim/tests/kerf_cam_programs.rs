//! Kerf's own programs through the simulated controller: every line, arcs included, must pass
//! the checks FluidNC makes, and the job must end idle with the torch off.
//!
//! Same samples as the G-code audit in `kerf-cam/tests/gcode_audit.rs`: the `?demo` sheet and
//! text cut from Arial.
//!
//! Soft limits are off here, as in `Corgi/config.yaml` today. With them on, every probe after
//! the first `G10 L20 P1 Z…` aims at `G38.2 Z-50` in work coordinates, 50 mm under the sheet:
//! with the sheet less than 50 mm above the bottom of Z (the simulator's sits 20 mm above it),
//! that target lies outside the travel and FluidNC raises ALARM:2 before probing.

use kerf_cam::cam::{CamOptions, plan};
use kerf_cam::gcode::program;
use kerf_cam::nest::{Sheet, arrange};
use kerf_cam::table::{CutParams, builtin};
use kerf_cam::templates::Template;
use kerf_cam::{Placement, Shape};
use kerf_sim::machine::{Machine, SHEET_Z, State};

fn steel(t: f64) -> CutParams {
    builtin()
        .into_iter()
        .find(|c| c.material == "Baustahl" && c.thickness == t && c.torch == "Maschinenbrenner")
        .unwrap()
}

fn gcode(parts: &[Placement]) -> String {
    let cut = steel(3.0);
    let o = CamOptions::default();
    program("Sim", &plan(parts, &cut, &o), &cut, &o).expect("program")
}

/// Runs `g` like the controller would, after the operator set X0 Y0 at the sheet corner and Z0
/// on the sheet. Returns the arcs sent, or the first line the controller refused.
fn run(g: &str, soft_limits: bool) -> Result<usize, String> {
    let mut m = Machine::default();
    m.soft_limits = soft_limits;
    for line in ["$X", "G38.2 Z-90 F1000", "G10 L20 P1 X0 Y0 Z0"] {
        m.execute(line);
    }
    let mut arcs = 0;
    for (n, line) in g.lines().enumerate() {
        let code = line.split('(').next().unwrap_or_default().trim();
        if code.is_empty() || code == "%" {
            continue;
        }
        arcs += usize::from(code.starts_with("G2 ") || code.starts_with("G3 "));
        let answer = m.execute(code);
        if answer != ["ok"] {
            let said = m.tick(0.01);
            return Err(format!("line {}: {line} → {answer:?} {said:?}", n + 1));
        }
    }
    for _ in 0..10_000_000 {
        let said = m.tick(0.01);
        if let Some(alarm) = said.iter().find(|l| l.starts_with("ALARM")) {
            return Err(format!("{alarm} at {:?}", m.mpos));
        }
        if m.state == State::Idle {
            break;
        }
    }
    assert_eq!(m.state, State::Idle);
    assert!(!m.torch && !m.thc_enable, "torch and THC off at the end");
    assert!(m.mpos[2] > SHEET_Z, "head above the sheet at the end");
    Ok(arcs)
}

fn tpl(t: Template) -> Shape {
    t.shape().unwrap()
}

/// The `?demo` sheet of the UI, as in the audit.
fn demo_sheet() -> Vec<Placement> {
    let mut shapes: Vec<(Shape, String)> = Vec::new();
    let mut add = |t: Template, name: &str, n: usize| {
        for i in 0..n {
            shapes.push((tpl(t.clone()), format!("{name} {}", i + 1)));
        }
    };
    add(
        Template::HolePlate {
            w: 200.0,
            h: 120.0,
            r: 10.0,
            hole_d: 14.0,
            inset: 20.0,
            nx: 2,
            ny: 2,
        },
        "Fußplatte",
        2,
    );
    add(
        Template::Flange {
            d: 220.0,
            d_in: 80.0,
            n: 8,
            pcd: 170.0,
            hole_d: 14.0,
        },
        "Flansch",
        1,
    );
    add(
        Template::Gusset {
            a: 150.0,
            b: 150.0,
            c: 15.0,
        },
        "Knotenblech",
        3,
    );
    add(
        Template::Ring {
            d: 120.0,
            d_in: 60.0,
        },
        "Ring",
        2,
    );
    let sheet = Sheet {
        w: 1000.0,
        h: 1500.0,
        margin: 10.0,
        gap: 10.0,
    };
    let (parts, left) = arrange(&shapes, &sheet, true);
    assert!(left.is_empty());
    parts
}

fn letters(text: &str, height: f64) -> Option<Vec<Placement>> {
    let font = std::fs::read("C:/Windows/Fonts/arial.ttf").ok()?;
    let imp = kerf_cam::text::text(
        &font,
        &kerf_cam::text::TextOptions {
            text: text.into(),
            height,
            ..Default::default()
        },
    )
    .ok()?;
    Some(
        imp.parts
            .iter()
            .enumerate()
            .map(|(i, p)| Placement {
                shape: p.shape.clone(),
                x: 30.0 + p.x,
                y: 30.0 + p.y,
                rot: 0.0,
                name: format!("Z{i}"),
            })
            .collect(),
    )
}

#[test]
fn demo_sheet_runs_on_the_controller() {
    let arcs = run(&gcode(&demo_sheet()), false).unwrap();
    assert!(arcs > 50, "{arcs} arcs");
}

#[test]
fn text_runs_on_the_controller() {
    // Arial ships with Windows; elsewhere there is no font to test with.
    let Some(short) = letters("BeSWag\nRK%", 60.0) else {
        return;
    };
    assert!(run(&gcode(&short), false).unwrap() > 50);
    let sign = letters(
        "Sehr geehrte Damen und Herren, wir bedanken uns fuer Ihre Anfrage.\nGrosse Mengen BBB888%%%@@@ werden hier geschnitten; Qualitaet 8 & 0\nabcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&@%$",
        20.0,
    )
    .unwrap();
    assert!(run(&gcode(&sign), false).unwrap() > 500);
}
