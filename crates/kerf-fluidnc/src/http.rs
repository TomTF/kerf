//! FluidNC's HTTP side (port 80, next to the WebSocket): commands whose answer should not mix
//! into the WebSocket stream, the SD card upload and finding controllers on the local network.
//!
//! A minimal HTTP/1.1 client over a plain TCP socket: the controller sits in the local network,
//! never behind TLS, and a few requests do not justify a full HTTP stack.
//!
//! Upload format as in FluidNC's WebUI v3 (`POST /upload`, multipart: `path`, `<name>S` = size,
//! file part `myfile[]` named with the full path). Checked against the simulator only so far;
//! the real SD card is not readable yet (Hardware-ToDo H1).

use kerf_i18n::pick;
use serde::Serialize;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

/// A single request, connect to last byte.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(5);
/// Uploads of large jobs over Wi-Fi take a while.
pub const UPLOAD_TIMEOUT: Duration = Duration::from_secs(60);
/// Per host while scanning the network.
pub const SCAN_TIMEOUT: Duration = Duration::from_millis(900);
const MAX_RESPONSE: usize = 1 << 20;

#[derive(Debug, thiserror::Error)]
pub enum HttpError {
    Io(#[from] std::io::Error),
    Timeout(u64),
    Malformed,
    Status(u16),
    Address(String),
    Upload(String),
}

/// In the language set with [`kerf_i18n::set`].
impl std::fmt::Display for HttpError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let text = match self {
            Self::Io(e) => e.to_string(),
            Self::Timeout(s) => pick(
                format!("keine Antwort innerhalb von {s} s"),
                format!("no answer within {s} s"),
            ),
            Self::Malformed => pick("Antwort nicht lesbar", "answer not readable").into(),
            Self::Status(code) => format!("HTTP {code}"),
            Self::Address(a) => pick(
                format!("Adresse nicht lesbar: {a}"),
                format!("address not readable: {a}"),
            ),
            Self::Upload(why) => pick(
                format!("Hochladen nicht bestätigt: {why}"),
                format!("upload not confirmed: {why}"),
            ),
        };
        f.write_str(&text)
    }
}

/// `host:port` of the HTTP server behind a WebSocket URL (`ws://192.168.0.190/` → `192.168.0.190:80`).
pub fn http_host(ws_url: &str) -> Result<String, HttpError> {
    let rest = ws_url
        .get(..5)
        .filter(|s| s.eq_ignore_ascii_case("ws://"))
        .map(|_| &ws_url[5..])
        .ok_or_else(|| HttpError::Address(ws_url.to_owned()))?;
    let host = rest.split('/').next().unwrap_or_default();
    if host.is_empty() {
        return Err(HttpError::Address(ws_url.to_owned()));
    }
    Ok(if host.contains(':') {
        host.to_owned()
    } else {
        format!("{host}:80")
    })
}

/// Runs one command (`$SD/List`, `[ESP800]json=yes`, …) and returns its text answer.
pub async fn command(host: &str, cmd: &str) -> Result<String, HttpError> {
    let path = format!("/command?plain={}", encode(cmd));
    let body = request(host, "GET", &path, None, REQUEST_TIMEOUT).await?;
    Ok(String::from_utf8_lossy(&body).into_owned())
}

/// Whether the SD card answers a listing.
pub async fn sd_ready(host: &str) -> Result<bool, HttpError> {
    let answer = command(host, "$SD/List").await?;
    // FluidNC: `[MSG:ERR: SD card is inaccessible …]` or `error:…` when the card is missing.
    Ok(!answer.lines().any(|l| {
        let l = l.trim();
        l.starts_with("error") || l.starts_with("[MSG:ERR") || l.contains("inaccessible")
    }))
}

/// Size of `name` in the card's root listing, if it is there.
pub async fn sd_file_size(host: &str, name: &str) -> Result<Option<usize>, HttpError> {
    let answer = command(host, "$SD/List").await?;
    Ok(answer.lines().find_map(|l| listed_size(l, name)))
}

/// `[FILE: /sd/kerf-job.nc|SIZE:1234]` or `[FILE:kerf-job.nc|SIZE:1234]` → 1234.
fn listed_size(line: &str, name: &str) -> Option<usize> {
    let rest = line.trim().strip_prefix("[FILE:")?;
    let (path, size) = rest.split_once("|SIZE:")?;
    let file = path.trim().rsplit('/').next()?;
    if file != name {
        return None;
    }
    size.trim_end_matches(']').trim().parse().ok()
}

/// Uploads `data` to the SD card root as `name` (e.g. `kerf-job.nc`) and checks the stored size,
/// so a failed upload can never leave the previous job there to be run instead. The old file is
/// deleted first, and must be gone: an old job of the same size would pass the size check.
pub async fn upload_sd(host: &str, name: &str, data: &[u8]) -> Result<(), HttpError> {
    // A missing file answers with an error; whether it worked shows in the listing.
    let _ = command(host, &format!("$SD/Delete=/{name}")).await;
    if sd_file_size(host, name).await?.is_some() {
        return Err(HttpError::Upload(
            pick(
                "die alte Datei ließ sich nicht löschen",
                "the old file could not be deleted",
            )
            .into(),
        ));
    }
    post_file(host, name, data).await?;
    match sd_file_size(host, name).await? {
        Some(n) if n == data.len() => Ok(()),
        Some(n) => Err(HttpError::Upload(pick(
            format!("auf der Karte {n} statt {} Bytes", data.len()),
            format!("{n} instead of {} bytes on the card", data.len()),
        ))),
        None => Err(HttpError::Upload(
            pick(
                "Datei nach dem Hochladen nicht auf der Karte",
                "file not on the card after the upload",
            )
            .into(),
        )),
    }
}

async fn post_file(host: &str, name: &str, data: &[u8]) -> Result<(), HttpError> {
    const BOUNDARY: &str = "----kerf-upload-7f3a9c";
    let mut body = Vec::with_capacity(data.len() + 512);
    let mut field = |name: &str, value: &str| {
        body.extend_from_slice(
            format!(
                "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n"
            )
            .as_bytes(),
        );
    };
    field("path", "/");
    // WebUI v3 names the size field after the full path (`/kerf-job.ncS`).
    field(&format!("/{name}S"), &data.len().to_string());
    body.extend_from_slice(
        format!(
            "--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"myfile[]\"; filename=\"/{name}\"\r\nContent-Type: application/octet-stream\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(data);
    body.extend_from_slice(format!("\r\n--{BOUNDARY}--\r\n").as_bytes());
    let content_type = format!("multipart/form-data; boundary={BOUNDARY}");
    request(
        host,
        "POST",
        "/upload",
        Some((&content_type, &body)),
        UPLOAD_TIMEOUT,
    )
    .await?;
    Ok(())
}

/// A controller found on the network.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    /// WebSocket URL to connect to.
    pub url: String,
    pub host_name: String,
    pub version: String,
}

/// Asks `host` (`ip:port`) whether it is a FluidNC controller.
pub async fn identify(host: &str, timeout: Duration) -> Option<Device> {
    let path = format!("/command?plain={}", encode("[ESP800]json=yes"));
    let body = request(host, "GET", &path, None, timeout).await.ok()?;
    let text = String::from_utf8_lossy(&body);
    let start = text.find('{')?;
    let json: serde_json::Value = serde_json::from_str(text[start..].trim()).ok()?;
    let data = json.get("data")?;
    let field = |k: &str| {
        data.get(k)
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_owned()
    };
    if field("FWTarget") != "FluidNC" {
        return None;
    }
    let url = match host.strip_suffix(":80") {
        Some(ip) => format!("ws://{ip}/"),
        None => format!("ws://{host}/"),
    };
    Some(Device {
        url,
        host_name: field("HostName"),
        version: field("FWVersion"),
    })
}

/// Looks for FluidNC controllers in the local /24 network(s), all hosts at once.
pub async fn scan() -> Vec<Device> {
    let Some(own) = local_ipv4() else {
        return Vec::new();
    };
    let [a, b, c, me] = own.octets();
    let tasks: Vec<_> = (1u8..=254)
        .filter(|&d| d != me)
        .map(|d| {
            tokio::spawn(
                async move { identify(&format!("{a}.{b}.{c}.{d}:80"), SCAN_TIMEOUT).await },
            )
        })
        .collect();
    let mut found = Vec::new();
    for t in tasks {
        if let Ok(Some(dev)) = t.await {
            found.push(dev);
        }
    }
    found
}

/// The address this computer uses towards the network (no packet is sent).
fn local_ipv4() -> Option<Ipv4Addr> {
    let sock = std::net::UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    sock.connect(SocketAddr::from(([192, 0, 2, 1], 9))).ok()?;
    match sock.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if !ip.is_loopback() && !ip.is_unspecified() => Some(ip),
        _ => None,
    }
}

async fn request(
    host: &str,
    method: &str,
    path: &str,
    body: Option<(&str, &[u8])>,
    timeout: Duration,
) -> Result<Vec<u8>, HttpError> {
    let run = async {
        let mut stream = TcpStream::connect(host).await?;
        let mut head = format!("{method} {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n");
        if let Some((ct, b)) = body {
            head.push_str(&format!(
                "Content-Type: {ct}\r\nContent-Length: {}\r\n",
                b.len()
            ));
        }
        head.push_str("\r\n");
        stream.write_all(head.as_bytes()).await?;
        if let Some((_, b)) = body {
            stream.write_all(b).await?;
        }
        let mut raw = Vec::new();
        let mut buf = [0u8; 4096];
        loop {
            let n = stream.read(&mut buf).await?;
            if n == 0 {
                break;
            }
            raw.extend_from_slice(&buf[..n]);
            if raw.len() > MAX_RESPONSE {
                return Err(HttpError::Malformed);
            }
        }
        parse_response(&raw)
    };
    tokio::time::timeout(timeout, run)
        .await
        .map_err(|_| HttpError::Timeout(timeout.as_secs().max(1)))?
}

fn parse_response(raw: &[u8]) -> Result<Vec<u8>, HttpError> {
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or(HttpError::Malformed)?;
    let head = std::str::from_utf8(&raw[..split]).map_err(|_| HttpError::Malformed)?;
    let body = &raw[split + 4..];
    let status: u16 = head
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or(HttpError::Malformed)?;
    if !(200..300).contains(&status) {
        return Err(HttpError::Status(status));
    }
    let chunked = head.lines().any(|l| {
        let l = l.to_ascii_lowercase();
        l.starts_with("transfer-encoding:") && l.contains("chunked")
    });
    if chunked {
        dechunk(body)
    } else {
        Ok(body.to_vec())
    }
}

fn dechunk(mut body: &[u8]) -> Result<Vec<u8>, HttpError> {
    let mut out = Vec::new();
    loop {
        let eol = body
            .windows(2)
            .position(|w| w == b"\r\n")
            .ok_or(HttpError::Malformed)?;
        let size_text = std::str::from_utf8(&body[..eol]).map_err(|_| HttpError::Malformed)?;
        let size = usize::from_str_radix(size_text.split(';').next().unwrap_or("").trim(), 16)
            .map_err(|_| HttpError::Malformed)?;
        body = &body[eol + 2..];
        if size == 0 {
            return Ok(out);
        }
        if body.len() < size {
            return Err(HttpError::Malformed);
        }
        out.extend_from_slice(&body[..size]);
        body = body.get(size + 2..).unwrap_or_default();
    }
}

/// Percent-encodes everything but unreserved characters.
fn encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::client::ConnectionError;
    use kerf_i18n::{Lang, scoped};

    #[test]
    fn messages_in_the_set_language() {
        let both = |e: &dyn std::fmt::Display| {
            (
                scoped(Lang::De, || e.to_string()),
                scoped(Lang::En, || e.to_string()),
            )
        };
        assert_eq!(
            both(&HttpError::Timeout(5)),
            (
                "keine Antwort innerhalb von 5 s".into(),
                "no answer within 5 s".into()
            )
        );
        assert_eq!(
            both(&http_host("http://x").unwrap_err()),
            (
                "Adresse nicht lesbar: http://x".into(),
                "address not readable: http://x".into()
            )
        );
        assert_eq!(
            both(&ConnectionError::Closed),
            ("Verbindung getrennt".into(), "Connection lost".into())
        );
        assert_eq!(both(&HttpError::Status(404)).1, "HTTP 404");
    }

    #[test]
    fn host_from_ws_url() {
        assert_eq!(
            http_host("ws://192.168.0.190/").unwrap(),
            "192.168.0.190:80"
        );
        assert_eq!(http_host("ws://127.0.0.1:8081/").unwrap(), "127.0.0.1:8081");
        assert!(http_host("http://x/").is_err());
        assert_eq!(http_host("WS://HOST/").unwrap(), "HOST:80");
        assert_eq!(http_host("ws://host:81/path").unwrap(), "host:81");
        assert!(http_host("ws:///").is_err());
    }

    #[test]
    fn rejects_broken_chunks() {
        assert!(matches!(dechunk(b"5\r\nab"), Err(HttpError::Malformed)));
        assert!(matches!(dechunk(b"zz\r\nab"), Err(HttpError::Malformed)));
        assert!(matches!(
            parse_response(b"HTTP/1.1 200 OK\r\nno end of head"),
            Err(HttpError::Malformed)
        ));
    }

    #[test]
    fn reads_plain_and_chunked_bodies() {
        let plain = b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nok\n";
        assert_eq!(parse_response(plain).unwrap(), b"ok\n");
        let chunked = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n";
        assert_eq!(parse_response(chunked).unwrap(), b"abcde");
        assert!(matches!(
            parse_response(b"HTTP/1.1 404 Not Found\r\n\r\n"),
            Err(HttpError::Status(404))
        ));
    }

    #[test]
    fn reads_listing_sizes() {
        assert_eq!(
            listed_size("[FILE: /sd/kerf-job.nc|SIZE:1234]", "kerf-job.nc"),
            Some(1234)
        );
        assert_eq!(
            listed_size("[FILE:kerf-job.nc|SIZE:7]", "kerf-job.nc"),
            Some(7)
        );
        assert_eq!(
            listed_size("[FILE: /sd/other.nc|SIZE:7]", "kerf-job.nc"),
            None
        );
        assert_eq!(listed_size("ok", "kerf-job.nc"), None);
    }

    #[test]
    fn encodes_commands() {
        assert_eq!(encode("$SD/Run=/a b.nc"), "%24SD%2FRun%3D%2Fa%20b.nc");
    }
}
