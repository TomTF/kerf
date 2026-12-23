//! "KI-Unterstützung": the keys of the providers and the one question at a time.
//!
//! Nothing runs here by itself. While the support is off in Einstellungen the UI calls none of
//! these commands, so there is no connection and no look into the key store.
//! Keys lie in the credential store of Windows. Once stored, the UI sees only the last characters.

use kerf_ai::{Access, Error, Kind, Model, Provider, Question};
use serde::Serialize;
use std::collections::HashMap;
use tauri::State;
use tokio::sync::watch;

/// Name of Kerf's entries in the credential store.
const STORE: &str = "Kerf KI";

/// The question in progress can be called off: counts the calls to `ai_cancel`.
pub struct AiState {
    cancel: watch::Sender<u64>,
}

impl Default for AiState {
    fn default() -> Self {
        Self {
            cancel: watch::Sender::new(0),
        }
    }
}

/// What the UI gets when something fails; `kind` as in `kerf_ai::Kind`, or `store` / `cancelled`.
#[derive(Debug, Serialize)]
pub struct Failure {
    kind: serde_json::Value,
    detail: String,
}

impl Failure {
    fn of(kind: &str, detail: String) -> Self {
        Self {
            kind: kind.into(),
            detail,
        }
    }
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
        Self::of("store", e.to_string())
    }
}

/// The store's entry for a provider. A server at an own address has its key under that address.
fn entry(provider: Provider, address: Option<&str>) -> Result<keyring::Entry, Failure> {
    let id = serde_json::to_value(provider).unwrap_or_default();
    let id = id.as_str().unwrap_or_default().to_owned();
    let user = match provider {
        Provider::Other | Provider::Local => {
            format!(
                "{id} {}",
                kerf_ai::host_of(provider, address.unwrap_or_default())?
            )
        }
        _ => id,
    };
    Ok(keyring::Entry::new(STORE, &user)?)
}

fn read(provider: Provider, address: Option<&str>) -> Result<Option<String>, Failure> {
    match entry(provider, address)?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// The last characters of a key, to tell keys apart; nothing of a short one.
fn hint(key: &str) -> String {
    let n = key.chars().count();
    if n < 12 {
        return String::new();
    }
    key.chars().skip(n - 4).collect()
}

/// Which providers have a key stored, with its last characters. `addresses`: the own addresses
/// entered, by provider.
#[tauri::command]
pub fn ai_keys(addresses: HashMap<String, String>) -> Result<HashMap<String, String>, Failure> {
    let mut out = HashMap::new();
    for p in [
        Provider::Anthropic,
        Provider::OpenAi,
        Provider::Google,
        Provider::XAi,
        Provider::Other,
        Provider::Local,
    ] {
        let id = serde_json::to_value(p).unwrap_or_default();
        let id = id.as_str().unwrap_or_default();
        let address = addresses.get(id).map(String::as_str);
        let key = match read(p, address) {
            Ok(k) => k,
            // No usable address, so no key for it either.
            Err(f) if f.kind == "address" => None,
            Err(f) => return Err(f),
        };
        if let Some(k) = key {
            out.insert(id.to_owned(), hint(&k));
        }
    }
    Ok(out)
}

/// The provider's models; also the test of the key. A new `key` is stored once it is accepted,
/// until then the old one stays.
#[tauri::command]
pub async fn ai_models(
    provider: Provider,
    address: Option<String>,
    key: Option<String>,
) -> Result<Vec<Model>, Failure> {
    let new = key.map(|k| k.trim().to_owned()).filter(|k| !k.is_empty());
    let used = match &new {
        Some(k) => Some(k.clone()),
        None => read(provider, address.as_deref())?,
    };
    let access = Access::new(provider, address.as_deref(), used)?;
    let list = kerf_ai::models(&access).await?;
    if let Some(k) = new {
        entry(provider, address.as_deref())?.set_password(&k)?;
    }
    Ok(list)
}

#[tauri::command]
pub fn ai_remove_key(provider: Provider, address: Option<String>) -> Result<(), Failure> {
    match entry(provider, address.as_deref())?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// Asks once; the text of the answer, unchecked.
#[tauri::command]
pub async fn ai_ask(
    state: State<'_, AiState>,
    provider: Provider,
    address: Option<String>,
    question: Question,
) -> Result<String, Failure> {
    let mut cancel = state.cancel.subscribe();
    let key = read(provider, address.as_deref())?;
    let access = Access::new(provider, address.as_deref(), key)?;
    if question.model.is_empty() {
        return Err(Error {
            kind: Kind::Model,
            detail: String::new(),
        }
        .into());
    }
    tokio::select! {
        r = kerf_ai::ask(&access, &question) => Ok(r?),
        // Dropping the request closes the connection.
        _ = cancel.changed() => Err(Failure::of("cancelled", String::new())),
    }
}

/// Calls off the question in progress.
#[tauri::command]
pub fn ai_cancel(state: State<'_, AiState>) {
    state.cancel.send_modify(|n| *n += 1);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_end_of_a_key_is_shown() {
        assert_eq!(hint("sk-abcdefghijk7Q4A"), "7Q4A");
        assert_eq!(hint("short"), "");
    }

    #[test]
    fn failures_name_their_kind_as_the_ui_knows_it() {
        let f = Failure::from(Error {
            kind: Kind::Credit,
            detail: String::new(),
        });
        assert_eq!(f.kind, "credit");
    }
}
