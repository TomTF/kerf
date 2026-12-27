//! Toolpaths: kerf compensation, cut direction, lead-ins and -outs, small holes, cut order.
//!
//! Directions follow the usual plasma rule (good side on the right of the travel): outer
//! contours clockwise, holes counter-clockwise. The scrap is then always on the left, so lead-ins
//! and -outs curve to the left.

use crate::gcode::as_line;
use crate::geom::{
    BBox, Contour, MIN_SEGMENT, QUARTER, Vertex, arc_center, end_tangent, point_on,
    segment_nearest, start_tangent,
};
use crate::machine::Machine;
use crate::motion::Planner;
use crate::order::{self, Node};
use crate::route;
use crate::table::CutParams;
use crate::{Lang, Placement, Shape};
use cavalier_contours::core::math::Vector2;
use cavalier_contours::polyline::{PlineSource, Polyline};
use serde::{Deserialize, Serialize};

/// X and Y (mm).
type Pt = (f64, f64);

/// Pierce points stay this far from the part edge (mm): the pierce crater is about 3 mm wide.
const PIERCE_CLEAR: f64 = 2.5;
/// Start hole for a sheet too thick to pierce (mm): drilled before the job, the torch starts over
/// it as over an edge (Entwurf Kanten-Anschnitt).
pub const DRILL_DIAMETER: f64 = 8.0;
/// A lead-in from the sheet edge longer than this gets a warning (mm).
pub const EDGE_LEAD_WARN: f64 = 50.0;
/// An edge start probes the sheet on its lead-in, this far inside the edge at most (mm): over
/// the edge itself the floating head would find nothing.
const EDGE_PROBE_IN: f64 = 10.0;
/// Lead-ins from the sheet edge tried per part at most, shortest first.
const EDGE_TRIES: usize = 600;
/// Weight of the distance from a lead's edge point to the next part against the lead's length.
const EDGE_TOWARDS: f64 = 0.05;
/// A start split inside a segment keeps at least this much of it on both sides (mm).
const MIN_PIECE: f64 = 0.05;
/// The compensated path may lose detail up to this size (mm): tiny arcs from the kerf offset of
/// flattened curves, points on a straight line. FluidNC's arc tolerance on the machine is 0.002.
const SIMPLIFY: f64 = 0.002;
/// Arcs of a larger radius (mm) are cut as lines: FluidNC's 32-bit floats keep too few digits
/// of their I/J for its own arc check.
const MAX_ARC_RADIUS: f64 = 1.0e4;
/// Lead-ins and -outs are checked at points this far apart (mm).
const LEAD_STEP: f64 = 0.2;
/// At most this many other start points are tried when the first one has no room for its leads.
const MAX_STARTS: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CamOptions {
    /// Radius of the lead-in arc (mm).
    pub lead_in: f64,
    /// Radius of the lead-out arc (mm); 0 = none.
    pub lead_out: f64,
    /// Holes below `hole_factor` × thickness count as small: slower, THC off, pierced in the middle.
    pub hole_factor: f64,
    /// Feed for small holes in percent of the cut feed.
    pub hole_feed_pct: f64,
    /// Small holes: cut this far past the start again (mm).
    pub overburn: f64,
    /// Switch travel of the floating head: work Z at the trigger (mm, from the probe test).
    pub probe_offset: f64,
    /// Rapid height between contours (work Z, mm).
    pub safe_z: f64,
    /// Height above the sheet surface probed last (work Z, mm) the probe starts from: lower is
    /// faster, but a warped sheet must stay below it. At least [`MIN_PROBE_START`].
    pub probe_start: f64,
    /// Feed from pierce to cut height (mm/min).
    pub plunge_feed: f64,
    pub probe_feed: f64,
    /// Language of the program's comments and of the plan's warnings and default part names
    /// (`"de"` / `"en"`); German when missing.
    pub lang: Lang,
    /// A hole pattern for a part already on the table ("Nur Löcher"): every part's holes are
    /// cut, its outline is not (it only stands for the drawing's extent).
    pub holes_only: bool,
    /// The sheet's outline in work coordinates (a rectangle or the traced free shape). Needed for
    /// a cut that starts at the sheet edge ([`CutParams::edge_start`]).
    pub sheet: Option<Vec<(f64, f64)>>,
    /// Holes in a sheet too thick to pierce: from start holes, or not cut at all.
    pub edge_holes: EdgeHoles,
    /// Areas of the sheet cut away before (min x, min y, max x, max y): a lead from the sheet
    /// edge must not cross one, the arc would go out over the gap.
    pub avoid: Vec<(f64, f64, f64, f64)>,
    /// Air between a part already cut and the torch's edge on a rapid (mm, Entwurf M13); 0: rapids
    /// go straight as before.
    pub rapid_clearance: f64,
    /// Radius of the torch with its holder (mm), a machine value: rapids keep the air plus this
    /// from parts already cut.
    pub torch_radius: f64,
    /// Distance of the table slats (mm), a machine value: a slug wider than this can stay
    /// standing, so a hole that wide counts as a part for the rapids; 0: none does.
    pub slat_spacing: f64,
    /// The machine the job is for: rates and accelerations for the time, THC or none.
    pub machine: Machine,
    /// Places on bend lines (work coordinates) to be marked before the cut: the program only lists
    /// them.
    pub bend_points: Vec<(f64, f64)>,
    /// Middles of holes to be drilled later (work coordinates), marked before the cut the same way.
    pub mark_points: Vec<(f64, f64)>,
}

/// Holes in a sheet too thick to pierce (Entwurf Kanten-Anschnitt, decided 21.12.2026).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EdgeHoles {
    /// Start holes ⌀ [`DRILL_DIAMETER`] are drilled first; the torch starts over them.
    #[default]
    Drill,
    /// Only the outlines are cut, the holes are left.
    Skip,
}

/// How a cut starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Start {
    /// Pierce at pierce height, wait, down to cut height.
    #[default]
    Pierce,
    /// At cut height over the sheet edge, wait until the arc is through the edge.
    Edge,
    /// At cut height over a drilled start hole, the same as an edge.
    Drill,
}

fn is_pierce(s: &Start) -> bool {
    *s == Start::Pierce
}

impl Default for CamOptions {
    fn default() -> Self {
        Self {
            lead_in: 4.0,
            lead_out: 2.0,
            hole_factor: 2.5,
            hole_feed_pct: 60.0,
            overburn: 1.5,
            probe_offset: 1.5,
            safe_z: 15.0,
            probe_start: 6.0,
            plunge_feed: 500.0,
            probe_feed: 1000.0,
            lang: Lang::De,
            holes_only: false,
            sheet: None,
            edge_holes: EdgeHoles::Drill,
            avoid: Vec::new(),
            rapid_clearance: 10.0,
            torch_radius: 18.0,
            slat_spacing: 60.0,
            machine: Machine::default(),
            bend_points: Vec::new(),
            mark_points: Vec::new(),
        }
    }
}

/// Warning for a lead-in that touches a neighbouring part.
fn touches(l: Lang) -> &'static str {
    l.say(
        "Anschnitt berührt ein Nachbarteil, Teile weiter auseinanderlegen",
        "lead-in touches a neighboring part, move the parts further apart",
    )
}

/// The probe never starts lower than this above the sheet probed last (mm).
pub const MIN_PROBE_START: f64 = 3.0;

impl CamOptions {
    /// Where the probe starts (work Z): [`CamOptions::probe_start`], not below
    /// [`MIN_PROBE_START`] and not above the safe height.
    pub fn probe_from(&self) -> f64 {
        self.probe_start.max(MIN_PROBE_START).min(self.safe_z)
    }

    /// Height (work Z) of the way from the probed place to an edge or a start hole beside it.
    pub fn lift_after_probe(&self, cut: &CutParams) -> f64 {
        self.probe_from().max(cut.cut_height)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PathKind {
    Outer,
    Hole,
    /// Small hole: reduced feed, THC off, lead-in from the middle, overburn.
    SmallHole,
}

/// One pierce and everything cut from it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Toolpath {
    /// Index into the job's parts.
    pub part: usize,
    pub kind: PathKind,
    /// Pierce point; the lead-in starts here.
    pub pierce: (f64, f64),
    /// Lead-in from the pierce point (each vertex's bulge describes the segment that follows).
    pub lead_in: Vec<Vertex>,
    /// The compensated contour, starting where the lead-in ends, in cut direction.
    pub path: Contour,
    /// After the contour has closed: overburn and lead-out, starting at the contour start.
    pub lead_out: Vec<Vertex>,
    pub feed: f64,
    /// THC enabled on the contour (M62 after the lead-in).
    pub thc: bool,
    /// For a hole: its index in the part's drawing; none for the outline and for a void behind
    /// a slot narrower than the kerf.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hole: Option<usize>,
    /// How the cut starts: a pierce, or over the sheet edge or a start hole at `pierce`.
    #[serde(default, skip_serializing_if = "is_pierce")]
    pub start: Start,
    /// Where the sheet is probed before an edge or start-hole start (on solid sheet); none: the
    /// last probe's zero holds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub probe: Option<(f64, f64)>,
    /// The rapid to this path goes through these points, around parts already cut (Entwurf
    /// M13); empty: straight.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub via: Vec<(f64, f64)>,
    /// With `via`: the path (index in the job) the rapid goes around.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub around: Option<usize>,
}

impl Toolpath {
    /// Cut length including lead-in and -out (mm).
    pub fn length(&self) -> f64 {
        let mut len = self.path.length() + open_length(&self.lead_in, self.path.verts[0]);
        if let Some((end, rest)) = self.lead_out.split_last() {
            len += open_length(rest, *end);
        }
        len
    }

    /// Where the torch stands when this path ends.
    pub fn end(&self) -> (f64, f64) {
        self.lead_out
            .last()
            .map_or((self.path.verts[0].x, self.path.verts[0].y), |v| (v.x, v.y))
    }
}

/// Length of an open path given as vertices plus a final end point.
fn open_length(verts: &[Vertex], end: Vertex) -> f64 {
    let mut len = 0.0;
    for (i, a) in verts.iter().enumerate() {
        let b = verts.get(i + 1).copied().unwrap_or(end);
        len += segment_length(*a, b);
    }
    len
}

pub fn segment_length(a: Vertex, b: Vertex) -> f64 {
    let chord = (b.x - a.x).hypot(b.y - a.y);
    if a.b == 0.0 || chord == 0.0 {
        return chord;
    }
    let (_, r) = arc_center(a, b);
    r * (4.0 * a.b.atan()).abs()
}

/// Result of planning.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub toolpaths: Vec<Toolpath>,
    /// Things the operator must know (e.g. a hole too small for the kerf).
    pub warnings: Vec<String>,
    /// Name of each part, by [`Toolpath::part`] ("Teil 3" / "Part 3" when it has none).
    #[serde(default)]
    pub parts: Vec<String>,
}

/// Places a shape: rotation around its bounding-box origin, then the move.
pub fn placed(shape: &Shape, p: &Placement) -> Shape {
    // Rotate, then move so the rotated bounding box starts at (x, y).
    let outer = shape.outer.split_wide_arcs().transformed(p.rot, 0.0, 0.0);
    let b = outer.bbox();
    let (dx, dy) = (p.x - b.min_x, p.y - b.min_y);
    Shape {
        outer: outer.transformed(0.0, dx, dy),
        holes: shape
            .holes
            .iter()
            .map(|h| h.split_wide_arcs().transformed(p.rot, dx, dy))
            .collect(),
    }
}

/// A part's cut paths: per hole its index in the drawing (none for a void behind a slot
/// narrower than the kerf) and its pieces (a hole with a neck narrower than the kerf falls
/// apart), and the outline (clockwise).
struct PartCut {
    holes: Vec<(Option<usize>, Vec<Contour>)>,
    outline: Contour,
}

/// Cut paths, leads and order for the placed parts.
///
/// It does not check the layout: parts closer together than the leads need, or a lead or
/// pierce beyond the sheet edge, still give a plan (a lead that touches a neighbour gives a
/// warning). The UI keeps parts that far apart and on the sheet before it plans.
pub fn plan(parts: &[Placement], cut: &CutParams, o: &CamOptions) -> Plan {
    let mut p = plan_with(parts, cut, o, true, true);
    if !o.machine.thc {
        p.toolpaths.iter_mut().for_each(|t| t.thc = false);
    }
    p
}

/// [`plan`], with the order improved afterwards and the starts moved away from free parts, or not
/// (to compare).
fn plan_with(
    parts: &[Placement],
    cut: &CutParams,
    o: &CamOptions,
    improve: bool,
    away: bool,
) -> Plan {
    // Warnings in the program's language: everything a plan says goes with it. The default names
    // stand in the G-code too, so they are German or English as its comments (`pick`).
    let l = o.lang;
    let mut warnings = Vec::new();
    // Parts whose way from the sheet edge is long, by name: one warning each, after the loop.
    let mut long_leads: Vec<(String, Vec<f64>)> = Vec::new();
    let names: Vec<String> = parts
        .iter()
        .enumerate()
        .map(|(i, p)| {
            if p.name.trim().is_empty() {
                format!("{} {}", l.pick("Teil", "Part"), i + 1)
            } else {
                p.name.clone()
            }
        })
        .collect();
    // Too thick to pierce: every cut starts at the sheet edge or over a start hole.
    let edge = cut.edge_start;
    let skip_holes = edge && o.edge_holes == EdgeHoles::Skip;
    let sheet: &[(f64, f64)] = o.sheet.as_deref().unwrap_or(&[]);
    if edge && !o.holes_only && sheet.len() < 3 {
        warnings.push(
            l.say(
                "Blechkante unbekannt: ohne Blech kein Anschnitt an der Kante",
                "sheet edge unknown: no edge start without a sheet",
            )
            .into(),
        );
        return Plan {
            toolpaths: vec![],
            warnings,
            parts: names,
        };
    }
    let shapes: Vec<Shape> = parts.iter().map(|p| placed(&p.shape, p)).collect();
    // Compensated paths of every part first: the leads of one part are checked against the
    // paths of its neighbours.
    let k = cut.kerf / 2.0;
    let mut cuts: Vec<Option<PartCut>> = Vec::new();
    for (i, s) in shapes.iter().enumerate() {
        let name = &names[i];
        let mut holes = Vec::new();
        let mut wrong = None;
        for (n, h) in s.holes.iter().enumerate() {
            if skip_holes {
                continue;
            }
            let size = hole_size(h);
            if size < cut.thickness && size > cut.kerf {
                warnings.push(l.say(
                    format!(
                        "{name}: Loch {} ist kleiner als die Blechdicke und wird unsauber, besser bohren",
                        n + 1
                    ),
                    format!(
                        "{name}: hole {} is smaller than the sheet thickness and will be rough, better drill it",
                        n + 1
                    ),
                ));
            }
            match kerf_offset(h, k) {
                Offset::Done(pieces) => {
                    if pieces.len() > 1 {
                        warnings.push(l.say(
                            format!(
                                "{name}: Loch {} hat eine Engstelle schmaler als die Fuge: wird in {} Stücken geschnitten, die Engstelle bleibt stehen",
                                n + 1,
                                pieces.len()
                            ),
                            format!(
                                "{name}: hole {} has a neck narrower than the kerf: cut in {} pieces, the neck stays",
                                n + 1,
                                pieces.len()
                            ),
                        ));
                    }
                    holes.push((Some(n), pieces));
                }
                Offset::Empty => warnings.push(l.say(
                    format!(
                        "{name}: Loch {} ist kleiner als die Fuge und wird nicht geschnitten",
                        n + 1
                    ),
                    format!(
                        "{name}: hole {} is smaller than the kerf and is not cut",
                        n + 1
                    ),
                )),
                Offset::Wrong => {
                    wrong.get_or_insert((format!("{} {}", l.say("Loch", "hole"), n + 1), h));
                }
            }
        }
        for (what, web) in thin_webs(s, cut.kerf, skip_holes, o.holes_only) {
            let (a, b) = (what.0 + 1, what.1.map(|n| n + 1));
            let de = b.map_or("dem Rand".into(), |b| format!("Loch {b}"));
            let en = b.map_or("the edge".into(), |b| format!("hole {b}"));
            warnings.push(l.say(
                format!(
                    "{name}: Steg zwischen Loch {a} und {de} nur {} mm, schmaler als die Fuge, brennt weg",
                    format!("{web:.1}").replace('.', ",")
                ),
                format!(
                    "{name}: web between hole {a} and {en} only {web:.1} mm, narrower than the kerf, burns away"
                ),
            ));
        }
        // A hole pattern's outline is never cut: the holes are planned around it as drawn.
        let offset = if o.holes_only {
            Offset::Done(vec![s.outer.with_ccw(true)])
        } else {
            kerf_offset(&s.outer, -k)
        };
        let outline = match offset {
            Offset::Done(mut c) => {
                let outline = c.remove(0).reversed();
                if !c.is_empty() {
                    warnings.push(l.say(
                        format!(
                            "{name}: Schlitz schmaler als die Fuge: Innenform wird getrennt geschnitten, der Schlitz bleibt geschlossen"
                        ),
                        format!(
                            "{name}: slot narrower than the kerf: the inner shape is cut on its own, the slot stays closed"
                        ),
                    ));
                    if !skip_holes {
                        holes.push((None, c));
                    }
                }
                Some(outline)
            }
            _ => {
                wrong.get_or_insert((l.say("Außenkontur", "outline").into(), &s.outer));
                None
            }
        };
        match (wrong, outline) {
            (None, Some(outline)) => cuts.push(Some(PartCut { holes, outline })),
            (what, _) => {
                let (what, c) =
                    what.unwrap_or_else(|| (l.say("Außenkontur", "outline").into(), &s.outer));
                let why = if c.to_pline().scan_for_self_intersect() {
                    l.say("überkreuzt sich selbst", "crosses itself")
                } else {
                    l.say(
                        "nicht berechenbar (winzige Kanten oder Bögen in der Zeichnung?)",
                        "cannot be computed (tiny edges or arcs in the drawing?)",
                    )
                };
                warnings.push(l.say(
                    format!("{name}: {what} {why}, Teil wird nicht geschnitten"),
                    format!("{name}: {what} {why}, the part is not cut"),
                ));
                cuts.push(None);
            }
        }
    }
    // A part in another part's hole (cut from its slug) must be done before that hole drops; a
    // void behind a narrow slot is such a hole too. The smallest hole around it decides: with
    // parts nested three deep the middle one waits for the inner one and the outer one for the
    // middle one.
    let parent: Vec<Option<usize>> = (0..shapes.len())
        .map(|i| {
            let v = shapes[i].outer.verts.first()?;
            (0..shapes.len())
                .filter(|&j| j != i)
                .flat_map(|j| {
                    let voids = cuts[j]
                        .iter()
                        .flat_map(|c| c.holes.iter().filter(|h| h.0.is_none()))
                        .flat_map(|h| &h.1);
                    shapes[j].holes.iter().chain(voids).map(move |h| (j, h))
                })
                .filter(|(_, h)| h.contains(v.x, v.y))
                .min_by(|a, b| a.1.area().abs().total_cmp(&b.1.area().abs()))
                .map(|(j, _)| j)
        })
        .collect();
    // A part that is not cut stays in the sheet: its drawing is in the way of the leads.
    let obstacles: Vec<Obstacle> = cuts
        .iter()
        .zip(&shapes)
        .map(|(c, s)| match c {
            Some(c) => Obstacle::new(
                std::iter::once(&c.outline).chain(c.holes.iter().flat_map(|h| &h.1)),
                0.0,
            ),
            None => Obstacle::new(std::iter::once(&s.outer).chain(&s.holes), k),
        })
        .collect();
    // A lead reaches at most a half circle of the larger lead radius away from its path.
    let reach = 2.0 * o.lead_in.max(o.lead_out) + cut.kerf;
    let neighbours = |i: usize| -> Others<'_> {
        let zone = obstacles[i].boxes[0].grown(reach);
        Others {
            near: obstacles
                .iter()
                .enumerate()
                .filter(|(j, ob)| *j != i && ob.boxes[0].overlaps(&zone))
                .map(|(_, ob)| ob)
                .collect(),
            gap: k,
        }
    };
    // Per part: holes and the compensated outline (clockwise), start point still open.
    let mut prepared: Vec<(usize, Vec<Toolpath>, Contour)> = Vec::new();
    let mut others: Vec<Others> = (0..shapes.len()).map(|_| Others::default()).collect();
    let mut outlines: Vec<Option<Contour>> = vec![None; shapes.len()];
    for (i, c) in cuts.into_iter().enumerate() {
        let Some(PartCut { holes, outline }) = c else {
            continue;
        };
        outlines[i] = Some(outline.clone());
        let near = neighbours(i);
        let mut tps = Vec::new();
        // Every hole of the part: a probe beside a start hole stays off them.
        let all_holes: Vec<Contour> = holes.iter().flat_map(|h| h.1.iter().cloned()).collect();
        for (n, pieces) in holes {
            for piece in pieces {
                // A void has no drawn hole: its path plus the kerf is as large as the opening.
                let drawn = match n {
                    Some(n) => hole_size(&shapes[i].holes[n]),
                    None => hole_size(&piece) + cut.kerf,
                };
                let (mut tp, note) = hole_path(i, drawn, piece, cut, o, &near);
                tp.hole = n;
                if edge && !drill_start(&mut tp, &outline, &all_holes, o.overburn) {
                    let hole = n.map_or_else(
                        || l.say("Innenform", "inner shape").into(),
                        |n| format!("{} {}", l.say("Loch", "hole"), n + 1),
                    );
                    warnings.push(l.say(
                        format!(
                            "{}: {hole} ist zu klein für eine Startbohrung ⌀ {} mm und wird nicht geschnitten, besser ganz bohren",
                            names[i],
                            DRILL_DIAMETER
                        ),
                        format!(
                            "{}: {hole} is too small for a start hole ⌀ {} mm and is not cut, better drill it",
                            names[i],
                            DRILL_DIAMETER
                        ),
                    ));
                    continue;
                }
                let what = match note {
                    HoleNote::Fine => None,
                    HoleNote::Touches => Some(touches(l)),
                    HoleNote::NoPierce => Some(l.say(
                        "kein Einstichpunkt im Loch gefunden, Einstich prüfen",
                        "no pierce point found in the hole, check the pierce",
                    )),
                };
                if let Some(what) = what {
                    let hole = n.map_or_else(
                        || l.say("Innenform", "inner shape").into(),
                        |n| format!("{} {}", l.say("Loch", "hole"), n + 1),
                    );
                    warnings.push(format!("{}: {hole}: {what}", names[i]));
                }
                tps.push(tp);
            }
        }
        // A lead from the sheet edge can cross the whole sheet: every other part is in its way.
        others[i] = if edge {
            Others {
                near: obstacles
                    .iter()
                    .enumerate()
                    .filter(|(j, _)| *j != i)
                    .map(|(_, ob)| ob)
                    .collect(),
                gap: k,
            }
        } else {
            near
        };
        prepared.push((i, tps, outline));
    }

    // Part order: nearest next from where the torch is, but avoid rapids over parts already cut
    // (a part tipped up by the cut can catch the torch). A part's holes come first, nearest
    // first, so the part does not drop or move before they are cut; then its outline, which
    // starts at the point facing the next part, so the rapid away from it does not cross it.
    // A sheet too thick to pierce: where each outline's lead from the edge starts and where it
    // reaches the outline, so the order sees the real rapids (the final lead may differ a little,
    // it faces the next part).
    let edge_pre: std::collections::HashMap<usize, (Pt, Pt)> = if edge && !o.holes_only {
        prepared
            .iter()
            .filter_map(|(i, _, c)| {
                let t = edge_outer(*i, c, sheet, centre(c), cut, o, &others[*i])?;
                Some((*i, (t.pierce, (t.path.verts[0].x, t.path.verts[0].y))))
            })
            .collect()
    } else {
        Default::default()
    };
    let mut out = Vec::new();
    let mut at = (0.0, 0.0);
    let mut done: Vec<BBox> = Vec::new();
    // The part whose holes are cut and whose outline is next.
    let mut open: Option<(usize, Contour)> = None;
    loop {
        // Where the torch leaves the open part (its outline, facing `to`), else where it is.
        let exit = |to: (f64, f64)| match &open {
            Some((i, _)) if edge_pre.contains_key(i) => edge_pre[i].1,
            Some((_, c)) => {
                let (seg, t, _) = c.nearest_point(to);
                point_on(c.verts[seg], c.verts[(seg + 1) % c.verts.len()], t)
            }
            None => at,
        };
        let target = |(i, holes, c): &(usize, Vec<Toolpath>, Contour)| {
            let to = match edge_pre.get(i) {
                Some(&(pierce, _)) if holes.is_empty() => pierce,
                _ => entry(holes, c, exit(centre(c))),
            };
            (exit(to), to)
        };
        let cost = |q: &(usize, Vec<Toolpath>, Contour)| {
            let (from, to) = target(q);
            let over = done.iter().filter(|b| crosses(from, to, b)).count();
            (to.0 - from.0).hypot(to.1 - from.1) + over as f64 * 1e6
        };
        // A part waits while a part in one of its holes is not cut yet.
        let mut waits = vec![false; parts.len()];
        for q in &prepared {
            if let Some(p) = parent[q.0] {
                waits[p] = true;
            }
        }
        // The real entry and exit points cost a nearest-point search each: only for the parts
        // that are best by their centres.
        let here = match &open {
            Some((_, c)) => centre(c),
            None => at,
        };
        let rough = |q: &(usize, Vec<Toolpath>, Contour)| {
            let to = centre(&q.2);
            let over = done.iter().filter(|b| crosses(here, to, b)).count();
            (to.0 - here.0).hypot(to.1 - here.1) + over as f64 * 1e6
        };
        let mut near: Vec<(f64, usize)> = (0..prepared.len())
            .filter(|&a| !waits[prepared[a].0])
            .map(|a| (rough(&prepared[a]), a))
            .collect();
        if near.len() > CANDIDATES {
            near.select_nth_unstable_by(CANDIDATES - 1, |a, b| a.0.total_cmp(&b.0));
            near.truncate(CANDIDATES);
        }
        let next = near
            .iter()
            .map(|&(_, a)| (cost(&prepared[a]), a))
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, a)| a)
            .or((!prepared.is_empty()).then_some(0));
        let to_next = next.map(|k| target(&prepared[k]).1);
        if let Some((i, c)) = open.take() {
            // The last part has no next one: its outline starts at the box corner nearest to
            // where the torch is, which faces away from the part (the torch may be in a hole).
            let towards = to_next.unwrap_or_else(|| nearest_corner(&c.bbox(), at));
            if o.holes_only {
            } else if edge {
                match edge_outer(i, &c, sheet, towards, cut, o, &others[i]) {
                    Some(tp) => {
                        let len = (tp.pierce.0 - tp.path.verts[0].x)
                            .hypot(tp.pierce.1 - tp.path.verts[0].y);
                        if len > EDGE_LEAD_WARN {
                            // One warning per part name, with all its lengths (Nachreview: "2 × Ring: … 293 und 109 mm").
                            match long_leads.iter_mut().find(|(n, _)| *n == names[i]) {
                                Some((_, lens)) => lens.push(len),
                                None => long_leads.push((names[i].clone(), vec![len])),
                            }
                        }
                        at = tp.end();
                        done.push(c.bbox());
                        out.push(tp);
                    }
                    None => {
                        // Not cut at all: its holes stay too.
                        out.retain(|t: &Toolpath| t.part != i);
                        warnings.push(l.say(
                            format!(
                                "{}: kein freier Weg von der Blechkante, Teil wird nicht geschnitten",
                                names[i]
                            ),
                            format!(
                                "{}: no clear way from the sheet edge, the part is not cut",
                                names[i]
                            ),
                        ));
                    }
                }
            } else {
                let (tp, clear) = outer_path(i, &c, towards, cut, o, &others[i]);
                if !clear {
                    warnings.push(format!("{}: {}", names[i], touches(l)));
                }
                at = tp.end();
                done.push(c.bbox());
                out.push(tp);
            }
        }
        let Some(k) = next else { break };
        let (i, mut holes, c) = prepared.swap_remove(k);
        while !holes.is_empty() {
            let h = holes.swap_remove(nearest(&holes, at, |h| h.pierce));
            at = h.end();
            out.push(h);
        }
        open = Some((i, c));
    }
    for (name, lens) in &long_leads {
        let mm: Vec<String> = lens.iter().map(|v| format!("{}", v.round())).collect();
        warnings.push(if lens.len() == 1 {
            l.say(
                format!("{name}: Weg von der Blechkante {} mm lang, Teil näher an die Kante legen", mm[0]),
                format!("{name}: way from the sheet edge {} mm long, move the part nearer the edge", mm[0]),
            )
        } else {
            let n = lens.len();
            let last = mm.len() - 1;
            l.say(
                format!(
                    "{n} × {name}: Weg von der Blechkante {} und {} mm lang, Teile näher an die Kante legen",
                    mm[..last].join(", "),
                    mm[last]
                ),
                format!(
                    "{n} × {name}: way from the sheet edge {} and {} mm long, move the parts nearer the edge",
                    mm[..last].join(", "),
                    mm[last]
                ),
            )
        });
    }
    let mut out = if improve {
        shorter_rapids(out, &shapes, cut, o)
    } else {
        out
    };
    if away {
        starts_away(&mut out, &outlines, &others, cut, o);
    }
    rapids_around(&mut out, cut, o);
    Plan {
        toolpaths: out,
        warnings,
        parts: names,
    }
}

/// Rapids around parts already cut (Entwurf M13): from the end of each path to where the next one
/// starts (its probe point, or its pierce), past every outline cut before and every hole wider
/// than the slats. See [`route`].
fn rapids_around(tps: &mut [Toolpath], cut: &CutParams, o: &CamOptions) {
    let Some(rules) = rapid_rules(tps, cut, o) else {
        return;
    };
    let mut free: Vec<route::Obstacle> = Vec::new();
    for i in 0..tps.len() {
        if i > 0 {
            let from = tps[i - 1].end();
            let obs: Vec<&route::Obstacle> = free.iter().collect();
            if let route::Way::Around(via, id) = route::route(from, rapid_to(&tps[i]), &obs, &rules)
            {
                tps[i].via = via;
                tps[i].around = Some(id);
            }
        }
        if frees(&tps[i], o) {
            free.push(route::Obstacle::new(i, &tps[i].path));
        }
    }
}

/// What a millimetre of the torch over a free part counts against a millimetre of rapid, when an
/// outline's start is chosen again ([`starts_away`]).
const OVERLAP: f64 = 10.0;
/// Rapids searched round parts for the starts of one job at most, as for the order.
const START_SEARCHES: usize = 100;

/// Outlines start away from parts cut before them, where there is room: the torch comes down on
/// the probe and pierce point, and its holder, wider than the gap between two parts, would meet a
/// neighbour that stands up (the float switch then closes too high and Z0 is wrong). Another start
/// is taken when that brings the holder further off, no rapid then goes over a part that did not
/// before, and the way to it is not much longer.
fn starts_away(
    tps: &mut [Toolpath],
    outlines: &[Option<Contour>],
    others: &[Others],
    cut: &CutParams,
    o: &CamOptions,
) {
    let Some(rules) = rapid_rules(tps, cut, o) else {
        return;
    };
    let holder = o.torch_radius + cut.kerf / 2.0;
    let free: Vec<Option<route::Obstacle>> = tps
        .iter()
        .enumerate()
        .map(|(i, t)| frees(t, o).then(|| route::Obstacle::new(i, &t.path)))
        .collect();
    let overlap = |p: (f64, f64), i: usize| {
        free[..i]
            .iter()
            .flatten()
            .map(|f| holder - f.near(p, holder))
            .fold(0.0, f64::max)
    };
    let mut searches = 0;
    for i in 1..tps.len() {
        let tp = &tps[i];
        if tp.kind != PathKind::Outer || tp.start != Start::Pierce {
            continue;
        }
        let now = overlap(tp.pierce, i);
        let Some(outline) = outlines[tp.part].as_ref().filter(|_| now > 1.0) else {
            continue;
        };
        let from = tps[i - 1].end();
        let next = tps.get(i + 1).map(rapid_to);
        // Rapids over a part with no way round, and the length there and on from it.
        let mut legs = |t: &Toolpath| {
            let mut leg = |a, b, before: usize| {
                let obs: Vec<_> = free[..before].iter().flatten().collect();
                route::leg(a, b, &obs, &rules, &mut searches, START_SEARCHES)
            };
            let there = leg(from, t.pierce, i);
            let on = next.map_or((0, 0.0), |b| leg(t.end(), b, i + 1));
            (there.0 + on.0, there.1 + on.1)
        };
        // The starts farthest from the free parts first; the first few that take a lead.
        let mut starts: Vec<(f64, Contour)> = outer_starts(outline, from)
            .into_iter()
            .map(|c| (overlap((c.verts[0].x, c.verts[0].y), i), c))
            .filter(|(d, _)| *d < now - 1.0)
            .collect();
        starts.sort_by(|a, b| a.0.total_cmp(&b.0));
        let was = legs(tp);
        let mut best: Option<(f64, Toolpath)> = None;
        for (_, path) in starts.iter().take(MAX_STARTS) {
            let Some((lead_in, lead_out)) = outer_leads(path, cut, o, &others[tp.part]) else {
                continue;
            };
            let t = Toolpath {
                pierce: (lead_in[0].x, lead_in[0].y),
                lead_in,
                path: path.clone(),
                lead_out,
                ..tp.clone()
            };
            let there = overlap(t.pierce, i);
            // The straight ways are the least it can cost: worse than the best so far already.
            let least =
                OVERLAP * there + hypot(from, t.pierce) + next.map_or(0.0, |b| hypot(t.end(), b));
            let limit = best
                .as_ref()
                .map_or(OVERLAP * now + was.1 - 1.0, |(c, _)| *c);
            if there > now - 1.0 || least >= limit {
                continue;
            }
            let (over, len) = legs(&t);
            let cost = OVERLAP * there + len;
            if over <= was.0 && cost < limit {
                best = Some((cost, t));
            }
        }
        if let Some((_, t)) = best {
            tps[i] = t;
        }
    }
}

fn hypot(a: (f64, f64), b: (f64, f64)) -> f64 {
    (a.0 - b.0).hypot(a.1 - b.1)
}

/// How rapids keep off parts cut free (Entwurf M13); `None`: they go straight.
fn rapid_rules(tps: &[Toolpath], cut: &CutParams, o: &CamOptions) -> Option<route::Rules> {
    if o.rapid_clearance <= 0.0 || tps.len() < 2 {
        return None;
    }
    let hard = 2.0 + cut.kerf / 2.0;
    Some(route::Rules {
        hard,
        want: (o.rapid_clearance + o.torch_radius + cut.kerf / 2.0).max(hard),
        region: reach(tps, o),
    })
}

/// Where the rapid to a toolpath goes: its pierce, or the probe point before an edge start.
fn rapid_to(tp: &Toolpath) -> (f64, f64) {
    if tp.start == Start::Pierce {
        tp.pierce
    } else {
        tp.probe.unwrap_or(tp.pierce)
    }
}

/// Once cut, the toolpath leaves something free that rapids go round: a part (its outline), or
/// a slug wider than the slats, which can stay standing.
fn frees(tp: &Toolpath, o: &CamOptions) -> bool {
    let b = tp.path.bbox();
    tp.kind == PathKind::Outer
        || (o.slat_spacing > 0.0 && b.width().min(b.height()) > o.slat_spacing)
}

/// Where rapids may go: as far as the cuts, their leads, pierce and probe points reach, and the
/// sheet when it is known. A way around a part leaves the sheet no further than a lead from its
/// edge does.
fn reach(tps: &[Toolpath], o: &CamOptions) -> BBox {
    let mut b = BBox {
        min_x: f64::INFINITY,
        min_y: f64::INFINITY,
        max_x: f64::NEG_INFINITY,
        max_y: f64::NEG_INFINITY,
    };
    let mut add = |p: (f64, f64)| {
        b.min_x = b.min_x.min(p.0);
        b.min_y = b.min_y.min(p.1);
        b.max_x = b.max_x.max(p.0);
        b.max_y = b.max_y.max(p.1);
    };
    for tp in tps {
        let pb = tp.path.bbox();
        add((pb.min_x, pb.min_y));
        add((pb.max_x, pb.max_y));
        add(tp.pierce);
        if let Some(p) = tp.probe {
            add(p);
        }
        for v in tp.lead_in.iter().chain(&tp.lead_out) {
            add((v.x, v.y));
        }
    }
    for &p in o.sheet.iter().flatten() {
        add(p);
    }
    b
}

/// The toolpaths reordered for shorter rapids ([`order::improve`]). A part's holes stay before
/// its outline, and a part in another part's hole before that hole.
fn shorter_rapids(
    tps: Vec<Toolpath>,
    shapes: &[Shape],
    cut: &CutParams,
    o: &CamOptions,
) -> Vec<Toolpath> {
    let nodes: Vec<Node> = tps
        .iter()
        .map(|t| Node {
            pierce: rapid_to(t),
            end: t.end(),
            part: t.part,
            outline: (t.kind == PathKind::Outer).then(|| t.path.bbox()),
        })
        .collect();
    let mut before = Vec::new();
    for (b, tb) in tps.iter().enumerate() {
        if tb.kind == PathKind::Outer {
            before.extend(
                (0..tps.len())
                    .filter(|&a| a != b && tps[a].part == tb.part)
                    .map(|a| (a, b)),
            );
            continue;
        }
        let bx = tb.path.bbox();
        for (i, s) in shapes.iter().enumerate() {
            let Some(v) = s.outer.verts.first() else {
                continue;
            };
            if i != tb.part && bx.holds((v.x, v.y)) && tb.path.contains(v.x, v.y) {
                before.extend((0..tps.len()).filter(|&a| tps[a].part == i).map(|a| (a, b)));
            }
        }
    }
    // With rapids round free parts, the order weighs the ways round and the rapids with no room
    // as they will be; else straight rapids and the boxes of the outlines.
    let order = match rapid_rules(&tps, cut, o) {
        Some(rules) => {
            let obs = tps
                .iter()
                .enumerate()
                .map(|(i, t)| frees(t, o).then(|| route::Obstacle::new(i, &t.path)))
                .collect();
            // First on straight lines (quick), then the ways round: never worse than straight.
            let first =
                order::improve(&nodes, &before, &mut order::Boxes, (0..tps.len()).collect());
            order::improve(&nodes, &before, &mut route::Detours::new(obs, rules), first)
        }
        None => order::improve(&nodes, &before, &mut order::Boxes, (0..tps.len()).collect()),
    };
    let mut slots: Vec<Option<Toolpath>> = tps.into_iter().map(Some).collect();
    order.into_iter().filter_map(|k| slots[k].take()).collect()
}

fn nearest_corner(b: &BBox, p: (f64, f64)) -> (f64, f64) {
    let x = if p.0 - b.min_x < b.max_x - p.0 {
        b.min_x
    } else {
        b.max_x
    };
    let y = if p.1 - b.min_y < b.max_y - p.1 {
        b.min_y
    } else {
        b.max_y
    };
    (x, y)
}

/// Where the torch first goes on a part, coming from `from`: the nearest hole, else the
/// nearest outline vertex.
fn entry(holes: &[Toolpath], outline: &Contour, from: (f64, f64)) -> (f64, f64) {
    let d = |p: (f64, f64)| (p.0 - from.0).hypot(p.1 - from.1);
    let hole = holes
        .iter()
        .map(|h| h.pierce)
        .min_by(|a, b| d(*a).total_cmp(&d(*b)));
    hole.unwrap_or_else(|| {
        outline
            .verts
            .iter()
            .map(|v| (v.x, v.y))
            .min_by(|a, b| d(*a).total_cmp(&d(*b)))
            .unwrap_or(from)
    })
}

/// Parts compared by their real entry point when choosing the next one.
const CANDIDATES: usize = 8;

/// The straight move a→b passes through the box (shrunk by 1 mm, so grazing does not count).
pub(crate) fn crosses(a: (f64, f64), b: (f64, f64), bx: &BBox) -> bool {
    let (x0, y0, x1, y1) = (
        bx.min_x + 1.0,
        bx.min_y + 1.0,
        bx.max_x - 1.0,
        bx.max_y - 1.0,
    );
    if x0 >= x1 || y0 >= y1 {
        return false;
    }
    // Liang–Barsky clipping.
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (p, q) in [
        (-dx, a.0 - x0),
        (dx, x1 - a.0),
        (-dy, a.1 - y0),
        (dy, y1 - a.1),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return false;
            }
        } else {
            let t = q / p;
            if p < 0.0 {
                t0 = t0.max(t);
            } else {
                t1 = t1.min(t);
            }
            if t0 > t1 {
                return false;
            }
        }
    }
    true
}

fn centre(c: &Contour) -> (f64, f64) {
    let b = c.bbox();
    ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0)
}

fn nearest<T>(items: &[T], at: (f64, f64), pos: impl Fn(&T) -> (f64, f64)) -> usize {
    let d = |t: &T| {
        let p = pos(t);
        (p.0 - at.0).hypot(p.1 - at.1)
    };
    (0..items.len())
        .min_by(|&a, &b| d(&items[a]).total_cmp(&d(&items[b])))
        .unwrap_or(0)
}

/// Lead-in arc of radius `r` and sweep `deg` ending at `p` with travel direction `t`, scrap on the
/// left. 90° is the usual quarter arc; 180° pierces on the normal, `2r` away from the path.
fn arc_lead_in(p: Vertex, t: (f64, f64), r: f64, deg: f64) -> Vec<Vertex> {
    let n = (-t.1, t.0);
    let c = (p.x + n.0 * r, p.y + n.1 * r);
    // From the centre, p lies at −n·r; the start is that turned back by the sweep.
    let (s, co) = (-deg.to_radians()).sin_cos();
    let (vx, vy) = (-n.0 * r, -n.1 * r);
    vec![Vertex::new(
        c.0 + vx * co - vy * s,
        c.1 + vx * s + vy * co,
        (deg.to_radians() / 4.0).tan(),
    )]
}

#[derive(Clone, Copy)]
enum Lead {
    Straight,
    /// Arc of this sweep (degrees).
    Arc(f64),
}

/// Straight lead-in of length `r` along the normal, from the scrap side.
fn straight_lead_in(p: Vertex, t: (f64, f64), r: f64) -> Vec<Vertex> {
    vec![Vertex::new(p.x - t.1 * r, p.y + t.0 * r, 0.0)]
}

/// Points along an open lead (`verts`, then `end`), about [`LEAD_STEP`] apart.
fn lead_points(verts: &[Vertex], end: Vertex) -> Vec<(f64, f64)> {
    let mut out = Vec::new();
    for (i, a) in verts.iter().enumerate() {
        let b = verts.get(i + 1).copied().unwrap_or(end);
        let k = ((segment_length(*a, b) / LEAD_STEP).ceil() as usize).max(1);
        out.extend((0..=k).map(|j| point_on(*a, b, j as f64 / k as f64)));
    }
    out
}

/// Points along the lead-in (to the path start) and the lead-out of `path`.
fn all_lead_points(path: &Contour, lead_in: &[Vertex], lead_out: &[Vertex]) -> Vec<(f64, f64)> {
    let mut pts = lead_points(lead_in, path.verts[0]);
    if let Some((end, rest)) = lead_out.split_last() {
        pts.extend(lead_points(rest, *end));
    }
    pts
}

/// The leads of `path` stay in the scrap: off the path's area (`inside` false: outlines) or in
/// it (holes), the pierce at least `clear` from the path, and off the neighbouring parts.
/// Points at the joint are skipped for the own path.
fn leads_clear(
    path: &Contour,
    lead_in: &[Vertex],
    lead_out: &[Vertex],
    inside: bool,
    clear: f64,
    others: &Others,
) -> bool {
    let pts = all_lead_points(path, lead_in, lead_out);
    own_scrap(path, &pts, inside)
        // A lead exactly `clear` long may come out a rounding error shorter.
        && path.nearest_point((lead_in[0].x, lead_in[0].y)).2 >= clear - 1e-6
        && others.clear(&pts)
}

fn own_scrap(path: &Contour, pts: &[(f64, f64)], inside: bool) -> bool {
    let p = path.verts[0];
    pts.iter()
        .filter(|q| (q.0 - p.x).hypot(q.1 - p.y) > MIN_PIECE)
        .all(|q| path.contains(q.0, q.1) == inside)
}

/// Segments of some contours, each with a box around it, to find the ones near a point cheaply.
struct Edges {
    segments: Vec<(BBox, Vertex, Vertex)>,
}

impl Edges {
    fn new<'a>(contours: impl IntoIterator<Item = &'a Contour>) -> Self {
        let mut segments = Vec::new();
        for c in contours {
            let n = c.verts.len();
            for i in 0..n {
                let (a, b) = (c.verts[i], c.verts[(i + 1) % n]);
                // An arc up to 180° stays within its sagitta of the chord.
                let chord = (b.x - a.x).hypot(b.y - a.y);
                let sagitta = if a.b.abs() <= 1.0 {
                    a.b.abs() * chord / 2.0
                } else {
                    chord * (1.0 + a.b * a.b) / (2.0 * a.b.abs())
                };
                let bx = BBox {
                    min_x: a.x.min(b.x),
                    min_y: a.y.min(b.y),
                    max_x: a.x.max(b.x),
                    max_y: a.y.max(b.y),
                };
                segments.push((bx.grown(sagitta), a, b));
            }
        }
        Self { segments }
    }

    /// Distance to the nearest segment, or infinite when none is within `reach`.
    fn distance(&self, p: (f64, f64), reach: f64) -> f64 {
        self.segments
            .iter()
            .filter(|(b, _, _)| b.grown(reach).holds(p))
            .map(|(_, a, b)| segment_nearest(*a, *b, p).1)
            .fold(f64::INFINITY, f64::min)
    }
}

/// A part as an obstacle for the leads of its neighbours: its cut paths (outline first, then
/// holes), or for a part that is not cut its drawing, `pad` closer to the material.
struct Obstacle {
    plines: Vec<Polyline<f64>>,
    boxes: Vec<BBox>,
    edges: Edges,
    pad: f64,
}

impl Obstacle {
    fn new<'a>(contours: impl Iterator<Item = &'a Contour> + Clone, pad: f64) -> Self {
        Self {
            plines: contours.clone().map(Contour::to_pline).collect(),
            boxes: contours.clone().map(|c| c.bbox().grown(pad)).collect(),
            edges: Edges::new(contours),
            pad,
        }
    }

    /// Inside the outline and outside every hole: the part (with its kerf).
    fn covers(&self, p: (f64, f64)) -> bool {
        let wn = |k: usize| self.plines[k].winding_number(Vector2::new(p.0, p.1)) != 0;
        wn(0) && !(1..self.plines.len()).any(|k| self.boxes[k].holds(p) && wn(k))
    }
}

/// The parts near one part. Its leads must not reach into them and must stay half a kerf off
/// their paths, so the lead's own kerf does not touch their edge.
#[derive(Default)]
struct Others<'a> {
    near: Vec<&'a Obstacle>,
    gap: f64,
}

impl Others<'_> {
    fn clear(&self, pts: &[(f64, f64)]) -> bool {
        self.margin(pts, self.gap) >= self.gap
    }

    /// Smallest distance of `pts` from the neighbours' paths, negative inside a neighbour.
    /// Distances beyond the gap count as infinite; stops early once below `stop`.
    fn margin(&self, pts: &[(f64, f64)], stop: f64) -> f64 {
        let mut worst = f64::INFINITY;
        let Some(first) = pts.first() else {
            return worst;
        };
        let mut lb = BBox {
            min_x: first.0,
            min_y: first.1,
            max_x: first.0,
            max_y: first.1,
        };
        for p in pts {
            lb.min_x = lb.min_x.min(p.0);
            lb.min_y = lb.min_y.min(p.1);
            lb.max_x = lb.max_x.max(p.0);
            lb.max_y = lb.max_y.max(p.1);
        }
        let lb = lb.grown(self.gap);
        for ob in self.near.iter().filter(|ob| ob.boxes[0].overlaps(&lb)) {
            let zone = ob.boxes[0].grown(self.gap);
            for &p in pts.iter().filter(|p| zone.holds(**p)) {
                let d = ob.edges.distance(p, self.gap + ob.pad) - ob.pad;
                let m = if ob.covers(p) { -d } else { d };
                worst = worst.min(m);
                if worst < stop {
                    return worst;
                }
            }
        }
        worst
    }
}

/// Lead-out arc from `p` (arriving with direction `t`) to the left.
fn arc_lead_out(p: Vertex, t: (f64, f64), r: f64) -> Vec<Vertex> {
    let n = (-t.1, t.0);
    let c = (p.x + n.0 * r, p.y + n.1 * r);
    vec![
        Vertex::new(p.x, p.y, QUARTER),
        Vertex::new(c.0 + t.0 * r, c.1 + t.1 * r, 0.0),
    ]
}

/// Drawn edges shorter than this (mm) are merged before the second offset try: DXF exports
/// leave edges and arcs of a few µm that can throw the offset far off.
const CLEAN_SEGMENT: f64 = 0.01;
/// A cut path may lie this much (mm) nearer to or farther from the drawing than half the kerf.
const OFFSET_TOL: f64 = 0.01;

enum Offset {
    /// The pieces, counter-clockwise, largest first: an outline's own path, then any voids
    /// behind slots narrower than the kerf.
    Done(Vec<Contour>),
    /// Nothing left: a hole smaller than the kerf.
    Empty,
    /// The offset does not follow the drawing.
    Wrong,
}

/// The drawing `drawn` offset by `d` (negative: grown, for outlines; positive: shrunk, for
/// holes) and checked: every point half the kerf from the drawing, an outline larger and a hole
/// smaller than drawn. If the plain offset fails, a second try on the drawing without µm edges
/// and with arcs tighter than the kerf as lines.
/// Offset pieces smaller than this (mm²) are slivers, not contours.
const SLIVER: f64 = 1e-3;

fn kerf_offset(drawn: &Contour, d: f64) -> Offset {
    let k = d.abs();
    let ccw = drawn.with_ccw(true);
    let edges = Edges::new([&ccw]);
    let area = ccw.area();
    // Every piece keeps half the kerf from the drawing. An outline's first piece is larger than
    // the drawing; any other piece of an outline is a void behind a slot narrower than the kerf,
    // outside the material (and only if the drawing does not cross itself: then the "void" may
    // be another lobe of the part). Orientation as cavalier gives it: a piece turned the wrong
    // way round is no offset.
    let fits = |(n, p): (usize, &Contour), outer: Option<&Contour>| {
        let a = p.area();
        let side = if d > 0.0 {
            a > 0.0 && a < area
        } else if n == 0 {
            a > area
        } else {
            let v = p.verts[0];
            a.abs() < area
                && !ccw.contains(v.x, v.y)
                && outer.is_some_and(|o| o.contains(v.x, v.y))
                && !ccw.to_pline().scan_for_self_intersect()
        };
        side && samples(p).all(|q| (edges.distance(q, k + OFFSET_TOL) - k).abs() <= OFFSET_TOL)
    };
    let attempt = |c: &Contour| {
        let mut pieces: Vec<Contour> = c
            .offset(d)
            .into_iter()
            .map(|p| {
                p.simplified(SIMPLIFY)
                    .huge_arcs_as_lines(MAX_ARC_RADIUS, SIMPLIFY)
            })
            // Cavalier leaves zero-area slivers along edges; they are no piece to cut.
            .filter(|p| p.verts.len() >= 2 && p.area().abs() > SLIVER)
            .collect();
        pieces.sort_by(|a, b| b.area().abs().total_cmp(&a.area().abs()));
        if pieces.is_empty() {
            Offset::Empty
        } else if pieces.iter().enumerate().all(|np| fits(np, pieces.first())) {
            Offset::Done(pieces.iter().map(|p| p.with_ccw(true)).collect())
        } else {
            Offset::Wrong
        }
    };
    match attempt(&ccw) {
        Offset::Done(p) => Offset::Done(p),
        // Nothing left of a hole: smaller than the kerf (an outline only grows).
        Offset::Empty if d > 0.0 => Offset::Empty,
        first => {
            let clean = cleaned(&ccw, k);
            if clean.verts == ccw.verts {
                first
            } else {
                attempt(&clean)
            }
        }
    }
}

/// The drawing without edges shorter than [`CLEAN_SEGMENT`] and with arcs of a radius below `k`
/// as lines.
fn cleaned(c: &Contour, k: f64) -> Contour {
    let s = c.simplified(SIMPLIFY).without_short_segments(CLEAN_SEGMENT);
    let n = s.verts.len();
    let verts = (0..n)
        .map(|i| {
            let (a, b) = (s.verts[i], s.verts[(i + 1) % n]);
            let tight = a.b != 0.0 && (b.x - a.x).hypot(b.y - a.y) > 0.0 && arc_center(a, b).1 < k;
            if tight { Vertex::new(a.x, a.y, 0.0) } else { a }
        })
        .collect();
    Contour { verts }
}

/// Points along a closed contour, at most 0.5 mm apart (fewer on very long contours).
fn samples(c: &Contour) -> impl Iterator<Item = (f64, f64)> + '_ {
    let n = c.verts.len();
    let step = 0.5f64.max(c.length() / 2000.0);
    (0..n).flat_map(move |i| {
        let (a, b) = (c.verts[i], c.verts[(i + 1) % n]);
        let m = ((segment_length(a, b) / step).ceil() as usize).max(1);
        (0..m).map(move |j| point_on(a, b, j as f64 / m as f64))
    })
}

/// Cut path of the outline `cw`, starting near `towards` so the rapid away from the part does
/// not cross it. Corners come first (the lead-in mark disappears best there); a round part, or a
/// side much nearer than any corner, starts on the segment itself. A start whose lead-in or
/// lead-out would reach into the part (a narrow waist, a notch) gives way to the next one.
fn outer_path(
    part: usize,
    cw: &Contour,
    towards: (f64, f64),
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> (Toolpath, bool) {
    let starts = outer_starts(cw, towards);
    let clear = PIERCE_CLEAR - cut.kerf / 2.0;
    let tries = lead_tries(clear, o);
    // A start on a neighbour's kerf has no clear lead at all.
    let open: Vec<&Contour> = starts
        .iter()
        .filter(|c| others.clear(&[(c.verts[0].x, c.verts[0].y)]))
        .collect();
    let found = tries.iter().find_map(|&(r_in, r_out, lead)| {
        open.iter().find_map(|path| {
            let (lead_in, lead_out) = leads(path, r_in, r_out, lead);
            leads_clear(path, &lead_in, &lead_out, false, clear, others)
                .then(|| ((*path).clone(), lead_in, lead_out))
        })
    });
    let (path, lead_in, lead_out, apart) = match found {
        Some((path, i, out)) => (path, i, out, true),
        None => {
            // No start has room. The first start with full arcs, if that only risks the part
            // itself (a notch everywhere); else the shortest straight lead that stays farthest
            // from the neighbours, preferably in the own scrap.
            let (i, out) = leads(&starts[0], o.lead_in, o.lead_out, Lead::Arc(90.0));
            if others.clear(&all_lead_points(&starts[0], &i, &out)) {
                (starts[0].clone(), i, out, true)
            } else {
                let (_, m, path, i) = starts
                    .iter()
                    .map(|path| {
                        let (i, _) = leads(path, clear, 0.0, Lead::Straight);
                        let pts = all_lead_points(path, &i, &[]);
                        let own = own_scrap(path, &pts, false);
                        (own, others.margin(&pts, f64::NEG_INFINITY), path, i)
                    })
                    .max_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)))
                    .expect("an outline has a start");
                (path.clone(), i, vec![], m >= others.gap)
            }
        }
    };
    let tp = Toolpath {
        part,
        kind: PathKind::Outer,
        pierce: (lead_in[0].x, lead_in[0].y),
        lead_in,
        path,
        lead_out,
        feed: cut.feed,
        thc: true,
        hole: None,
        start: Start::Pierce,
        probe: None,
        via: Vec::new(),
        around: None,
    };
    (tp, apart)
}

/// The leads an outline can have, best first (radius in, radius out, kind). Full leads, then
/// half-size ones; a quarter arc first, a half arc (pierce at twice the radius) where a quarter
/// one leaves the pierce too near the edge; then a half arc just wide enough, and straight leads
/// down to the shortest that keeps the pierce clearance.
fn lead_tries(clear: f64, o: &CamOptions) -> Vec<(f64, f64, Lead)> {
    let mut tries = Vec::new();
    for (r_in, r_out) in [(o.lead_in, o.lead_out), (o.lead_in / 2.0, o.lead_out / 2.0)] {
        tries.push((r_in, r_out, Lead::Arc(90.0)));
        tries.push((r_in, r_out, Lead::Arc(180.0)));
    }
    // A short lead-in: a half arc just wide enough for the clearance.
    tries.push((clear / 2.0, o.lead_out, Lead::Arc(180.0)));
    tries.push((o.lead_in.max(clear), 0.0, Lead::Straight));
    tries.push((clear, 0.0, Lead::Straight));
    tries
}

/// Lead-in and lead-out at the start of `path`.
fn leads(path: &Contour, r_in: f64, r_out: f64, lead: Lead) -> (Vec<Vertex>, Vec<Vertex>) {
    let p = path.verts[0];
    let t = start_tangent(path, 0);
    let lead_in = match lead {
        Lead::Straight => straight_lead_in(p, t, r_in),
        Lead::Arc(deg) => arc_lead_in(p, t, r_in, deg),
    };
    let last = path.verts.len() - 1;
    let lead_out = if r_out > 0.0 {
        arc_lead_out(p, end_tangent(path, last), r_out)
    } else {
        vec![]
    };
    (lead_in, lead_out)
}

/// The best leads that fit at the start of the outline `path`, clear of itself and its neighbours.
fn outer_leads(
    path: &Contour,
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> Option<(Vec<Vertex>, Vec<Vertex>)> {
    let clear = PIERCE_CLEAR - cut.kerf / 2.0;
    if !others.clear(&[(path.verts[0].x, path.verts[0].y)]) {
        return None;
    }
    lead_tries(clear, o)
        .into_iter()
        .map(|(r_in, r_out, lead)| leads(path, r_in, r_out, lead))
        .find(|(i, out)| leads_clear(path, i, out, false, clear, others))
}

/// Cut path of the outline `cw` for a sheet too thick to pierce: a straight lead-in from the
/// nearest point of the sheet edge (`sheet`, a polygon) that stays in the sheet, off the part,
/// off its neighbours and off the areas cut before; of about equally short leads the one facing
/// `towards`. The torch fires over the edge; the sheet is probed on the lead-in, at
/// most [`EDGE_PROBE_IN`] inside the edge. `None` when no such lead exists.
fn edge_outer(
    part: usize,
    cw: &Contour,
    sheet: &[(f64, f64)],
    towards: (f64, f64),
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> Option<Toolpath> {
    let n = cw.verts.len();
    let step = 1.0f64.max(cw.length() / 1500.0);
    // Points of the outline with the nearest point of each side of the sheet, shortest first: a
    // part with other parts between it and the nearest side starts from another side.
    // Of about equally short ones, the one facing the next part (`towards`): the rapid from the
    // part's end, at its start, then does not cross the part just cut.
    let mut cands: Vec<(f64, f64, usize, f64, Pt)> = Vec::new();
    for i in 0..n {
        let (a, b) = (cw.verts[i], cw.verts[(i + 1) % n]);
        let m = ((segment_length(a, b) / step).ceil() as usize).max(1);
        for j in 0..m {
            let t = j as f64 / m as f64;
            let s = point_on(a, b, t);
            for side in 0..sheet.len() {
                let (e, d) = segment_nearest_pt(sheet[side], sheet[(side + 1) % sheet.len()], s);
                let score = d + EDGE_TOWARDS * (e.0 - towards.0).hypot(e.1 - towards.1);
                cands.push((score, d, i, t, e));
            }
        }
    }
    cands.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut tried: std::collections::HashSet<(i64, i64)> = std::collections::HashSet::new();
    for (_, d, i, t, e) in cands {
        // On the edge itself there is no lead; the layout keeps a margin anyway.
        if d < 1.0 {
            continue;
        }
        // One try per 2 mm of edge.
        if !tried.insert(((e.0 / 2.0).round() as i64, (e.1 / 2.0).round() as i64)) {
            continue;
        }
        if tried.len() > EDGE_TRIES {
            break;
        }
        let len = segment_length(cw.verts[i], cw.verts[(i + 1) % n]);
        let path = if t * len <= MIN_PIECE {
            cw.starting_at(i)
        } else if (1.0 - t) * len <= MIN_PIECE {
            cw.starting_at((i + 1) % n)
        } else {
            cw.starting_inside(i, t)
        };
        let start = path.verts[0];
        let lead_in = vec![Vertex::new(e.0, e.1, 0.0)];
        let pts = lead_points(&lead_in, start);
        let in_sheet = pts
            .iter()
            .filter(|q| (q.0 - e.0).hypot(q.1 - e.1) > 0.5)
            .all(|q| polygon_contains(sheet, *q))
            && !pts.iter().any(|q| {
                o.avoid
                    .iter()
                    .any(|a| q.0 > a.0 && q.0 < a.2 && q.1 > a.1 && q.1 < a.3)
            });
        if !in_sheet || !own_scrap(&path, &pts, false) || !others.clear(&pts) {
            continue;
        }
        let last = path.verts.len() - 1;
        let out = if o.lead_out > 0.0 {
            arc_lead_out(start, end_tangent(&path, last), o.lead_out)
        } else {
            vec![]
        };
        let lead_out = if !out.is_empty() && leads_clear(&path, &lead_in, &out, false, 0.0, others)
        {
            out
        } else {
            vec![]
        };
        let dist = (start.x - e.0).hypot(start.y - e.1);
        // Halfway at most: the probe stays off the line the cut will take.
        let k = EDGE_PROBE_IN.min(dist / 2.0) / dist;
        let probe = (e.0 + (start.x - e.0) * k, e.1 + (start.y - e.1) * k);
        return Some(Toolpath {
            part,
            kind: PathKind::Outer,
            pierce: e,
            lead_in,
            path,
            lead_out,
            feed: cut.feed,
            thc: true,
            hole: None,
            start: Start::Edge,
            probe: Some(probe),
            via: Vec::new(),
            around: None,
        });
    }
    None
}

/// A hole in a sheet too thick to pierce starts over a drilled hole ⌀ [`DRILL_DIAMETER`]: its
/// start point moves into the hole until the drill keeps 1 mm off the cut path, along the
/// lead-in or to the point farthest from the walls. The sheet is probed beside it on solid
/// sheet: in the slug, or in the part off its outline and holes. `false`: no room for the drill.
fn drill_start(tp: &mut Toolpath, outline: &Contour, holes: &[Contour], overburn_len: f64) -> bool {
    let need = DRILL_DIAMETER / 2.0 + 1.0;
    let path = &tp.path;
    let s = path.verts[0];
    let room = |p: (f64, f64)| path.contains(p.0, p.1) && path.nearest_point(p).2 >= need - 1e-6;
    let at = if room(tp.pierce) {
        Some(tp.pierce)
    } else {
        // Farther in along the lead-in's direction, else the hole's innermost point.
        let (dx, dy) = (tp.pierce.0 - s.x, tp.pierce.1 - s.y);
        let l = dx.hypot(dy);
        let along = (l > 1e-9)
            .then(|| {
                (1..=8)
                    .map(|k| need + 0.5 * k as f64)
                    .map(|r| (s.x + dx / l * r, s.y + dy / l * r))
                    .find(|&p| {
                        room(p)
                            && own_scrap(path, &lead_points(&[Vertex::new(p.0, p.1, 0.0)], s), true)
                    })
            })
            .flatten();
        along.or_else(|| inner_pole(path).filter(|&p| room(p)))
    };
    let Some(p) = at else {
        return false;
    };
    if p != tp.pierce {
        // A straight lead from the drill to the nearest point of the path (it stays in the hole).
        let (seg, t, _) = path.nearest_point(p);
        let n = path.verts.len();
        let len = segment_length(path.verts[seg], path.verts[(seg + 1) % n]);
        let moved = if t * len <= MIN_PIECE {
            path.starting_at(seg)
        } else if (1.0 - t) * len <= MIN_PIECE {
            path.starting_at((seg + 1) % n)
        } else {
            path.starting_inside(seg, t)
        };
        // A small hole's overburn runs on from the new start; a lead-out arc made for the old
        // start may not fit here, so a large hole ends without one.
        tp.lead_out = if tp.kind == PathKind::SmallHole {
            overburn(&moved, overburn_len)
        } else {
            vec![]
        };
        tp.path = moved;
        tp.lead_in = vec![Vertex::new(p.0, p.1, 0.0)];
        tp.pierce = p;
    }
    tp.start = Start::Drill;
    // Solid sheet beside the drill: in the part off every hole, else in the slug (not cut yet;
    // second, as a part lying in the hole may have been cut out of it).
    let in_part = |q: (f64, f64)| {
        outline.contains(q.0, q.1)
            && outline.nearest_point(q).2 >= 4.0
            && holes
                .iter()
                .all(|h| !h.contains(q.0, q.1) && h.nearest_point(q).2 >= 4.0)
    };
    let in_slug = |q: (f64, f64)| tp.path.contains(q.0, q.1) && tp.path.nearest_point(q).2 >= 4.0;
    let around = |solid: &dyn Fn((f64, f64)) -> bool| {
        [12.0, 16.0, 20.0, 26.0].iter().find_map(|&r| {
            (0..16).find_map(|k| {
                let a = k as f64 * std::f64::consts::PI / 8.0;
                let q = (p.0 + r * a.cos(), p.1 + r * a.sin());
                solid(q).then_some(q)
            })
        })
    };
    tp.probe = around(&in_part).or_else(|| around(&in_slug));
    true
}

/// Nearest point of the segment `a`–`b` to `p`, and its distance.
fn segment_nearest_pt(a: (f64, f64), b: (f64, f64), p: (f64, f64)) -> ((f64, f64), f64) {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let l2 = dx * dx + dy * dy;
    let t = if l2 > 0.0 {
        (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let q = (a.0 + dx * t, a.1 + dy * t);
    (q, (p.0 - q.0).hypot(p.1 - q.1))
}

/// Point in the closed polygon `poly` (even-odd rule).
fn polygon_contains(poly: &[(f64, f64)], p: (f64, f64)) -> bool {
    let n = poly.len();
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let (a, b) = (poly[i], poly[j]);
        if (a.1 > p.1) != (b.1 > p.1) && p.0 < (b.0 - a.0) * (p.1 - a.1) / (b.1 - a.1) + a.0 {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Start points of the outline `cw` to try, best first: the preferred one (see [`outer_path`]),
/// then other outward corners and the middles of segments, nearest to `towards` first.
fn outer_starts(cw: &Contour, towards: (f64, f64)) -> Vec<Contour> {
    let n = cw.verts.len();
    let d = |p: (f64, f64)| (p.0 - towards.0).hypot(p.1 - towards.1);
    let dv = |i: usize| d((cw.verts[i].x, cw.verts[i].y));
    // Only corners that point outwards (or smooth joints): at an inner corner the lead-in arc
    // would lie in the part. Clockwise, an outward corner turns right.
    let outward = |i: usize| {
        let a = end_tangent(cw, (i + n - 1) % n);
        let b = start_tangent(cw, i);
        a.0 * b.1 - a.1 * b.0 <= 1e-9
    };
    let mut corners: Vec<usize> = (0..n).filter(|&i| outward(i)).collect();
    corners.sort_by(|&a, &b| dv(a).total_cmp(&dv(b)));
    let (seg, t, dist) = cw.nearest_point(towards);
    let seg_len = segment_length(cw.verts[seg], cw.verts[(seg + 1) % n]);
    let inside = t * seg_len > MIN_PIECE && (1.0 - t) * seg_len > MIN_PIECE;
    let first = match corners.first() {
        Some(&s) => {
            let gain = dv(s) - dist;
            let on_arc = cw.verts[seg].b != 0.0;
            if inside && ((on_arc && gain > 5.0) || gain > 100.0) {
                cw.starting_inside(seg, t)
            } else {
                cw.starting_at(s)
            }
        }
        None if inside => cw.starting_inside(seg, t),
        // No outward corner and the nearest point is one: the middle of the longest segment.
        None => cw.starting_inside(longest(cw, false), 0.5),
    };
    let mut middles: Vec<usize> = (0..n)
        .filter(|&i| segment_length(cw.verts[i], cw.verts[(i + 1) % n]) > 4.0 * MIN_PIECE)
        .collect();
    middles.sort_by(|&a, &b| {
        let m = |i: usize| d(point_on(cw.verts[i], cw.verts[(i + 1) % n], 0.5));
        m(a).total_cmp(&m(b))
    });
    let mut out = vec![first];
    out.extend(corners.iter().take(MAX_STARTS).map(|&s| cw.starting_at(s)));
    out.extend(
        middles
            .iter()
            .take(MAX_STARTS)
            .map(|&i| cw.starting_inside(i, 0.5)),
    );
    out
}

/// Smallest width of a hole as drawn: the diameter of a round one.
fn hole_size(h: &Contour) -> f64 {
    h.circle_diameter().unwrap_or_else(|| {
        let b = h.bbox();
        b.width().min(b.height())
    })
}

/// A hole and the hole or the edge (`None`) beside it.
type Beside = (usize, Option<usize>);

/// Webs of a part narrower than the kerf, between a hole and the edge or two holes: both cuts keep
/// off them, but what is left between two kerfs burns away. Each with its width.
fn thin_webs(s: &Shape, kerf: f64, skip_holes: bool, holes_only: bool) -> Vec<(Beside, f64)> {
    let mut out = Vec::new();
    if skip_holes || kerf <= 0.0 {
        return out;
    }
    // Distance of a hole to `e` if below the kerf, from points close enough that none is missed.
    let web = |h: &Contour, e: &Edges, zone: Option<BBox>| {
        let n = h.verts.len();
        let mut near = f64::INFINITY;
        for i in 0..n {
            let (a, b) = (h.verts[i], h.verts[(i + 1) % n]);
            let steps = (segment_length(a, b) / (kerf / 2.0)).ceil().max(1.0) as usize;
            for k in 0..steps {
                let p = point_on(a, b, k as f64 / steps as f64);
                if zone.is_none_or(|z| z.holds(p)) {
                    near = near.min(e.distance(p, kerf));
                }
            }
        }
        (near < kerf).then_some(near)
    };
    let boxes: Vec<BBox> = s.holes.iter().map(|h| h.bbox().grown(kerf)).collect();
    let edge = (!holes_only).then(|| Edges::new([&s.outer]));
    for (i, h) in s.holes.iter().enumerate() {
        if let Some(w) = edge.as_ref().and_then(|e| web(h, e, None)) {
            out.push(((i, None), w));
        }
        for j in i + 1..s.holes.len() {
            if boxes[i].overlaps(&boxes[j])
                && let Some(w) = web(h, &Edges::new([&s.holes[j]]), Some(boxes[j]))
            {
                out.push(((i, Some(j)), w));
            }
        }
    }
    out
}

/// How a hole's leads came out.
enum HoleNote {
    Fine,
    /// A lead reaches a neighbouring part.
    Touches,
    /// No point found inside the hole to pierce.
    NoPierce,
}

/// The toolpath of a hole along its cut path `c` (counter-clockwise). `drawn` is the hole's
/// size as drawn; a piece of a hole that fell apart counts with its own size.
fn hole_path(
    part: usize,
    drawn: f64,
    c: Contour,
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> (Toolpath, HoleNote) {
    let b = c.bbox();
    let size = drawn.min(c.circle_diameter().unwrap_or(b.width().min(b.height())) + cut.kerf);
    let room = b.width().min(b.height()) / 2.0;
    if size >= o.hole_factor * cut.thickness
        && let Some(tp) = hole_with_lead_in(part, &c, room, cut, o, others)
    {
        return (tp, HoleNote::Fine);
    }
    // Small hole: pierce at the point farthest from the walls, straight to the nearest point of
    // the path (that line stays in the hole), round once and a bit further. Also a hole too
    // tight for a lead-in that keeps the pierce off the wall.
    let (pierce, inside) = match inner_pole(&c) {
        Some(p) => (p, true),
        None => (
            ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0),
            false,
        ),
    };
    let (seg, t, _) = c.nearest_point(pierce);
    let n = c.verts.len();
    let len = segment_length(c.verts[seg], c.verts[(seg + 1) % n]);
    let path = if t * len <= MIN_PIECE {
        c.starting_at(seg)
    } else if (1.0 - t) * len <= MIN_PIECE {
        c.starting_at((seg + 1) % n)
    } else {
        c.starting_inside(seg, t)
    };
    let lead_in = vec![Vertex::new(pierce.0, pierce.1, 0.0)];
    let lead_out = overburn(&path, o.overburn);
    let note = if !inside {
        HoleNote::NoPierce
    } else if others.clear(&all_lead_points(&path, &lead_in, &lead_out)) {
        HoleNote::Fine
    } else if let Some(tp) = hole_with_lead_in(part, &c, room, cut, o, others) {
        // A part lies in the middle of the hole: start at the wall beside it.
        return (tp, HoleNote::Fine);
    } else {
        HoleNote::Touches
    };
    let tp = Toolpath {
        part,
        kind: PathKind::SmallHole,
        pierce,
        lead_in,
        path,
        lead_out,
        feed: cut.feed * o.hole_feed_pct / 100.0,
        thc: false,
        hole: None,
        start: Start::Pierce,
        probe: None,
        via: Vec::new(),
        around: None,
    };
    (tp, note)
}

/// The point inside `c` farthest from its edge (pole of inaccessibility): the best point of a
/// grid over the box, refined on finer grids around it. `None` if no grid point is inside.
fn inner_pole(c: &Contour) -> Option<(f64, f64)> {
    let b = c.bbox();
    let pline = c.to_pline();
    let depth = |p: (f64, f64)| {
        (pline.winding_number(Vector2::new(p.0, p.1)) != 0).then(|| c.nearest_point(p).2)
    };
    let grid = |centre: (f64, f64), w: f64, h: f64, n: usize| {
        (0..=n).flat_map(move |i| {
            (0..=n).map(move |j| {
                (
                    centre.0 + w * (i as f64 / n as f64 - 0.5),
                    centre.1 + h * (j as f64 / n as f64 - 0.5),
                )
            })
        })
    };
    let best_of = |pts: &mut dyn Iterator<Item = (f64, f64)>| {
        pts.filter_map(|p| depth(p).map(|d| (p, d)))
            .max_by(|a, b| a.1.total_cmp(&b.1))
    };
    let (w, h) = (b.width(), b.height());
    let mid = ((b.min_x + b.max_x) / 2.0, (b.min_y + b.max_y) / 2.0);
    let mut best =
        best_of(&mut grid(mid, w, h, 16)).or_else(|| best_of(&mut grid(mid, w, h, 64)))?;
    let (mut sw, mut sh) = (w / 8.0, h / 8.0);
    for _ in 0..8 {
        if let Some(better) = best_of(&mut grid(best.0, sw, sh, 6))
            && better.1 > best.1
        {
            best = better;
        }
        sw /= 3.0;
        sh /= 3.0;
    }
    Some(best.0)
}

/// A larger hole: never started at a sharp corner (the lead-in would cut into the part), but in
/// the middle of the longest straight side, or on a round hole; other starts only when a
/// neighbouring part in the hole is in the way. The lead-in is the largest quarter arc that stays
/// in the hole and keeps the pierce [`PIERCE_CLEAR`] off the finished edge, else a half arc that
/// pierces further in. `None` when neither fits.
fn hole_with_lead_in(
    part: usize,
    c: &Contour,
    room: f64,
    cut: &CutParams,
    o: &CamOptions,
    others: &Others,
) -> Option<Toolpath> {
    let clear = PIERCE_CLEAR - cut.kerf / 2.0;
    let r_max = o.lead_in.min(room);
    let open = hole_starts(c)
        .into_iter()
        .filter(|c| others.clear(&[(c.verts[0].x, c.verts[0].y)]));
    open.into_iter().find_map(|path| {
        let p = path.verts[0];
        let t = start_tangent(&path, 0);
        let te = end_tangent(&path, path.verts.len() - 1);
        let lead_in = [90.0, 180.0].iter().find_map(|&deg| {
            let mut r = r_max;
            while r >= 0.25 {
                let lead = arc_lead_in(p, t, r, deg);
                if leads_clear(&path, &lead, &[], true, clear, others) {
                    return Some(lead);
                }
                r *= 0.9;
            }
            None
        })?;
        let mut r_out = o.lead_out.min(room * 0.25);
        let lead_out = loop {
            if r_out < 0.1 {
                break vec![];
            }
            let lead = arc_lead_out(p, te, r_out);
            if leads_clear(&path, &lead_in, &lead, true, clear, others) {
                break lead;
            }
            r_out /= 2.0;
        };
        Some(Toolpath {
            part,
            kind: PathKind::Hole,
            pierce: (lead_in[0].x, lead_in[0].y),
            lead_in,
            path,
            lead_out,
            feed: cut.feed,
            thc: true,
            hole: None,
            start: Start::Pierce,
            probe: None,
            via: Vec::new(),
            around: None,
        })
    })
}

/// Start points of a hole to try, best first (see [`hole_with_lead_in`]), then the middles of
/// the other segments, longest first, and the smooth joints.
fn hole_starts(c: &Contour) -> Vec<Contour> {
    let n = c.verts.len();
    let first = if c.verts.iter().any(|v| v.b == 0.0) {
        c.starting_inside(longest(c, true), 0.5)
    } else {
        let low = (0..n)
            .min_by(|&i, &j| c.verts[i].y.total_cmp(&c.verts[j].y))
            .unwrap_or(0);
        c.starting_at(low)
    };
    let len = |i: usize| segment_length(c.verts[i], c.verts[(i + 1) % n]);
    let mut segs: Vec<usize> = (0..n).filter(|&i| len(i) > 4.0 * MIN_PIECE).collect();
    segs.sort_by(|&a, &b| len(b).total_cmp(&len(a)));
    let smooth = |i: usize| {
        let a = end_tangent(c, (i + n - 1) % n);
        let b = start_tangent(c, i);
        a.0 * b.0 + a.1 * b.1 > 1.0 - 1e-6
    };
    let mut out = vec![first];
    out.extend(
        segs.iter()
            .take(MAX_STARTS)
            .map(|&i| c.starting_inside(i, 0.5)),
    );
    out.extend(
        (0..n)
            .filter(|&i| smooth(i))
            .take(MAX_STARTS)
            .map(|i| c.starting_at(i)),
    );
    out
}

/// Index of the longest segment (only straight ones with `lines`).
fn longest(c: &Contour, lines: bool) -> usize {
    let n = c.verts.len();
    (0..n)
        .filter(|&i| !lines || c.verts[i].b == 0.0)
        .max_by(|&i, &j| {
            let l = |k: usize| segment_length(c.verts[k], c.verts[(k + 1) % n]);
            l(i).total_cmp(&l(j))
        })
        .unwrap_or(0)
}

/// The first `len` mm of the closed `path`, as an open path from its start (start vertex first).
fn overburn(path: &Contour, mut len: f64) -> Vec<Vertex> {
    let mut out = Vec::new();
    let n = path.verts.len();
    for i in 0..n {
        if len < MIN_SEGMENT {
            break;
        }
        let a = path.verts[i];
        let b = path.verts[(i + 1) % n];
        let seg = segment_length(a, b);
        if seg <= len {
            out.push(a);
            len -= seg;
            if i == n - 1 || len < MIN_SEGMENT {
                out.push(Vertex::new(b.x, b.y, 0.0));
            }
            continue;
        }
        let t = len / seg;
        let part = path.starting_inside(i, t);
        // starting_inside puts the split point first; the segment a→split is the last one.
        let split = part.verts[0];
        let first = *part.verts.last().unwrap();
        out.push(Vertex::new(a.x, a.y, first.b));
        out.push(Vertex::new(split.x, split.y, 0.0));
        len = 0.0;
    }
    out
}

/// Seconds for the whole plan, move by move as the program writes them, with acceleration
/// ([`Planner`]): rapid to the pierce, down to the probe start, probe to the surface plus the
/// switch travel, up to pierce height, pierce, plunge to cut height, cut, up to safe height.
/// The UI's job reader times the written program the same way; the arc-OK wait after M3 is not
/// counted by either.
pub fn estimate_seconds(plan: &Plan, cut: &CutParams, o: &CamOptions) -> f64 {
    let probe_from = o.probe_from();
    let mut m = Planner::new(o.machine);
    // The program starts with a rapid to safe height.
    m.line([0.0, 0.0, o.safe_z], f64::INFINITY);
    for tp in &plan.toolpaths {
        let (x, y) = tp.pierce;
        let pierce = tp.start == Start::Pierce;
        // An edge or start-hole start probes beside the start, or not at all.
        let (px, py) = if pierce {
            tp.pierce
        } else {
            tp.probe.unwrap_or(tp.pierce)
        };
        // Around the parts cut already (Entwurf M13).
        for &(wx, wy) in &tp.via {
            m.line([wx, wy, o.safe_z], f64::INFINITY);
        }
        m.line([px, py, o.safe_z], f64::INFINITY);
        m.line([px, py, probe_from.min(o.safe_z)], f64::INFINITY);
        m.sync();
        m.line([px, py, -o.probe_offset], o.probe_feed);
        // G10 L20 puts Z0 on the sheet: where the probe stopped is now -probe_offset.
        m.sync();
        if pierce {
            m.line([x, y, cut.pierce_height], f64::INFINITY);
        } else {
            if (px, py) != (x, y) {
                let lift = o.lift_after_probe(cut);
                m.line([px, py, lift], f64::INFINITY);
                m.line([x, y, lift], f64::INFINITY);
            }
            m.line([x, y, cut.cut_height], f64::INFINITY);
        }
        m.dwell(cut.pierce_delay);
        if pierce {
            m.line([x, y, cut.cut_height], o.plunge_feed);
        }
        let z = cut.cut_height;
        let segment = |m: &mut Planner, a: Vertex, b: Vertex| {
            if as_line(a, b) {
                m.line([b.x, b.y, z], tp.feed);
            } else {
                let (c, _) = arc_center(a, b);
                m.arc([b.x, b.y, z], c, a.b > 0.0, tp.feed);
            }
        };
        let start = tp.path.verts[0];
        for (i, a) in tp.lead_in.iter().enumerate() {
            segment(&mut m, *a, tp.lead_in.get(i + 1).copied().unwrap_or(start));
        }
        if tp.thc {
            m.sync(); // M62 waits for the moves before it
        }
        let n = tp.path.verts.len();
        for i in 0..n {
            segment(&mut m, tp.path.verts[i], tp.path.verts[(i + 1) % n]);
        }
        if tp.thc {
            m.sync();
        }
        for w in tp.lead_out.windows(2) {
            segment(&mut m, w[0], w[1]);
        }
        m.sync(); // M5
        m.line([m.pos[0], m.pos[1], o.safe_z], f64::INFINITY);
    }
    m.seconds()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::table::builtin;
    use crate::templates::Template;
    use std::f64::consts::PI;

    fn steel3() -> CutParams {
        builtin()
            .into_iter()
            .find(|c| c.material == "Baustahl" && c.thickness == 3.0)
            .unwrap()
    }

    /// Rapids of `tps` in this order as they will go: parts passed over, length.
    fn routed(tps: &[Toolpath], order: &[usize], cut: &CutParams, o: &CamOptions) -> (usize, f64) {
        use crate::order::Legs;
        let nodes: Vec<Node> = tps
            .iter()
            .map(|t| Node {
                pierce: rapid_to(t),
                end: t.end(),
                part: t.part,
                outline: None,
            })
            .collect();
        let obs = tps
            .iter()
            .enumerate()
            .map(|(i, t)| frees(t, o).then(|| route::Obstacle::new(i, &t.path)))
            .collect();
        let mut legs = route::Detours::new(obs, rapid_rules(tps, cut, o).unwrap());
        let mut pos = vec![0; tps.len()];
        for (k, &x) in order.iter().enumerate() {
            pos[x] = k;
        }
        (0..order.len()).fold((0, 0.0), |s, k| {
            let (over, len) =
                legs.leg(&nodes, k.checked_sub(1).map(|p| order[p]), order[k], &|x| {
                    pos[x] < k
                });
            (s.0 + over, s.1 + len)
        })
    }

    /// Fourteen parts in columns, for six gaps between the columns.
    fn tight_layouts() -> Vec<(f64, Vec<Placement>)> {
        let shapes = [
            Template::HolePlate {
                w: 120.0,
                h: 80.0,
                r: 5.0,
                hole_d: 14.0,
                inset: 20.0,
                nx: 2,
                ny: 1,
            },
            Template::Ring {
                d: 90.0,
                d_in: 40.0,
            },
            Template::Rect {
                w: 60.0,
                h: 140.0,
                r: 0.0,
            },
            Template::HolePlate {
                w: 70.0,
                h: 70.0,
                r: 0.0,
                hole_d: 10.0,
                inset: 15.0,
                nx: 2,
                ny: 2,
            },
        ];
        [6.0, 10.0, 16.0, 25.0, 40.0, 8.0]
            .into_iter()
            .enumerate()
            .map(|(n, gap)| {
                let mut parts = Vec::new();
                let mut x = 10.0;
                for k in 0..14 {
                    let t = shapes[(k * (n + 1) + k / 3) % shapes.len()].clone();
                    let sh = t.shape().unwrap();
                    let b = sh.outer.bbox();
                    let y = 10.0 + ((k * 7 + n) % 3) as f64 * 150.0;
                    parts.push(part(t, x, y));
                    if k % 3 == 2 {
                        x += b.width() + gap;
                    }
                }
                (gap, parts)
            })
            .collect()
    }

    /// Outlines start where the torch comes down off the parts cut before, when there is room, and
    /// no rapid goes over a part for it that did not before.
    #[test]
    fn outlines_start_away_from_parts_cut_before() {
        let cut = steel3();
        let o = CamOptions::default();
        let holder = o.torch_radius + cut.kerf / 2.0;
        // How far the holder is over a free part at the pierces of the outlines, summed; the
        // rapids over a part and their length.
        let look = |tps: &[Toolpath]| {
            let mut free: Vec<route::Obstacle> = Vec::new();
            let mut sum = 0.0;
            for (i, t) in tps.iter().enumerate() {
                if t.kind == PathKind::Outer {
                    sum += free
                        .iter()
                        .map(|f| holder - f.near(t.pierce, holder))
                        .fold(0.0, f64::max);
                }
                if frees(t, &o) {
                    free.push(route::Obstacle::new(i, &t.path));
                }
            }
            let order: Vec<usize> = (0..tps.len()).collect();
            (sum, routed(tps, &order, &cut, &o))
        };
        let mut gained = 0.0;
        for (gap, parts) in tight_layouts() {
            let t0 = std::time::Instant::now();
            let before = look(&plan_with(&parts, &cut, &o, true, false).toolpaths);
            let t1 = std::time::Instant::now();
            let after = plan_with(&parts, &cut, &o, true, true);
            let took = t1.elapsed();
            let now = look(&after.toolpaths);
            println!(
                "gap {gap}: over free parts {:.0} mm then {:.0} mm, rapids {:?} then {:?}, plan {:?} then {took:?}",
                before.0,
                now.0,
                before.1,
                now.1,
                t1 - t0
            );
            assert!(now.0 <= before.0 + 1e-6, "gap {gap}");
            assert!(now.1.0 <= before.1.0, "gap {gap}");
            gained += before.0 - now.0;
        }
        assert!(gained > 50.0, "{gained}");
    }

    /// The cut order weighs the rapids as they will go, round the parts cut before them: its
    /// rapids are never longer, nor pass over more parts, than in the order chosen on straight
    /// lines, and in close layouts they are shorter.
    #[test]
    fn the_order_counts_the_ways_round() {
        let cut = steel3();
        let o = CamOptions::default();
        let mut better = 0;
        for (gap, parts) in tight_layouts() {
            let mut tps = plan_with(&parts, &cut, &o, false, false).toolpaths;
            for t in &mut tps {
                t.via.clear();
                t.around = None;
            }
            let shapes: Vec<Shape> = parts.iter().map(|p| placed(&p.shape, p)).collect();
            let at = |order: &[usize]| routed(&tps, order, &cut, &o);
            let index = |done: Vec<Toolpath>| -> Vec<usize> {
                done.iter()
                    .map(|t| {
                        (0..tps.len())
                            .find(|&k| {
                                tps[k].pierce == t.pierce
                                    && tps[k].kind == t.kind
                                    && tps[k].part == t.part
                            })
                            .unwrap()
                    })
                    .collect()
            };
            let straight = index(shorter_rapids(
                tps.clone(),
                &shapes,
                &cut,
                &CamOptions {
                    rapid_clearance: 0.0,
                    ..o.clone()
                },
            ));
            let round = index(shorter_rapids(tps.clone(), &shapes, &cut, &o));
            let (s1, s2) = (at(&straight), at(&round));
            println!(
                "gap {gap}: {} paths, on straight lines {s1:?}, with the ways round {s2:?}",
                tps.len()
            );
            assert!(
                s2.0 < s1.0 || (s2.0 == s1.0 && s2.1 <= s1.1 + 1e-6),
                "{s1:?} {s2:?}"
            );
            if s2.0 < s1.0 || s2.1 < s1.1 - 1.0 {
                better += 1;
            }
        }
        assert!(better > 0);
    }

    /// The demo job of 20 mm steel (Entwurf M13): two base plates and two rings along the sheet
    /// edge, every outline started from the edge. No rapid passes over a part cut before it,
    /// none leaves the sheet further than the edge leads, and the program says where it goes
    /// round.
    #[test]
    fn rapids_go_round_parts_cut_before() {
        let cut = builtin()
            .into_iter()
            .find(|c| c.material == "Baustahl" && c.thickness == 20.0 && c.cartridge == "Standard")
            .unwrap();
        assert!(cut.edge_start);
        let plate = Template::HolePlate {
            w: 300.0,
            h: 160.0,
            r: 10.0,
            hole_d: 30.0,
            inset: 60.0,
            nx: 2,
            ny: 1,
        };
        let ring = Template::Ring {
            d: 220.0,
            d_in: 80.0,
        };
        let parts = [
            part(plate.clone(), 10.0, 10.0),
            part(plate, 320.0, 10.0),
            part(ring.clone(), 630.0, 10.0),
            part(ring, 860.0, 10.0),
        ];
        let o = CamOptions {
            sheet: Some(vec![
                (0.0, 0.0),
                (1500.0, 0.0),
                (1500.0, 1000.0),
                (0.0, 1000.0),
            ]),
            ..CamOptions::default()
        };
        let plan = plan(&parts, &cut, &o);
        let tps = &plan.toolpaths;
        let around = tps.iter().filter(|t| !t.via.is_empty()).count();
        assert!(around >= 3, "{around} rapids go round");
        for i in 1..tps.len() {
            let to = if tps[i].start == Start::Pierce {
                tps[i].pierce
            } else {
                tps[i].probe.unwrap_or(tps[i].pierce)
            };
            let mut way = vec![tps[i - 1].end()];
            way.extend(&tps[i].via);
            way.push(to);
            for w in way.windows(2) {
                let n = ((w[0].0 - w[1].0).hypot(w[0].1 - w[1].1) / 0.5)
                    .ceil()
                    .max(1.0) as usize;
                for k in 0..=n {
                    let t = k as f64 / n as f64;
                    let p = (
                        w[0].0 + (w[1].0 - w[0].0) * t,
                        w[0].1 + (w[1].1 - w[0].1) * t,
                    );
                    assert!(p.1 >= -1e-6, "rapid to {} leaves the sheet at {p:?}", i + 1);
                    for (j, cutp) in tps[..i]
                        .iter()
                        .enumerate()
                        .filter(|(_, t)| t.kind == PathKind::Outer)
                    {
                        let d = route::Obstacle::new(j, &cutp.path);
                        let end = (p.0 - way[0].0).hypot(p.1 - way[0].1) < 0.6;
                        assert!(
                            end || d.dist_for_test(p) >= 1.0,
                            "rapid to contour {} over contour {} at {p:?}",
                            i + 1,
                            j + 1
                        );
                    }
                }
            }
        }
        let g = crate::gcode::program("Demo", &plan, &cut, &o).unwrap();
        assert!(
            g.contains("um Kontur 3 herum") || g.contains("aus Kontur 3 heraus"),
            "{g}"
        );
        assert!(g.contains("(Eilgaenge: um geschnittene Teile, Luft 10 mm)"));
        // Without air the rapids are straight as before.
        let straight = plan_with(
            &parts,
            &cut,
            &CamOptions {
                rapid_clearance: 0.0,
                ..o.clone()
            },
            true,
            true,
        );
        assert!(straight.toolpaths.iter().all(|t| t.via.is_empty()));
        let off = CamOptions {
            rapid_clearance: 0.0,
            ..o.clone()
        };
        let g = crate::gcode::program("Demo", &straight, &cut, &off).unwrap();
        assert!(g.contains("(Eilgaenge: gerade, Luft 0)"));
    }

    fn part(t: Template, x: f64, y: f64) -> Placement {
        Placement {
            shape: t.shape().unwrap(),
            x,
            y,
            rot: 0.0,
            name: String::new(),
        }
    }

    fn square(x: f64, y: f64, a: f64) -> Contour {
        Contour {
            verts: vec![
                Vertex::new(x, y, 0.0),
                Vertex::new(x + a, y, 0.0),
                Vertex::new(x + a, y + a, 0.0),
                Vertex::new(x, y + a, 0.0),
            ],
        }
    }

    #[test]
    fn square_hole_starts_on_a_side_with_the_pierce_in_the_hole() {
        let cut = steel3();
        let o = CamOptions::default();
        let shape = Shape {
            outer: square(0.0, 0.0, 100.0),
            holes: vec![square(40.0, 40.0, 20.0)],
        };
        let p = plan(
            &[Placement {
                shape,
                x: 10.0,
                y: 10.0,
                rot: 0.0,
                name: String::new(),
            }],
            &cut,
            &o,
        );
        let hole = p
            .toolpaths
            .iter()
            .find(|t| t.kind == PathKind::Hole)
            .unwrap();
        let (px, py) = hole.pierce;
        // Hole wall at 50..70; the pierce well inside it, not near a corner.
        let wall = (px - 50.0).min(70.0 - px).min(py - 50.0).min(70.0 - py);
        assert!(
            wall >= PIERCE_CLEAR,
            "pierce {px},{py} only {wall} from the wall"
        );
        let s = hole.path.verts[0];
        let corner = [(50.0, 50.0), (70.0, 50.0), (70.0, 70.0), (50.0, 70.0)]
            .iter()
            .map(|c| (s.x - c.0).hypot(s.y - c.1))
            .fold(f64::INFINITY, f64::min);
        assert!(corner > 5.0, "hole starts near a corner: {s:?}");
        let end = *hole.lead_out.last().unwrap();
        assert!(end.x > 50.0 && end.x < 70.0 && end.y > 50.0 && end.y < 70.0);
    }

    #[test]
    fn outline_never_starts_at_an_inner_corner() {
        let cut = steel3();
        let o = CamOptions::default();
        // L-shape; the inner corner at (40, 40) is nearest to a point in the notch.
        let l = Contour {
            verts: vec![
                Vertex::new(0.0, 0.0, 0.0),
                Vertex::new(100.0, 0.0, 0.0),
                Vertex::new(100.0, 40.0, 0.0),
                Vertex::new(40.0, 40.0, 0.0),
                Vertex::new(40.0, 100.0, 0.0),
                Vertex::new(0.0, 100.0, 0.0),
            ],
        };
        let Offset::Done(mut grown) = kerf_offset(&l, -cut.kerf / 2.0) else {
            panic!("offset");
        };
        let cw = grown.swap_remove(0).reversed();
        let (tp, _) = outer_path(0, &cw, (60.0, 60.0), &cut, &o, &Others::default());
        let (px, py) = tp.pierce;
        assert!(!l.contains(px, py), "pierce {px},{py} lies in the part");
        let s = tp.path.verts[0];
        assert!(
            (s.x - 40.7).hypot(s.y - 40.7) > 1.0,
            "starts at the inner corner"
        );
    }

    #[test]
    fn holes_first_then_outline_with_kerf_outside() {
        let cut = steel3();
        let p = plan(
            &[part(
                Template::Ring {
                    d: 100.0,
                    d_in: 40.0,
                },
                10.0,
                10.0,
            )],
            &cut,
            &CamOptions::default(),
        );
        assert!(p.warnings.is_empty());
        assert_eq!(p.toolpaths.len(), 2);
        let (hole, outer) = (&p.toolpaths[0], &p.toolpaths[1]);
        assert_eq!(hole.kind, PathKind::Hole);
        assert!(
            hole.path.is_ccw() && !outer.path.is_ccw(),
            "holes CCW, outline CW"
        );
        let k = cut.kerf / 2.0;
        // Hole shrinks by half the kerf, outline grows by it.
        assert!((hole.path.area().abs() - PI * (20.0 - k).powi(2)).abs() < 1e-6);
        assert!((outer.path.area().abs() - PI * (50.0 + k).powi(2)).abs() < 1e-6);
        // The lead-in of the outline starts outside the part, the hole's inside the hole.
        let centre = (60.0, 60.0);
        let dist = |q: (f64, f64)| (q.0 - centre.0).hypot(q.1 - centre.1);
        assert!(dist(outer.pierce) > 50.0 + k);
        assert!(dist(hole.pierce) < 20.0 - k);
    }

    #[test]
    fn small_holes_pierce_in_the_middle_without_thc() {
        let cut = steel3();
        // 6 mm hole in 3 mm sheet: below 2.5 × thickness.
        let f = Template::HolePlate {
            w: 60.0,
            h: 40.0,
            r: 0.0,
            hole_d: 6.0,
            inset: 10.0,
            nx: 2,
            ny: 1,
        };
        let p = plan(&[part(f, 0.0, 0.0)], &cut, &CamOptions::default());
        let small: Vec<_> = p
            .toolpaths
            .iter()
            .filter(|t| t.kind == PathKind::SmallHole)
            .collect();
        assert_eq!(small.len(), 2);
        for s in small {
            assert!(!s.thc && s.feed < cut.feed);
            assert!((s.pierce.1 - 20.0).abs() < 1e-9, "pierced in the middle");
            assert!(s.lead_out.len() >= 2, "overburn");
        }
    }

    #[test]
    fn warns_about_holes_smaller_than_the_kerf() {
        let cut = steel3();
        let f = Template::HolePlate {
            w: 60.0,
            h: 40.0,
            r: 0.0,
            hole_d: 0.5,
            inset: 10.0,
            nx: 1,
            ny: 1,
        };
        let p = plan(&[part(f.clone(), 0.0, 0.0)], &cut, &CamOptions::default());
        assert_eq!(p.warnings.len(), 1);
        assert_eq!(p.toolpaths.len(), 1);
        assert_eq!(
            p.warnings[0],
            "Teil 1: Loch 1 ist kleiner als die Fuge und wird nicht geschnitten"
        );
        // In the program's language.
        let en = CamOptions {
            lang: Lang::En,
            ..CamOptions::default()
        };
        let p = plan(&[part(f, 0.0, 0.0)], &cut, &en);
        assert_eq!(
            p.warnings,
            ["Part 1: hole 1 is smaller than the kerf and is not cut"]
        );
        assert_eq!(p.parts, ["Part 1"]);
    }

    #[test]
    fn lead_in_ends_tangent() {
        let cut = steel3();
        let p = plan(
            &[part(
                Template::Rect {
                    w: 50.0,
                    h: 30.0,
                    r: 0.0,
                },
                0.0,
                0.0,
            )],
            &cut,
            &CamOptions::default(),
        );
        let o = &p.toolpaths[0];
        let li = o.lead_in[0];
        let start = o.path.verts[0];
        // Quarter arc from the pierce point: chord = r·√2.
        assert!(((li.x - start.x).hypot(li.y - start.y) - 4.0 * 2f64.sqrt()).abs() < 1e-9);
        let est = estimate_seconds(&p, &cut, &CamOptions::default());
        assert!(est > 2.0 && est < 20.0, "{est}");
    }

    #[test]
    fn overburn_walks_along_the_path() {
        let c = Contour::circle(0.0, 0.0, 10.0).reversed().with_ccw(true);
        let ob = overburn(&c, 5.0);
        assert_eq!(ob.len(), 2);
        let len = segment_length(ob[0], ob[1]);
        assert!((len - 5.0).abs() < 1e-9, "{len}");
    }

    /// Rapids from the zero to every pierce (mm).
    fn rapids(p: &Plan) -> f64 {
        let mut at = (0.0, 0.0);
        let mut sum = 0.0;
        for t in &p.toolpaths {
            sum += (t.pierce.0 - at.0).hypot(t.pierce.1 - at.1);
            at = t.end();
        }
        sum
    }

    #[test]
    fn improved_order_never_has_longer_rapids() {
        use crate::nest::{Sheet, arrange};
        let cut = steel3();
        let o = CamOptions::default();
        let kinds = [
            Template::Rect {
                w: 120.0,
                h: 60.0,
                r: 5.0,
            },
            Template::Circle { d: 70.0 },
            Template::Ring {
                d: 110.0,
                d_in: 60.0,
            },
            Template::Flange {
                d: 180.0,
                d_in: 60.0,
                n: 6,
                pcd: 135.0,
                hole_d: 12.0,
            },
            Template::HolePlate {
                w: 160.0,
                h: 100.0,
                r: 4.0,
                hole_d: 10.0,
                inset: 20.0,
                nx: 3,
                ny: 2,
            },
            Template::Gusset {
                a: 120.0,
                b: 90.0,
                c: 15.0,
            },
            Template::Slot { l: 140.0, w: 30.0 },
        ];
        let (mut before, mut after) = (0.0, 0.0);
        for count in [5usize, 12, 25, 50] {
            let shapes: Vec<(Shape, String)> = (0..count)
                .map(|i| {
                    (
                        kinds[(i * 5 + count) % kinds.len()].shape().unwrap(),
                        format!("T{i}"),
                    )
                })
                .collect();
            let sheet = Sheet {
                w: 3000.0,
                h: 1500.0,
                margin: 10.0,
                gap: 10.0,
            };
            let (parts, _) = arrange(&shapes, &sheet, true);
            let greedy = plan_with(&parts, &cut, &o, false, false);
            let better = plan(&parts, &cut, &o);
            assert_eq!(greedy.toolpaths.len(), better.toolpaths.len());
            assert!(rapids(&better) <= rapids(&greedy) + 1e-6, "{count} parts");
            before += rapids(&greedy);
            after += rapids(&better);
        }
        println!("rapids: {before:.0} mm before, {after:.0} mm after");
    }

    #[test]
    fn holes_only_cuts_the_holes_inside_and_never_the_outline() {
        let cut = steel3();
        // Four holes Ø 12 in a row, the reference (work zero) 25/20 from the first one; the
        // outline is only the drawing's extent.
        let holes: Vec<Contour> = (0..4)
            .map(|i| Contour::circle(25.0 + 50.0 * f64::from(i), 20.0, 6.0))
            .collect();
        let shape = Shape {
            outer: square(0.0, 0.0, 200.0),
            holes: holes.clone(),
        };
        let p = Placement {
            shape,
            x: 0.0,
            y: 0.0,
            rot: 0.0,
            name: "Lochbild".into(),
        };
        let o = CamOptions {
            holes_only: true,
            ..CamOptions::default()
        };
        let plan = plan(std::slice::from_ref(&p), &cut, &o);
        assert_eq!(plan.toolpaths.len(), 4);
        assert!(plan.toolpaths.iter().all(|t| t.kind != PathKind::Outer));
        // Kerf inside: every path lies within its hole, pierce included.
        for t in &plan.toolpaths {
            let h = &holes[t.hole.unwrap()];
            assert!(t.path.verts.iter().all(|v| h.contains(v.x, v.y)));
            assert!(h.contains(t.pierce.0, t.pierce.1));
        }
        // From the work zero onwards, nearest first.
        let order: Vec<usize> = plan.toolpaths.iter().map(|t| t.hole.unwrap()).collect();
        assert_eq!(order, [0, 1, 2, 3]);
        // Without the flag the same drawing is a part with its outline.
        let whole = super::plan(&[p], &cut, &CamOptions::default());
        assert_eq!(whole.toolpaths.len(), 5);
    }
}
