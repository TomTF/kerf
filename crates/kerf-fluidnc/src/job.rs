//! Streams a job over the connection: each line waits for its `ok` before the next goes out.
//!
//! This is the fallback while the controller's SD card is not usable (Hardware-ToDo H1): a Wi-Fi
//! drop stops the job. One line in flight is slower than character counting, but it cannot
//! overrun the controller's receive buffer and every `error:N` belongs to a known line.
//!
//! On `error:N`, on missed messages and on cancel the job sends a reset, so the torch goes
//! off and nothing keeps moving on half a program. A feed hold would leave the torch burning.
//!
//! The controller may report the alarm state without an `ALARM:` line; such a status ends the
//! job as well, so it never waits for an `ok` that will not come. Nor does a line whose answer
//! got lost or was not understood: the controller idles while the job waits (`ACK_IDLE`).

use crate::client::{Connection, Event};
use crate::message::Message;
use crate::probe::{self, Contact};
use crate::realtime::Realtime;
use crate::status::{MachineState, MachineStatus};
use kerf_i18n::pick;
use serde::Serialize;
use std::time::Duration;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::watch;
use tokio::time::Instant;

/// Idle reports in a row after the last `ok` before the job counts as done. The first one may
/// still be from before the planner started the last moves.
const IDLE_REPORTS: u32 = 2;

/// After a cancel, a line may still sit in the outgoing queue behind the first reset; a second
/// reset after this delay catches it.
const SECOND_RESET: Duration = Duration::from_millis(150);

/// Longest time the controller may stand idle while a streamed line waits for its answer. While
/// the planner is full the machine runs; idle and waiting only happens for M3 (the Corgi waits up
/// to 3 s for arc OK, `arc_wait_ms`) and for a dwell, whose time is added. Longer means the
/// answer was lost or not understood.
const ACK_IDLE: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Lines the controller has accepted.
    pub acked: usize,
    pub total: usize,
}

/// With ohmic sensing: the longest a machine at rest is waited for to move off the contact.
const AT_CONTACT: Duration = Duration::from_millis(500);

/// What a running job tells.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum Step {
    Progress(Progress),
    /// With ohmic sensing: the contact that stopped the probe in line `index`.
    Probed {
        index: usize,
        by: Contact,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum JobEnd {
    /// All lines accepted and the machine is idle again.
    Done,
    /// The controller rejected line `index` (0-based in the sent lines); a reset was sent.
    /// SD job: exact when the controller names the line; otherwise the first line not known to
    /// be done, so the rejected one is this or a later one.
    #[serde(rename_all = "camelCase")]
    Rejected { index: usize, code: u16 },
    /// `code` 0: the status reported the alarm state without an alarm number.
    Alarm { code: u16 },
    /// With ohmic sensing: after the probe in line `index` the inputs did not tell which contact
    /// stopped it, so the height of the sheet is not known. The machine stands, torch off.
    #[serde(rename_all = "camelCase")]
    NoContact { index: usize },
    /// Stopped by the caller; the job sent a reset.
    Cancelled,
    /// Connection lost, or status messages were missed so the job cannot be followed safely.
    Lost { reason: String },
    /// SD job: the connection is gone, but the controller keeps running the file.
    Detached { reason: String },
}

/// File name of Kerf's job on the SD card; each job overwrites the last.
pub const SD_FILE: &str = "kerf-job.nc";
/// Longest wait for the answer to `$SD/Run`.
const SD_START_ANSWER: Duration = Duration::from_secs(5);
/// A job so short that no report showed the `SD:` field counts as done after this.
const SD_SHORT_JOB: Duration = Duration::from_secs(3);

/// Uploads `lines` to the SD card and runs the file there. The controller reads the file itself,
/// so a Wi-Fi drop does not stop the cut ([`JobEnd::Detached`]). Progress comes from the `SD:`
/// field of the status reports (bytes read), mapped back to line numbers.
pub async fn run_sd(
    conn: &Connection,
    http_host: &str,
    lines: &[String],
    cancel: watch::Receiver<bool>,
    on_progress: impl FnMut(Progress),
) -> JobEnd {
    let (end, started) = sd(conn, http_host, lines, cancel, on_progress).await;
    // Once `$SD/Run` went out, the file may be running: every end but a finished job (or a lost
    // link, where nothing can be sent) resets, so no queued move runs on with the torch on.
    let running = started && !matches!(end, JobEnd::Done | JobEnd::Detached { .. });
    if running || end == JobEnd::Cancelled {
        let _ = conn.realtime(Realtime::Reset);
        tokio::time::sleep(SECOND_RESET).await;
        let _ = conn.realtime(Realtime::Reset);
    }
    end
}

async fn sd(
    conn: &Connection,
    http_host: &str,
    lines: &[String],
    cancel: watch::Receiver<bool>,
    mut on_progress: impl FnMut(Progress),
) -> (JobEnd, bool) {
    let mut text = lines.join("\n");
    text.push('\n');
    // Byte offset at the end of each line, to turn the percentage into a line count.
    let mut ends = Vec::with_capacity(lines.len());
    let mut at = 0usize;
    for l in lines {
        at += l.len() + 1;
        ends.push(at);
    }

    if let Err(e) = crate::http::upload_sd(http_host, SD_FILE, text.as_bytes()).await {
        let end = JobEnd::Lost {
            reason: pick(
                format!("Hochladen auf die SD-Karte fehlgeschlagen: {e}"),
                format!("Upload to the SD card failed: {e}"),
            ),
        };
        return (end, false);
    }
    if *cancel.borrow() {
        return (JobEnd::Cancelled, false);
    }
    (
        follow(conn, lines.len(), &ends, at, cancel, &mut on_progress).await,
        true,
    )
}

/// Starts the uploaded file and follows it until it ends.
async fn follow(
    conn: &Connection,
    total: usize,
    ends: &[usize],
    at: usize,
    mut cancel: watch::Receiver<bool>,
    on_progress: &mut impl FnMut(Progress),
) -> JobEnd {
    let mut rx = conn.subscribe();
    let mut closed = conn.closed();
    if let Err(e) = conn.send_line(&format!("$SD/Run=/{SD_FILE}")).await {
        return JobEnd::Lost {
            reason: e.to_string(),
        };
    }
    let answer = tokio::time::timeout(SD_START_ANSWER, async {
        loop {
            match rx.recv().await {
                Ok(Event::Message(Message::Ok)) => return Ok(()),
                Ok(Event::Message(Message::Error(code))) => return Err(code),
                Ok(_) | Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => return Err(0),
            }
        }
    })
    .await;
    match answer {
        Ok(Ok(())) => {}
        Ok(Err(code)) => return JobEnd::Rejected { index: 0, code },
        Err(_) => {
            return JobEnd::Lost {
                reason: pick(
                    "Steuerung hat den Start von der SD-Karte nicht bestätigt",
                    "The controller did not confirm the start from the SD card",
                )
                .into(),
            };
        }
    }

    let started = tokio::time::Instant::now();
    let mut seen = false;
    let mut idle = 0;
    let mut acked = 0;
    loop {
        tokio::select! {
            ev = rx.recv() => match ev {
                Ok(Event::Message(Message::Status(s))) => {
                    if s.state == MachineState::Alarm {
                        return JobEnd::Alarm { code: 0 };
                    }
                    if let Some(sd) = &s.sd {
                        seen = true;
                        idle = 0;
                        let line = sd_lines_done(ends, at, sd.percent);
                        if line != acked {
                            acked = line;
                            on_progress(Progress { acked, total });
                        }
                    } else if s.state == MachineState::Idle && (seen || started.elapsed() > SD_SHORT_JOB) {
                        idle += 1;
                        if idle >= IDLE_REPORTS {
                            on_progress(Progress { acked: total, total });
                            return JobEnd::Done;
                        }
                    } else {
                        idle = 0;
                    }
                }
                Ok(Event::Message(Message::Alarm(code))) => return JobEnd::Alarm { code },
                // The file stops at a line the controller rejects.
                Ok(Event::Message(Message::Error(code))) => return JobEnd::Rejected { index: acked.min(total.saturating_sub(1)), code },
                Ok(Event::Message(Message::Info(text))) => {
                    if let Some((code, line)) = file_error(&text) {
                        let index = line.saturating_sub(1).min(total.saturating_sub(1));
                        return JobEnd::Rejected { index, code };
                    }
                }
                Ok(_) => {}
                // The controller runs the file on its own; a missed report changes nothing.
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => return JobEnd::Detached { reason: connection_lost() },
            },
            reason = closed.wait_for(Option::is_some) => {
                let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                return JobEnd::Detached { reason };
            }
            _ = cancel.wait_for(|c| *c) => return JobEnd::Cancelled,
        }
    }
}

/// FluidNC's message when a file job stops at a line (`InputFile::ack`):
/// `[MSG:ERR: 22 (Undefined feed rate) in /sd/kerf-job.nc at line 3]` → (22, 3). The wording is
/// from FluidNC's source as known, not yet seen on the Corgi, so this reads it loosely: the job
/// file's name, a number first (maybe after `Error:`), `at line` and a number last.
fn file_error(text: &str) -> Option<(u16, usize)> {
    let rest = text.strip_prefix("ERR:")?.trim_start();
    if !rest.contains(SD_FILE) {
        return None;
    }
    let (head, line) = rest.rsplit_once("at line")?;
    let line = line.trim_start_matches(':').trim().parse().ok()?;
    let head = match head.get(..6) {
        Some(p) if p.eq_ignore_ascii_case("error:") => &head[6..],
        _ => head,
    }
    .trim_start();
    let digits = head
        .find(|c: char| !c.is_ascii_digit())
        .unwrap_or(head.len());
    Some((head[..digits].parse().unwrap_or(0), line))
}

/// Step of the `SD:` percentage FluidNC reports (two decimals); it may be rounded up by that much.
const SD_PERCENT_STEP: f64 = 0.01;

/// Lines of the SD file surely done once the controller reports `percent` of it read.
///
/// FluidNC reads a line, then runs it; M3, M5 and G4 wait there until the planner is empty. So
/// the last line read may still be waiting: only the lines before it count. A contour is thus
/// done once the line after its M5 was read. When in doubt this counts a line too few, never one
/// too many, so a resume starts one contour early rather than skipping the rest of one.
fn sd_lines_done(ends: &[usize], size: usize, percent: f64) -> usize {
    let pct = (percent.clamp(0.0, 100.0) - SD_PERCENT_STEP).max(0.0);
    let read = pct / 100.0 * size as f64;
    ends.partition_point(|&e| e as f64 <= read)
        .saturating_sub(1)
}

/// Sends `lines` one by one. `cancel` set to `true` stops sending and resets the machine.
///
/// `ohmic`: the machine has ohmic sensing. After each probe of Kerf the contact that stopped it
/// decides on the height (see [`crate::probe`]). Without, every line goes out as it is.
pub async fn stream(
    conn: &Connection,
    lines: &[String],
    ohmic: bool,
    cancel: watch::Receiver<bool>,
    on_step: impl FnMut(Step),
) -> JobEnd {
    let end = run(conn, lines, ohmic, cancel, on_step).await;
    if end == JobEnd::Cancelled {
        let _ = conn.realtime(Realtime::Reset);
        tokio::time::sleep(SECOND_RESET).await;
        let _ = conn.realtime(Realtime::Reset);
    }
    end
}

async fn run(
    conn: &Connection,
    lines: &[String],
    ohmic: bool,
    mut cancel: watch::Receiver<bool>,
    mut on_step: impl FnMut(Step),
) -> JobEnd {
    let mut rx = conn.subscribe();
    let mut closed = conn.closed();
    let total = lines.len();
    // A probe under way: how the machine stood pressed on the sheet.
    let mut pressed: Option<MachineStatus> = None;
    // The contact, until the height is set.
    let mut by: Option<Contact> = None;

    for (index, line) in lines.iter().enumerate() {
        if *cancel.borrow() {
            return JobEnd::Cancelled;
        }
        let line = by
            .take()
            .map_or(line.as_str(), |by| probe::height_line(line, by));
        if let Err(e) = conn.send_line(line).await {
            return JobEnd::Lost {
                reason: e.to_string(),
            };
        }
        if *cancel.borrow() {
            return JobEnd::Cancelled;
        }
        let patience = ACK_IDLE + Duration::from_secs_f64(dwell_secs(line));
        let mut idle_since: Option<Instant> = None;
        loop {
            tokio::select! {
                ev = rx.recv() => match ev {
                    Ok(Event::Message(Message::Ok)) => break,
                    Ok(Event::Message(Message::Error(code))) => {
                        let _ = conn.realtime(Realtime::Reset);
                        return JobEnd::Rejected { index, code };
                    }
                    Ok(Event::Message(Message::Alarm(code))) => return JobEnd::Alarm { code },
                    Ok(Event::Message(Message::Status(s))) => match s.state {
                        MachineState::Alarm => return JobEnd::Alarm { code: 0 },
                        MachineState::Idle => {
                            if idle_since.get_or_insert_with(Instant::now).elapsed() > patience {
                                let _ = conn.realtime(Realtime::Reset);
                                return JobEnd::Lost {
                                    reason: pick(
                                        format!("Steuerung hat Zeile {} nicht bestätigt, Maschine zurückgesetzt", index + 1),
                                        format!("The controller did not confirm line {}, machine reset", index + 1),
                                    ),
                                };
                            }
                        }
                        _ => idle_since = None,
                    },
                    Ok(_) => {}
                    Err(RecvError::Lagged(n)) => return lost(conn, n),
                    Err(RecvError::Closed) => return JobEnd::Lost { reason: connection_lost() },
                },
                reason = closed.wait_for(Option::is_some) => {
                    let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                    return JobEnd::Lost { reason };
                }
                _ = cancel.wait_for(|c| *c) => return JobEnd::Cancelled,
            }
        }
        on_step(Step::Progress(Progress {
            acked: index + 1,
            total,
        }));
        if !ohmic {
            continue;
        }
        if let Some(on_sheet) = pressed.take() {
            let from = on_sheet.mpos.map(|p| p.z);
            let back = match at_rest(conn, &mut rx, &mut closed, &mut cancel, from).await {
                Ok(s) => s,
                Err(end) => return end,
            };
            let index = index - 1;
            by = probe::contact(on_sheet.pins, back.pins);
            match by {
                Some(by) => on_step(Step::Probed { index, by }),
                None => return JobEnd::NoContact { index },
            }
        } else if probe::is_probe(lines, index) {
            pressed = match at_rest(conn, &mut rx, &mut closed, &mut cancel, None).await {
                Ok(s) => Some(s),
                Err(end) => return end,
            };
        }
    }

    // Everything is in the planner; the job is done when the machine is idle again.
    let mut idle = 0;
    loop {
        tokio::select! {
            ev = rx.recv() => match ev {
                Ok(Event::Message(Message::Status(s))) => match s.state {
                    MachineState::Idle => {
                        idle += 1;
                        if idle >= IDLE_REPORTS {
                            return JobEnd::Done;
                        }
                    }
                    MachineState::Alarm => return JobEnd::Alarm { code: 0 },
                    _ => idle = 0,
                },
                Ok(Event::Message(Message::Alarm(code))) => return JobEnd::Alarm { code },
                Ok(_) => {}
                Err(RecvError::Lagged(_)) => {} // only waiting for a status, a newer one follows
                Err(RecvError::Closed) => return JobEnd::Lost { reason: connection_lost() },
            },
            reason = closed.wait_for(Option::is_some) => {
                let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                return JobEnd::Lost { reason };
            }
            _ = cancel.wait_for(|c| *c) => return JobEnd::Cancelled,
        }
    }
}

/// The report of the machine at rest, asked for now. A move was accepted, not made, when its `ok`
/// comes: with `from`, the Z it started at, a report from there counts only after [`AT_CONTACT`].
async fn at_rest(
    conn: &Connection,
    rx: &mut Receiver<Event>,
    closed: &mut watch::Receiver<Option<String>>,
    cancel: &mut watch::Receiver<bool>,
    from: Option<f64>,
) -> Result<MachineStatus, JobEnd> {
    let _ = conn.realtime(Realtime::StatusReport);
    let mut idle_since: Option<Instant> = None;
    loop {
        tokio::select! {
            ev = rx.recv() => match ev {
                Ok(Event::Message(Message::Status(s))) => match s.state {
                    MachineState::Alarm => return Err(JobEnd::Alarm { code: 0 }),
                    MachineState::Idle => {
                        let since = idle_since.get_or_insert_with(Instant::now).elapsed();
                        let still = matches!((from, s.mpos), (Some(z), Some(at)) if (at.z - z).abs() < 0.005);
                        if !still || since > AT_CONTACT {
                            return Ok(s);
                        }
                    }
                    _ => idle_since = None,
                },
                Ok(Event::Message(Message::Alarm(code))) => return Err(JobEnd::Alarm { code }),
                Ok(_) => {}
                Err(RecvError::Lagged(n)) => return Err(lost(conn, n)),
                Err(RecvError::Closed) => return Err(JobEnd::Lost { reason: connection_lost() }),
            },
            reason = closed.wait_for(Option::is_some) => {
                let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                return Err(JobEnd::Lost { reason });
            }
            _ = cancel.wait_for(|c| *c) => return Err(JobEnd::Cancelled),
        }
    }
}

/// Seconds of a `G4 P…` dwell in `line`, else 0.
fn dwell_secs(line: &str) -> f64 {
    let words = words(line);
    let has_g4 = words
        .iter()
        .any(|(l, v)| *l == 'G' && v.parse::<f64>() == Ok(4.0));
    words
        .iter()
        .find(|(l, _)| has_g4 && *l == 'P')
        .and_then(|(_, v)| v.parse::<f64>().ok())
        .filter(|s| s.is_finite())
        .map_or(0.0, |s| s.max(0.0))
}

/// Letter and number text of each G-code word (comments are already gone).
fn words(line: &str) -> Vec<(char, String)> {
    let mut out: Vec<(char, String)> = Vec::new();
    for c in line.chars().filter(|c| !c.is_whitespace()) {
        if c.is_ascii_alphabetic() {
            out.push((c.to_ascii_uppercase(), String::new()));
        } else if let Some((_, num)) = out.last_mut() {
            num.push(c);
        }
    }
    out
}

/// An `ok` may have been among the missed messages; stop rather than guess. A reset, not a
/// feed hold: a hold would leave the torch burning on the spot.
fn lost(conn: &Connection, missed: u64) -> JobEnd {
    let _ = conn.realtime(Realtime::Reset);
    JobEnd::Lost {
        reason: pick(
            format!("{missed} Meldungen verpasst, Maschine zurückgesetzt"),
            format!("{missed} messages missed, machine reset"),
        ),
    }
}

fn connection_lost() -> String {
    pick("Verbindung getrennt", "Connection lost").into()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Byte ends of `lines` as `sd` uploads them (one `\n` after each).
    fn ends(lines: &[&str]) -> (Vec<usize>, usize) {
        let mut at = 0;
        let ends = lines
            .iter()
            .map(|l| {
                at += l.len() + 1;
                at
            })
            .collect();
        (ends, at)
    }

    /// Percent FluidNC reports once `bytes` are read, rounded up to its two decimals.
    fn reported(bytes: usize, size: usize) -> f64 {
        (bytes as f64 / size as f64 * 10_000.0).ceil() / 100.0
    }

    /// A small hole: every move fits in the planner, so its M5 waits until all of it is cut.
    const HOLE: [&str; 12] = [
        "G90 G21 G17 G94 G54",
        "G0 X25 Y20",
        "M3 S1000",
        "G4 P0.5",
        "G1 Z1.5 F500",
        "G2 X25 Y20 I0 J5 F2500",
        "M5",
        "G0 Z15",
        "G0 X-2 Y0",
        "M3 S1000",
        "G1 X50 Y0 F2500",
        "M5",
    ];
    const M5: usize = 6;

    #[test]
    fn the_m5_counts_only_once_the_next_line_was_read() {
        let (ends, size) = ends(&HOLE);
        // M5 read in full: it may still wait for the planner (the hole is being cut).
        assert!(sd_lines_done(&ends, size, reported(ends[M5], size)) <= M5);
        // A little into the next line: still not.
        assert!(sd_lines_done(&ends, size, reported(ends[M5] + 2, size)) <= M5);
        // The next line read in full: the M5 ran, the hole is cut.
        let after = reported(ends[M5 + 1], size) + SD_PERCENT_STEP;
        assert_eq!(sd_lines_done(&ends, size, after), M5 + 1);
    }

    /// The same table as `sdLinesDone like kerf-fluidnc` in `ui/src/lib/job/run.test.ts`: both
    /// sides turn the SD percentage into lines and must agree.
    #[test]
    fn gives_the_same_counts_as_the_ui() {
        let (ends, size) = ends(&HOLE);
        assert_eq!(size, 132);
        let table = [
            (0.0, 0),
            (10.0, 0),
            (23.49, 0),
            (23.5, 1),
            (30.31, 1),
            (30.32, 2),
            (50.0, 4),
            (63.64, 4),
            (63.65, 5),
            (65.91, 5),
            (65.92, 6),
            (75.0, 7),
            (97.73, 9),
            (97.74, 10),
            (100.0, 10),
            (150.0, 10),
            (-5.0, 0),
        ];
        for (pct, lines) in table {
            assert_eq!(sd_lines_done(&ends, size, pct), lines, "{pct} %");
        }
    }

    #[test]
    fn reads_file_job_errors() {
        assert_eq!(
            file_error("ERR: 22 (Undefined feed rate) in /sd/kerf-job.nc at line 3"),
            Some((22, 3))
        );
        assert_eq!(
            file_error("ERR: Error:33 in /sd/kerf-job.nc at line: 12"),
            Some((33, 12))
        );
        assert_eq!(file_error("ERR: 22 in /sd/other.nc at line 3"), None);
        assert_eq!(file_error("INFO: /sd/kerf-job.nc file job succeeded"), None);
    }

    #[test]
    fn dwell_time_of_a_line() {
        assert_eq!(dwell_secs("G4 P0.5"), 0.5);
        assert_eq!(dwell_secs("g4p2"), 2.0);
        assert_eq!(dwell_secs("G1 X5 P3"), 0.0);
        assert_eq!(dwell_secs("G40 P3"), 0.0);
        assert_eq!(dwell_secs("M3 S1000"), 0.0);
    }

    #[test]
    fn never_counts_more_than_was_read() {
        let (ends, size) = ends(&HOLE);
        for bytes in 0..=size {
            let done = sd_lines_done(&ends, size, reported(bytes, size));
            let read = ends.partition_point(|&e| e <= bytes);
            assert!(
                done < read.max(1),
                "{bytes} bytes: {done} done, {read} read"
            );
        }
        assert_eq!(sd_lines_done(&ends, size, 0.0), 0);
        // Even at 100 % the last lines may still run; the end of the job comes from the idle state.
        assert_eq!(sd_lines_done(&ends, size, 150.0), HOLE.len() - 2);
    }
}
