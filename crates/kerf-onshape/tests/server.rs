//! Against a stand-in server: what goes out, and what is made of the answer. The shape of the
//! documents and tabs is that of the example document in Onshape's own guide, read 24.12.2026.

use axum::extract::{Request, State as Ax};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::{Json, Router};
use kerf_onshape::{Answer, Key, Kind, Onshape, State, Tab};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

const DOC: &str = "e60c4803eaf2ac8be492c18e";
const WS: &str = "d2558da712764516cc9fec62";
const TAB: &str = "6bed6b43463f6a46a37b4a22";

type Seen = Arc<Mutex<Vec<(String, Option<String>)>>>;
type Reply = fn(&str) -> (u16, Value);

/// Answers every request with `reply(path and query)`, and keeps what was asked.
async fn server(reply: Reply) -> (Onshape, Seen) {
    let seen = Seen::default();
    let app = Router::new()
        .fallback(move |Ax(seen): Ax<Seen>, r: Request| async move {
            let at = r.uri().path_and_query().unwrap().to_string();
            let auth = r.headers().get("authorization");
            let auth = auth.map(|a| a.to_str().unwrap().to_owned());
            let (status, body) = reply(&at);
            seen.lock().unwrap().push((at, auth));
            (StatusCode::from_u16(status).unwrap(), Json(body)).into_response()
        })
        .with_state(seen.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let at = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let key = Key::new(" acc \n", "sec").unwrap();
    (Onshape::new(key).unwrap().at(&at), seen)
}

fn doc(id: &str, name: &str) -> Value {
    json!({ "jsonType": "document", "id": id, "name": name, "modifiedAt": "2026-12-20T10:00:00.000+00:00",
        "defaultWorkspace": { "type": "workspace", "id": WS, "name": "Main" },
        "thumbnail": { "sizes": [{ "size": "300x300", "href": "https://x/300" }, { "size": "300x170", "href": "https://x/170" }] } })
}

#[tokio::test]
async fn documents_come_with_the_key_and_the_last_changed_first() {
    let (o, seen) = server(|_| {
        (200, json!({ "items": [doc(DOC, "Halter"), { "jsonType": "folder", "id": DOC, "name": "Ordner" }], "next": "https://cad.onshape.com/api/v17/documents?offset=20" }))
    })
    .await;
    let a = o.documents("Halter & Co", 20).await.unwrap();
    assert_eq!(a.calls, 1);
    assert!(a.value.more);
    assert_eq!(a.value.documents.len(), 1);
    assert_eq!(a.value.documents[0].workspace, WS);
    let picture = a.value.documents[0].picture.as_deref();
    assert_eq!(picture, Some("https://x/170"));
    let s = seen.lock().unwrap();
    assert_eq!(
        s[0].0,
        "/documents?filter=0&sortColumn=modifiedAt&sortOrder=desc&limit=20&offset=20&q=Halter+%26+Co"
    );
    // base64 of "acc:sec"
    assert_eq!(s[0].1.as_deref(), Some("Basic YWNjOnNlYw=="));
}

#[tokio::test]
async fn tabs_are_the_part_studios_and_a_link_without_a_state_costs_one_call_more() {
    let reply: Reply = |at| {
        if at.contains("elements") {
            (
                200,
                json!([
                    { "id": TAB, "name": "CRANK", "elementType": "PARTSTUDIO", "thumbnailInfo": { "sizes": [{ "size": "70x40", "href": "https://x/70" }] } },
                    { "id": WS, "name": "ENGINE", "elementType": "ASSEMBLY" },
                ]),
            )
        } else {
            (200, doc(DOC, "Motor"))
        }
    };
    let (o, seen) = server(reply).await;
    let a = o.tabs(DOC, None).await.unwrap();
    assert_eq!((a.calls, a.value.document.as_deref()), (2, Some("Motor")));
    assert_eq!(
        a.value.tabs,
        [Tab {
            id: TAB.into(),
            name: "CRANK".into(),
            picture: Some("https://x/70".into()),
        }]
    );
    assert_eq!(
        seen.lock().unwrap()[1].0,
        format!("/documents/d/{DOC}/w/{WS}/elements?elementType=PARTSTUDIO&withThumbnails=true")
    );
    let at = State {
        kind: "v".into(),
        id: WS.into(),
    };
    assert_eq!(o.tabs(DOC, Some(at)).await.unwrap().calls, 1);
    assert_eq!(
        seen.lock().unwrap()[2].0,
        format!("/documents/d/{DOC}/v/{WS}/elements?elementType=PARTSTUDIO&withThumbnails=true")
    );
}

fn read(a: &Answer<Vec<u8>>) -> Value {
    serde_json::from_slice(&a.value).unwrap()
}

/// Whether an address with this end was asked for; three are at once, so in any order.
fn asked(seen: &Seen, end: &str) -> bool {
    seen.lock().unwrap().iter().any(|(at, _)| at.ends_with(end))
}

fn main_ws() -> State {
    State {
        kind: "w".into(),
        id: WS.into(),
    }
}

#[tokio::test]
async fn flat_patterns_are_asked_for_only_if_there_are_any() {
    let plain: Reply = |at| {
        if at.starts_with("/parts/") {
            (200, json!([{ "partId": "JHD", "isFlattenedBody": false }]))
        } else {
            (200, json!({ "bodies": [{ "id": "JHD" }] }))
        }
    };
    let (o, seen) = server(plain).await;
    let a = o.studio(DOC, &main_ws(), TAB).await.unwrap();
    assert_eq!((a.calls, &read(&a)["flat"]), (3, &Value::Null));
    assert_eq!(read(&a)["mesh"]["bodies"][0]["id"], "JHD");
    assert!(asked(
        &seen,
        &format!(
            "/partstudios/d/{DOC}/w/{WS}/e/{TAB}/tessellatedfaces?chordTolerance=0.00005&angleTolerance=0.35&outputIndexTable=true&outputFacetNormals=false"
        )
    ));
    assert!(asked(
        &seen,
        &format!("/partstudios/d/{DOC}/w/{WS}/e/{TAB}/bodydetails")
    ));

    let bent: Reply = |at| match at {
        a if a.starts_with("/parts/") => (
            200,
            json!([{ "partId": "JHD" }, { "partId": "JH+", "isFlattenedBody": true, "unflattenedPartId": "JHD" }]),
        ),
        a if a.contains("partIds") => (200, json!({ "bodies": [{ "id": "JH+" }] })),
        _ => (200, json!({ "bodies": [{ "id": "JHD" }] })),
    };
    let (o, seen) = server(bent).await;
    let a = o.studio(DOC, &main_ws(), TAB).await.unwrap();
    assert_eq!(
        (a.calls, &read(&a)["flat"]["bodies"][0]["id"]),
        (4, &json!("JH+"))
    );
    assert!(asked(
        &seen,
        "bodydetails?partIds=JH%2B&includeSurfaces=true"
    ));

    // Without the pattern and the triangles the rest is still there.
    let refused: Reply = |at| match at {
        a if a.starts_with("/parts/") => (
            200,
            json!([{ "partId": "JHD" }, { "partId": "JH+", "isFlattenedBody": true }]),
        ),
        a if a.contains("partIds") => (400, json!({ "message": "no" })),
        a if a.contains("tessellated") => (500, json!({})),
        _ => (200, json!({ "bodies": [{ "id": "JHD" }] })),
    };
    let (o, _) = server(refused).await;
    let a = o.studio(DOC, &main_ws(), TAB).await.unwrap();
    assert_eq!((a.calls, &read(&a)["flat"]), (2, &Value::Null));
    assert_eq!(read(&a)["mesh"], Value::Null);
}

#[tokio::test]
async fn sketches_come_flat_with_the_points_to_check_them_by() {
    let (o, seen) = server(|_| (200, json!({ "sketches": [] }))).await;
    let a = o.sketches(DOC, &main_ws(), TAB).await.unwrap();
    assert_eq!((a.calls, &a.value), (1, &json!({ "sketches": [] })));
    assert_eq!(
        seen.lock().unwrap()[0].0,
        format!(
            "/partstudios/d/{DOC}/w/{WS}/e/{TAB}/sketches?includeGeometry=true&curvePoints=true&output3D=false"
        )
    );
}

#[tokio::test]
async fn a_workspace_is_fetched_as_it_is_at_one_moment() {
    let (o, seen) = server(|_| (200, json!({ "microversion": TAB }))).await;
    let a = o.fixed(DOC, &main_ws()).await.unwrap();
    assert_eq!((a.calls, &*a.value.kind, &*a.value.id), (1, "m", TAB));
    assert!(asked(
        &seen,
        &format!("/documents/d/{DOC}/w/{WS}/currentmicroversion")
    ));
    // That state is fixed already.
    assert_eq!(
        o.fixed(DOC, &a.value).await.unwrap(),
        Answer {
            calls: 0,
            value: a.value
        }
    );
    // Without an answer it goes on as before.
    let (o, _) = server(|_| (500, json!({}))).await;
    assert_eq!(o.fixed(DOC, &main_ws()).await.unwrap().value, main_ws());
}

/// The key goes along, so only to Onshape and only to a picture.
#[tokio::test]
async fn a_picture_is_fetched_only_from_onshape_itself() {
    let (o, seen) = server(|_| (200, json!("bild"))).await;
    let own = o.base().to_owned();
    let a = (o.picture(&format!("{own}/thumbnails/d/{DOC}?t=5")).await).unwrap();
    assert_eq!((a.calls, a.value.as_slice()), (1, &b"\"bild\""[..]));
    for bad in [
        "https://example.com/api/thumbnails/d/1".into(),
        format!("{own}/documents"),
        format!("{own}@example.com/thumbnails/"),
        "file:///c:/thumbnails/".into(),
        "thumbnails".into(),
    ] {
        assert_eq!(o.picture(&bad).await.unwrap_err().kind, Kind::Gone, "{bad}");
    }
    assert_eq!(seen.lock().unwrap().len(), 1);
}

#[tokio::test]
async fn refusals_say_what_to_do() {
    let cases: [(Reply, Kind); 7] = [
        (
            |_| {
                (
                    401,
                    json!({ "message": "Unauthenticated API request", "status": 401 }),
                )
            },
            Kind::Key,
        ),
        (|_| (402, json!({})), Kind::Limit),
        (|_| (403, json!({})), Kind::Access),
        (|_| (404, json!({})), Kind::Gone),
        (|_| (429, json!({})), Kind::Busy),
        (|_| (500, json!({ "message": "x" })), Kind::Server),
        // Never followed: the key would go along.
        (|_| (302, json!({})), Kind::Server),
    ];
    for (reply, kind) in cases {
        let (o, _) = server(reply).await;
        assert_eq!(o.documents("", 0).await.unwrap_err().kind, kind);
    }
    let nobody = Onshape::new(Key::new("a", "b").unwrap())
        .unwrap()
        .at("http://127.0.0.1:1");
    assert_eq!(
        nobody.documents("", 0).await.unwrap_err().kind,
        Kind::Offline
    );
}

/// What stands in a link goes into the address only if it is an id.
#[tokio::test]
async fn nothing_but_ids_goes_into_an_address() {
    let (o, seen) = server(|_| (200, json!([]))).await;
    for bad in [
        "",
        "..",
        "e60c4803eaf2ac8be492c18",
        "e60c4803eaf2ac8be492c1/e",
        "e60c4803eaf2ac8be492c18e?x",
    ] {
        assert_eq!(
            o.tabs(bad, Some(main_ws())).await.unwrap_err().kind,
            Kind::Gone
        );
        assert_eq!(
            o.studio(DOC, &main_ws(), bad).await.unwrap_err().kind,
            Kind::Gone
        );
    }
    let odd = State {
        kind: "x".into(),
        id: WS.into(),
    };
    assert_eq!(o.tabs(DOC, Some(odd)).await.unwrap_err().kind, Kind::Gone);
    assert!(seen.lock().unwrap().is_empty());
}

#[test]
fn a_key_is_kept_as_one_line() {
    let k = Key::new("acc", "sec").unwrap();
    assert_eq!(Key::parse(&k.joined()), Ok(k));
    for (a, s) in [
        ("", "x"),
        ("x", " "),
        ("a b", "x"),
        ("a:b", "x"),
        ("a", "ü"),
    ] {
        assert_eq!(Key::new(a, s).unwrap_err().kind, Kind::Key);
    }
    assert!(Key::parse("ohne").is_err());
}
