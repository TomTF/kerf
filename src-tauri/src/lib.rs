//! Kerf desktop app: Tauri commands between the UI and the Rust core.
//!
//! The UI talks to the machine only through these commands and the `machine://event` event.
//! Machine events (status reports, `ok`/`error`, alarms, disconnects) are forwarded unchanged.
//! The THC has its own connection and `thc://event` (see `thc.rs`).

mod fonts;
mod machine;
mod thc;

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    tauri::Builder::default()
        .manage(machine::MachineState::default())
        .manage(thc::ThcState::default())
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
        ])
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(%e, "Kerf could not start");
            std::process::exit(1);
        })
        .run(|app, event| {
            // Quitting mid-job or mid-jog: stop the machine before the socket goes away.
            if let tauri::RunEvent::ExitRequested { .. } = event {
                use tauri::Manager;
                let state = app.state::<machine::MachineState>();
                tauri::async_runtime::block_on(machine::shutdown(&state));
            }
        });
}
