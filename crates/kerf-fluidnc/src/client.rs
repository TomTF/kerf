//! WebSocket connection to FluidNC.
//!
//! FluidNC v4 serves the WebUI WebSocket on port 80, path `/`, subprotocol `webui-v3`
//! (checked on the real controller on 2026-12-17). Text frames carry session info
//! (`currentID:2`), binary frames carry the Grbl output, possibly several or partial lines.
//! Kerf sends commands and realtime bytes as binary frames.
//!
//! Safety rules built in here:
//! - Realtime bytes (feed hold, reset, …) have their own unbounded channel and go out before
//!   any queued command line, so a stop never waits behind G-code.
//! - If the controller stays silent for [`SILENCE_LIMIT`] while we poll status, the connection
//!   counts as lost. A half-open socket (Wi-Fi gone without a TCP close) must not look alive.
//! - The end of a connection is a `watch` value, not a broadcast event, so it cannot be missed.

use crate::message::Message;
use crate::realtime::Realtime;
use crate::status::Position;
use futures_util::{SinkExt, StreamExt};
use kerf_i18n::pick;
use std::time::Duration;
use tokio::sync::{broadcast, mpsc, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::{self, Message as WsMessage};

pub const SUBPROTOCOL: &str = "webui-v3";
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
/// No frame for this long while polling `?` means the link is dead.
pub const SILENCE_LIMIT: Duration = Duration::from_secs(2);
/// A controller that never sends a newline must not grow memory without bound.
const MAX_LINE: usize = 4096;
const LINE_QUEUE: usize = 64;

#[derive(Debug, thiserror::Error)]
pub enum ConnectionError {
    WebSocket(#[from] Box<tungstenite::Error>),
    Timeout,
    Closed,
}

/// In the language set with [`kerf_i18n::set`].
impl std::fmt::Display for ConnectionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::WebSocket(e) => write!(f, "WebSocket: {e}"),
            Self::Timeout => {
                let s = CONNECT_TIMEOUT.as_secs();
                f.write_str(&pick(
                    format!("keine Antwort innerhalb von {s} s"),
                    format!("no answer within {s} s"),
                ))
            }
            Self::Closed => f.write_str(pick("Verbindung getrennt", "Connection lost")),
        }
    }
}

impl From<tungstenite::Error> for ConnectionError {
    fn from(e: tungstenite::Error) -> Self {
        Self::WebSocket(Box::new(e))
    }
}

/// What a [`Connection`] reports to its subscribers. The end of the connection is not an
/// event: watch [`Connection::closed`].
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum Event {
    Message(Message),
    /// A line that could not be parsed; kept for the console, never acted on.
    Unparsed(String),
    /// Text frame of the WebUI channel (`currentID:N`, …): FluidNC's session bookkeeping.
    Session(String),
}

/// Open connection. Dropping it closes the socket.
pub struct Connection {
    lines: mpsc::Sender<Vec<u8>>,
    realtime: mpsc::UnboundedSender<u8>,
    events: broadcast::Sender<Event>,
    closed: watch::Receiver<Option<String>>,
    task: JoinHandle<()>,
}

impl Connection {
    /// Connects (at most [`CONNECT_TIMEOUT`]) and polls status every `poll`.
    pub async fn connect(url: &str, poll: Duration) -> Result<Self, ConnectionError> {
        let mut req = url.into_client_request()?;
        req.headers_mut().insert(
            "Sec-WebSocket-Protocol",
            HeaderValue::from_static(SUBPROTOCOL),
        );
        let (ws, _) = tokio::time::timeout(CONNECT_TIMEOUT, tokio_tungstenite::connect_async(req))
            .await
            .map_err(|_| ConnectionError::Timeout)??;
        let (lines, lines_rx) = mpsc::channel(LINE_QUEUE);
        let (realtime, realtime_rx) = mpsc::unbounded_channel();
        let (events, _) = broadcast::channel(256);
        let (closed_tx, closed) = watch::channel(None);
        let io = Io {
            lines: lines_rx,
            realtime: realtime_rx,
            events: events.clone(),
            closed: closed_tx,
            poll,
        };
        let task = tokio::spawn(io.run(ws));
        Ok(Self {
            lines,
            realtime,
            events,
            closed,
            task,
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Event> {
        self.events.subscribe()
    }

    /// `None` while open; the reason once the connection has ended.
    pub fn closed(&self) -> watch::Receiver<Option<String>> {
        self.closed.clone()
    }

    pub fn is_open(&self) -> bool {
        self.closed.borrow().is_none()
    }

    /// Queues one command line (G-code or `$` command); the newline is added here.
    /// Waits while [`LINE_QUEUE`] lines are already queued.
    ///
    /// Meant for single console lines. It does not match `ok`/`error` to the line or respect the
    /// controller's receive buffer, so jobs must not be streamed with it (that comes in stage 1).
    pub async fn send_line(&self, line: &str) -> Result<(), ConnectionError> {
        if !self.is_open() {
            return Err(ConnectionError::Closed);
        }
        let mut bytes = line.trim_end().as_bytes().to_vec();
        bytes.push(b'\n');
        self.lines
            .send(bytes)
            .await
            .map_err(|_| ConnectionError::Closed)
    }

    /// Sends a realtime byte ahead of all queued lines. Never waits.
    pub fn realtime(&self, rt: Realtime) -> Result<(), ConnectionError> {
        if !self.is_open() {
            return Err(ConnectionError::Closed);
        }
        self.realtime
            .send(rt.byte())
            .map_err(|_| ConnectionError::Closed)
    }
}

impl Drop for Connection {
    fn drop(&mut self) {
        self.task.abort();
    }
}

type Ws =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

struct Io {
    lines: mpsc::Receiver<Vec<u8>>,
    realtime: mpsc::UnboundedReceiver<u8>,
    events: broadcast::Sender<Event>,
    closed: watch::Sender<Option<String>>,
    poll: Duration,
}

impl Io {
    async fn run(mut self, ws: Ws) {
        let reason = self.pump(ws).await;
        tracing::info!(%reason, "fluidnc connection ended");
        let _ = self.closed.send(Some(reason));
    }

    async fn pump(&mut self, ws: Ws) -> String {
        let (mut sink, mut stream) = ws.split();
        let mut buf = LineBuffer::default();
        let mut wco: Option<Position> = None;
        let mut ticker = tokio::time::interval(self.poll);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut last_frame = Instant::now();

        loop {
            let outgoing = tokio::select! {
                // Order matters: realtime bytes first, then incoming frames, then lines and polling.
                biased;
                Some(b) = self.realtime.recv() => vec![b],
                frame = stream.next() => {
                    last_frame = Instant::now();
                    match frame {
                        Some(Ok(WsMessage::Binary(data))) => {
                            for line in buf.push(&data) {
                                // No subscriber is not an error: the UI may not listen yet.
                                let _ = self.events.send(classify(&line, &mut wco));
                            }
                        }
                        Some(Ok(WsMessage::Text(t))) => {
                            let _ = self.events.send(Event::Session(t.to_string()));
                        }
                        Some(Ok(WsMessage::Close(_))) | None => {
                            return pick("vom Controller geschlossen", "closed by the controller").into();
                        }
                        Some(Ok(_)) => {} // ping/pong is answered by tungstenite
                        Some(Err(e)) => return e.to_string(),
                    }
                    continue;
                }
                Some(line) = self.lines.recv() => line,
                _ = ticker.tick() => {
                    if last_frame.elapsed() > SILENCE_LIMIT {
                        let s = SILENCE_LIMIT.as_secs();
                        return pick(format!("keine Antwort seit {s} s"), format!("no answer for {s} s"));
                    }
                    vec![Realtime::StatusReport.byte()]
                }
            };
            // A half-open socket with a full TCP buffer would block here forever.
            match tokio::time::timeout(SILENCE_LIMIT, sink.send(WsMessage::binary(outgoing))).await
            {
                Ok(Ok(())) => {}
                Ok(Err(e)) => return e.to_string(),
                Err(_) => {
                    let s = SILENCE_LIMIT.as_secs();
                    return pick(
                        format!("Senden hängt seit {s} s"),
                        format!("sending stuck for {s} s"),
                    );
                }
            }
        }
    }
}

fn classify(line: &str, wco: &mut Option<Position>) -> Event {
    match Message::parse(line) {
        Ok(Message::Status(mut s)) => {
            *wco = s.fill_positions(*wco);
            Event::Message(Message::Status(s))
        }
        Ok(m) => Event::Message(m),
        Err(e) => {
            tracing::warn!(%e, "unparsed line");
            Event::Unparsed(line.to_owned())
        }
    }
}

/// Splits a byte stream into lines; keeps an incomplete tail for the next frame.
#[derive(Default)]
struct LineBuffer(Vec<u8>);

impl LineBuffer {
    fn push(&mut self, data: &[u8]) -> Vec<String> {
        self.0.extend_from_slice(data);
        let mut out = Vec::new();
        let mut start = 0;
        while let Some(pos) = self.0[start..].iter().position(|&b| b == b'\n') {
            let text = String::from_utf8_lossy(&self.0[start..start + pos])
                .trim()
                .to_owned();
            if !text.is_empty() {
                out.push(text);
            }
            start += pos + 1;
        }
        self.0.drain(..start);
        if self.0.len() > MAX_LINE {
            tracing::warn!(len = self.0.len(), "line too long, dropped");
            self.0.clear();
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn line_buffer_joins_partial_frames() {
        let mut b = LineBuffer::default();
        assert!(b.push(b"<Idle|MPos:0,0").is_empty());
        assert_eq!(
            b.push(b",0>\r\nok\n[MSG:x"),
            vec!["<Idle|MPos:0,0,0>", "ok"]
        );
        assert_eq!(b.push(b"]\n"), vec!["[MSG:x]"]);
    }

    #[test]
    fn line_buffer_drops_endless_lines() {
        let mut b = LineBuffer::default();
        assert!(b.push(&[b'x'; MAX_LINE + 1]).is_empty());
        assert_eq!(b.push(b"ok\n"), vec!["ok"]);
    }
}
