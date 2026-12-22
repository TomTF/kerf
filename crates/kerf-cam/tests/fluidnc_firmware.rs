//! Kerf's programs through the real FluidNC firmware, built for this computer.
//!
//! The other G-code tests check the program against our own reading of FluidNC (`gcode_audit.rs`)
//! or against our own simulator (`kerf-sim`); a wrong belief about the controller would be in both
//! the program and the test. Here FluidNC's own source runs with the configuration of the Corgi
//! (`docs/fluidnc/config.yaml`), and only the table around it is simulated: motors, the switch of
//! the floating head and the arc. What counts is where the torch really was.
//!
//! The firmware has to be built first (Linux or WSL), so these tests are left out of a plain
//! `cargo test`. `npm run test:fluidnc` builds it and runs them.

mod common;
#[path = "common/random.rs"]
mod random;

use common::{Job, cut, demo, jobs};
use kerf_cam::cam::{CamOptions, Plan, Start, Toolpath, estimate_seconds, plan};
use kerf_cam::gcode::program;
use kerf_cam::geom::{Vertex, arc_center};
use kerf_cam::table::CutParams;
use std::path::{Path, PathBuf};
use std::process::Command;

/// One motor step (0.075 mm on X and Y) on both axes: closer the motors cannot follow.
const XY_TOL: f64 = 0.11;
const Z_TOL: f64 = 0.03;
/// Known limit (found by this test): FluidNC keeps the time between two motor steps in 16 bits.
/// With the 13.333 steps/mm of X and Y nothing moves slower than this along an axis (mm/min).
const SLOWEST: f64 = 171.7;

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The configuration of Kerf's own machine.
fn config() -> String {
    std::fs::read_to_string(root().join("docs/fluidnc/config.yaml")).unwrap()
}

/// What happened at the table, see `tools/fluidnc-host/host.cpp`.
#[derive(Debug, Clone)]
struct Event {
    t: f64,
    x: f64,
    y: f64,
    /// Height of the torch tip over the sheet.
    h: f64,
    what: String,
}

#[derive(Debug)]
struct Run {
    events: Vec<Event>,
    /// Line of the program (from 1) and FluidNC's error number.
    refused: Option<(usize, u32)>,
    /// `done`, `error`, `alarm` or `timeout`.
    end: String,
    state: String,
    seconds: f64,
    said: Vec<String>,
}

impl Run {
    fn count(&self, what: &str) -> usize {
        self.events.iter().filter(|e| e.what == what).count()
    }
    fn alarm(&self) -> Option<&str> {
        self.said.iter().find_map(|s| s.strip_prefix("ALARM:"))
    }
}

/// `C:\…` as WSL sees it.
fn linux_path(p: &Path) -> String {
    let p = std::path::absolute(p)
        .unwrap()
        .to_string_lossy()
        .replace('\\', "/");
    match p.split_once(":/") {
        Some((drive, rest)) if cfg!(windows) => format!("/mnt/{}/{rest}", drive.to_lowercase()),
        _ => p,
    }
}

/// Runs a program on FluidNC; `name` keeps the files of tests running at the same time apart.
fn run(name: &str, config: &str, gcode: &str, options: &[&str]) -> Run {
    let dir = root().join("target/fluidnc-host");
    let host = dir.join("fluidnc-host");
    assert!(
        host.exists(),
        "FluidNC is not built: run `npm run test:fluidnc`"
    );
    let (yaml, nc) = (
        dir.join(format!("{name}.yaml")),
        dir.join(format!("{name}.nc")),
    );
    std::fs::write(&yaml, config).unwrap();
    std::fs::write(&nc, gcode).unwrap();
    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("wsl.exe");
        c.args(["--exec", &linux_path(&host)]);
        c
    } else {
        Command::new(&host)
    };
    let out = cmd
        .args([linux_path(&yaml), linux_path(&nc)])
        .args(options)
        .output()
        .expect("fluidnc-host");
    let text = String::from_utf8_lossy(&out.stdout);
    let mut r = Run {
        events: Vec::new(),
        refused: None,
        end: String::new(),
        state: String::new(),
        seconds: 0.0,
        said: Vec::new(),
    };
    for line in text.lines() {
        let (kind, rest) = line.split_once(' ').unwrap_or((line, ""));
        let w: Vec<&str> = rest.split(' ').collect();
        let n = |i: usize| w[i].parse::<f64>().unwrap_or_else(|_| panic!("{line}"));
        match kind {
            "at" => r.events.push(Event {
                t: n(0),
                x: n(1),
                y: n(2),
                h: n(3),
                what: w[4].into(),
            }),
            "sent" if w[1] != "0" => r.refused = Some((n(0) as usize, n(1) as u32)),
            "say" => r.said.push(rest.into()),
            "end" => {
                r.end = w[0].into();
                r.seconds = n(1);
                r.state = w[5].into();
            }
            _ => {}
        }
    }
    assert!(
        !r.end.is_empty(),
        "{name}: FluidNC broke off: {}{}",
        String::from_utf8_lossy(&out.stderr),
        text.lines().last().unwrap_or_default()
    );
    r
}

/// The planned way of the torch from the pierce point to its end, a point every 0.1 mm or closer.
fn planned(tp: &Toolpath) -> Vec<(f64, f64)> {
    let mut v: Vec<Vertex> = tp.lead_in.clone();
    v.extend(tp.path.verts.iter().copied());
    if tp.lead_out.is_empty() {
        v.push(tp.path.verts[0]);
    } else {
        v.extend(tp.lead_out.iter().copied()); // starts at the contour's start
    }
    let mut out = vec![tp.pierce];
    for w in v.windows(2) {
        let (a, b) = (w[0], w[1]);
        if a.b.abs() < 1e-9 {
            let n = ((b.x - a.x).hypot(b.y - a.y) / 0.1).ceil().max(1.0);
            out.extend((1..=n as usize).map(|i| {
                let f = i as f64 / n;
                (a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f)
            }));
        } else {
            let ((cx, cy), radius) = arc_center(a, b);
            let from = (a.y - cy).atan2(a.x - cx);
            let sweep = 4.0 * a.b.atan();
            let n = (sweep.abs() * radius / 0.1).ceil().max(1.0);
            out.extend((1..=n as usize).map(|i| {
                let w = from + sweep * i as f64 / n;
                (cx + radius * w.cos(), cy + radius * w.sin())
            }));
        }
    }
    out
}

/// Distance of `p` from the line a–b.
fn line_dist(a: (f64, f64), b: (f64, f64), p: (f64, f64)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let l2 = dx * dx + dy * dy;
    let t = if l2 > 0.0 {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (a.0 + t * dx - p.0).hypot(a.1 + t * dy - p.1)
}

/// Follows the torch along the plan: every place it burned lies on the plan, in the planned order,
/// and it gets to the end.
fn follow(burned: &[&Event], plan: &[(f64, f64)]) -> Result<(), String> {
    // The torch reports every 0.2 mm; two reports are never more than this many points apart.
    const AHEAD: usize = 12;
    let mut i = 0;
    for e in burned {
        let far = (i + AHEAD).min(plan.len() - 1);
        let (k, d) = (i..=far)
            .map(|k| {
                (
                    k,
                    line_dist(plan[k], plan[(k + 1).min(plan.len() - 1)], (e.x, e.y)),
                )
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .unwrap();
        if d > XY_TOL {
            return Err(format!(
                "at {:.4} s the torch is at X{} Y{}, {d:.3} mm beside the plan",
                e.t, e.x, e.y
            ));
        }
        i = k;
    }
    if i + AHEAD < plan.len() {
        return Err(format!("stops {} mm before the end", (plan.len() - i) / 10));
    }
    Ok(())
}

/// Everything about a run that is not as planned.
fn faults(r: &Run, plan: &Plan, cut: &CutParams, o: &CamOptions) -> Vec<String> {
    let mut f = Vec::new();
    if let Some((line, code)) = r.refused {
        f.push(format!("FluidNC refuses line {line}: error {code}"));
    }
    if r.end != "done" || r.state != "Idle" {
        f.push(format!("ends with {} in state {}", r.end, r.state));
    }
    let burns: Vec<usize> = (0..r.events.len())
        .filter(|&i| r.events[i].what == "torch_on")
        .collect();
    if burns.len() != plan.toolpaths.len() || r.count("torch_off") != burns.len() {
        f.push(format!(
            "torch on {} times, off {} times, for {} cuts",
            burns.len(),
            r.count("torch_off"),
            plan.toolpaths.len()
        ));
        return f;
    }
    let mut after = 0; // events of the cut before end here
    for (n, (&on, tp)) in burns.iter().zip(&plan.toolpaths).enumerate() {
        let off = on
            + r.events[on..]
                .iter()
                .position(|e| e.what == "torch_off")
                .unwrap();
        let (way, burn) = (&r.events[after..on], &r.events[on..=off]);
        after = off;
        let mut fault = |t: String| f.push(format!("cut {}: {t}", n + 1));

        let touched = way.iter().position(|e| e.what == "touch");

        // On the way there: high over the sheet and the cut parts, never dragging over it.
        for w in way.windows(2) {
            let xy = (w[1].x - w[0].x).hypot(w[1].y - w[0].y);
            if xy > 0.3 && w[0].h.min(w[1].h) < o.probe_from() - 0.2 {
                fault(format!(
                    "moves to X{} Y{} only {} mm over the sheet",
                    w[1].x, w[1].y, w[1].h
                ));
                break;
            }
        }
        if touched.is_none() && (n == 0 || tp.start == Start::Pierce) {
            fault("without probing the sheet".into());
        }

        // The start.
        let start = &burn[0];
        if (start.x - tp.pierce.0).hypot(start.y - tp.pierce.1) > XY_TOL {
            fault(format!(
                "torch on at X{} Y{}, planned {:?}",
                start.x, start.y, tp.pierce
            ));
        }
        let height = if tp.start == Start::Pierce {
            cut.pierce_height
        } else {
            cut.cut_height
        };
        if (start.h - height).abs() > Z_TOL {
            fault(format!("torch on {} mm over the sheet", start.h));
        }
        let Some(arc) = burn.iter().find(|e| e.what == "arc_on") else {
            fault("no arc".into());
            continue;
        };
        let wait = burn
            .iter()
            .find(|e| e.what == "go")
            .map_or(f64::INFINITY, |e| e.t - arc.t);
        if !(cut.pierce_delay - 0.001..cut.pierce_delay * 1.06 + 0.05).contains(&wait) {
            fault(format!(
                "moves {wait:.3} s after the arc, not {}",
                cut.pierce_delay
            ));
        }

        // The cut.
        let moving: Vec<&Event> = burn
            .iter()
            .filter(|e| (e.x - start.x).hypot(e.y - start.y) > 0.1)
            .collect();
        if let Some(e) = moving.iter().find(|e| (e.h - cut.cut_height).abs() > Z_TOL) {
            fault(format!("cuts {} mm over the sheet at {:.4} s", e.h, e.t));
        }
        if let Err(t) = follow(&moving, &planned(tp)) {
            fault(t);
        }

        // The THC: on at the start of the contour, off when it is back there.
        let v = tp.path.verts[0];
        let thc: Vec<&Event> = burn.iter().filter(|e| e.what.starts_with("thc_")).collect();
        let as_planned = if tp.thc {
            thc.len() == 2
                && thc[0].what == "thc_on"
                && thc[1].what == "thc_off"
                && thc.iter().all(|e| (e.x - v.x).hypot(e.y - v.y) <= XY_TOL)
        } else {
            thc.is_empty()
        };
        if !as_planned {
            fault(format!("THC {thc:?}, planned: {}", tp.thc));
        }
    }
    if way_after_torch_off(r, after) {
        f.push("moves over the sheet after the last cut".into());
    }
    let last = r.events.last().unwrap();
    if (last.h - o.safe_z).abs() > Z_TOL {
        f.push(format!("ends {} mm over the sheet", last.h));
    }
    f
}

fn way_after_torch_off(r: &Run, from: usize) -> bool {
    r.events[from..]
        .windows(2)
        .any(|w| (w[1].x - w[0].x).hypot(w[1].y - w[0].y) > 0.1)
}

fn no_faults(name: &str, f: &[String]) {
    assert!(
        f.is_empty(),
        "{name}: {} faults\n  {}",
        f.len(),
        f[..f.len().min(30)].join("\n  ")
    );
}

/// A sample job on FluidNC, with FluidNC watching the travel of the axes as well.
fn check((name, parts, cut, o): Job) -> Vec<String> {
    const ARC: f64 = 0.3;
    let watched = config().replace("soft_limits: false", "soft_limits: true");
    assert_ne!(watched, config());
    let p = plan(&parts, &cut, &o);
    let r = run(
        &format!("job-{name}"),
        &watched,
        &program("Test", &p, &cut, &o).unwrap(),
        &[
            "--sheet=-75",
            &format!("--arc-delay={ARC}"),
            &format!("--switch={}", o.probe_offset),
        ],
    );
    let mut f = faults(&r, &p, &cut, &o);
    // Kerf's time is FluidNC's time, but for the arc, which the program cannot know, and for what
    // Kerf does not reckon with: the probe's overrun with the way back (0.3 s per cut) and circles
    // slower than their feed (both longer), and feeds under SLOWEST (shorter; the 20 mm sheet). Without these it is within 1 %.
    let real = r.seconds - ARC * p.toolpaths.len() as f64;
    let kerf = estimate_seconds(&p, &cut, &o);
    println!(
        "{name}: FluidNC {real:.1} s, Kerf {kerf:.1} s, {:+.1} %",
        (kerf / real - 1.0) * 100.0
    );
    if (kerf / real - 1.0).abs() > 0.18 {
        f.push(format!("takes {real:.1} s, Kerf says {kerf:.1} s"));
    }
    f.into_iter().map(|t| format!("{name}: {t}")).collect()
}

#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn every_job_is_cut_as_planned() {
    let all: Vec<String> = std::thread::scope(|s| {
        let threads: Vec<_> = jobs()
            .into_iter()
            .map(|j| s.spawn(move || check(j)))
            .collect();
        threads
            .into_iter()
            .flat_map(|t| t.join().unwrap())
            .collect()
    });
    no_faults("jobs", &all);
}

/// Random jobs on the firmware, a few at a time. `KERF_SEEDS=from..to` runs others.
#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn random_jobs_are_cut_as_planned() {
    random_jobs(&config(), 40);
}

fn random_jobs(config: &str, many: u64) {
    let (from, to) = std::env::var("KERF_SEEDS")
        .ok()
        .and_then(|s| {
            let (a, b) = s.split_once("..")?;
            Some((a.parse().ok()?, b.parse().ok()?))
        })
        .unwrap_or((0u64, many));
    const THREADS: u64 = 6;
    let all: Vec<String> = std::thread::scope(|s| {
        let threads: Vec<_> = (0..THREADS)
            .map(|t| {
                s.spawn(move || {
                    (from..to)
                        .filter(|n| n % THREADS == t)
                        .flat_map(|n| random_job(n, config))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        threads
            .into_iter()
            .flat_map(|t| t.join().unwrap())
            .collect()
    });
    no_faults("random jobs", &all);
}

fn random_job(seed: u64, config: &str) -> Vec<String> {
    let j = random::job(seed);
    let p = plan(&j.parts, &j.cut, &j.options);
    if p.toolpaths.is_empty() {
        return Vec::new();
    }
    let watched = config.replace("soft_limits: false", "soft_limits: true");
    let r = run(
        // One name per thread is enough, the files are written again for each job.
        &format!("random-{}-{}", config.len(), seed % 6),
        &watched,
        &program("Test", &p, &j.cut, &j.options).unwrap(),
        &[
            "--sheet=-75",
            "--arc-delay=0.3",
            &format!("--switch={}", j.options.probe_offset),
        ],
    );
    faults(&r, &p, &j.cut, &j.options)
        .into_iter()
        .map(|t| format!("seed {seed}: {t}"))
        .collect()
}

/// Every cut finds its own height: the sheet lies 3 mm higher at the far corner.
#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn a_sloped_sheet_is_probed_at_every_cut() {
    let (cut, o) = (cut("Standard", "Baustahl", 3.0), CamOptions::default());
    let p = plan(&demo(), &cut, &o);
    let g = program("Test", &p, &cut, &o).unwrap();
    let r = run("slope", &config(), &g, &["--slope=0.001,0.0015"]);
    assert_eq!((r.end.as_str(), r.refused), ("done", None));
    let starts: Vec<&Event> = r.events.iter().filter(|e| e.what == "torch_on").collect();
    assert_eq!(starts.len(), p.toolpaths.len());
    for e in starts {
        assert!((e.h - cut.pierce_height).abs() < Z_TOL, "{e:?}");
    }
}

/// Other machines: no THC, or one on another output.
#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn other_machines_run_too() {
    let cut = cut("Standard", "Baustahl", 3.0);
    let mut o = CamOptions::default();
    o.machine.thc = false;
    let p = plan(&demo(), &cut, &o);
    let g = program("Test", &p, &cut, &o).unwrap();
    let r = run("no-thc", &config(), &g, &[]);
    assert_eq!(r.count("thc_on"), 0);
    no_faults("without THC", &faults(&r, &p, &cut, &o));

    o.machine.thc = true;
    o.machine.thc_output = 2;
    let p = plan(&demo(), &cut, &o);
    let g = program("Test", &p, &cut, &o).unwrap();
    let r = run(
        "thc2",
        &config().replace("digital0_pin", "digital2_pin"),
        &g,
        &[],
    );
    no_faults("THC on output 2", &faults(&r, &p, &cut, &o));
}

/// Speed (mm/min) over the middle half of a cut from X100 Y100.
fn speed(name: &str, config: &str, cut: &str) -> f64 {
    let g = format!(
        "G17 G21 G90 G94\nG0 X100 Y100 Z6\nG38.2 Z-8 F1000\nG10 L20 P1 Z-1.5\n\
         G0 X100 Y100 Z3\nM3 S1000\n{cut}\nM5\nG0 Z15\nM30\n"
    );
    let r = run(name, config, &g, &[]);
    assert_eq!((r.end.as_str(), r.refused), ("done", None));
    let from = r.events.iter().position(|e| e.what == "torch_on").unwrap();
    let way: Vec<&Event> = r.events[from..]
        .iter()
        .filter(|e| e.what == "pos" && e.h < 4.0)
        .collect();
    let mid = &way[way.len() / 4..way.len() * 3 / 4];
    let mm: f64 = mid
        .windows(2)
        .map(|w| (w[1].x - w[0].x).hypot(w[1].y - w[0].y))
        .sum();
    mm / (mid[mid.len() - 1].t - mid[0].t) * 60.0
}

/// See [`SLOWEST`]: the 20 mm sheet's small holes (F102) are cut two thirds too fast.
#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn known_slow_feeds_run_too_fast() {
    let v = |f: u32| speed(&format!("slow-{f}"), &config(), &format!("G1 X160 F{f}"));
    assert!((v(250) - 250.0).abs() < 3.0);
    assert!((v(102) - SLOWEST).abs() < 3.0);
    assert!((v(60) - SLOWEST).abs() < 3.0);
}

/// FluidNC cuts an arc into lines, short ones with `arc_tolerance_mm: 0.002`. Rounded to motor
/// steps they form small corners, and it slows down for each: a 14 mm hole at F3500 (3 mm sheet)
/// runs at half its feed. A large circle keeps it.
#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn known_small_circles_run_too_slow() {
    let v = |r: f64| {
        speed(
            &format!("circle-{r}"),
            &config(),
            &format!("G3 X100 Y100 I-{r} J0 F3500"),
        )
    };
    let (small, large) = (v(6.6), v(100.0));
    println!("r 6.6: {small:.0}, r 100: {large:.0} mm/min");
    assert!((0.4..0.65).contains(&(small / 3500.0)), "{small}");
    assert!(large > 0.95 * 3500.0, "{large}");
}

/// Settings that bring the small circles up to their feed, found by trying (not on the machine
/// yet, Hardware-ToDo H26). The acceleration allows about 3080 mm/min on this circle. The cuts lie
/// as close to the plan as before.
#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn small_circles_with_coarser_arcs_keep_their_feed() {
    let c = config()
        .replace("arc_tolerance_mm: 0.002", "arc_tolerance_mm: 0.01")
        .replace("junction_deviation_mm: 0.01", "junction_deviation_mm: 0.02");
    assert!(c.contains("arc_tolerance_mm: 0.01") && c.contains("junction_deviation_mm: 0.02"));
    let v = speed("circle-coarse", &c, "G3 X100 Y100 I-6.6 J0 F3500");
    println!("r 6.6: {v:.0} mm/min");
    assert!(v > 0.85 * 3500.0, "{v}");
    random_jobs(&c, 24);
}

// ---------------------------------------------------------------------------------------------
// The test itself: broken programs and a broken table must be noticed
// ---------------------------------------------------------------------------------------------

/// The demo job with one kind of line changed.
fn broken(name: &str, change: impl Fn(&str) -> Option<String>) -> (Run, Vec<String>) {
    let (cut, o) = (cut("Standard", "Baustahl", 3.0), CamOptions::default());
    let p = plan(&demo()[..1], &cut, &o);
    let good = program("Test", &p, &cut, &o).unwrap();
    let bad: String = good
        .lines()
        .filter_map(|l| change(l).map(|l| l + "\n"))
        .collect();
    assert_ne!(bad, good, "{name} changes nothing");
    let r = run(name, &config(), &bad, &[]);
    let f = faults(&r, &p, &cut, &o);
    (r, f)
}

#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn broken_programs_are_noticed() {
    let has = |f: &[String], what: &str| {
        assert!(f.iter().any(|t| t.contains(what)), "'{what}' not in {f:#?}");
    };
    // Without X and Y again after the probe the first arc starts beside its circle (error 33).
    let (r, _) = broken("bad-xy", |l| {
        Some(if l.contains("(Zuendhoehe)") {
            "G0 Z3.8".into()
        } else {
            l.into()
        })
    });
    assert_eq!(r.refused.map(|e| e.1), Some(33), "{:?}", r.refused);

    let (_, f) = broken("bad-thc", |l| (!l.starts_with("M63")).then(|| l.into()));
    has(&f, "THC");
    let (_, f) = broken("bad-delay", |l| Some(l.replace("G4 P0.4", "G4 P0.1")));
    has(&f, "s after the arc");
    let (_, f) = broken("bad-height", |l| Some(l.replace("G1 Z3.2", "G1 Z3")));
    has(&f, "mm over the sheet at");
    let (_, f) = broken("bad-probe", |l| {
        (!l.starts_with("G38.2") && !l.starts_with("G53") && !l.starts_with("G10"))
            .then(|| l.into())
    });
    has(&f, "without probing");
    // After the switch has closed FluidNC runs on for its step buffer (0.12 s) and then brakes:
    // 2.3 mm at F1000. Without the way back G10 L20 calls that place the height of the switch.
    let (_, f) = broken("bad-overrun", |l| {
        (!l.starts_with("G53 G0 Z#5063")).then(|| l.into())
    });
    has(&f, "torch on 1.");
    let (_, f) = broken("bad-arc", |l| {
        // Every arc of a hole the other way round.
        Some(l.replace("G3 ", "G2 "))
    });
    has(&f, "beside the plan");
    // From the probed place to a start hole without lifting first: the tip drags over the sheet.
    let (_, parts, cut, o) = jobs()
        .into_iter()
        .find(|j| j.0 == "edge20-drill.nc")
        .unwrap();
    let p = plan(&parts[..1], &cut, &o);
    let good = program("Test", &p, &cut, &o).unwrap();
    let bad: String = good
        .lines()
        .filter(|l| !l.contains("(abheben)"))
        .map(|l| format!("{l}\n"))
        .collect();
    assert_ne!(bad, good);
    let f = faults(&run("bad-drag", &config(), &bad, &[]), &p, &cut, &o);
    has(&f, "only -");
    let (_, f) = broken("bad-rapid", |l| Some(l.replace("G0 Z15", "G0 Z1")));
    has(&f, "mm over the sheet");
}

#[test]
#[ignore = "needs FluidNC: npm run test:fluidnc"]
fn a_missing_arc_or_sheet_stops_the_job() {
    let (cut, o) = (cut("Standard", "Baustahl", 3.0), CamOptions::default());
    let g = program("Test", &plan(&demo(), &cut, &o), &cut, &o).unwrap();
    // PlasmaSpindle gives the arc 3 s (arc_wait_ms), then ALARM:10 and torch off.
    let r = run("no-arc", &config(), &g, &["--arc-delay=-1"]);
    assert_eq!((r.end.as_str(), r.alarm()), ("alarm", Some("10")));
    assert_eq!((r.count("torch_on"), r.count("torch_off")), (1, 1));
    let on = r.events.iter().find(|e| e.what == "torch_on").unwrap();
    let off = r.events.iter().find(|e| e.what == "torch_off").unwrap();
    assert!((off.t - on.t - 3.0).abs() < 0.1, "{on:?} {off:?}");
    // Over a hole or beside the sheet the head finds nothing: ALARM:5, the torch never fires.
    let r = run("no-sheet", &config(), &g, &["--slope=-1,0"]);
    assert_eq!((r.end.as_str(), r.alarm()), ("alarm", Some("5")));
    assert_eq!(r.count("torch_on"), 0);
}
