//! WebSocket connection to the THC.

use crate::protocol::{self, Incoming, Settings, ThcStatus};
use futures_util::{SinkExt, StreamExt};
use kerf_i18n::pick;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::Message;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(4);
const ANSWER_TIMEOUT: Duration = Duration::from_secs(2);
/// The THC sends ten reports a second; this much silence means it is gone.
const SILENCE: Duration = Duration::from_secs(3);

#[derive(Debug, thiserror::Error)]
pub enum ThcError {
    Connect(String),
    Timeout,
    Closed,
    /// Refused by Kerf's own range check or by the THC, with the reason.
    Refused(String),
}

/// In the language set with [`kerf_i18n::set`].
impl std::fmt::Display for ThcError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Connect(e) => f.write_str(&pick(
                format!("THC nicht erreichbar: {e}"),
                format!("THC not reachable: {e}"),
            )),
            Self::Timeout => f.write_str(pick("THC antwortet nicht", "THC does not answer")),
            Self::Closed => f.write_str(pick(
                "Verbindung zum THC getrennt",
                "Connection to the THC lost",
            )),
            Self::Refused(why) => f.write_str(why),
        }
    }
}

type Reply = oneshot::Sender<Result<Settings, String>>;

/// One connection. Dropping it closes the socket.
pub struct ThcClient {
    requests: mpsc::Sender<(Option<Settings>, Reply)>,
    status: watch::Receiver<Option<ThcStatus>>,
    closed: watch::Receiver<Option<String>>,
    task: tokio::task::JoinHandle<()>,
}

impl ThcClient {
    pub async fn connect(url: &str) -> Result<Self, ThcError> {
        let (ws, _) = tokio::time::timeout(CONNECT_TIMEOUT, tokio_tungstenite::connect_async(url))
            .await
            .map_err(|_| ThcError::Connect(pick("keine Antwort", "no answer").into()))?
            .map_err(|e| ThcError::Connect(e.to_string()))?;
        let (requests, requests_rx) = mpsc::channel(4);
        let (status_tx, status) = watch::channel(None);
        let (closed_tx, closed) = watch::channel(None);
        let task = tokio::spawn(async move {
            let reason = pump(ws, requests_rx, &status_tx).await;
            tracing::info!(%reason, "thc connection ended");
            // `closed` first: a listener that sees the status channel end must find the reason.
            let _ = closed_tx.send(Some(reason));
            drop(status_tx);
        });
        Ok(Self {
            requests,
            status,
            closed,
            task,
        })
    }

    /// Latest status; `None` until the first report.
    pub fn status(&self) -> watch::Receiver<Option<ThcStatus>> {
        self.status.clone()
    }

    /// `None` while open; the reason once the connection has ended.
    pub fn closed(&self) -> watch::Receiver<Option<String>> {
        self.closed.clone()
    }

    pub async fn settings(&self) -> Result<Settings, ThcError> {
        self.ask(None).await
    }

    /// Changes settings. The THC accepts them only while it is off, and all or none. An answer
    /// that does not show the new values (one meant for another request) counts as refused.
    pub async fn set(&self, values: Settings) -> Result<Settings, ThcError> {
        protocol::check(&values).map_err(ThcError::Refused)?;
        let now = self.ask(Some(values.clone())).await?;
        protocol::confirmed(&values, &now).map_err(ThcError::Refused)?;
        Ok(now)
    }

    async fn ask(&self, values: Option<Settings>) -> Result<Settings, ThcError> {
        let (tx, rx) = oneshot::channel();
        self.requests
            .send((values, tx))
            .await
            .map_err(|_| ThcError::Closed)?;
        match tokio::time::timeout(ANSWER_TIMEOUT, rx).await {
            Err(_) => Err(ThcError::Timeout),
            Ok(Err(_)) => Err(ThcError::Closed),
            Ok(Ok(r)) => r.map_err(ThcError::Refused),
        }
    }
}

impl Drop for ThcClient {
    fn drop(&mut self) {
        self.task.abort();
    }
}

type Ws =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// The firmware queues one request at a time (busy answers have id −1), so requests go out one
/// by one: the next only after the answer to the previous one, or after it timed out.
async fn pump(
    ws: Ws,
    mut requests: mpsc::Receiver<(Option<Settings>, Reply)>,
    status: &watch::Sender<Option<ThcStatus>>,
) -> String {
    let (mut sink, mut stream) = ws.split();
    let mut waiting: Option<(i64, Reply, Instant)> = None;
    let mut next_id = 1i64;
    // Only a readable status counts as alive: frames alone would keep a frozen status on screen.
    let mut last_status = Instant::now();
    let mut unreadable = false;
    let mut check = tokio::time::interval(Duration::from_millis(500));
    loop {
        tokio::select! {
            frame = stream.next() => {
                match frame {
                    Some(Ok(Message::Text(t))) => match protocol::parse(&t) {
                        Some(Incoming::Status(s)) => {
                            last_status = Instant::now();
                            unreadable = false;
                            let _ = status.send(Some(s));
                        }
                        Some(Incoming::Settings { id, result }) => {
                            // −1: the THC could not tell which request (busy, unreadable).
                            if let Some((_, reply, _)) = waiting.take_if(|(w, _, _)| *w == id || id == -1) {
                                let _ = reply.send(result);
                            }
                        }
                        None => {
                            unreadable |= protocol::is_status(&t);
                            tracing::debug!(text = %t, "unknown thc message");
                        }
                    },
                    Some(Ok(Message::Close(_))) | None => return "vom THC geschlossen".into(),
                    Some(Ok(_)) => {}
                    Some(Err(e)) => return e.to_string(),
                }
            }
            req = requests.recv(), if waiting.is_none() => {
                let Some((values, reply)) = req else { return "beendet".into() };
                let id = next_id;
                next_id += 1;
                if let Err(e) = sink.send(Message::Text(protocol::request(id, values.as_ref()).into())).await {
                    return e.to_string();
                }
                waiting = Some((id, reply, Instant::now()));
            }
            _ = check.tick() => {
                if last_status.elapsed() > SILENCE {
                    return if unreadable {
                        pick("THC-Status nicht lesbar", "THC status not readable")
                    } else {
                        pick("THC sendet nichts mehr", "THC sends nothing any more")
                    }
                    .into();
                }
                // The caller has given up after ANSWER_TIMEOUT; free the slot for the next one.
                if waiting.as_ref().is_some_and(|(_, r, t)| r.is_closed() || t.elapsed() > ANSWER_TIMEOUT) {
                    waiting = None;
                }
            }
        }
    }
}
