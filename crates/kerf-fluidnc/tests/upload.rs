//! SD upload against a fake HTTP server: a wrong, missing or old file must never pass as uploaded.

use kerf_fluidnc::http::{HttpError, upload_sd};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// How the fake card behaves.
#[derive(Clone, Copy)]
struct Card {
    /// Size listed for `kerf-job.nc` before the upload (an old job), if any.
    before: Option<usize>,
    /// The delete removes the old file.
    deletes: bool,
    /// Size listed after the upload, if the file shows at all.
    after: Option<usize>,
}

/// Serves `card`; returns the address and the requests seen (method and path).
async fn serve(card: Card) -> (String, Arc<Mutex<Vec<String>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap().to_string();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = Arc::clone(&seen);
    tokio::spawn(async move {
        let mut listed = card.before;
        loop {
            let Ok((mut sock, _)) = listener.accept().await else {
                return;
            };
            let mut raw = Vec::new();
            let mut buf = [0u8; 4096];
            // Head, then the body by Content-Length.
            let head_end = loop {
                let n = sock.read(&mut buf).await.unwrap();
                raw.extend_from_slice(&buf[..n]);
                if let Some(p) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                    break p + 4;
                }
            };
            let head = String::from_utf8_lossy(&raw[..head_end]).into_owned();
            let length: usize = head
                .lines()
                .find_map(|l| l.strip_prefix("Content-Length: "))
                .map_or(0, |v| v.trim().parse().unwrap());
            while raw.len() < head_end + length {
                let n = sock.read(&mut buf).await.unwrap();
                raw.extend_from_slice(&buf[..n]);
            }
            let request = head.lines().next().unwrap_or_default().to_owned();
            log.lock().unwrap().push(request.clone());
            let body = if request.contains("SD%2FDelete") {
                if card.deletes && listed.is_some() {
                    listed = None;
                    "ok\n".to_owned()
                } else {
                    "error:60\n".to_owned()
                }
            } else if request.contains("SD%2FList") {
                match listed {
                    Some(n) => format!("[FILE: /sd/kerf-job.nc|SIZE:{n}]\nok\n"),
                    None => "ok\n".to_owned(),
                }
            } else if request.starts_with("POST /upload") {
                listed = card.after;
                r#"{"status":"ok"}"#.to_owned()
            } else {
                "error:3\n".to_owned()
            };
            let answer = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = sock.write_all(answer.as_bytes()).await;
        }
    });
    (addr, seen)
}

const JOB: &[u8] = b"G0 X1\n";

fn upload_error(r: Result<(), HttpError>) -> String {
    match r {
        Err(HttpError::Upload(m)) => m,
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn uploads_and_checks_the_size() {
    let (host, seen) = serve(Card {
        before: Some(99),
        deletes: true,
        after: Some(JOB.len()),
    })
    .await;
    upload_sd(&host, "kerf-job.nc", JOB).await.unwrap();
    let seen = seen.lock().unwrap();
    let order: Vec<&str> = seen
        .iter()
        .map(|r| {
            if r.contains("Delete") {
                "delete"
            } else if r.contains("List") {
                "list"
            } else {
                "upload"
            }
        })
        .collect();
    assert_eq!(order, ["delete", "list", "upload", "list"]);
}

#[tokio::test]
async fn wrong_size_on_the_card() {
    let (host, _) = serve(Card {
        before: None,
        deletes: true,
        after: Some(3),
    })
    .await;
    let e = upload_error(upload_sd(&host, "kerf-job.nc", JOB).await);
    assert_eq!(e, "auf der Karte 3 statt 6 Bytes");
}

#[tokio::test]
async fn file_missing_after_the_upload() {
    let (host, _) = serve(Card {
        before: None,
        deletes: true,
        after: None,
    })
    .await;
    let e = upload_error(upload_sd(&host, "kerf-job.nc", JOB).await);
    assert_eq!(e, "Datei nach dem Hochladen nicht auf der Karte");
}

/// Yesterday's job of the same size stays when the delete fails and the upload does not land:
/// the size check alone would pass it.
#[tokio::test]
async fn old_file_that_cannot_be_deleted() {
    let (host, seen) = serve(Card {
        before: Some(JOB.len()),
        deletes: false,
        after: Some(JOB.len()),
    })
    .await;
    let e = upload_error(upload_sd(&host, "kerf-job.nc", JOB).await);
    assert_eq!(e, "die alte Datei ließ sich nicht löschen");
    assert!(
        !seen.lock().unwrap().iter().any(|r| r.starts_with("POST")),
        "nothing uploaded"
    );
}
