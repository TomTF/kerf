//! FluidNC simulator for developing Kerf without the machine.
//!
//! Speaks the same interfaces as the Corgi controller (FluidNC v4.0.3):
//! - WebSocket on `/`, subprotocol `webui-v3`: text frame `currentID:N` on connect,
//!   binary frames for Grbl output; input bytes as commands plus realtime bytes.
//! - HTTP `GET /command?plain=<cmd>` returns the response lines as text.

pub mod gcode;
pub mod machine;

use axum::Router;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use machine::Machine;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::broadcast;

const TICK: Duration = Duration::from_millis(10);

#[derive(Clone)]
struct Shared {
    machine: Arc<Mutex<Machine>>,
    broadcast: broadcast::Sender<String>,
    sessions: Arc<AtomicU32>,
    shutdown: tokio::sync::watch::Receiver<bool>,
}

impl Shared {
    fn machine(&self) -> std::sync::MutexGuard<'_, Machine> {
        // A panic while holding the lock would only come from a bug in the simulator itself;
        // keep serving with the state as it is rather than poisoning every later request.
        self.machine.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// A running simulator. Dropping it stops the server.
pub struct Simulator {
    pub addr: SocketAddr,
    shutdown: tokio::sync::watch::Sender<bool>,
    server: tokio::task::JoinHandle<()>,
    ticker: tokio::task::JoinHandle<()>,
}

impl Simulator {
    /// Starts on `addr` (use port 0 for a free port, e.g. in tests).
    pub async fn start(addr: SocketAddr) -> std::io::Result<Self> {
        let (shutdown, shutdown_rx) = tokio::sync::watch::channel(false);
        let shared = Shared {
            machine: Arc::new(Mutex::new(Machine::default())),
            broadcast: broadcast::channel(64).0,
            sessions: Arc::new(AtomicU32::new(0)),
            shutdown: shutdown_rx,
        };
        let listener = tokio::net::TcpListener::bind(addr).await?;
        let addr = listener.local_addr()?;
        let app = Router::new()
            .route("/", get(ws_handler))
            .route("/command", get(http_command))
            .with_state(shared.clone());
        let server = tokio::spawn(async move {
            if let Err(e) = axum::serve(listener, app).await {
                tracing::error!(%e, "simulator server stopped");
            }
        });
        let ticker = tokio::spawn(tick_loop(shared));
        Ok(Self {
            addr,
            shutdown,
            server,
            ticker,
        })
    }

    pub fn ws_url(&self) -> String {
        format!("ws://{}/", self.addr)
    }
}

impl Drop for Simulator {
    fn drop(&mut self) {
        // Open sessions run in their own tasks; tell them to close their sockets.
        let _ = self.shutdown.send(true);
        self.server.abort();
        self.ticker.abort();
    }
}

async fn tick_loop(shared: Shared) {
    let mut interval = tokio::time::interval(TICK);
    loop {
        interval.tick().await;
        let lines = shared.machine().tick(TICK.as_secs_f64());
        for line in lines {
            let _ = shared.broadcast.send(line);
        }
    }
}

async fn http_command(
    State(shared): State<Shared>,
    Query(q): Query<HashMap<String, String>>,
) -> impl IntoResponse {
    let Some(cmd) = q.get("plain").or_else(|| q.get("cmd")) else {
        return "error: missing plain=".to_owned();
    };
    shared.machine().execute(cmd).join("\n") + "\n"
}

async fn ws_handler(State(shared): State<Shared>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.protocols(["webui-v3"])
        .on_upgrade(move |socket| session(socket, shared))
}

async fn session(socket: WebSocket, shared: Shared) {
    let id = shared.sessions.fetch_add(1, Ordering::Relaxed) + 1;
    let (mut tx, mut rx) = socket.split();
    let mut alarms = shared.broadcast.subscribe();
    let mut shutdown = shared.shutdown.clone();
    if tx
        .send(Message::Text(format!("currentID:{id}").into()))
        .await
        .is_err()
    {
        return;
    }
    let mut pending = Vec::new();
    loop {
        let out: Vec<String> = tokio::select! {
            frame = rx.next() => match frame {
                Some(Ok(Message::Binary(b))) => handle_input(&shared, &mut pending, &b),
                Some(Ok(Message::Text(t))) => handle_input(&shared, &mut pending, t.as_bytes()),
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => continue,
            },
            _ = shutdown.changed() => break,
            line = alarms.recv() => match line {
                Ok(l) => vec![l],
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            },
        };
        if out.is_empty() {
            continue;
        }
        let mut bytes = out.join("\r\n").into_bytes();
        bytes.extend_from_slice(b"\r\n");
        if tx.send(Message::Binary(bytes.into())).await.is_err() {
            break;
        }
    }
}

/// Realtime bytes act at once wherever they appear; other bytes collect into lines.
fn handle_input(shared: &Shared, pending: &mut Vec<u8>, data: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    for &b in data {
        match b {
            b'?' => out.push(shared.machine().status()),
            b'!' | b'~' | 0x18 | 0x85 | 0x90..=0x92 => {
                for line in shared.machine().realtime(b) {
                    let _ = shared.broadcast.send(line);
                }
            }
            b'\n' => {
                let line = String::from_utf8_lossy(pending).into_owned();
                pending.clear();
                out.extend(shared.machine().execute(&line));
            }
            b'\r' => {}
            _ => pending.push(b),
        }
    }
    out
}
