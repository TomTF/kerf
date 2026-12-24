//! Parts from Onshape: the key in the credential store of Windows, and what the UI asks for.
//! Nothing runs here by itself. Once stored, the UI sees only the last characters of the key.

use kerf_onshape::{Answer, Error, Key, Onshape, Page, State, Tabs};
use serde::Serialize;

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

fn read() -> Result<Option<Key>, Failure> {
    match keyring::Entry::new(STORE, USER)?.get_password() {
        Ok(line) => Ok(Some(Key::parse(&line)?)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

fn client() -> Result<Onshape, Failure> {
    let key = read()?.ok_or(Error {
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
    Ok(read()?.as_ref().map(hint))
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

#[tauri::command]
pub fn onshape_forget() -> Result<(), Failure> {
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
    document: String,
    at: State,
    tab: String,
) -> Result<Answer<serde_json::Value>, Failure> {
    Ok(client()?.studio(&document, &at, &tab).await?)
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
}
