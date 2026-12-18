//! THC (torch height controller) commands: connect, live status, settings.
//!
//! Status reports go to the UI as `thc://event`, tagged with the session like machine events.
//! The THC is independent of the machine connection: losing it does not stop a job (the THC
//! keeps cutting on its own), the UI only shows that its values are missing.

use crate::machine::MachineState;
use kerf_i18n::pick;
use kerf_thc::{Settings, ThcClient, ThcStatus};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};

pub const EVENT: &str = "thc://event";

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ThcTarget {
    /// The THC simulator of the running machine simulator.
    Simulator,
    /// The real THC, e.g. `ws://thc-plasma.local:81/`.
    Url { url: String },
}

#[derive(Default)]
pub struct ThcState {
    slot: Mutex<Option<Session>>,
    next_id: AtomicU64,
    /// One connect at a time.
    connecting: tokio::sync::Mutex<()>,
    /// Bumped by every connect and disconnect: a connect that finishes after a newer one
    /// (or after a disconnect) throws its connection away instead of installing it.
    generation: AtomicU64,
}

struct Session {
    client: Arc<ThcClient>,
    forward: tauri::async_runtime::JoinHandle<()>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.forward.abort();
    }
}

impl ThcState {
    fn replace(&self, s: Option<Session>) -> Option<Session> {
        let mut slot = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        std::mem::replace(&mut *slot, s)
    }

    fn client(&self) -> Result<Arc<ThcClient>, String> {
        let slot = self.slot.lock().unwrap_or_else(|e| e.into_inner());
        slot.as_ref()
            .map(|s| Arc::clone(&s.client))
            .ok_or_else(|| pick("THC nicht verbunden", "THC not connected").into())
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Payload {
    session: u64,
    /// Latest report, or `None` with `closed` once the connection ended.
    status: Option<ThcStatus>,
    closed: Option<String>,
}

#[derive(Serialize)]
pub struct ThcConnected {
    session: u64,
    url: String,
}

/// A connect overtaken by a newer connect or a disconnect; the UI drops its answer.
fn superseded() -> String {
    pick("überholt", "superseded").into()
}

#[tauri::command]
pub async fn thc_connect(
    app: AppHandle,
    state: State<'_, ThcState>,
    machine: State<'_, MachineState>,
    target: ThcTarget,
) -> Result<ThcConnected, String> {
    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let _one_at_a_time = state.connecting.lock().await;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err(superseded());
    }
    drop(state.replace(None));
    let url = match target {
        ThcTarget::Simulator => machine.sim_thc_url().ok_or(pick(
            "Der THC-Simulator läuft nur zusammen mit dem Maschinen-Simulator",
            "The THC simulator only runs together with the machine simulator",
        ))?,
        ThcTarget::Url { url } => url,
    };
    let client = ThcClient::connect(&url).await.map_err(|e| e.to_string())?;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err(superseded()); // disconnected or reconnected meanwhile; drops `client`
    }
    let session = state.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    let mut status = client.status();
    let mut closed = client.closed();
    let forward = tauri::async_runtime::spawn(async move {
        let emit = |status: Option<ThcStatus>, closed: Option<String>| {
            if let Err(e) = app.emit(
                EVENT,
                Payload {
                    session,
                    status,
                    closed,
                },
            ) {
                tracing::warn!(%e, "could not forward thc event");
            }
        };
        loop {
            let gone = tokio::select! {
                // Closed first: when both are ready, the end must not be lost.
                biased;
                res = closed.wait_for(Option::is_some) => {
                    let reason = res.ok().and_then(|r| r.clone()).unwrap_or_default();
                    emit(None, Some(reason));
                    break;
                }
                changed = status.changed() => changed.is_err(),
            };
            if !gone {
                let s = status.borrow_and_update().clone();
                emit(s, None);
                continue;
            }
            // The client is gone; its reason is set before the status channel ends.
            let reason = closed
                .wait_for(Option::is_some)
                .await
                .ok()
                .and_then(|r| r.clone())
                .unwrap_or_default();
            emit(None, Some(reason));
            break;
        }
    });
    drop(state.replace(Some(Session {
        client: Arc::new(client),
        forward,
    })));
    Ok(ThcConnected { session, url })
}

#[tauri::command]
pub fn thc_disconnect(state: State<'_, ThcState>) {
    state.generation.fetch_add(1, Ordering::SeqCst);
    drop(state.replace(None));
}

#[tauri::command]
pub async fn thc_settings(state: State<'_, ThcState>) -> Result<Settings, String> {
    state.client()?.settings().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn thc_set(state: State<'_, ThcState>, values: Settings) -> Result<Settings, String> {
    state.client()?.set(values).await.map_err(|e| e.to_string())
}
