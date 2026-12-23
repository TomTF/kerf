//! Dictation into a text field: the voice typing of Windows, as with Win+H. It listens, recognises
//! and writes by itself, into the field that has the focus. Kerf hears nothing of it.

use tauri::WebviewWindow;

/// Opens the voice typing, or ends it when it is open. False: this system has none.
#[tauri::command]
pub async fn dictate(window: WebviewWindow) -> Result<bool, String> {
    // The keys go to whoever is in front.
    if !cfg!(windows) || !window.is_focused().unwrap_or(false) {
        return Ok(false);
    }
    press().map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(windows)]
fn press() -> Result<(), Box<dyn std::error::Error>> {
    use enigo::{Direction, Enigo, Key, Keyboard, Settings};
    let mut keys = Enigo::new(&Settings::default())?;
    keys.key(Key::Meta, Direction::Press)?;
    let h = keys.key(Key::H, Direction::Click);
    // Never a Windows key that stays down.
    keys.key(Key::Meta, Direction::Release)?;
    Ok(h?)
}

#[cfg(not(windows))]
fn press() -> Result<(), std::io::Error> {
    Ok(())
}
