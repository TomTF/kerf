//! The simulator as a controller in the network. Speaks the same interfaces as the Corgi
//! controller (FluidNC v4.0.3):
//! - WebSocket on `/`, subprotocol `webui-v3`: text frame `currentID:N` on connect,
//!   binary frames for Grbl output; input bytes as commands plus realtime bytes.
//! - HTTP `GET /command?plain=<cmd>` returns the response lines as text.
//! - HTTP `POST /upload` (multipart, as FluidNC's WebUI) stores a file on the simulated SD card.
//!
//! Also the plasma THC on `/thc` (WebSocket, see [`crate::thc`]), coupled to the torch and
//! THC-enable outputs and Z of the simulated machine. The real THC listens on its own host, port 81.

use crate::machine::{Config, Machine};
use crate::thc::Thc;
use axum::Router;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Multipart, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use futures_util::{SinkExt, StreamExt};
use std::collections::{HashMap, VecDeque};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::broadcast;

const TICK: Duration = Duration::from_millis(10);

#[derive(Clone)]
struct Shared {
    machine: Arc<Mutex<Machine>>,
    thc: Arc<Mutex<Thc>>,
    broadcast: broadcast::Sender<String>,
    /// Answers to held lines (`G4`, `M3`), with the session that sent the line.
    answers: broadcast::Sender<(u32, String)>,
    /// Session whose line the machine holds (0: none).
    holder: Arc<AtomicU32>,
    sessions: Arc<AtomicU32>,
    shutdown: tokio::sync::watch::Receiver<bool>,
}

impl Shared {
    fn machine(&self) -> std::sync::MutexGuard<'_, Machine> {
        // A panic while holding the lock would only come from a bug in the simulator itself;
        // keep serving with the state as it is rather than poisoning every later request.
        self.machine.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn thc(&self) -> std::sync::MutexGuard<'_, Thc> {
        self.thc.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// A running simulator. Dropping it stops the server.
pub struct Simulator {
    pub addr: SocketAddr,
    machine: Arc<Mutex<Machine>>,
    shutdown: tokio::sync::watch::Sender<bool>,
    server: tokio::task::JoinHandle<()>,
    ticker: tokio::task::JoinHandle<()>,
}

impl Simulator {
    /// Starts on `addr` (use port 0 for a free port, e.g. in tests).
    pub async fn start(addr: SocketAddr) -> std::io::Result<Self> {
        Self::start_with(addr, Config::default()).await
    }

    /// Starts on `addr` as the machine `config` describes.
    pub async fn start_with(addr: SocketAddr, config: Config) -> std::io::Result<Self> {
        let (shutdown, shutdown_rx) = tokio::sync::watch::channel(false);
        let shared = Shared {
            machine: Arc::new(Mutex::new(Machine::new(config))),
            thc: Arc::new(Mutex::new(Thc::new(config.sheet_z()))),
            broadcast: broadcast::channel(64).0,
            answers: broadcast::channel(16).0,
            holder: Arc::new(AtomicU32::new(0)),
            sessions: Arc::new(AtomicU32::new(0)),
            shutdown: shutdown_rx,
        };
        let listener = tokio::net::TcpListener::bind(addr).await?;
        let addr = listener.local_addr()?;
        let app = Router::new()
            .route("/", get(ws_handler))
            .route("/command", get(http_command))
            .route("/upload", post(http_upload))
            .route("/thc", get(thc_handler))
            .with_state(shared.clone());
        let server = tokio::spawn(async move {
            if let Err(e) = axum::serve(listener, app).await {
                tracing::error!(%e, "simulator server stopped");
            }
        });
        let machine = Arc::clone(&shared.machine);
        let ticker = tokio::spawn(tick_loop(shared));
        Ok(Self {
            addr,
            machine,
            shutdown,
            server,
            ticker,
        })
    }

    pub fn ws_url(&self) -> String {
        format!("ws://{}/", self.addr)
    }

    /// The simulated machine, to look at (or set up) in tests. Do not hold it across an await.
    pub fn machine(&self) -> std::sync::MutexGuard<'_, Machine> {
        self.machine.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The simulated THC (the real one: `ws://thc-plasma.local:81/`).
    pub fn thc_url(&self) -> String {
        format!("ws://{}/thc", self.addr)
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
        let (torch, enable, z) = {
            let mut m = shared.machine();
            // Sent under the lock: no report can show the new state before its alarm line.
            for line in m.tick(TICK.as_secs_f64()) {
                let _ = shared.broadcast.send(line);
            }
            for answer in m.take_answers() {
                let to = shared.holder.swap(0, Ordering::Relaxed);
                let _ = shared.answers.send((to, answer));
            }
            (m.torch, m.thc_enable, m.mpos[2])
        };
        shared.thc().tick(TICK.as_secs_f64(), torch, enable, z);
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

async fn http_upload(State(shared): State<Shared>, mut form: Multipart) -> (StatusCode, String) {
    let mut stored = Vec::new();
    loop {
        match form.next_field().await {
            Ok(Some(field)) => {
                let Some(name) = field
                    .file_name()
                    .map(|n| n.trim_start_matches('/').to_owned())
                else {
                    continue; // path and size fields
                };
                match field.text().await {
                    Ok(text) => {
                        shared.machine().sd_files.insert(name.clone(), text);
                        stored.push(name);
                    }
                    Err(e) => return (StatusCode::BAD_REQUEST, e.to_string()),
                }
            }
            Ok(None) => break,
            Err(e) => return (StatusCode::BAD_REQUEST, e.to_string()),
        }
    }
    let files: Vec<_> = stored
        .iter()
        .map(|n| serde_json::json!({ "name": n }))
        .collect();
    (
        StatusCode::OK,
        serde_json::json!({ "status": "ok", "files": files }).to_string(),
    )
}

async fn ws_handler(State(shared): State<Shared>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.protocols(["webui-v3"])
        .on_upgrade(move |socket| session(socket, shared))
}

async fn session(socket: WebSocket, shared: Shared) {
    let id = shared.sessions.fetch_add(1, Ordering::Relaxed) + 1;
    let (mut tx, mut rx) = socket.split();
    let mut alarms = shared.broadcast.subscribe();
    let mut answers = shared.answers.subscribe();
    let mut shutdown = shared.shutdown.clone();
    if tx
        .send(Message::Text(format!("currentID:{id}").into()))
        .await
        .is_err()
    {
        return;
    }
    let mut pending = Vec::new();
    // Lines that arrived while the machine held an earlier one; FluidNC leaves them unread.
    let mut waiting = VecDeque::new();
    loop {
        let (mut answer, broadcast): (Vec<String>, Vec<String>) = tokio::select! {
            frame = rx.next() => match frame {
                Some(Ok(Message::Binary(b))) => (handle_input(&shared, id, &mut pending, &mut waiting, &b), Vec::new()),
                Some(Ok(Message::Text(t))) => (handle_input(&shared, id, &mut pending, &mut waiting, t.as_bytes()), Vec::new()),
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => continue,
            },
            _ = shutdown.changed() => break,
            line = alarms.recv() => match line {
                Ok(l) => (Vec::new(), vec![l]),
                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            },
            ok = answers.recv() => match ok {
                Ok((to, l)) if to == id => (vec![l], Vec::new()),
                Ok(_) | Err(broadcast::error::RecvError::Lagged(_)) => continue,
                Err(broadcast::error::RecvError::Closed) => break,
            },
        };
        // A reset or an answer may have ended the hold: read on.
        answer.extend(read_waiting(&shared, id, &mut waiting));
        // Alarms raised meanwhile go out before the answer, as FluidNC prints them before any
        // later report.
        let mut out = broadcast;
        while let Ok(l) = alarms.try_recv() {
            out.push(l);
        }
        out.extend(answer);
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

async fn thc_handler(State(shared): State<Shared>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.on_upgrade(move |socket| thc_session(socket, shared))
}

/// Status ten times a second, like the firmware; answers to `get`/`set` in between.
async fn thc_session(socket: WebSocket, shared: Shared) {
    let (mut tx, mut rx) = socket.split();
    let mut shutdown = shared.shutdown.clone();
    let mut every = tokio::time::interval(Duration::from_millis(100));
    loop {
        let out = tokio::select! {
            _ = every.tick() => shared.thc().status(),
            frame = rx.next() => match frame {
                Some(Ok(Message::Text(t))) => match shared.thc().request(&t) {
                    Some(answer) => answer,
                    None => continue,
                },
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => continue,
            },
            _ = shutdown.changed() => break,
        };
        if tx.send(Message::Text(out.into())).await.is_err() {
            break;
        }
    }
}

/// Realtime bytes act at once wherever they appear; other bytes collect into lines, which wait
/// in `waiting` while the machine holds a line.
fn handle_input(
    shared: &Shared,
    id: u32,
    pending: &mut Vec<u8>,
    waiting: &mut VecDeque<String>,
    data: &[u8],
) -> Vec<String> {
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
                waiting.push_back(String::from_utf8_lossy(pending).into_owned());
                pending.clear();
                out.extend(read_waiting(shared, id, waiting));
            }
            b'\r' => {}
            _ => pending.push(b),
        }
    }
    out
}

/// Executes waiting lines until the machine holds one (its `ok` comes later).
fn read_waiting(shared: &Shared, id: u32, waiting: &mut VecDeque<String>) -> Vec<String> {
    let mut out = Vec::new();
    let mut m = shared.machine();
    while !m.holds_answer() {
        let Some(line) = waiting.pop_front() else {
            break;
        };
        out.extend(m.execute(&line));
        for alarm in m.take_broadcast() {
            let _ = shared.broadcast.send(alarm);
        }
        if m.holds_answer() {
            shared.holder.store(id, Ordering::Relaxed);
        }
    }
    out
}
