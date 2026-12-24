//! Machine connection: the session logic in [`MachineState`] and the Tauri commands around it.
//!
//! The session lock is only held to swap or clone the connection, never across an `.await`,
//! so a stop (`machine_realtime`) is never blocked by a slow connect or a full command queue.
//! Events leave through [`Events`]: the window in the app, a recorder in the tests.

use kerf_fluidnc::http::{self, Device};
use kerf_fluidnc::job::{self, JobEnd, Step};
use kerf_fluidnc::{Connection, Event, Message, Realtime};
use kerf_i18n::pick;
use kerf_sim::Simulator;
use kerf_sim::machine::Config as SimConfig;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::watch;
use tokio::task::JoinHandle;

pub const EVENT: &str = "machine://event";
pub const JOB_EVENT: &str = "machine://job";
const STATUS_POLL: Duration = Duration::from_millis(200);
/// How long a console line keeps a job from starting while its answer is outstanding.
const CONSOLE_ANSWER: Duration = Duration::from_secs(2);
/// Longest wait for the controller's name; it runs beside the WebSocket connect.
const NAME_TIMEOUT: Duration = Duration::from_secs(2);
/// After the stop byte on a disconnect, time for it to reach the controller before the socket
/// closes.
const STOP_GRACE: Duration = Duration::from_millis(200);
/// A disconnect that stops waits this long for a first status report when none came yet (right
/// after a connect): without one it cannot tell a file job on the controller from a machine at
/// rest.
const REPORT_WAIT: Duration = Duration::from_secs(1);

/// Where to connect.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Target {
    /// Built-in simulator, started on a free local port.
    Simulator,
    /// A FluidNC controller, e.g. `ws://192.168.0.190/`.
    Controller { url: String },
}

/// Where a session's events go.
pub(crate) trait Events: Send + Sync + 'static {
    fn machine(&self, session: u64, event: Forwarded<'_>);
    fn job(&self, session: u64, event: JobEvent);
}

impl Events for AppHandle {
    fn machine(&self, session: u64, event: Forwarded<'_>) {
        if let Err(e) = self.emit(EVENT, Payload { session, event }) {
            tracing::warn!(%e, "could not forward machine event");
        }
    }

    fn job(&self, session: u64, event: JobEvent) {
        if let Err(e) = self.emit(JOB_EVENT, JobPayload { session, event }) {
            tracing::warn!(%e, "could not forward job event");
        }
    }
}

#[derive(Default)]
pub struct MachineState {
    slot: Mutex<Option<Session>>,
    next_id: AtomicU64,
    /// One connect at a time; never taken by send or realtime.
    connecting: tokio::sync::Mutex<()>,
    /// Console lines on their way out; a job must not start while their `ok` is outstanding.
    console_sends: AtomicUsize,
    /// The last controller's name by URL: a reconnect to it does not ask again.
    known_name: Mutex<Option<(String, String)>>,
}

/// Counts a console line as in flight until dropped.
struct ConsoleSend<'a>(&'a AtomicUsize);

impl Drop for ConsoleSend<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// What the latest status report said about the controller.
#[derive(Debug, Default, Clone, Copy)]
struct Seen {
    state: Option<kerf_fluidnc::MachineState>,
    /// The report had an `SD:` field: a file job runs on the controller, maybe one started
    /// before a reconnect, which this session knows nothing else about.
    sd: bool,
}

impl Seen {
    /// Moving under a program (not a jog): only a reset stops it.
    fn running(self) -> bool {
        use kerf_fluidnc::MachineState as S;
        self.sd || matches!(self.state, Some(S::Run | S::Hold(_) | S::Home))
    }
}

impl MachineState {
    /// Runs `f` on the open session under the lock; `f` must not block.
    fn with_session<R>(&self, f: impl FnOnce(&mut Session) -> CmdResult<R>) -> CmdResult<R> {
        let mut slot = self
            .slot
            .lock()
            .map_err(|_| pick("interner Fehler (Sperre)", "internal error (lock)"))?;
        let session = slot
            .as_mut()
            .ok_or(pick("Nicht verbunden", "Not connected"))?;
        if !session.conn.is_open() {
            return Err(pick("Verbindung getrennt", "Connection lost").into());
        }
        f(session)
    }

    /// URL of the THC simulator that belongs to the machine simulator, if one runs.
    pub fn sim_thc_url(&self) -> Option<String> {
        self.with_session(|s| Ok(s._sim.as_ref().map(Simulator::thc_url)))
            .ok()
            .flatten()
    }

    /// Swaps the session and returns the old one, which the caller closes with [`close`].
    fn replace(&self, session: Option<Session>) -> Option<Session> {
        match self.slot.lock() {
            Ok(mut slot) => std::mem::replace(&mut *slot, session),
            Err(poisoned) => std::mem::replace(&mut *poisoned.into_inner(), session),
        }
    }

    pub(crate) async fn connect(
        &self,
        events: Arc<dyn Events>,
        target: Target,
        sim: Option<SimConfig>,
    ) -> CmdResult<Connected> {
        let _one_at_a_time = self.connecting.lock().await;
        if let Some(live) = self.take_over(&target) {
            return Ok(live);
        }
        close(self.replace(None), true).await; // close a previous session first

        let (url, sim) = match target {
            Target::Simulator => {
                let sim =
                    Simulator::start_with(([127, 0, 0, 1], 0).into(), sim.unwrap_or_default())
                        .await
                        .map_err(|e| {
                            pick(
                                format!("Simulator konnte nicht starten: {e}"),
                                format!("The simulator could not start: {e}"),
                            )
                        })?;
                (sim.ws_url(), Some(sim))
            }
            Target::Controller { url } => (url, None),
        };
        // Connecting only reads: the connection polls `?` and nothing else is sent.
        // The name is asked beside the WebSocket connect, and only once per controller: reconnects
        // after a drop reuse it.
        let cached = self
            .known_name
            .lock()
            .ok()
            .and_then(|k| k.clone())
            .filter(|(u, _)| *u == url)
            .map(|(_, n)| n);
        let lookup =
            (sim.is_none() && cached.is_none()).then(|| tokio::spawn(controller_name(url.clone())));
        let conn = match Connection::connect(&url, STATUS_POLL).await {
            Ok(conn) => conn,
            Err(e) => {
                // Nothing to name: do not wait for the lookup.
                if let Some(task) = lookup {
                    task.abort();
                }
                return Err(pick(
                    format!("Keine Verbindung zu {url}: {e}"),
                    format!("No connection to {url}: {e}"),
                ));
            }
        };
        let name = match lookup {
            Some(task) => task.await.ok().flatten(),
            None => cached,
        };
        if let (Some(n), Ok(mut known)) = (&name, self.known_name.lock()) {
            *known = Some((url.clone(), n.clone()));
        }

        let session = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let seen = Arc::new(Mutex::new(Seen::default()));
        let forward = tokio::spawn(forward(
            session,
            conn.subscribe(),
            conn.closed(),
            Arc::clone(&seen),
            events,
        ));
        let old = self.replace(Some(Session {
            id: session,
            url: url.clone(),
            name: name.clone(),
            conn: Arc::new(conn),
            forward,
            job: None,
            seen,
            _sim: sim,
        }));
        close(old, true).await;
        // What runs on the controller is known from the reports, which come after this.
        Ok(Connected {
            session,
            url,
            name,
            busy: None,
        })
    }

    /// A connect to where the open session goes while something runs there that closing would
    /// reset (this session's job, a file job, a program move): the session is kept and handed
    /// back as it is. This happens when the window was reloaded mid-job and the UI connects
    /// again; a reset then would stop the cut. Refusing instead would leave the operator without
    /// the status and the Stop button while the torch may be on.
    fn take_over(&self, target: &Target) -> Option<Connected> {
        let slot = self.slot.lock().ok()?;
        let s = slot.as_ref()?;
        let same = match target {
            Target::Simulator => s._sim.is_some(),
            Target::Controller { url } => s._sim.is_none() && *url == s.url,
        };
        let seen = s.seen();
        let busy = s.job_running() || seen.running();
        (same && busy && s.conn.is_open()).then(|| Connected {
            session: s.id,
            url: s.url.clone(),
            name: s.name.clone(),
            busy: if s.job_running() {
                Some(Busy::Stream)
            } else if seen.sd {
                Some(Busy::Sd)
            } else {
                None
            },
        })
    }

    /// Closes the session. With `stop` false a file job running on the controller goes on;
    /// anything else that moves is stopped as always (see [`close`]). True when a reset went out.
    pub(crate) async fn disconnect(&self, stop: bool) -> bool {
        close(self.replace(None), stop).await
    }

    /// Sends one console line and holds jobs back until it is answered.
    pub(crate) async fn send(&self, line: &str) -> CmdResult {
        check_line(line)
            .map_err(|e| pick(format!("Nicht gesendet: {e}"), format!("Not sent: {e}")))?;
        // While a job streams, every `ok` belongs to the job; a console line would confuse it.
        // Checked and counted under the session lock, so `job_start` cannot slip in between.
        let (conn, _sending) = self.with_session(|s| {
            if s.job_running() {
                return Err(pick(
                    "Während ein Job läuft, ist die Konsole gesperrt",
                    "The console is locked while a job runs",
                )
                .into());
            }
            if s.seen().sd {
                return Err(pick(
                    "Die Steuerung arbeitet noch einen Job von der SD-Karte ab, die Konsole ist gesperrt",
                    "The controller is still running a job from the SD card, the console is locked",
                )
                .into());
            }
            self.console_sends.fetch_add(1, Ordering::SeqCst);
            Ok((s.conn.clone(), ConsoleSend(&self.console_sends)))
        })?;
        // The guard stays until the controller answered, so a job started right after this line
        // cannot take its `ok` for one of its own.
        let mut rx = conn.subscribe();
        conn.send_line(line).await.map_err(|e| e.to_string())?;
        let answered = async {
            loop {
                match rx.recv().await {
                    Ok(Event::Message(Message::Ok | Message::Error(_) | Message::Alarm(_)))
                    | Err(RecvError::Closed) => break,
                    Ok(_) | Err(RecvError::Lagged(_)) => {}
                }
            }
        };
        // No answer in time (e.g. a line FluidNC answers only with text): release anyway.
        let _ = tokio::time::timeout(CONSOLE_ANSWER, answered).await;
        Ok(())
    }

    /// Realtime bytes go out immediately. A reset also cancels a running job, which then resets
    /// once more after its last queued line.
    pub(crate) fn realtime(&self, command: Realtime) -> CmdResult {
        self.with_session(|s| {
            if command == Realtime::Reset
                && let Some(job) = &s.job
            {
                let _ = job.cancel.send(true);
            }
            s.conn.realtime(command).map_err(|e| e.to_string())
        })
    }

    pub(crate) async fn sd_ready(&self) -> CmdResult<bool> {
        let url = self.with_session(|s| Ok(s.url.clone()))?;
        let host = http::http_host(&url).map_err(|e| e.to_string())?;
        http::sd_ready(&host).await.map_err(|e| e.to_string())
    }

    /// Starts a job: uploaded to the SD card and run there when `via_sd`, else streamed line by
    /// line. Progress and the end go to `events`. `ohmic`: see [`job::stream`].
    pub(crate) fn job_start(
        &self,
        events: Arc<dyn Events>,
        lines: Vec<String>,
        via_sd: bool,
        ohmic: bool,
    ) -> CmdResult {
        if lines.is_empty() {
            return Err(pick("Der Job ist leer", "The job is empty").into());
        }
        if via_sd && ohmic {
            // The controller reads the file itself: nobody could tell it which contact it was.
            return Err(pick(
                "Mit Ohmic Sensing läuft ein Job nur über die Verbindung, nicht von der SD-Karte",
                "With ohmic sensing a job runs over the connection only, not from the SD card",
            )
            .into());
        }
        for (i, line) in lines.iter().enumerate() {
            check_line(line).map_err(|e| {
                pick(
                    format!("Job nicht gestartet: Zeile {} {e}", i + 1),
                    format!("Job not started: line {} {e}", i + 1),
                )
            })?;
        }
        self.with_session(|s| {
            if s.job_running() || s.seen().sd {
                return Err(pick("Es läuft schon ein Job", "A job is already running").into());
            }
            if self.console_sends.load(Ordering::SeqCst) > 0 {
                return Err(pick(
                    "Ein Konsolenbefehl ist noch unterwegs, bitte gleich nochmal",
                    "A console command is still on its way, please try again in a moment",
                )
                .into());
            }
            let conn = s.conn.clone();
            let session = s.id;
            let host = if via_sd {
                Some(http::http_host(&s.url).map_err(|e| e.to_string())?)
            } else {
                None
            };
            let (cancel, cancel_rx) = watch::channel(false);
            let task = tokio::spawn(async move {
                let step = |s| events.job(session, JobEvent::Step(s));
                let end = match host {
                    Some(host) => {
                        job::run_sd(&conn, &host, &lines, cancel_rx, |p| step(Step::Progress(p)))
                            .await
                    }
                    None => job::stream(&conn, &lines, ohmic, cancel_rx, step).await,
                };
                tracing::info!(?end, "job ended");
                events.job(session, JobEvent::End(end));
            });
            s.job = Some(Job { cancel, task });
            Ok(())
        })
    }
}

/// Forwards the connection's events, notes what the reports say and tells when it ended.
async fn forward(
    session: u64,
    mut rx: tokio::sync::broadcast::Receiver<Event>,
    mut closed: watch::Receiver<Option<String>>,
    seen: Arc<Mutex<Seen>>,
    events: Arc<dyn Events>,
) {
    loop {
        tokio::select! {
            ev = rx.recv() => match ev {
                Ok(ev) => {
                    if let Event::Message(Message::Status(s)) = &ev
                        && let Ok(mut seen) = seen.lock()
                    {
                        *seen = Seen { state: Some(s.state), sd: s.sd.is_some() };
                    }
                    events.machine(session, Forwarded::Event(&ev));
                }
                // The UI only needs the newest status; skipped reports are harmless.
                Err(RecvError::Lagged(n)) => tracing::debug!(n, "events skipped"),
                Err(RecvError::Closed) => break,
            },
            res = closed.wait_for(Option::is_some) => {
                let reason = res.ok().and_then(|r| r.clone()).unwrap_or_default();
                events.machine(session, Forwarded::Ended(Ended::Disconnected(&reason)));
                break;
            }
        }
    }
}

/// A line must reach the controller as one line: a line break would split it into two
/// commands, and other control bytes (Ctrl-X is a reset) act at once. TAB is allowed. FluidNC
/// also reads every byte from 0x80 up as a realtime command (overrides, jog cancel, door), and
/// a character beyond ASCII such as "ü" is made of such bytes.
fn check_line(line: &str) -> CmdResult {
    match line
        .bytes()
        .find(|&b| (b < 0x20 && b != b'\t') || b >= 0x80)
    {
        Some(b'\r' | b'\n') => {
            Err(pick("enthält einen Zeilenumbruch", "contains a line break").into())
        }
        Some(0x80..) => Err(pick(
            "enthält Zeichen, die die Steuerung als Sofortbefehl liest (z. B. Umlaute)",
            "contains characters the controller reads as realtime commands (e.g. umlauts)",
        )
        .into()),
        Some(b) => Err(pick(
            format!("enthält das Steuerzeichen 0x{b:02X}"),
            format!("contains the control character 0x{b:02X}"),
        )),
        None => Ok(()),
    }
}

/// Closes a session outside the lock. A job running (this session's, or a file job the
/// controller reports) or a program moving is reset; otherwise a jog is cancelled (harmless
/// when none runs). The byte is given a moment to reach the controller: closing the socket
/// alone would leave the planner cutting with the torch on, or a held jog running to the limit.
///
/// With `stop` false, a file job the controller runs on its own (reported with `SD:`, not
/// streamed or watched by this session) is left running and nothing is sent: the operator chose
/// "Trennen, Job läuft weiter". A job of this session is reset all the same.
///
/// With `stop` and no report seen yet (right after a connect), it first waits for one: deciding
/// on nothing would only cancel a jog and leave a file job cutting. Returns whether a reset went
/// out, so the UI can tell "angehalten" from "läuft vielleicht weiter".
async fn close(old: Option<Session>, stop: bool) -> bool {
    let Some(old) = old else { return false };
    let seen = if stop && !old.job_running() {
        old.first_report().await
    } else {
        old.seen()
    };
    let byte = if old.job_running() {
        Some(Realtime::Reset)
    } else if seen.sd && !stop {
        None
    } else if seen.running() {
        Some(Realtime::Reset)
    } else {
        Some(Realtime::JogCancel)
    };
    let mut reset = false;
    if let Some(byte) = byte
        && old.conn.realtime(byte).is_ok()
    {
        reset = byte == Realtime::Reset;
        tokio::time::sleep(STOP_GRACE).await;
    }
    drop(old); // closes the socket and stops the simulator
    reset
}

/// Called when the app quits. Quitting always stops what runs, a file job on the controller
/// included: unlike "Trennen, Job läuft weiter" there was no question, and a cut nobody watches
/// any more must not go on.
pub async fn shutdown(state: &MachineState) {
    state.disconnect(true).await;
}

struct Session {
    id: u64,
    /// WebSocket URL; the HTTP side (SD card) is on the same host.
    url: String,
    /// The controller's host name, handed back when the session is taken over.
    name: Option<String>,
    conn: Arc<Connection>,
    forward: JoinHandle<()>,
    job: Option<Job>,
    seen: Arc<Mutex<Seen>>,
    // Kept alive while connected to the simulator; dropped with the session.
    _sim: Option<Simulator>,
}

struct Job {
    cancel: watch::Sender<bool>,
    task: JoinHandle<()>,
}

impl Session {
    fn job_running(&self) -> bool {
        self.job.as_ref().is_some_and(|j| !j.task.is_finished())
    }

    fn seen(&self) -> Seen {
        self.seen.lock().map(|s| *s).unwrap_or_default()
    }

    /// What the reports say; when none came yet, asks with `?` and waits up to [`REPORT_WAIT`].
    async fn first_report(&self) -> Seen {
        let mut seen = self.seen();
        if seen.state.is_some() {
            return seen;
        }
        let _ = self.conn.realtime(Realtime::StatusReport);
        let until = tokio::time::Instant::now() + REPORT_WAIT;
        while seen.state.is_none() && tokio::time::Instant::now() < until {
            tokio::time::sleep(Duration::from_millis(10)).await;
            seen = self.seen();
        }
        seen
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        // Last resort when the app quits mid-job; `close` already did this on a normal disconnect.
        if self.job_running() {
            let _ = self.conn.realtime(Realtime::Reset);
        }
        self.forward.abort();
        if let Some(job) = &self.job {
            job.task.abort();
        }
    }
}

#[derive(Clone, Serialize)]
struct JobPayload {
    session: u64,
    event: JobEvent,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub(crate) enum JobEvent {
    End(JobEnd),
    #[serde(untagged)]
    Step(Step),
}

/// Every event carries the id of its session, so the UI can drop late events of an old one.
#[derive(Clone, Serialize)]
struct Payload<'a> {
    session: u64,
    event: Forwarded<'a>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(untagged)]
pub(crate) enum Forwarded<'a> {
    Event(&'a Event),
    Ended(Ended<'a>),
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub(crate) enum Ended<'a> {
    Disconnected(&'a str),
}

#[derive(Debug, Clone, Serialize)]
pub struct Connected {
    session: u64,
    url: String,
    /// FluidNC's host name, shown in the header; `None` for the simulator or without an answer.
    name: Option<String>,
    /// A taken-over session (window reloaded mid-job): what runs there. `None` for a new session,
    /// whose reports tell.
    busy: Option<Busy>,
}

/// What runs on a taken-over session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Busy {
    /// A job of this session (streamed, or an SD job it watches): a disconnect always resets it.
    Stream,
    /// A file job the controller reports with `SD:`: it may go on after a disconnect.
    Sd,
}

/// The controller's host name, read with `[ESP800]` over HTTP: a read-only WebUI command that does
/// not touch the motion or the SD card.
async fn controller_name(url: String) -> Option<String> {
    let host = http::http_host(&url).ok()?;
    let device = http::identify(&host, NAME_TIMEOUT).await?;
    Some(device.host_name).filter(|n| !n.is_empty())
}

/// Errors reach the UI as plain German text.
type CmdResult<T = ()> = Result<T, String>;

/// `sim`: the machine the simulator plays, from Kerf's machine profile (the default one without).
#[tauri::command]
pub async fn machine_connect(
    app: AppHandle,
    state: State<'_, MachineState>,
    target: Target,
    sim: Option<SimConfig>,
) -> CmdResult<Connected> {
    state.connect(Arc::new(app), target, sim).await
}

/// `stop` false leaves a file job on the controller running (see [`close`]). Returns whether a
/// reset went out.
#[tauri::command]
pub async fn machine_disconnect(state: State<'_, MachineState>, stop: bool) -> CmdResult<bool> {
    Ok(state.disconnect(stop).await)
}

#[tauri::command]
pub async fn machine_send(state: State<'_, MachineState>, line: String) -> CmdResult {
    state.send(&line).await
}

#[tauri::command]
pub fn machine_realtime(state: State<'_, MachineState>, command: Realtime) -> CmdResult {
    state.realtime(command)
}

/// Whether the controller's SD card answers (then jobs run from the card).
#[tauri::command]
pub async fn machine_sd_ready(state: State<'_, MachineState>) -> CmdResult<bool> {
    state.sd_ready().await
}

/// FluidNC controllers in the local network.
#[tauri::command]
pub async fn machine_scan() -> CmdResult<Vec<Device>> {
    Ok(http::scan().await)
}

/// Starts a job (comments already removed). Async so it runs on the runtime that spawns the job.
#[tauri::command]
pub async fn job_start(
    app: AppHandle,
    state: State<'_, MachineState>,
    lines: Vec<String>,
    via_sd: bool,
    ohmic: bool,
) -> CmdResult {
    state.job_start(Arc::new(app), lines, via_sd, ohmic)
}

#[cfg(test)]
mod tests;
