//! Kerf desktop app: Tauri commands between the UI and the Rust core.
//!
//! The UI talks to the machine only through these commands and the `machine://event` event.
//! Machine events (status reports, `ok`/`error`, alarms, disconnects) are forwarded unchanged.
//! The services behind "KI-Unterstützung" are asked in `ai.rs`, never without the operator's tap.
//! Parts from Onshape are fetched in `onshape.rs`, each time the operator asks for some; folders of
//! this computer, of the clouds on it and of FTP servers are read in `places.rs`.
//! A page for the phone is served in the own network by `phone.rs`, for photos and words only.
//! What the operator made lies in files (`store.rs`), with a second copy elsewhere (`backup.rs`).
//! `dictate.rs` opens the voice typing of Windows for a text field.
//! The THC has its own connection and `thc://event` (see `thc.rs`).
//! Texts for the operator follow the language set with `set_language` (German until then).

mod ai;
mod backup;
mod dictate;
mod fonts;
mod kept;
mod machine;
mod onshape;
mod phone;
mod places;
mod store;
mod thc;

/// Language of the messages from here on, by its code: `{ lang: "de" }`.
#[tauri::command]
fn set_language(lang: kerf_i18n::Lang) {
    kerf_i18n::set(lang);
}

pub fn run() {
    let quiet = "suppaftp=info".parse().unwrap_or_default();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info".into())
                // At its finest it writes down what is said to a server, the password too.
                .add_directive(quiet),
        )
        .init();

    tauri::Builder::default()
        .manage(machine::MachineState::default())
        .manage(thc::ThcState::default())
        .manage(ai::AiState::default())
        .manage(phone::PhoneState::default())
        .manage(places::PlacesState::default())
        .invoke_handler(tauri::generate_handler![
            machine::machine_connect,
            machine::machine_disconnect,
            machine::machine_send,
            machine::job_start,
            machine::machine_realtime,
            machine::machine_sd_ready,
            machine::machine_scan,
            thc::thc_connect,
            thc::thc_disconnect,
            thc::thc_settings,
            thc::thc_set,
            fonts::font_list,
            fonts::font_read,
            ai::ai_keys,
            ai::ai_models,
            ai::ai_remove_key,
            ai::ai_ask,
            ai::ai_cancel,
            onshape::onshape_key,
            onshape::onshape_connect,
            onshape::onshape_forget,
            onshape::onshape_documents,
            onshape::onshape_tabs,
            onshape::onshape_studio,
            onshape::onshape_sketches,
            onshape::onshape_picture,
            places::place_spots,
            places::place_drives,
            places::place_list,
            places::place_find,
            places::place_read,
            places::place_stop,
            places::place_kept,
            places::place_picture,
            places::ftp_connect,
            places::ftp_forget,
            phone::phone_link,
            phone::phone_resume,
            phone::phone_hide,
            phone::phone_forget,
            dictate::dictate,
            store::store_load,
            store::store_adopt,
            store::store_write,
            store::store_remove,
            store::store_read,
            backup::backup_state,
            backup::backup_make,
            backup::backup_places,
            backup::backup_move,
            backup::backup_list,
            backup::backup_read,
            set_language,
        ])
        .setup(|app| {
            // The window starts hidden and the UI shows it after its first frame. Should the UI
            // never get there, it still appears, so Kerf is not left running unseen.
            use tauri::Manager;
            if let Some(window) = app.get_webview_window("main") {
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                    if !window.is_visible().unwrap_or(true)
                        && let Err(e) = window.show()
                    {
                        tracing::warn!(%e, "could not show the window");
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(%e, "Kerf could not start");
            std::process::exit(1);
        })
        .run(|app, event| {
            // Quitting mid-job or mid-jog: stop the machine before the socket goes away. This
            // includes a file job on the controller, which "Trennen" may leave running: no one
            // was asked here (see machine.rs `shutdown`).
            if let tauri::RunEvent::ExitRequested { .. } = event {
                use tauri::Manager;
                let state = app.state::<machine::MachineState>();
                tauri::async_runtime::block_on(machine::shutdown(&state));
                backup::closing(app);
            }
        });
}
