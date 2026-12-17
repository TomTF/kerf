//! A controller that says only what the test tells it to: for the failures the simulator does
//! not make on its own (silence, a missing or garbled answer, an alarm without `ALARM:` line).
//!
//! Serves one WebSocket client at a time on `/` (subprotocol `webui-v3`, like FluidNC) and on
//! `/thc` (like the THC). Every frame the client sends is handed to the test unchanged.

use axum::Router;
use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::IntoResponse;
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{Mutex, mpsc, watch};

/// How long [`Scripted::frame`] waits.
const FRAME_WAIT: Duration = Duration::from_secs(5);

enum Out {
    Binary(Vec<u8>),
    Text(String),
    Close,
}

#[derive(Clone)]
struct Shared {
    frames: mpsc::UnboundedSender<Vec<u8>>,
    out: Arc<Mutex<mpsc::UnboundedReceiver<Out>>>,
    shutdown: watch::Receiver<bool>,
}

/// A running scripted controller. Dropping it closes the socket.
pub struct Scripted {
    pub addr: SocketAddr,
    frames: mpsc::UnboundedReceiver<Vec<u8>>,
    out: mpsc::UnboundedSender<Out>,
    shutdown: watch::Sender<bool>,
    server: tokio::task::JoinHandle<()>,
}

impl Scripted {
    /// Starts on a free local port.
    pub async fn start() -> std::io::Result<Self> {
        let (frames_tx, frames) = mpsc::unbounded_channel();
        let (out, out_rx) = mpsc::unbounded_channel();
        let (shutdown, shutdown_rx) = watch::channel(false);
        let shared = Shared {
            frames: frames_tx,
            out: Arc::new(Mutex::new(out_rx)),
            shutdown: shutdown_rx,
        };
        let listener = tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?;
        let addr = listener.local_addr()?;
        let app = Router::new()
            .route("/", get(upgrade))
            .route("/thc", get(upgrade))
            .with_state(shared);
        let server = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        Ok(Self {
            addr,
            frames,
            out,
            shutdown,
            server,
        })
    }

    pub fn ws_url(&self) -> String {
        format!("ws://{}/", self.addr)
    }

    /// Sends `line` and a line end as one binary frame, the way FluidNC sends its output.
    pub fn send_line(&self, line: &str) {
        let _ = self
            .out
            .send(Out::Binary(format!("{line}\r\n").into_bytes()));
    }

    /// Sends a text frame (the THC's JSON, FluidNC's `currentID:`).
    pub fn send_text(&self, text: &str) {
        let _ = self.out.send(Out::Text(text.to_owned()));
    }

    /// Closes the WebSocket cleanly.
    pub fn close(&self) {
        let _ = self.out.send(Out::Close);
    }

    /// The next frame from the client; `None` after 5 s or once it is gone.
    pub async fn frame(&mut self) -> Option<Vec<u8>> {
        tokio::time::timeout(FRAME_WAIT, self.frames.recv())
            .await
            .ok()
            .flatten()
    }

    /// The next frame that is not a status request (`?`), as trimmed text.
    pub async fn line(&mut self) -> Option<String> {
        loop {
            let f = self.frame().await?;
            if f != b"?" {
                return Some(text(&f));
            }
        }
    }

    /// Every frame but status requests that arrives within `wait`, as trimmed text.
    pub async fn lines_for(&mut self, wait: Duration) -> Vec<String> {
        let until = tokio::time::Instant::now() + wait;
        let mut out = Vec::new();
        while let Ok(Some(f)) = tokio::time::timeout_at(until, self.frames.recv()).await {
            if f != b"?" {
                out.push(text(&f));
            }
        }
        out
    }
}

fn text(frame: &[u8]) -> String {
    String::from_utf8_lossy(frame).trim().to_owned()
}

impl Drop for Scripted {
    fn drop(&mut self) {
        let _ = self.shutdown.send(true);
        self.server.abort();
    }
}

async fn upgrade(State(shared): State<Shared>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.protocols(["webui-v3"])
        .on_upgrade(move |socket| session(socket, shared))
}

async fn session(socket: WebSocket, shared: Shared) {
    let (mut tx, mut rx) = socket.split();
    let mut out = shared.out.lock().await;
    let mut shutdown = shared.shutdown.clone();
    loop {
        let msg = tokio::select! {
            frame = rx.next() => match frame {
                Some(Ok(Message::Binary(b))) => { let _ = shared.frames.send(b.to_vec()); continue; }
                Some(Ok(Message::Text(t))) => { let _ = shared.frames.send(t.as_bytes().to_vec()); continue; }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                Some(Ok(_)) => continue,
            },
            o = out.recv() => match o {
                Some(Out::Binary(b)) => Message::Binary(b.into()),
                Some(Out::Text(t)) => Message::Text(t.into()),
                Some(Out::Close) | None => {
                    let _ = tx.send(Message::Close(None)).await;
                    break;
                }
            },
            _ = shutdown.changed() => break,
        };
        if tx.send(msg).await.is_err() {
            break;
        }
    }
}
