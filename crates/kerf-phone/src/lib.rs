//! A photo or words from the phone: Kerf serves one page in the own network, the QR code leads to it.
//!
//! No app, no account, no foreign server. The page can do one thing, hand over a picture and words;
//! what becomes of them is up to the UI. Nothing here can reach the machine.
//!
//! Who may send: only devices in the own network, and only with the key that stands in the QR code.
//! The key is in the address behind the `#`, so it never is part of a request line. The way is plain
//! HTTP (a certificate for an address like `192.168.0.20` does not exist): whoever listens in on the
//! own Wi-Fi could read along.

use axum::Router;
use axum::body::Body;
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, oneshot};

/// Where the page is served, the first that is free. Far apart: WSL in mirrored mode takes a block of
/// 4096 ports, elsewhere after every start, and no list of open ports shows it.
const PORTS: [u16; 6] = [47_815, 37_815, 27_815, 17_815, 47_816, 37_816];
/// Largest message taken (bytes). The page makes a photo about 1 MB.
const MAX_BODY: usize = 12 << 20;
/// Longest text taken (characters), as the field in Kerf.
const MAX_TEXT: usize = 2000;
/// Longest wait for a message to come in.
const RECEIVE: Duration = Duration::from_secs(60);
const KEY_HEADER: &str = "x-kerf-key";

/// What came from the phone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Event {
    /// A phone with the right key opened the page.
    Seen,
    /// A photo (JPEG, base64), words or both.
    Sent { photo: Option<String>, text: String },
}

/// A new key: 128 bits by chance, as 32 hexadecimal digits.
pub fn new_key() -> std::io::Result<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| std::io::Error::other(e.to_string()))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// Whether a stored key is one of ours.
pub fn is_key(key: &str) -> bool {
    key.len() == 32 && key.bytes().all(|c| c.is_ascii_hexdigit())
}

/// The address this computer has in its network (no packet is sent); `None` without one.
pub fn own_address() -> Option<Ipv4Addr> {
    let sock = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    sock.connect(SocketAddr::from(([192, 0, 2, 1], 9))).ok()?;
    match sock.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if ip.is_private() || ip.is_link_local() => Some(ip),
        _ => None,
    }
}

/// The page as the phone opens it.
pub fn page_url(ip: Ipv4Addr, port: u16, key: &str) -> String {
    format!("http://{ip}:{port}/#{key}")
}

/// A QR code to draw: the dark squares as an SVG path in a square of `size` units, with the quiet
/// border a camera needs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Qr {
    pub size: usize,
    pub path: String,
}

pub fn qr(text: &str) -> Option<Qr> {
    const BORDER: usize = 4;
    let code = qrcode::QrCode::with_error_correction_level(text, qrcode::EcLevel::M).ok()?;
    let width = code.width();
    let dark: Vec<bool> = code
        .to_colors()
        .into_iter()
        .map(|c| c == qrcode::Color::Dark)
        .collect();
    let mut path = String::new();
    // One bar for squares side by side: no hairlines between them.
    for (y, row) in dark.chunks(width).enumerate() {
        let mut x = 0;
        while x < width {
            let run = row[x..].iter().take_while(|d| **d).count();
            if run > 0 {
                path.push_str(&format!("M{} {}h{run}v1h-{run}z", x + BORDER, y + BORDER));
            }
            x += run.max(1);
        }
    }
    Some(Qr {
        size: width + 2 * BORDER,
        path,
    })
}

/// The page while it is served; dropped, it is gone and nothing is taken any more.
pub struct Service {
    port: u16,
    open: Arc<AtomicBool>,
    _stop: oneshot::Sender<()>,
}

impl Service {
    pub fn port(&self) -> u16 {
        self.port
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        // Connections still open are not cut off, but get nothing done.
        self.open.store(false, Ordering::Release);
    }
}

#[derive(Clone)]
struct Desk {
    key: Arc<str>,
    open: Arc<AtomicBool>,
    events: mpsc::UnboundedSender<Event>,
}

impl Desk {
    /// Whether the request has the key. Every digit is compared, so the time tells nothing.
    fn knows(&self, headers: &HeaderMap) -> bool {
        let given = headers
            .get(KEY_HEADER)
            .map(HeaderValue::as_bytes)
            .unwrap_or_default();
        self.open.load(Ordering::Acquire)
            && given.len() == self.key.len()
            && given
                .iter()
                .zip(self.key.as_bytes())
                .fold(0, |d, (a, b)| d | (a ^ b))
                == 0
    }
}

/// The first port that is free, `known` before all others: a page on a home screen has it.
async fn listen(ip: Ipv4Addr, known: Option<u16>) -> std::io::Result<TcpListener> {
    let mut last = std::io::Error::other("no port");
    for port in known.into_iter().chain(PORTS) {
        match TcpListener::bind((ip, port)).await {
            Ok(l) => return Ok(l),
            Err(e) => last = e,
        }
    }
    Err(last)
}

/// Serves the page until the [`Service`] is dropped, at the port a phone already knows if it is free.
pub async fn serve(
    key: &str,
    known: Option<u16>,
    events: mpsc::UnboundedSender<Event>,
) -> std::io::Result<Service> {
    serve_on(listen(Ipv4Addr::UNSPECIFIED, known).await?, key, events)
}

/// As [`serve`], at a listener of the caller's.
pub fn serve_on(
    listener: TcpListener,
    key: &str,
    events: mpsc::UnboundedSender<Event>,
) -> std::io::Result<Service> {
    if !is_key(key) {
        return Err(std::io::Error::other("no key"));
    }
    let port = listener.local_addr()?.port();
    let open = Arc::new(AtomicBool::new(true));
    let desk = Desk {
        key: key.into(),
        open: open.clone(),
        events,
    };
    let app = Router::new()
        .route("/", get(page))
        .route(
            "/page.css",
            get(|| file("text/css", include_bytes!("../page/page.css"))),
        )
        .route(
            "/page.js",
            get(|| file("text/javascript", include_bytes!("../page/page.js"))),
        )
        .route(
            "/icon.png",
            get(|| file("image/png", include_bytes!("../page/icon.png"))),
        )
        .route("/hello", get(hello))
        .route("/send", post(send))
        .layer(middleware::from_fn(guard))
        .with_state(desk);
    let (stop, stopped) = oneshot::channel::<()>();
    tokio::spawn(async move {
        let server = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        );
        // The sender dropped: the listener is closed at once, open connections end with their answer.
        tokio::select! {
            r = server => if let Err(e) = r { tracing::warn!(%e, "the page for the phone ended") },
            _ = stopped => {}
        }
    });
    Ok(Service {
        port,
        open,
        _stop: stop,
    })
}

/// Only the own network gets an answer; and every answer says what the page may do.
async fn guard(ConnectInfo(from): ConnectInfo<SocketAddr>, req: Request, next: Next) -> Response {
    let near = match from.ip() {
        IpAddr::V4(ip) => ip.is_private() || ip.is_loopback() || ip.is_link_local(),
        IpAddr::V6(_) => false,
    };
    if !near {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    for (name, value) in [
        (
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        ),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
        // After an update of Kerf the phone gets the new page.
        (header::CACHE_CONTROL, "no-store"),
    ] {
        h.insert(name, HeaderValue::from_static(value));
    }
    res
}

async fn page() -> impl IntoResponse {
    let html = include_str!("../page/index.html").replace("{{lang}}", kerf_i18n::pick("de", "en"));
    ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], html)
}

async fn file(kind: &'static str, bytes: &'static [u8]) -> ([(HeaderName, &'static str); 1], Body) {
    ([(header::CONTENT_TYPE, kind)], Body::from(bytes))
}

async fn hello(State(desk): State<Desk>, headers: HeaderMap) -> StatusCode {
    if !desk.knows(&headers) {
        return StatusCode::FORBIDDEN;
    }
    match desk.events.send(Event::Seen) {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(_) => StatusCode::SERVICE_UNAVAILABLE,
    }
}

#[derive(Deserialize)]
struct Message {
    #[serde(default)]
    photo: Option<String>,
    #[serde(default)]
    text: String,
}

/// The key is asked for before anything of the message is read.
async fn send(State(desk): State<Desk>, headers: HeaderMap, body: Body) -> StatusCode {
    if !desk.knows(&headers) {
        return StatusCode::FORBIDDEN;
    }
    let bytes = match tokio::time::timeout(RECEIVE, axum::body::to_bytes(body, MAX_BODY)).await {
        Ok(Ok(b)) => b,
        Ok(Err(_)) => return StatusCode::PAYLOAD_TOO_LARGE,
        Err(_) => return StatusCode::REQUEST_TIMEOUT,
    };
    let Ok(Message { photo, text }) = serde_json::from_slice(&bytes) else {
        return StatusCode::BAD_REQUEST;
    };
    if photo.as_ref().is_some_and(|p| !is_jpeg(p)) {
        return StatusCode::UNSUPPORTED_MEDIA_TYPE;
    }
    let text: String = text.trim().chars().take(MAX_TEXT).collect();
    if photo.is_none() && text.is_empty() {
        return StatusCode::BAD_REQUEST;
    }
    // Uncoupled while it came in.
    if !desk.knows(&headers) {
        return StatusCode::FORBIDDEN;
    }
    match desk.events.send(Event::Sent { photo, text }) {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(_) => StatusCode::SERVICE_UNAVAILABLE,
    }
}

/// Base64 that starts as a JPEG does. The UI draws it anew before it uses it.
fn is_jpeg(b64: &str) -> bool {
    b64.starts_with("/9j/")
        && b64
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'='))
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "0123456789abcdef0123456789abcdef";

    async fn start() -> (Service, String, mpsc::UnboundedReceiver<Event>) {
        let (tx, rx) = mpsc::unbounded_channel();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let s = serve_on(listener, KEY, tx).unwrap();
        let base = format!("http://127.0.0.1:{}", s.port());
        (s, base, rx)
    }

    async fn post_to(base: &str, key: &str, body: impl Into<reqwest::Body>) -> u16 {
        reqwest::Client::new()
            .post(format!("{base}/send"))
            .header(KEY_HEADER, key)
            .body(body)
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    }

    #[tokio::test]
    async fn a_taken_port_is_passed_over_and_a_known_one_comes_first() {
        let known = listen(Ipv4Addr::LOCALHOST, Some(0)).await.unwrap();
        let port = known.local_addr().unwrap().port();
        let other = listen(Ipv4Addr::LOCALHOST, Some(port)).await.unwrap();
        assert!(PORTS.contains(&other.local_addr().unwrap().port()));
        drop(known);
        let again = listen(Ipv4Addr::LOCALHOST, Some(port)).await.unwrap();
        assert_eq!(again.local_addr().unwrap().port(), port);
    }

    #[tokio::test]
    async fn a_photo_and_words_arrive() {
        let (_s, base, mut rx) = start().await;
        let body = r#"{"photo":"/9j/4AAQ","text":"  Löcher für M8 "}"#;
        assert_eq!(post_to(&base, KEY, body).await, 204);
        assert_eq!(
            rx.try_recv().unwrap(),
            Event::Sent {
                photo: Some("/9j/4AAQ".into()),
                text: "Löcher für M8".into()
            }
        );
        // Words alone, and as the page writes it without a photo.
        assert_eq!(
            post_to(&base, KEY, r#"{"photo":null,"text":"Ring"}"#).await,
            204
        );
        assert!(matches!(
            rx.try_recv().unwrap(),
            Event::Sent { photo: None, .. }
        ));
    }

    #[tokio::test]
    async fn without_the_key_nothing_is_taken() {
        let (_s, base, mut rx) = start().await;
        let body = r#"{"text":"x"}"#;
        for key in ["", "0", "1123456789abcdef0123456789abcdef", &KEY[..31]] {
            assert_eq!(post_to(&base, key, body).await, 403, "{key}");
        }
        assert_eq!(
            reqwest::get(format!("{base}/hello"))
                .await
                .unwrap()
                .status(),
            403
        );
        assert!(rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn only_pictures_and_words_of_a_sensible_size() {
        let (_s, base, mut rx) = start().await;
        assert_eq!(post_to(&base, KEY, r#"{"photo":"PHN2Zz4="}"#).await, 415);
        assert_eq!(
            post_to(&base, KEY, r#"{"photo":"/9j/\"><script>"}"#).await,
            415
        );
        assert_eq!(post_to(&base, KEY, r#"{"text":"  "}"#).await, 400);
        assert_eq!(post_to(&base, KEY, "nothing").await, 400);
        assert_eq!(post_to(&base, KEY, vec![b'x'; MAX_BODY + 1]).await, 413);
        assert!(rx.try_recv().is_err());
        let long = format!(r#"{{"text":"{}"}}"#, "ä".repeat(MAX_TEXT + 50));
        assert_eq!(post_to(&base, KEY, long).await, 204);
        let Event::Sent { text, .. } = rx.try_recv().unwrap() else {
            panic!()
        };
        assert_eq!(text.chars().count(), MAX_TEXT);
    }

    #[tokio::test]
    async fn the_page_speaks_the_language_of_kerf_and_loads_nothing_from_elsewhere() {
        let (_s, base, _rx) = start().await;
        let res = reqwest::get(&base).await.unwrap();
        let policy = res.headers()["content-security-policy"]
            .to_str()
            .unwrap()
            .to_owned();
        assert!(policy.starts_with("default-src 'none'"));
        let html = res.text().await.unwrap();
        assert!(html.contains(r#"<html lang="de">"#) || html.contains(r#"<html lang="en">"#));
        assert!(!html.contains("http"));
        // Every file it names is there.
        for f in ["page.css", "page.js", "icon.png"] {
            assert!(html.contains(f));
            let r = reqwest::get(format!("{base}/{f}")).await.unwrap();
            assert_eq!(r.status(), 200, "{f}");
        }
    }

    #[tokio::test]
    async fn once_stopped_nobody_answers() {
        let (s, base, mut rx) = start().await;
        let phone = reqwest::Client::new();
        let hello = || {
            phone
                .get(format!("{base}/hello"))
                .header(KEY_HEADER, KEY)
                .send()
        };
        assert_eq!(hello().await.unwrap().status(), 204);
        assert_eq!(rx.recv().await, Some(Event::Seen));
        drop(s);
        // The connection kept open gets a refusal at most, a new one finds nobody.
        if let Ok(r) = hello().await {
            assert_eq!(r.status(), 403);
        }
        assert!(rx.try_recv().is_err());
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(reqwest::get(&base).await.is_err());
    }

    #[test]
    fn a_key_is_long_and_never_the_same() {
        let (a, b) = (new_key().unwrap(), new_key().unwrap());
        assert!(is_key(&a) && is_key(&b) && a != b);
        assert!(!is_key("short") && !is_key(&"g".repeat(32)));
    }

    #[test]
    fn the_code_has_its_border_and_corners() {
        let q = qr(&page_url(Ipv4Addr::new(192, 168, 0, 20), PORTS[0], KEY)).unwrap();
        // The corner mark: a bar of seven at the top left, inside the border.
        assert!(q.path.starts_with("M4 4h7v1h-7z"));
        assert!((33..60).contains(&q.size), "{}", q.size);
    }
}
