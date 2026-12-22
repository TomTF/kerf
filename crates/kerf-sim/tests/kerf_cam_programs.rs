//! Kerf's own programs through the simulated controller: every line, arcs included, must pass
//! the checks FluidNC makes, and the job must end idle with the torch off.
//!
//! Same samples as the G-code audit in `kerf-cam/tests/gcode_audit.rs`: the `?demo` sheet and
//! text cut from Arial, with German and with English comments.
//!
//! The demo sheet runs with soft limits on (the probe aims at most 20 mm under the sheet, which
//! stays in the travel); the text runs without, as its sign is wider than the table.
//!
//! The simulator puts the position on the step grid after each probe, as FluidNC does: Kerf
//! restates X and Y after probing, or the first arc would fail with `error:33`.

#[path = "../../kerf-cam/tests/common/random.rs"]
mod random;

use kerf_cam::cam::{CamOptions, EdgeHoles, plan};
use kerf_cam::gcode::program;
use kerf_cam::nest::{Sheet, arrange};
use kerf_cam::table::{CutParams, builtin};
use kerf_cam::templates::Template;
use kerf_cam::{Lang, Placement, Shape};
use kerf_sim::machine::{Machine, SHEET_Z, State};

fn steel(t: f64) -> CutParams {
    builtin()
        .into_iter()
        .find(|c| c.material == "Baustahl" && c.thickness == t && c.torch == "Maschinenbrenner")
        .unwrap()
}

fn gcode(parts: &[Placement]) -> String {
    gcode_for(parts, &steel(3.0))
}

fn gcode_for(parts: &[Placement], cut: &CutParams) -> String {
    gcode_in(parts, cut, Lang::De)
}

fn gcode_in(parts: &[Placement], cut: &CutParams, lang: Lang) -> String {
    let o = CamOptions {
        lang,
        ..CamOptions::default()
    };
    program("Sim", &plan(parts, cut, &o), cut, &o).expect("program")
}

/// Runs the program in both languages: the same arcs and the same end.
fn run_both(parts: &[Placement], soft_limits: bool) -> usize {
    let de = run(&gcode(parts), soft_limits).unwrap();
    let en = gcode_in(parts, &steel(3.0), Lang::En);
    assert!(en.contains("(THC target: "));
    assert_eq!(run(&en, soft_limits).unwrap(), de);
    de
}

/// Runs `g` like the controller would, after the operator set X0 Y0 at the sheet corner and Z0
/// on the sheet. Returns the arcs sent, or the first line the controller refused.
fn run(g: &str, soft_limits: bool) -> Result<usize, String> {
    let mut m = Machine::default();
    m.soft_limits = soft_limits;
    for line in ["$X", "G38.2 Z-90 F1000", "G10 L20 P1 X0 Y0 Z0"] {
        m.execute(line);
        while m.holds_answer() {
            m.tick(0.01);
        }
        m.take_answers();
    }
    let mut arcs = 0;
    for (n, line) in g.lines().enumerate() {
        let code = line.split('(').next().unwrap_or_default().trim();
        if code.is_empty() || code == "%" {
            continue;
        }
        arcs += usize::from(code.starts_with("G2 ") || code.starts_with("G3 "));
        let mut answer = m.execute(code);
        // G4, M3 and G38.2 answer once their dwell or probe is over; a streaming sender waits.
        while m.holds_answer() {
            let said = m.tick(0.01);
            if let Some(alarm) = said.iter().find(|l| l.starts_with("ALARM")) {
                return Err(format!("line {}: {line} → {alarm} at {:?}", n + 1, m.mpos));
            }
        }
        answer.extend(m.take_answers());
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
    let arcs = run_both(&demo_sheet(), true);
    assert!(arcs > 50, "{arcs} arcs");
}

#[test]
fn without_x_and_y_after_the_probe_the_lead_in_arc_fails() {
    // The program as Kerf wrote it before: only Z on the move to pierce height.
    let old: String = gcode(&demo_sheet())
        .lines()
        .map(|l| match l.find(" Z") {
            Some(z) if l.ends_with("(Zuendhoehe)") => format!("G0{}", &l[z..]),
            _ => l.to_string(),
        })
        .collect::<Vec<_>>()
        .join("\n");
    let err = run(&old, true).unwrap_err();
    assert!(err.contains("error:33"), "{err}");
}

/// The probe aims at most 20 mm under the sheet (`PROBE_MAX` in kerf-cam), whatever the
/// thickness. The simulated sheet lies 80 mm under the top, the 3 mm sheet's height; a thicker
/// one lies higher, with more room below.
#[test]
fn thick_sheets_probe_inside_the_travel() {
    let ring = Placement {
        shape: tpl(Template::Ring {
            d: 80.0,
            d_in: 40.0,
        }),
        x: 20.0,
        y: 20.0,
        rot: 0.0,
        name: "Ring".into(),
    };
    for t in [16.0, 25.0] {
        let cut = CutParams {
            thickness: t,
            ..steel(12.0)
        };
        let g = gcode_for(std::slice::from_ref(&ring), &cut);
        assert!(g.contains("G38.2 Z-20 F"), "{t} mm");
        run(&g, true).unwrap();
        // One millimetre deeper and the probe target leaves the travel.
        let err = run(&g.replace("G38.2 Z-20 ", "G38.2 Z-21 "), true).unwrap_err();
        assert!(err.contains("ALARM:2"), "{err}");
    }
}

#[test]
fn text_runs_on_the_controller() {
    // Arial ships with Windows; elsewhere there is no font to test with.
    let Some(short) = letters("BeSWag\nRK%", 60.0) else {
        return;
    };
    assert!(run_both(&short, false) > 50);
    let sign = letters(
        "Sehr geehrte Damen und Herren, wir bedanken uns fuer Ihre Anfrage.\nGrosse Mengen BBB888%%%@@@ werden hier geschnitten; Qualitaet 8 & 0\nabcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&@%$",
        20.0,
    )
    .unwrap();
    assert!(run_both(&sign, false) > 500);
}

/// A 20 mm sheet is too thick to pierce: outlines start at the sheet edge, holes over drilled
/// start holes or not at all. The controller runs both without an alarm, with soft limits on
/// (the edge start sits at X0 or Y0, the sheet corner).
#[test]
fn thick_sheet_edge_start_runs_on_the_controller() {
    let cut = steel(20.0);
    assert!(cut.edge_start);
    for holes in [EdgeHoles::Drill, EdgeHoles::Skip] {
        for lang in [Lang::De, Lang::En] {
            let o = CamOptions {
                lang,
                sheet: Some(vec![
                    (0.0, 0.0),
                    (1000.0, 0.0),
                    (1000.0, 1500.0),
                    (0.0, 1500.0),
                ]),
                edge_holes: holes,
                ..CamOptions::default()
            };
            let p = plan(&demo_sheet(), &cut, &o);
            assert!(!p.toolpaths.is_empty());
            let g = program("Sim", &p, &cut, &o).expect("program");
            run(&g, true).unwrap();
        }
    }
}

/// A smaller machine without a THC (Kerf's machine profile): its own travel, sheet and rapid.
#[test]
fn another_machine_runs_its_own_program() {
    use kerf_sim::machine::Config;
    let config = Config {
        min: [0.0, 0.0, -60.0],
        max: [600.0, 400.0, 0.0],
        rapid_mm_min: 5000.0,
        steps_per_mm: [80.0, 80.0, 400.0],
        thc_output: 0,
    };
    let mut m = Machine::new(config);
    assert_eq!(config.sheet_z(), -48.0);
    m.execute("$X");
    m.execute("G38.2 Z-55 F1000");
    while m.holds_answer() {
        m.tick(0.01);
    }
    assert_eq!(m.mpos, [0.0, 0.0, -48.0]);
    m.take_answers();
    m.execute("G53 G0 X601");
    assert_eq!(m.state, State::Alarm, "outside its travel");
}

/// The random jobs of the G-code audit: the simulator, soft limits on, takes every line as the
/// firmware does (`fluidnc_firmware.rs` runs the same jobs).
#[test]
fn random_jobs_run_to_the_end() {
    let faults: Vec<String> = std::thread::scope(|s| {
        let threads: Vec<_> = (0..4u64)
            .map(|t| {
                s.spawn(move || {
                    (0..60u64)
                        .filter(|n| n % 4 == t)
                        .filter_map(|seed| {
                            let j = random::job(seed);
                            let p = plan(&j.parts, &j.cut, &j.options);
                            if p.toolpaths.is_empty() {
                                return None;
                            }
                            let g = program("Sim", &p, &j.cut, &j.options).unwrap();
                            run(&g, true).err().map(|e| format!("seed {seed}: {e}"))
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        threads
            .into_iter()
            .flat_map(|t| t.join().unwrap())
            .collect()
    });
    assert!(faults.is_empty(), "{}", faults.join("\n"));
}
