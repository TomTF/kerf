//! The THC client against a THC whose every message the test writes.

use kerf_sim::scripted::Scripted;
use kerf_thc::{Settings, ThcClient, ThcError};
use std::time::Duration;
use tokio::time::timeout;

const STATUS: &str = r#"{"type":"status","state":"AUS","code":0,"hold":"","volts":0,"target":120,"offset":0,"en":0,"arc":0,"adc":1,"mux":0}"#;

async fn connected() -> (Scripted, ThcClient) {
    let thc = Scripted::start().await.unwrap();
    let client = ThcClient::connect(&format!("ws://{}/thc", thc.addr))
        .await
        .unwrap();
    (thc, client)
}

async fn closed_reason(client: &ThcClient) -> String {
    let mut closed = client.closed();
    timeout(Duration::from_secs(5), closed.wait_for(Option::is_some))
        .await
        .expect("closed within 5 s")
        .unwrap()
        .clone()
        .unwrap()
}

/// Sends a status every 100 ms for `secs`, so the link stays alive meanwhile.
async fn keep_alive(thc: &Scripted, secs: f64) {
    for _ in 0..(secs * 10.0) as usize {
        thc.send_text(STATUS);
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

fn request_id(frame: &[u8]) -> i64 {
    let v: serde_json::Value = serde_json::from_slice(frame).unwrap();
    v["id"].as_i64().unwrap()
}

#[tokio::test]
async fn silence_ends_the_connection() {
    let (thc, client) = connected().await;
    thc.send_text(STATUS);
    let mut status = client.status();
    status.wait_for(Option::is_some).await.unwrap();
    assert_eq!(closed_reason(&client).await, "THC sendet nichts mehr");
}

/// A firmware whose status Kerf cannot read must not look alive with a frozen value.
#[tokio::test]
async fn unreadable_status_ends_the_connection() {
    let (thc, client) = connected().await;
    let no_mux = STATUS.replace(r#","mux":0"#, "");
    let send = async {
        for _ in 0..40 {
            thc.send_text(&no_mux);
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    };
    let (reason, ()) = tokio::join!(closed_reason(&client), async {
        let _ = timeout(Duration::from_secs(5), send).await;
    });
    assert_eq!(reason, "THC-Status nicht lesbar");
    assert!(client.status().borrow().is_none());
}

/// An answer that comes after its request timed out must not answer the next request.
#[tokio::test]
async fn late_answer_does_not_answer_the_next_request() {
    let (mut thc, client) = connected().await;
    let script = async {
        let first = thc.frame().await.unwrap();
        assert_eq!(request_id(&first), 1);
        // No answer while the first request times out (2 s).
        keep_alive(&thc, 2.2).await;
        let second = thc.frame().await.unwrap();
        assert_eq!(request_id(&second), 2);
        thc.send_text(r#"{"type":"settings","id":1,"ok":1,"targetVolts":111}"#);
        thc.send_text(r#"{"type":"settings","id":2,"ok":1,"targetVolts":122}"#);
        keep_alive(&thc, 0.3).await;
    };
    let ask = async {
        assert!(matches!(client.settings().await, Err(ThcError::Timeout)));
        client.settings().await
    };
    let (second, ()) = tokio::join!(ask, script);
    assert_eq!(second.unwrap()["targetVolts"], 122.0);
}

/// The firmware answers "busy" with id −1: that answer goes to the request waiting now.
#[tokio::test]
async fn busy_answer_refuses_the_waiting_request() {
    let (mut thc, client) = connected().await;
    let script = async {
        thc.frame().await.unwrap();
        thc.send_text(r#"{"type":"settings","id":-1,"ok":0,"error":"beschäftigt"}"#);
    };
    let (answer, ()) = tokio::join!(client.settings(), script);
    assert!(matches!(answer, Err(ThcError::Refused(r)) if r == "beschäftigt"));
}

/// A `set` answered with settings that lack the new value was not written.
#[tokio::test]
async fn set_answer_without_the_new_value_is_refused() {
    let (mut thc, client) = connected().await;
    let script = async {
        let req = thc.frame().await.unwrap();
        let id = request_id(&req);
        thc.send_text(&format!(
            r#"{{"type":"settings","id":{id},"ok":1,"targetVolts":120}}"#
        ));
    };
    let values = Settings::from([("targetVolts".to_owned(), 131.0)]);
    let (answer, ()) = tokio::join!(client.set(values), script);
    assert!(
        matches!(&answer, Err(ThcError::Refused(r)) if r == "THC hat targetVolts nicht übernommen"),
        "{answer:?}"
    );
}
