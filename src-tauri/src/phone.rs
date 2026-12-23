//! "Vom Handy": the page for the phone (crates/kerf-phone), its key and what comes in.
//!
//! The page is served only while the QR code shows or a phone is paired, and never before the UI
//! asks for it. A phone is paired once it opened the page with the key from the code; from then on
//! the key lies in the credential store, so the page on its home screen works after a restart too.

use kerf_phone::{Qr, Service};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{Mutex, mpsc};

const EVENT: &str = "phone://event";

struct Running {
    service: Service,
    key: String,
}

#[derive(Default)]
pub struct PhoneState(Mutex<Option<Running>>);

/// Where the phone finds the page.
#[derive(Debug, Serialize)]
pub struct Link {
    /// For the eye: without the key.
    address: String,
    qr: Qr,
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new("Kerf Handy", "key").map_err(|e| e.to_string())
}

/// The key of the paired phone and the port its page has, if there is one.
fn stored() -> Option<(String, u16)> {
    let kept = entry().ok()?.get_password().ok()?;
    let (key, port) = kept.split_once(' ')?;
    kerf_phone::is_key(key).then_some((key.into(), port.parse().ok()?))
}

/// Serves the page with `key` unless it already is, and hands on what comes in.
async fn run(app: &AppHandle, slot: &mut Option<Running>, key: String) -> Result<(), String> {
    if slot.as_ref().is_some_and(|r| r.key == key) {
        return Ok(());
    }
    *slot = None;
    let (tx, mut rx) = mpsc::unbounded_channel();
    let known = stored().filter(|(k, _)| *k == key).map(|(_, port)| port);
    let service = kerf_phone::serve(&key, known, tx)
        .await
        .map_err(|e| e.to_string())?;
    let port = service.port();
    let app = app.clone();
    let k = key.clone();
    tauri::async_runtime::spawn(async move {
        let mut paired = known == Some(port);
        while let Some(e) = rx.recv().await {
            if !paired {
                // Under the lock: uncoupled just now, the key must not come back.
                let state = app.state::<PhoneState>();
                let slot = state.0.lock().await;
                if slot.as_ref().is_none_or(|r| r.key != k) {
                    return;
                }
                let kept = format!("{k} {port}");
                if let Err(e) =
                    entry().and_then(|x| x.set_password(&kept).map_err(|e| e.to_string()))
                {
                    tracing::warn!(%e, "the phone stays paired only until Kerf closes");
                }
                paired = true;
            }
            let _ = app.emit(EVENT, e);
        }
    });
    *slot = Some(Running { service, key });
    Ok(())
}

/// Shows the way for a phone: serves the page and returns its QR code. `None`: this computer has no
/// address in a network.
#[tauri::command]
pub async fn phone_link(
    app: AppHandle,
    state: State<'_, PhoneState>,
) -> Result<Option<Link>, String> {
    let Some(ip) = kerf_phone::own_address() else {
        return Ok(None);
    };
    let mut slot = state.0.lock().await;
    let key = match slot.as_ref() {
        Some(r) => r.key.clone(),
        None => match stored() {
            Some((k, _)) => k,
            None => kerf_phone::new_key().map_err(|e| e.to_string())?,
        },
    };
    run(&app, &mut slot, key).await?;
    let Some(r) = slot.as_ref() else {
        return Ok(None);
    };
    let port = r.service.port();
    let qr = kerf_phone::qr(&kerf_phone::page_url(ip, port, &r.key)).ok_or("no QR code")?;
    Ok(Some(Link {
        address: format!("{ip}:{port}"),
        qr,
    }))
}

/// Serves the page if a phone is paired, and says whether one is.
#[tauri::command]
pub async fn phone_resume(app: AppHandle, state: State<'_, PhoneState>) -> Result<bool, String> {
    let mut slot = state.0.lock().await;
    let Some((key, _)) = stored() else {
        return Ok(false);
    };
    run(&app, &mut slot, key).await?;
    Ok(true)
}

/// The QR code is put away: without a paired phone the page goes too.
#[tauri::command]
pub async fn phone_hide(state: State<'_, PhoneState>) -> Result<(), String> {
    let mut slot = state.0.lock().await;
    if slot
        .as_ref()
        .is_some_and(|r| stored().is_none_or(|(k, _)| k != r.key))
    {
        *slot = None;
    }
    Ok(())
}

/// Serves nothing any more; a phone stays paired for the next time.
#[tauri::command]
pub async fn phone_stop(state: State<'_, PhoneState>) -> Result<(), String> {
    *state.0.lock().await = None;
    Ok(())
}

/// "Entkoppeln": the key no longer opens anything.
#[tauri::command]
pub async fn phone_forget(state: State<'_, PhoneState>) -> Result<(), String> {
    let mut slot = state.0.lock().await;
    *slot = None;
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
