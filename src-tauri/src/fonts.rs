//! System fonts for text parts: the fonts installed in Windows (for everyone and for the user).
//! The list is read once and kept; a font file is read when the user picks it.

use serde::Serialize;
use std::path::PathBuf;
use tauri::ipc::Response;
use tokio::sync::OnceCell;

#[derive(Debug, Clone, Serialize)]
pub struct Font {
    /// Full path, the key to read it (only paths from the scanned list are read).
    pub file: String,
    /// Name stored in the font, e.g. "Arial Bold".
    pub name: String,
}

static LIST: OnceCell<Vec<(Font, PathBuf)>> = OnceCell::const_new();

fn folders() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(win) = std::env::var_os("WINDIR") {
        out.push(PathBuf::from(win).join("Fonts"));
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        out.push(
            PathBuf::from(local)
                .join("Microsoft")
                .join("Windows")
                .join("Fonts"),
        );
    }
    // Linux and Android come later; the usual places for a start.
    out.push(PathBuf::from("/usr/share/fonts"));
    out.push(PathBuf::from("/system/fonts"));
    out
}

fn scan() -> Vec<(Font, PathBuf)> {
    let mut out: Vec<(Font, PathBuf)> = Vec::new();
    let mut dirs = folders();
    while let Some(dir) = dirs.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for e in entries.flatten() {
            let path = e.path();
            // The entry's own type: a link to a folder is not followed (no loops).
            if e.file_type().is_ok_and(|t| t.is_dir()) {
                dirs.push(path);
                continue;
            }
            let ext = path
                .extension()
                .and_then(|x| x.to_str())
                .map(str::to_ascii_lowercase);
            if !matches!(ext.as_deref(), Some("ttf" | "otf" | "ttc")) {
                continue;
            }
            let Ok(data) = std::fs::read(&path) else {
                continue;
            };
            let Some(name) = kerf_cam::text::font_name(&data) else {
                continue;
            };
            let file = path.to_string_lossy().into_owned();
            if !out.iter().any(|(f, _)| f.name == name) {
                out.push((Font { file, name }, path));
            }
        }
    }
    out.sort_by_key(|a| a.0.name.to_lowercase());
    out
}

async fn list() -> &'static Vec<(Font, PathBuf)> {
    LIST.get_or_init(|| async { tokio::task::spawn_blocking(scan).await.unwrap_or_default() })
        .await
}

#[tauri::command]
pub async fn font_list() -> Vec<Font> {
    list().await.iter().map(|(f, _)| f.clone()).collect()
}

/// The font file's bytes (as an ArrayBuffer in the web view).
#[tauri::command]
pub async fn font_read(file: String) -> Result<Response, String> {
    let path = list()
        .await
        .iter()
        .find(|(f, _)| f.file == file)
        .map(|(_, p)| p.clone())
        .ok_or_else(|| {
            kerf_i18n::pick(
                format!("Schrift {file} nicht gefunden"),
                format!("Font {file} not found"),
            )
        })?;
    tokio::fs::read(&path)
        .await
        .map(Response::new)
        .map_err(|e| {
            kerf_i18n::pick(
                format!("Schrift {file} nicht lesbar: {e}"),
                format!("Font {file} not readable: {e}"),
            )
        })
}
