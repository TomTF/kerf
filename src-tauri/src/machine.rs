//! Machine connection commands.
//!
//! The session lock is only held to swap or clone the connection, never across an `.await`,
//! so a stop (`machine_realtime`) is never blocked by a slow connect or a full command queue.

use kerf_fluidnc::http::{self, Device};
use kerf_fluidnc::job::{self, JobEnd, Progress};
use kerf_fluidnc::{Connection, Event, Message, Realtime};
use kerf_sim::Simulator;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::watch;

pub const EVENT: &str = "machine://event";
pub const JOB_EVENT: &str = "machine://job";
const STATUS_POLL: Duration = Duration::from_millis(200);
/// How long a console line keeps a job from starting while its answer is outstanding.
const CONSOLE_ANSWER: Duration = Duration::from_secs(2);
/// Longest wait for the controller's name; it runs beside the WebSocket connect.
const NAME_TIMEOUT: Duration = Duration::from_secs(2);

/// Where to connect.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Target {
    /// Built-in simulator, started on a free local port.
    Simulator,
    /// A FluidNC controller, e.g. `ws://192.168.0.190/`.
    Controller { url: String },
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

impl MachineState {
    /// Runs `f` on the open session under the lock; `f` must not block.
    fn with_session<R>(&self, f: impl FnOnce(&mut Session) -> CmdResult<R>) -> CmdResult<R> {
        let mut slot = self.slot.lock().map_err(|_| "interner Fehler (Sperre)")?;
        let session = slot.as_mut().ok_or("Nicht verbunden")?;
        if !session.conn.is_open() {
            return Err("Verbindung getrennt".into());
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
}

/// Closes a session outside the lock. A running job is reset first, otherwise a jog is
/// cancelled (harmless when none runs), and the byte is given a moment to reach the controller:
/// closing the socket alone would leave the planner cutting with the torch on, or a held jog
/// running to the soft limit.
async fn close(old: Option<Session>) {
    let Some(old) = old else { return };
    let stop = if old.job_running() {
        Realtime::Reset
    } else {
        Realtime::JogCancel
    };
    if old.conn.realtime(stop).is_ok() {
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    drop(old); // closes the socket and stops the simulator
}

/// Called when the app quits.
pub async fn shutdown(state: &MachineState) {
    close(state.replace(None)).await;
}

struct Session {
    id: u64,
    /// WebSocket URL; the HTTP side (SD card) is on the same host.
    url: String,
    conn: Arc<Connection>,
    forward: tauri::async_runtime::JoinHandle<()>,
    job: Option<Job>,
    // Kept alive while connected to the simulator; dropped with the session.
    _sim: Option<Simulator>,
}

struct Job {
    cancel: watch::Sender<bool>,
    task: tauri::async_runtime::JoinHandle<()>,
}

impl Session {
    fn job_running(&self) -> bool {
        self.job
            .as_ref()
            .is_some_and(|j| !j.task.inner().is_finished())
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

#[derive(Clone, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
enum JobEvent {
    Progress(Progress),
    End(JobEnd),
}

/// Every event carries the id of its session, so the UI can drop late events of an old one.
#[derive(Clone, Serialize)]
struct Payload<'a> {
    session: u64,
    event: Forwarded<'a>,
}

#[derive(Clone, Serialize)]
#[serde(untagged)]
enum Forwarded<'a> {
    Event(&'a Event),
    Ended(Ended<'a>),
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
enum Ended<'a> {
    Disconnected(&'a str),
}

#[derive(Clone, Serialize)]
pub struct Connected {
    session: u64,
    url: String,
    /// FluidNC's host name, shown in the header; `None` for the simulator or without an answer.
    name: Option<String>,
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

#[tauri::command]
pub async fn machine_connect(
    app: AppHandle,
    state: State<'_, MachineState>,
    target: Target,
) -> CmdResult<Connected> {
    let _one_at_a_time = state.connecting.lock().await;
    close(state.replace(None)).await; // close a previous session first

    let (url, sim) = match target {
        Target::Simulator => {
            let sim = Simulator::start(([127, 0, 0, 1], 0).into())
                .await
                .map_err(|e| format!("Simulator konnte nicht starten: {e}"))?;
            (sim.ws_url(), Some(sim))
        }
        Target::Controller { url } => (url, None),
    };
    // Connecting only reads: the connection polls `?` and nothing else is sent.
    // The name is asked beside the WebSocket connect, and only once per controller: reconnects
    // after a drop reuse it.
    let cached = state
        .known_name
        .lock()
        .ok()
        .and_then(|k| k.clone())
        .filter(|(u, _)| *u == url)
        .map(|(_, n)| n);
    let lookup = (sim.is_none() && cached.is_none())
        .then(|| tauri::async_runtime::spawn(controller_name(url.clone())));
    let conn = match Connection::connect(&url, STATUS_POLL).await {
        Ok(conn) => conn,
        Err(e) => {
            // Nothing to name: do not wait for the lookup.
            if let Some(task) = lookup {
                task.abort();
            }
            return Err(format!("Keine Verbindung zu {url}: {e}"));
        }
    };
    let name = match lookup {
        Some(task) => task.await.ok().flatten(),
        None => cached,
    };
    if let (Some(n), Ok(mut known)) = (&name, state.known_name.lock()) {
        *known = Some((url.clone(), n.clone()));
    }

    let session = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    let mut rx = conn.subscribe();
    let mut closed = conn.closed();
    let forward = tauri::async_runtime::spawn(async move {
        let emit = |event: Forwarded| {
            if let Err(e) = app.emit(EVENT, Payload { session, event }) {
                tracing::warn!(%e, "could not forward machine event");
            }
        };
        loop {
            tokio::select! {
                ev = rx.recv() => match ev {
                    Ok(ev) => emit(Forwarded::Event(&ev)),
                    // The UI only needs the newest status; skipped reports are harmless.
                    Err(RecvError::Lagged(n)) => tracing::debug!(n, "events skipped"),
                    Err(RecvError::Closed) => break,
                },
                res = closed.wait_for(Option::is_some) => {
                    let reason = res.ok().and_then(|r| r.clone()).unwrap_or_default();
                    emit(Forwarded::Ended(Ended::Disconnected(&reason)));
                    break;
                }
            }
        }
    });
    let old = state.replace(Some(Session {
        id: session,
        url: url.clone(),
        conn: Arc::new(conn),
        forward,
        job: None,
        _sim: sim,
    }));
    close(old).await;
    Ok(Connected { session, url, name })
}

#[tauri::command]
pub async fn machine_disconnect(state: State<'_, MachineState>) -> CmdResult {
    close(state.replace(None)).await;
    Ok(())
}

#[tauri::command]
pub async fn machine_send(state: State<'_, MachineState>, line: String) -> CmdResult {
    // While a job streams, every `ok` belongs to the job; a console line would confuse it.
    // Checked and counted under the session lock, so `job_start` cannot slip in between.
    let (conn, _sending) = state.with_session(|s| {
        if s.job_running() {
            return Err("Während ein Job läuft, ist die Konsole gesperrt".into());
        }
        state.console_sends.fetch_add(1, Ordering::SeqCst);
        Ok((s.conn.clone(), ConsoleSend(&state.console_sends)))
    })?;
    // The guard stays until the controller answered, so a job started right after this line
    // cannot take its `ok` for one of its own.
    let mut rx = conn.subscribe();
    conn.send_line(&line).await.map_err(|e| e.to_string())?;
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

/// Realtime bytes go out immediately. A reset also cancels a running job, which then resets once
/// more after its last queued line.
#[tauri::command]
pub fn machine_realtime(state: State<'_, MachineState>, command: Realtime) -> CmdResult {
    state.with_session(|s| {
        if command == Realtime::Reset
            && let Some(job) = &s.job
        {
            let _ = job.cancel.send(true);
        }
        s.conn.realtime(command).map_err(|e| e.to_string())
    })
}

/// Whether the controller's SD card answers (then jobs run from the card).
#[tauri::command]
pub async fn machine_sd_ready(state: State<'_, MachineState>) -> CmdResult<bool> {
    let url = state.with_session(|s| Ok(s.url.clone()))?;
    let host = http::http_host(&url).map_err(|e| e.to_string())?;
    http::sd_ready(&host).await.map_err(|e| e.to_string())
}

/// FluidNC controllers in the local network.
#[tauri::command]
pub async fn machine_scan() -> CmdResult<Vec<Device>> {
    Ok(http::scan().await)
}

/// Starts a job (comments already removed): uploaded to the SD card and run there when `via_sd`,
/// else streamed line by line. Progress and the end arrive as `machine://job` events.
#[tauri::command]
pub fn job_start(
    app: AppHandle,
    state: State<'_, MachineState>,
    lines: Vec<String>,
    via_sd: bool,
) -> CmdResult {
    if lines.is_empty() {
        return Err("Der Job ist leer".into());
    }
    state.with_session(|s| {
        if s.job_running() {
            return Err("Es läuft schon ein Job".into());
        }
        if state.console_sends.load(Ordering::SeqCst) > 0 {
            return Err("Ein Konsolenbefehl ist noch unterwegs, bitte gleich nochmal".into());
        }
        let conn = s.conn.clone();
        let session = s.id;
        let host = if via_sd {
            Some(http::http_host(&s.url).map_err(|e| e.to_string())?)
        } else {
            None
        };
        let (cancel, cancel_rx) = watch::channel(false);
        let task = tauri::async_runtime::spawn(async move {
            let emit = |event: JobEvent| {
                if let Err(e) = app.emit(JOB_EVENT, JobPayload { session, event }) {
                    tracing::warn!(%e, "could not forward job event");
                }
            };
            let progress = |p| emit(JobEvent::Progress(p));
            let end = match host {
                Some(host) => job::run_sd(&conn, &host, &lines, cancel_rx, progress).await,
                None => job::stream(&conn, &lines, cancel_rx, progress).await,
            };
            tracing::info!(?end, "job ended");
            emit(JobEvent::End(end));
        });
        s.job = Some(Job { cancel, task });
        Ok(())
    })
}
