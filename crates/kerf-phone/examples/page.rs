//! The page for the phone without Kerf, to look at it: prints its address and what comes in.
//! `cargo run -p kerf-phone --example page`; `-- local` serves it for this computer only, `-- qr` prints the QR code of a made-up address.

use kerf_phone::{Event, new_key, own_address, page_url, qr, serve, serve_on};
use std::net::Ipv4Addr;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> std::io::Result<()> {
    if std::env::args().any(|a| a == "qr") {
        let q = qr(&page_url(
            Ipv4Addr::new(192, 168, 0, 20),
            47_815,
            &"0".repeat(32),
        ));
        println!("{}", serde_json::to_string(&q)?);
        return Ok(());
    }
    let key = new_key()?;
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let local = std::env::args().any(|a| a == "local");
    let s = if local {
        serve_on(TcpListener::bind("127.0.0.1:0").await?, &key, tx)?
    } else {
        serve(&key, None, tx).await?
    };
    let ip = own_address()
        .filter(|_| !local)
        .unwrap_or(Ipv4Addr::LOCALHOST);
    println!("{}", page_url(ip, s.port(), &key));
    while let Some(e) = rx.recv().await {
        match e {
            Event::Seen => println!("seen"),
            Event::Sent { photo, text } => {
                println!("photo {} · {text}", photo.map_or(0, |p| p.len()));
            }
        }
    }
    Ok(())
}
