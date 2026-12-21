//! Shorter rapids after the nearest-next order: single toolpaths and short runs moved elsewhere
//! (or-opt) and runs cut the other way round (2-opt). A change is kept only when it keeps every
//! "before" rule and its rapids, as [`Legs`] measures them, pass over fewer parts already cut,
//! or as many and are shorter.

use crate::cam::crosses;
use crate::geom::BBox;

type P = (f64, f64);

/// A toolpath as the order sees it.
pub(crate) struct Node {
    /// Where the rapid to it goes: its pierce, or its probe point before an edge start.
    pub pierce: P,
    pub end: P,
    pub part: usize,
    /// The box of an outline: once it is cut, rapids should not pass over it.
    pub outline: Option<BBox>,
}

/// What a rapid costs in a given order.
pub(crate) trait Legs {
    /// The rapid from the end of `from` (`None`: the machine zero) to `to`, with `cut(x)`: `x`
    /// is cut before it. Returns how many parts already cut it passes over, and its length.
    fn leg(
        &mut self,
        nodes: &[Node],
        from: Option<usize>,
        to: usize,
        cut: &dyn Fn(usize) -> bool,
    ) -> (usize, f64);
    /// How much longer in a straight line a change may be and still be worth measuring: what a
    /// way round a part can save.
    fn slack(&self) -> f64;
}

/// Straight rapids; one passes over a part when it crosses the box of an outline cut before it,
/// except the part just cut (its outline starts on the side facing the next one).
pub(crate) struct Boxes;

impl Legs for Boxes {
    fn leg(
        &mut self,
        nodes: &[Node],
        from: Option<usize>,
        to: usize,
        cut: &dyn Fn(usize) -> bool,
    ) -> (usize, f64) {
        let a = from.map_or((0.0, 0.0), |f| nodes[f].end);
        let b = nodes[to].pierce;
        let just = from.map(|f| nodes[f].part);
        let over = (0..nodes.len())
            .filter(|&m| cut(m) && Some(nodes[m].part) != just)
            .filter_map(|m| nodes[m].outline.as_ref())
            .filter(|bx| crosses(a, b, bx))
            .count();
        (over, dist(a, b))
    }

    fn slack(&self) -> f64 {
        0.0
    }
}

/// Candidates per toolpath: this many others nearest to it.
const NEIGHBOURS: usize = 10;
/// Rounds over all toolpaths at most.
const ROUNDS: usize = 12;
/// Longest run moved as a whole.
const MAX_RUN: usize = 3;

fn dist(a: P, b: P) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// The order improved from `order` (indices into `nodes`). `before` holds pairs (a, b): `a`
/// must be cut before `b`.
pub(crate) fn improve(
    nodes: &[Node],
    before: &[(usize, usize)],
    legs: &mut dyn Legs,
    mut order: Vec<usize>,
) -> Vec<usize> {
    let n = order.len();
    if n < 3 {
        return order;
    }
    // For each toolpath the ones whose pierce is nearest to its end: good ones to follow it.
    let follow: Vec<Vec<usize>> = (0..nodes.len())
        .map(|a| {
            let mut near: Vec<usize> = (0..nodes.len()).filter(|&b| b != a).collect();
            let k = NEIGHBOURS.min(near.len());
            if k > 0 {
                near.select_nth_unstable_by(k - 1, |&x, &y| {
                    dist(nodes[a].end, nodes[x].pierce)
                        .total_cmp(&dist(nodes[a].end, nodes[y].pierce))
                });
            }
            near.truncate(k);
            near
        })
        .collect();
    // And the other way round: the toolpaths a given one follows well.
    let mut led: Vec<Vec<usize>> = vec![Vec::new(); nodes.len()];
    for (a, near) in follow.iter().enumerate() {
        for &b in near {
            led[b].push(a);
        }
    }
    let mut pos = vec![0; nodes.len()];
    for _ in 0..ROUNDS {
        let mut better = false;
        for i in 0..n {
            if let Some(o) = two_opt(nodes, before, legs, &order, &follow, &mut pos, i)
                .or_else(|| or_opt(nodes, before, legs, &order, &led, &mut pos, i))
            {
                order = o;
                better = true;
            }
        }
        if !better {
            break;
        }
    }
    order
}

/// Where the torch is before position `i` of `order`.
fn end_before(nodes: &[Node], order: &[usize], i: usize) -> P {
    if i == 0 {
        (0.0, 0.0)
    } else {
        nodes[order[i - 1]].end
    }
}

/// Rapid from position `i - 1` (or the zero) to position `i`.
fn hop(nodes: &[Node], order: &[usize], i: usize) -> f64 {
    dist(end_before(nodes, order, i), nodes[order[i]].pierce)
}

/// Reverses the run that starts at position `i` and ends at a toolpath that follows the one
/// before `i` well.
fn two_opt(
    nodes: &[Node],
    before: &[(usize, usize)],
    legs: &mut dyn Legs,
    order: &[usize],
    follow: &[Vec<usize>],
    pos: &mut [usize],
    i: usize,
) -> Option<Vec<usize>> {
    let n = order.len();
    for (k, &x) in order.iter().enumerate() {
        pos[x] = k;
    }
    let prev = end_before(nodes, order, i);
    let candidates: Vec<usize> = if i == 0 {
        (1..n).collect()
    } else {
        follow[order[i - 1]]
            .iter()
            .map(|&x| pos[x])
            .filter(|&j| j > i)
            .collect()
    };
    for j in candidates {
        let mut old = hop(nodes, order, i);
        let mut new = dist(prev, nodes[order[j]].pierce);
        for m in i..j {
            old += dist(nodes[order[m]].end, nodes[order[m + 1]].pierce);
            new += dist(nodes[order[m + 1]].end, nodes[order[m]].pierce);
        }
        if j + 1 < n {
            old += hop(nodes, order, j + 1);
            new += dist(nodes[order[i]].end, nodes[order[j + 1]].pierce);
        }
        if new < old + legs.slack() - 1e-6 {
            let mut o = order.to_vec();
            o[i..=j].reverse();
            if better(nodes, before, legs, order, &o, i, j + 1, pos) {
                return Some(o);
            }
        }
    }
    None
}

/// Moves the run of up to [`MAX_RUN`] toolpaths starting at position `i` behind a toolpath it
/// follows well (`led[x]`: the toolpaths `x` follows well).
fn or_opt(
    nodes: &[Node],
    before: &[(usize, usize)],
    legs: &mut dyn Legs,
    order: &[usize],
    led: &[Vec<usize>],
    pos: &mut [usize],
    i: usize,
) -> Option<Vec<usize>> {
    let n = order.len();
    for (k, &x) in order.iter().enumerate() {
        pos[x] = k;
    }
    for len in 1..=MAX_RUN.min(n - i) {
        let last = i + len - 1;
        // Taking the run out.
        let mut gain = hop(nodes, order, i);
        if last + 1 < n {
            gain += hop(nodes, order, last + 1)
                - dist(end_before(nodes, order, i), nodes[order[last + 1]].pierce);
        }
        let (head, tail) = (nodes[order[i]].pierce, nodes[order[last]].end);
        // Putting it behind position `m` (toolpaths whose end is near the run's head), or at the
        // very start.
        let mut spots: Vec<usize> = led[order[i]]
            .iter()
            .map(|&x| pos[x])
            .filter(|&m| (m < i || m > last) && m + 1 != i)
            .map(|m| m + 1)
            .collect();
        if i > 0 {
            spots.push(0);
        }
        for at in spots {
            let from = end_before(nodes, order, at);
            let mut cost = dist(from, head);
            if at < n {
                cost += dist(tail, nodes[order[at]].pierce) - hop(nodes, order, at);
            }
            if cost < gain + legs.slack() - 1e-6 {
                let mut o: Vec<usize> = Vec::with_capacity(n);
                let run = &order[i..=last];
                for (k, &x) in order.iter().enumerate() {
                    if k == at {
                        o.extend_from_slice(run);
                    }
                    if k < i || k > last {
                        o.push(x);
                    }
                }
                if at == n {
                    o.extend_from_slice(run);
                }
                let (lo, hi) = (i.min(at), (last + 1).max(at).min(n - 1) + 1);
                if better(nodes, before, legs, order, &o, lo, hi, pos) {
                    return Some(o);
                }
            }
        }
    }
    None
}

/// The new order keeps every "before" rule, and its rapids at positions `lo..=hi` (the only ones
/// that change: the toolpaths in between are the same set) pass over fewer parts already cut than
/// the old ones, or as many and are shorter.
#[allow(clippy::too_many_arguments)]
fn better(
    nodes: &[Node],
    before: &[(usize, usize)],
    legs: &mut dyn Legs,
    old: &[usize],
    new: &[usize],
    lo: usize,
    hi: usize,
    pos: &mut [usize],
) -> bool {
    let was = span(nodes, legs, old, pos, lo, hi);
    for (k, &x) in new.iter().enumerate() {
        pos[x] = k;
    }
    // A rapid is never shorter than the straight move: when those are no shorter already, the
    // new order cannot be better, and its ways round need no search.
    let hopeful = was.0 > 0 || straight(nodes, new, lo, hi) < was.1 - 1e-6;
    let ok = hopeful && before.iter().all(|&(a, b)| pos[a] < pos[b]) && {
        let now = span(nodes, legs, new, pos, lo, hi);
        now.0 < was.0 || (now.0 == was.0 && now.1 < was.1 - 1e-6)
    };
    // `pos` belongs to `old` for the caller.
    for (k, &x) in old.iter().enumerate() {
        pos[x] = k;
    }
    ok
}

/// The straight moves at positions `lo..=hi` of `order`.
fn straight(nodes: &[Node], order: &[usize], lo: usize, hi: usize) -> f64 {
    (lo..=hi.min(order.len() - 1))
        .map(|k| hop(nodes, order, k))
        .sum()
}

/// The rapids at positions `lo..=hi` of `order` (`pos`: where each toolpath is in it): parts
/// passed over and length.
fn span(
    nodes: &[Node],
    legs: &mut dyn Legs,
    order: &[usize],
    pos: &[usize],
    lo: usize,
    hi: usize,
) -> (usize, f64) {
    let mut sum = (0, 0.0);
    for k in lo..=hi.min(order.len() - 1) {
        let from = k.checked_sub(1).map(|p| order[p]);
        let (over, len) = legs.leg(nodes, from, order[k], &|x| pos[x] < k);
        sum = (sum.0 + over, sum.1 + len);
    }
    sum
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(x: f64, y: f64, part: usize) -> Node {
        Node {
            pierce: (x, y),
            end: (x, y),
            part,
            outline: None,
        }
    }

    fn length(nodes: &[Node], order: &[usize]) -> f64 {
        (0..order.len()).map(|i| hop(nodes, order, i)).sum()
    }

    #[test]
    fn shortens_a_zigzag_and_keeps_the_rules() {
        // Points on a line visited out of order.
        let xs = [0.0, 50.0, 10.0, 40.0, 20.0, 30.0, 60.0, 5.0];
        let nodes: Vec<Node> = xs
            .iter()
            .enumerate()
            .map(|(i, &x)| node(x, 0.0, i))
            .collect();
        let start: Vec<usize> = (0..nodes.len()).collect();
        let free = improve(&nodes, &[], &mut Boxes, start.clone());
        assert!(length(&nodes, &free) < length(&nodes, &start) - 1.0);
        assert!((length(&nodes, &free) - 60.0).abs() < 1e-9, "{free:?}");
        // 50 before 5: the far point must stay early.
        let kept = improve(&nodes, &[(1, 7)], &mut Boxes, start.clone());
        let p = |x: usize| kept.iter().position(|&k| k == x).unwrap();
        assert!(p(1) < p(7));
        assert!(length(&nodes, &kept) <= length(&nodes, &start));
    }
}
