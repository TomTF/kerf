//! Time of a program's moves with acceleration, planned like FluidNC's (Grbl's) planner: each move
//! accelerates and brakes within its axes' limits, a corner is taken at the speed the junction
//! deviation allows, and every synchronising line (M3, M5, G4, a probe …) lets the machine stop.
//!
//! The UI's job reader (`ui/src/lib/job/motion.ts`) does the same; both must agree.

use crate::machine::Machine;

type V3 = [f64; 3];

/// One planned move: length (mm), cruise speed (mm/s), acceleration (mm/s²) and its direction
/// where it starts and ends.
#[derive(Debug, Clone, Copy)]
struct Block {
    length: f64,
    speed: f64,
    accel: f64,
    start: V3,
    end: V3,
}

/// Largest value `limit / |u_k|` over the axes the unit vector `u` moves: the axis closest to
/// its own limit decides.
fn by_axes(u: V3, limit: V3) -> f64 {
    (0..3)
        .filter(|&k| u[k].abs() > 1e-9)
        .map(|k| limit[k] / u[k].abs())
        .fold(f64::INFINITY, f64::min)
}

/// Highest speed (mm/s) at the junction from a move ending in direction `a` into one starting in
/// direction `b` (Grbl's junction deviation).
fn junction(machine: &Machine, a: V3, b: V3) -> f64 {
    let cos = -(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
    if cos > 0.999_999 {
        return 0.0; // reverses
    }
    if cos < -0.999_999 {
        return f64::INFINITY; // straight on
    }
    let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let n = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    let accel = by_axes([d[0] / n, d[1] / n, d[2] / n], machine.max_accel());
    let s = (0.5 * (1.0 - cos)).sqrt();
    (accel * machine.junction_deviation * s / (1.0 - s)).sqrt()
}

/// Seconds for `length` at up to `speed`, entering at `entry`, leaving at `exit`.
fn trapezoid(length: f64, entry: f64, exit: f64, speed: f64, accel: f64) -> f64 {
    let up = (speed * speed - entry * entry) / (2.0 * accel);
    let down = (speed * speed - exit * exit) / (2.0 * accel);
    if up + down <= length {
        (speed - entry) / accel + (speed - exit) / accel + (length - up - down) / speed
    } else {
        let peak = ((2.0 * accel * length + entry * entry + exit * exit) / 2.0)
            .sqrt()
            .max(entry)
            .max(exit);
        (peak - entry) / accel + (peak - exit) / accel
    }
}

/// Seconds for a chain of moves that starts and ends standing.
fn chain_seconds(machine: &Machine, blocks: &[Block]) -> f64 {
    let n = blocks.len();
    // Entry speed of each move: at most what the junction allows, then what braking to the end
    // (backward) and accelerating from the start (forward) allow.
    let mut entry: Vec<f64> = (0..n)
        .map(|i| match i {
            0 => 0.0,
            _ => junction(machine, blocks[i - 1].end, blocks[i].start)
                .min(blocks[i - 1].speed)
                .min(blocks[i].speed),
        })
        .collect();
    let mut next = 0.0;
    for i in (0..n).rev() {
        let b = &blocks[i];
        entry[i] = entry[i].min((next * next + 2.0 * b.accel * b.length).sqrt());
        next = entry[i];
    }
    for i in 0..n.saturating_sub(1) {
        let b = &blocks[i];
        entry[i + 1] = entry[i + 1].min((entry[i] * entry[i] + 2.0 * b.accel * b.length).sqrt());
    }
    (0..n)
        .map(|i| {
            let b = &blocks[i];
            let exit = entry.get(i + 1).copied().unwrap_or(0.0);
            trapezoid(b.length, entry[i], exit, b.speed, b.accel)
        })
        .sum()
}

/// Follows a program's moves and adds up their time.
#[derive(Debug, Default)]
pub struct Planner {
    pub pos: V3,
    chain: Vec<Block>,
    secs: f64,
    machine: Machine,
}

impl Planner {
    pub fn new(machine: Machine) -> Self {
        Self {
            machine,
            ..Self::default()
        }
    }

    /// A straight move to `to` at `rate` mm/min (`f64::INFINITY` for a rapid: the axes decide).
    pub fn line(&mut self, to: V3, rate: f64) {
        let d = [
            to[0] - self.pos[0],
            to[1] - self.pos[1],
            to[2] - self.pos[2],
        ];
        let length = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
        self.pos = to;
        if length < 1e-9 {
            return;
        }
        let u = [d[0] / length, d[1] / length, d[2] / length];
        self.chain.push(Block {
            length,
            speed: (rate / 60.0).min(by_axes(u, self.machine.max_rate())),
            accel: by_axes(u, self.machine.max_accel()),
            start: u,
            end: u,
        });
    }

    /// An arc in the XY plane to `to` around `centre` at `rate` mm/min. A tight arc is slower:
    /// FluidNC splits it into short lines whose corners limit the speed to about √(a·r).
    pub fn arc(&mut self, to: V3, centre: (f64, f64), ccw: bool, rate: f64) {
        let from = self.pos;
        let r = (from[0] - centre.0).hypot(from[1] - centre.1);
        let angle = |p: V3| (p[1] - centre.1).atan2(p[0] - centre.0);
        let mut sweep = angle(to) - angle(from);
        if ccw && sweep <= 1e-12 {
            sweep += std::f64::consts::TAU;
        } else if !ccw && sweep >= -1e-12 {
            sweep -= std::f64::consts::TAU;
        }
        let length = r * sweep.abs();
        self.pos = to;
        if length < 1e-9 || r < 1e-9 {
            return;
        }
        let tangent = |p: V3| {
            let (x, y) = ((p[0] - centre.0) / r, (p[1] - centre.1) / r);
            if ccw { [-y, x, 0.0] } else { [y, -x, 0.0] }
        };
        self.chain.push(Block {
            length,
            speed: (rate / 60.0)
                .min(self.machine.max_rate()[0])
                .min((self.machine.accel_xy * r).sqrt()),
            accel: self.machine.accel_xy,
            start: tangent(from),
            end: tangent(to),
        });
    }

    /// A line that waits for the moves before it (M3, M5, G4, G38.2, G10 …): they end standing.
    pub fn sync(&mut self) {
        self.secs += chain_seconds(&self.machine, &self.chain);
        self.chain.clear();
    }

    /// Stands for `secs` (G4).
    pub fn dwell(&mut self, secs: f64) {
        self.sync();
        self.secs += secs;
    }

    /// Seconds of everything so far.
    pub fn seconds(&mut self) -> f64 {
        self.sync();
        self.secs
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_short_rapid_never_reaches_full_speed() {
        // 12 mm in X at 400 mm/s²: a triangle, 2·√(12/400) s.
        let mut p = Planner::default();
        p.line([12.0, 0.0, 0.0], f64::INFINITY);
        assert!((p.seconds() - 2.0 * (12.0f64 / 400.0).sqrt()).abs() < 1e-9);
        // 500 mm reaches 8000 mm/min: 500/133.3 s plus one v/a for both ramps.
        let mut p = Planner::default();
        p.line([500.0, 0.0, 0.0], f64::INFINITY);
        let v = 8000.0 / 60.0;
        assert!((p.seconds() - (500.0 / v + v / 400.0)).abs() < 1e-9);
        // Z: 2500 mm/min and 250 mm/s².
        let mut p = Planner::default();
        p.line([0.0, 0.0, 30.0], f64::INFINITY);
        let v = 2500.0 / 60.0;
        assert!((p.seconds() - (30.0 / v + v / 250.0)).abs() < 1e-9);
    }

    #[test]
    fn straight_on_keeps_the_speed_a_corner_brakes() {
        let mut straight = Planner::default();
        straight.line([100.0, 0.0, 0.0], 3000.0);
        straight.line([200.0, 0.0, 0.0], 3000.0);
        let mut one = Planner::default();
        one.line([200.0, 0.0, 0.0], 3000.0);
        assert!((straight.seconds() - one.seconds()).abs() < 1e-9);
        let mut corner = Planner::default();
        corner.line([100.0, 0.0, 0.0], 3000.0);
        corner.line([100.0, 100.0, 0.0], 3000.0);
        let mut stop = Planner::default();
        stop.line([100.0, 0.0, 0.0], 3000.0);
        stop.sync();
        stop.line([100.0, 100.0, 0.0], 3000.0);
        let (c, s) = (corner.seconds(), stop.seconds());
        assert!(
            c < s && s - c < 0.05,
            "a right angle is nearly a stop: {c} {s}"
        );
    }

    #[test]
    fn a_circle_runs_through_at_speed() {
        // Two half circles r 50 at 3000 mm/min: tangent, so only one ramp up and one down.
        let mut p = Planner {
            pos: [50.0, 0.0, 0.0],
            ..Default::default()
        };
        p.arc([-50.0, 0.0, 0.0], (0.0, 0.0), true, 3000.0);
        p.arc([50.0, 0.0, 0.0], (0.0, 0.0), true, 3000.0);
        let v = 50.0;
        let expected = 100.0 * std::f64::consts::PI / v + v / Machine::default().accel_xy;
        assert!((p.seconds() - expected).abs() < 1e-9);
        // A tight one is slower than its feed: r 2 allows √(400·2) ≈ 28 mm/s.
        let mut p = Planner {
            pos: [2.0, 0.0, 0.0],
            ..Default::default()
        };
        p.arc([2.0, 0.0, 0.0], (0.0, 0.0), true, 3000.0);
        assert!(p.seconds() > 4.0 * std::f64::consts::PI / (800.0f64).sqrt());
    }
}
