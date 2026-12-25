//! Parts from Onshape: the key in the credential store of Windows, and what the UI asks for.
//! Nothing runs here by itself. Once stored, the UI sees only the last characters of the key.
//! Pictures and Part Studios are kept as files, so each is fetched once until it changes.

use crate::kept::{self, plain};
use base64::{Engine, prelude::BASE64_STANDARD};
use kerf_cam::sketches::{self, StudioSketch};
use kerf_cam::solid::StudioPart;
use kerf_onshape::{Answer, Error, Key, Onshape, Page, State, Tabs, read};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::time::Instant;
use tauri::Manager;

/// Name of Kerf's entry in the credential store.
const STORE: &str = "Kerf Onshape";
const USER: &str = "cad.onshape.com";

/// What the UI gets when something fails; `kind` as in `kerf_onshape::Kind`, or `store`.
#[derive(Debug, Serialize)]
pub struct Failure {
    kind: serde_json::Value,
    detail: String,
}

impl From<Error> for Failure {
    fn from(e: Error) -> Self {
        Self {
            kind: serde_json::to_value(e.kind).unwrap_or_default(),
            detail: e.detail,
        }
    }
}

impl From<keyring::Error> for Failure {
    fn from(e: keyring::Error) -> Self {
        Self {
            kind: "store".into(),
            detail: e.to_string(),
        }
    }
}

fn stored() -> Result<Option<Key>, Failure> {
    match keyring::Entry::new(STORE, USER)?.get_password() {
        Ok(line) => Ok(Some(Key::parse(&line)?)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn client() -> Result<Onshape, Failure> {
    let key = stored()?.ok_or(Error {
        kind: kerf_onshape::Kind::Key,
        detail: String::new(),
    })?;
    Ok(Onshape::new(key)?)
}

/// The last characters of the access key, which is no secret by itself.
fn hint(key: &Key) -> String {
    let n = key.access.chars().count();
    key.access.chars().skip(n.saturating_sub(4)).collect()
}

/// The end of the stored key, or null without one.
#[tauri::command]
pub fn onshape_key() -> Result<Option<String>, Failure> {
    Ok(stored()?.as_ref().map(hint))
}

/// Tests a new key by asking for the documents, and stores it once Onshape takes it; until then the
/// old one stays.
#[tauri::command]
pub async fn onshape_connect(access: String, secret: String) -> Result<Answer<Page>, Failure> {
    let key = Key::new(&access, &secret)?;
    let line = key.joined();
    let page = Onshape::new(key)?.documents("", 0).await?;
    keyring::Entry::new(STORE, USER)?.set_password(&line)?;
    Ok(page)
}

/// Where pictures and Part Studios are kept.
fn folder(app: &tauri::AppHandle) -> Option<PathBuf> {
    Some(app.path().app_cache_dir().ok()?.join("onshape"))
}

/// Forgets the key and what was fetched with it.
#[tauri::command]
pub fn onshape_forget(app: tauri::AppHandle) -> Result<(), Failure> {
    if let Some(dir) = folder(&app) {
        let _ = fs::remove_dir_all(dir);
    }
    match keyring::Entry::new(STORE, USER)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

#[tauri::command]
pub async fn onshape_documents(find: String, from: usize) -> Result<Answer<Page>, Failure> {
    Ok(client()?.documents(&find, from).await?)
}

#[tauri::command]
pub async fn onshape_tabs(document: String, at: Option<State>) -> Result<Answer<Tabs>, Failure> {
    Ok(client()?.tabs(&document, at).await?)
}

#[tauri::command]
pub async fn onshape_studio(
    app: tauri::AppHandle,
    document: String,
    at: State,
    tab: String,
) -> Result<Answer<Vec<StudioPart>>, Failure> {
    let o = client()?;
    // Fetched as it is at this moment, so all answers fit together, and only if that is not here.
    let now = o.fixed(&document, &at).await?;
    let mut calls = now.calls;
    let (what, state) = (plain(&format!("studio-{document}-{tab}")), now.value);
    let dir = folder(&app);
    let name = plain(&format!("{}-{}", state.kind, state.id));
    let here = (dir.clone().filter(|_| state.kind != "w")).map(|d| (d, what, name));
    let from = here.clone();
    let known = off(move || from.and_then(|(d, w, s)| kept::model(&d, &w, &s))).await?;
    let text = match known {
        Some(t) => t,
        None => {
            let a = o.studio(&document, &state, &tab).await?;
            calls += a.calls;
            a.value
        }
    };
    let parts = off(move || {
        // First of all: working it out can take long.
        if let Some((d, w, s)) = here
            && kept::get(&d, &w, &format!("{s}.gz")).is_none()
            && let Err(e) = kept::keep_model(&d, &w, &s, &text)
        {
            tracing::info!(%e, "Part Studio not kept");
        }
        let from = Instant::now();
        let odd = |detail| Error {
            kind: kerf_onshape::Kind::Server,
            detail,
        };
        let text = std::str::from_utf8(&text).map_err(|e| odd(e.to_string()))?;
        let model = read::model(text).map_err(odd)?;
        let known = from.elapsed().as_millis();
        let parts = model.parts();
        let ms = from.elapsed().as_millis();
        tracing::info!(parts = parts.len(), read = known, ms, "Part Studio read");
        Ok::<_, Failure>(parts)
    })
    .await??;
    Ok(Answer {
        calls,
        value: parts,
    })
}

/// Away from the threads that answer the UI: it takes a while.
async fn off<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, Failure> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| Failure {
            kind: "server".into(),
            detail: e.to_string(),
        })
}

#[tauri::command]
pub async fn onshape_sketches(
    document: String,
    at: State,
    tab: String,
) -> Result<Answer<Vec<StudioSketch>>, Failure> {
    let a = client()?.sketches(&document, &at, &tab).await?;
    Ok(Answer {
        calls: a.calls,
        value: off(move || {
            let all = read::sketches(&a.value);
            all.iter().filter_map(sketches::read).collect()
        })
        .await?,
    })
}

/// The picture at an address Onshape gave, as a data URL; null if it is none.
#[tauri::command]
pub async fn onshape_picture(
    app: tauri::AppHandle,
    address: String,
) -> Result<Answer<Option<String>>, Failure> {
    let place = folder(&app).zip(file_name(&address));
    if let Some((dir, (what, state))) = &place
        && let Some(bytes) = kept::get(dir, what, state)
        && let Some(url) = data_url(&bytes)
    {
        return Ok(Answer {
            calls: 0,
            value: Some(url),
        });
    }
    let a = client()?.picture(&address).await?;
    let url = data_url(&a.value);
    if let (Some((dir, (what, state))), Some(_)) = (&place, &url)
        && let Err(e) = kept::keep(dir, what, state, &a.value)
    {
        tracing::info!(%e, "picture not kept");
    }
    Ok(Answer {
        calls: a.calls,
        value: url,
    })
}

/// What an address shows, and in which state (`t`), as parts of a file name.
fn file_name(address: &str) -> Option<(String, String)> {
    let (path, query) = address.split_once('?')?;
    let state = query.split('&').find_map(|q| q.strip_prefix("t="))?;
    let what = plain(path.split_once("/thumbnails/")?.1);
    let state = plain(state);
    let ok = !what.is_empty() && !state.is_empty() && what.len() + state.len() < 180;
    ok.then_some((what, state))
}

fn data_url(bytes: &[u8]) -> Option<String> {
    let kind = match bytes {
        [0x89, b'P', b'N', b'G', ..] => "png",
        [0xff, 0xd8, 0xff, ..] => "jpeg",
        [b'G', b'I', b'F', b'8', ..] => "gif",
        _ => return None,
    };
    let data = BASE64_STANDARD.encode(bytes);
    Some(format!("data:image/{kind};base64,{data}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_end_of_the_access_key_is_shown() {
        let k = Key::new("abcdefghijkl7Q4A", "geheim").unwrap();
        assert_eq!(hint(&k), "7Q4A");
        assert!(!format!("{k:?}").contains("geheim"));
    }

    #[test]
    fn the_address_of_a_picture_says_what_it_shows_and_when() {
        let at = |t: &str| {
            format!("https://cad.onshape.com/api/thumbnails/d/ab/w/cd/s/300x170?t={t}&x=1")
        };
        let (what, state) = file_name(&at("2026-12-20T10:00")).unwrap();
        assert_eq!(
            (what.as_str(), state.as_str()),
            ("d-ab-w-cd-s-300x170", "2026-12-20T10-00")
        );
        // Without a state it could never be told from a newer one.
        assert!(file_name("https://cad.onshape.com/api/thumbnails/d/ab").is_none());
        assert!(file_name(&at("")).is_none());
    }

    #[test]
    fn only_a_picture_becomes_one() {
        assert_eq!(
            data_url(b"\x89PNG").as_deref(),
            Some("data:image/png;base64,iVBORw==")
        );
        assert!(data_url(b"<svg onload=x>").is_none());
        assert!(data_url(b"").is_none());
    }
}
