//! The three interfaces against stand-in servers: what goes out, and what is made of the answer.

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use kerf_ai::{Access, Kind, Provider, Question, ask, models};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

type Seen = Arc<Mutex<Vec<(HeaderMap, Value)>>>;

/// A server that keeps what it is sent and answers with `replies` in turn (the last one repeats).
async fn server(path: &str, replies: Vec<(u16, Value)>) -> (String, Seen) {
    let seen: Seen = Seen::default();
    let answers = Arc::new(replies);
    let app = Router::new()
        .route(
            path,
            post(move |State(seen): State<Seen>, headers: HeaderMap, Json(body): Json<Value>| async move {
                let mut s = seen.lock().unwrap();
                let (status, reply) = answers[s.len().min(answers.len() - 1)].clone();
                s.push((headers, body));
                (StatusCode::from_u16(status).unwrap(), Json(reply))
            }),
        )
        .with_state(seen.clone());
    (serve(app).await, seen)
}

async fn serve(app: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    at
}

fn access(p: Provider, base: &str) -> Access {
    Access::new(p, Some("localhost:1"), Some("key-1".into()))
        .unwrap()
        .at(base)
}

fn question() -> Question {
    Question {
        model: "m1".into(),
        system: "rules".into(),
        text: "Lasche 60 × 120".into(),
        schema: json!({ "type": "object" }),
    }
}

#[tokio::test]
async fn anthropic_messages() {
    let reply = json!({ "stop_reason": "end_turn", "content": [{ "type": "thinking", "thinking": "" }, { "type": "text", "text": "{\"a\":1}" }] });
    let (base, seen) = server("/messages", vec![(200, reply)]).await;
    assert_eq!(
        ask(&access(Provider::Anthropic, &base), &question())
            .await
            .unwrap(),
        "{\"a\":1}"
    );
    let (headers, body) = seen.lock().unwrap()[0].clone();
    assert_eq!(headers["x-api-key"], "key-1");
    assert!(headers.contains_key("anthropic-version") && !headers.contains_key("authorization"));
    assert_eq!(body["system"], "rules");
    assert_eq!(body["messages"][0]["content"], "Lasche 60 × 120");
    assert_eq!(body["output_config"]["format"]["schema"]["type"], "object");
}

#[tokio::test]
async fn an_answer_that_was_declined_or_broke_off_is_no_answer() {
    for (reason, want) in [
        ("refusal", Kind::Refused),
        ("max_tokens", Kind::Unfinished),
        ("schema_enforcement_failed", Kind::Unfinished),
    ] {
        let (base, _) = server(
            "/messages",
            vec![(
                200,
                json!({ "stop_reason": reason, "content": [{ "type": "text", "text": "{" }] }),
            )],
        )
        .await;
        assert_eq!(
            ask(&access(Provider::Anthropic, &base), &question())
                .await
                .unwrap_err()
                .kind,
            want,
            "{reason}"
        );
    }
    for (reply, want) in [
        (
            json!({ "status": "completed", "output": [{ "type": "message", "content": [{ "type": "refusal", "refusal": "no" }] }] }),
            Kind::Refused,
        ),
        (
            json!({ "status": "incomplete", "output": [{ "type": "message", "content": [{ "type": "output_text", "text": "{" }] }] }),
            Kind::Unfinished,
        ),
    ] {
        let (base, _) = server("/responses", vec![(200, reply)]).await;
        assert_eq!(
            ask(&access(Provider::OpenAi, &base), &question())
                .await
                .unwrap_err()
                .kind,
            want
        );
    }
}

#[tokio::test]
async fn openai_responses_are_not_stored_there() {
    let reply = json!({ "status": "completed", "output": [{ "type": "reasoning" }, { "type": "message", "content": [{ "type": "output_text", "text": "{}" }] }] });
    let (base, seen) = server("/responses", vec![(200, reply)]).await;
    assert_eq!(
        ask(&access(Provider::OpenAi, &base), &question())
            .await
            .unwrap(),
        "{}"
    );
    let (headers, body) = seen.lock().unwrap()[0].clone();
    assert_eq!(headers["authorization"], "Bearer key-1");
    assert_eq!(body["store"], false);
    assert_eq!(body["instructions"], "rules");
    assert_eq!(body["text"]["format"]["strict"], true);
}

#[tokio::test]
async fn a_chat_server_without_answer_forms_is_asked_again_without() {
    let good =
        json!({ "choices": [{ "finish_reason": "stop", "message": { "content": "{\"b\":2}" } }] });
    let (base, seen) = server(
        "/chat/completions",
        vec![
            (
                400,
                json!({ "error": { "message": "response_format is not supported" } }),
            ),
            (200, good),
        ],
    )
    .await;
    assert_eq!(
        ask(&access(Provider::Local, &base), &question())
            .await
            .unwrap(),
        "{\"b\":2}"
    );
    let seen = seen.lock().unwrap();
    assert!(
        seen[0].1.get("response_format").is_some() && seen[1].1.get("response_format").is_none()
    );
    assert_eq!(seen[1].1["messages"][1]["content"], "Lasche 60 × 120");
}

#[tokio::test]
async fn nobody_there_is_offline_and_a_redirect_is_not_followed() {
    assert_eq!(
        ask(&access(Provider::Local, "http://127.0.0.1:9"), &question())
            .await
            .unwrap_err()
            .kind,
        Kind::Offline
    );
    let (elsewhere, seen) = server("/chat/completions", vec![(200, json!({}))]).await;
    let app = Router::new().route(
        "/chat/completions",
        post(move || async move {
            axum::response::Redirect::temporary(&format!("{elsewhere}/chat/completions"))
        }),
    );
    let base = serve(app).await;
    assert_eq!(
        ask(&access(Provider::Other, &base), &question())
            .await
            .unwrap_err()
            .kind,
        Kind::Server
    );
    assert!(
        seen.lock().unwrap().is_empty(),
        "the key must not travel on"
    );
}

#[tokio::test]
async fn the_list_of_models_newest_first_without_those_that_do_not_write() {
    let app = Router::new().route(
        "/models",
        get(|| async {
            Json(json!({ "data": [
                { "id": "models/old", "created": 1 },
                { "id": "text-embedding-3", "created": 5 },
                { "id": "models/new", "created": 9, "display_name": "New" },
                { "id": "gone", "created": 10, "lifecycle": "retired" },
            ] }))
        }),
    );
    let base = serve(app).await;
    let list = models(&access(Provider::Google, &base)).await.unwrap();
    assert_eq!(
        list.iter()
            .map(|m| (m.id.as_str(), m.name.as_str()))
            .collect::<Vec<_>>(),
        [("new", "New"), ("old", "old")]
    );
    // A page that is not the interface: the address is wrong, not the key.
    let page = serve(Router::new().route("/models", get(|| async { "<html>" }))).await;
    assert_eq!(
        models(&access(Provider::Other, &page))
            .await
            .unwrap_err()
            .kind,
        Kind::Address
    );
}
