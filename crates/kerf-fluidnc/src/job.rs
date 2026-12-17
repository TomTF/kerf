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
//! job as well, so it never waits for an `ok` that will not come.

use crate::client::{Connection, Event};
use crate::message::Message;
use crate::realtime::Realtime;
use crate::status::MachineState;
use serde::Serialize;
use std::time::Duration;
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::watch;

/// Idle reports in a row after the last `ok` before the job counts as done. The first one may
/// still be from before the planner started the last moves.
const IDLE_REPORTS: u32 = 2;

/// After a cancel, a line may still sit in the outgoing queue behind the first reset; a second
/// reset after this delay catches it.
const SECOND_RESET: Duration = Duration::from_millis(150);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Lines the controller has accepted.
    pub acked: usize,
    pub total: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum JobEnd {
    /// All lines accepted and the machine is idle again.
    Done,
    /// The controller rejected line `index` (0-based in the sent lines); a reset was sent.
    #[serde(rename_all = "camelCase")]
    Rejected { index: usize, code: u16 },
    /// `code` 0: the status reported the alarm state without an alarm number.
    Alarm { code: u16 },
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
            reason: format!("Hochladen auf die SD-Karte fehlgeschlagen: {e}"),
        };
        return (end, false);
    }
    if *cancel.borrow() {
        return (JobEnd::Cancelled, false);
    }
    (follow(conn, lines.len(), &ends, at, cancel, &mut on_progress).await, true)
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
                reason: "Steuerung hat den Start von der SD-Karte nicht bestätigt".into(),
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
                        let read = (sd.percent.clamp(0.0, 100.0) / 100.0 * at as f64) as usize;
                        let line = ends.partition_point(|&e| e <= read);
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
                Ok(_) => {}
                // The controller runs the file on its own; a missed report changes nothing.
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => return JobEnd::Detached { reason: "Verbindung getrennt".into() },
            },
            reason = closed.wait_for(Option::is_some) => {
                let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                return JobEnd::Detached { reason };
            }
            _ = cancel.wait_for(|c| *c) => return JobEnd::Cancelled,
        }
    }
}

/// Sends `lines` one by one. `cancel` set to `true` stops sending and resets the machine.
pub async fn stream(
    conn: &Connection,
    lines: &[String],
    cancel: watch::Receiver<bool>,
    on_progress: impl FnMut(Progress),
) -> JobEnd {
    let end = run(conn, lines, cancel, on_progress).await;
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
    mut cancel: watch::Receiver<bool>,
    mut on_progress: impl FnMut(Progress),
) -> JobEnd {
    let mut rx = conn.subscribe();
    let mut closed = conn.closed();
    let total = lines.len();

    for (index, line) in lines.iter().enumerate() {
        if *cancel.borrow() {
            return JobEnd::Cancelled;
        }
        if let Err(e) = conn.send_line(line).await {
            return JobEnd::Lost {
                reason: e.to_string(),
            };
        }
        if *cancel.borrow() {
            return JobEnd::Cancelled;
        }
        loop {
            tokio::select! {
                ev = rx.recv() => match ev {
                    Ok(Event::Message(Message::Ok)) => break,
                    Ok(Event::Message(Message::Error(code))) => {
                        let _ = conn.realtime(Realtime::Reset);
                        return JobEnd::Rejected { index, code };
                    }
                    Ok(Event::Message(Message::Alarm(code))) => return JobEnd::Alarm { code },
                    Ok(Event::Message(Message::Status(s))) if s.state == MachineState::Alarm => {
                        return JobEnd::Alarm { code: 0 };
                    }
                    Ok(_) => {}
                    Err(RecvError::Lagged(n)) => return lost(conn, n),
                    Err(RecvError::Closed) => return JobEnd::Lost { reason: "Verbindung getrennt".into() },
                },
                reason = closed.wait_for(Option::is_some) => {
                    let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                    return JobEnd::Lost { reason };
                }
                _ = cancel.wait_for(|c| *c) => return JobEnd::Cancelled,
            }
        }
        on_progress(Progress {
            acked: index + 1,
            total,
        });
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
                Err(RecvError::Closed) => return JobEnd::Lost { reason: "Verbindung getrennt".into() },
            },
            reason = closed.wait_for(Option::is_some) => {
                let reason = reason.ok().and_then(|r| r.clone()).unwrap_or_default();
                return JobEnd::Lost { reason };
            }
            _ = cancel.wait_for(|c| *c) => return JobEnd::Cancelled,
        }
    }
}

/// An `ok` may have been among the missed messages; stop rather than guess. A reset, not a
/// feed hold: a hold would leave the torch burning on the spot.
fn lost(conn: &Connection, missed: u64) -> JobEnd {
    let _ = conn.realtime(Realtime::Reset);
    JobEnd::Lost {
        reason: format!("{missed} Meldungen verpasst, Maschine zurückgesetzt"),
    }
}
