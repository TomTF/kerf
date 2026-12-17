//! Machine connection commands.
//!
//! The session lock is only held to swap or clone the connection, never across an `.await`,
//! so a stop (`machine_realtime`) is never blocked by a slow connect or a full command queue.

use kerf_fluidnc::{Connection, Event, Realtime};
use kerf_sim::Simulator;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::broadcast::error::RecvError;

pub const EVENT: &str = "machine://event";
const STATUS_POLL: Duration = Duration::from_millis(200);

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
}

impl MachineState {
    fn conn(&self) -> CmdResult<Arc<Connection>> {
        let slot = self.slot.lock().map_err(|_| "interner Fehler (Sperre)")?;
        let session = slot.as_ref().ok_or("Nicht verbunden")?;
        if !session.conn.is_open() {
            return Err("Verbindung getrennt".into());
        }
        Ok(session.conn.clone())
    }

    fn replace(&self, session: Option<Session>) {
        let old = match self.slot.lock() {
            Ok(mut slot) => std::mem::replace(&mut *slot, session),
            Err(poisoned) => std::mem::replace(&mut *poisoned.into_inner(), session),
        };
        drop(old); // outside the lock: closes the socket and stops the simulator
    }
}

struct Session {
    conn: Arc<Connection>,
    forward: tauri::async_runtime::JoinHandle<()>,
    // Kept alive while connected to the simulator; dropped with the session.
    _sim: Option<Simulator>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.forward.abort();
    }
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
    state.replace(None); // close a previous session first

    let (url, sim) = match target {
        Target::Simulator => {
            let sim = Simulator::start(([127, 0, 0, 1], 0).into())
                .await
                .map_err(|e| format!("Simulator konnte nicht starten: {e}"))?;
            (sim.ws_url(), Some(sim))
        }
        Target::Controller { url } => (url, None),
    };
    let conn = Connection::connect(&url, STATUS_POLL)
        .await
        .map_err(|e| format!("Keine Verbindung zu {url}: {e}"))?;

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
    state.replace(Some(Session {
        conn: Arc::new(conn),
        forward,
        _sim: sim,
    }));
    Ok(Connected { session, url })
}

#[tauri::command]
pub async fn machine_disconnect(state: State<'_, MachineState>) -> CmdResult {
    state.replace(None);
    Ok(())
}

#[tauri::command]
pub async fn machine_send(state: State<'_, MachineState>, line: String) -> CmdResult {
    let conn = state.conn()?;
    conn.send_line(&line).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn machine_realtime(state: State<'_, MachineState>, command: Realtime) -> CmdResult {
    state.conn()?.realtime(command).map_err(|e| e.to_string())
}
