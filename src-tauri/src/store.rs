//! What the operator made, as files in the data folder of Kerf: settings, library and sheet
//! (`data`), one file for each job that was cut (`history`) and the G-code of jobs from a file
//! (`programs`).
//!
//! A file is written beside its place and then put there, and the state before it is kept, so
//! there is always a whole one. One that cannot be read is set aside, never written over.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const DATA: &str = "data";
/// Says that what lay in the storage of the window is in the files now.
const MOVED: &str = "moved";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Shelf {
    Data,
    History,
    Programs,
}

impl Shelf {
    pub fn of(self, root: &Path) -> PathBuf {
        root.join(match self {
            Shelf::Data => DATA,
            Shelf::History => "history",
            Shelf::Programs => "programs",
        })
    }
}

#[derive(Serialize, Deserialize)]
struct Item {
    value: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Loaded {
    pub items: BTreeMap<String, String>,
    /// Damaged, and no state before it to go back to.
    pub broken: Vec<String>,
    /// Damaged: the state before it was taken.
    pub older: Vec<String>,
    /// The files hold everything (see `adopt`).
    pub moved: bool,
}

/// One at a time: a backup must not see half of a change.
static BUSY: Mutex<()> = Mutex::new(());
pub fn alone() -> MutexGuard<'static, ()> {
    BUSY.lock().unwrap_or_else(PoisonError::into_inner)
}

fn named(name: &str) -> io::Result<()> {
    let ok = !name.is_empty()
        && name.len() < 120
        && !name.starts_with('.')
        && !name.contains("..")
        && (name.chars()).all(|c| c.is_ascii_alphanumeric() || "._@-".contains(c));
    if ok {
        Ok(())
    } else {
        Err(io::Error::new(io::ErrorKind::InvalidInput, name))
    }
}

/// Never half a file under its name.
pub fn put(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let part = path.with_added_extension("part");
    let mut f = fs::File::create(&part)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    fs::rename(part, path)
}

pub fn write(root: &Path, shelf: Shelf, name: &str, value: &str) -> io::Result<()> {
    named(name)?;
    let dir = shelf.of(root);
    fs::create_dir_all(&dir)?;
    let bytes = serde_json::to_vec(&Item {
        value: value.into(),
    })?;
    let path = dir.join(format!("{name}.json"));
    if shelf == Shelf::Data && path.exists() {
        // Should Kerf be stopped between the two, `load` finds the state before.
        let part = path.with_added_extension("part");
        put(&part, &bytes)?;
        fs::rename(&path, dir.join(format!("{name}.old")))?;
        return fs::rename(part, path);
    }
    put(&path, &bytes)
}

pub fn remove(root: &Path, shelf: Shelf, name: &str) -> io::Result<()> {
    named(name)?;
    for end in ["old", "json"] {
        match fs::remove_file(shelf.of(root).join(format!("{name}.{end}"))) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// `None`: not there. An error: it cannot be read now, which says nothing about its content.
fn read(path: &Path) -> io::Result<Option<Result<String, ()>>> {
    match fs::read(path) {
        Ok(b) => Ok(Some(
            serde_json::from_slice::<Item>(&b)
                .map(|i| i.value)
                .map_err(drop),
        )),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

pub fn load(root: &Path, shelf: Shelf) -> io::Result<Loaded> {
    let dir = shelf.of(root);
    let mut out = Loaded {
        moved: root.join(MOVED).exists(),
        ..Loaded::default()
    };
    let files = match fs::read_dir(&dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(out),
        r => r?,
    };
    let mut names: Vec<String> = files
        .flatten()
        .filter_map(|f| {
            let name = f.file_name().into_string().ok()?;
            let stem = (name.strip_suffix(".json")).or_else(|| name.strip_suffix(".old"))?;
            named(stem).ok().map(|()| stem.to_owned())
        })
        .collect();
    names.sort();
    names.dedup();
    for name in names {
        let path = dir.join(format!("{name}.json"));
        let now = read(&path)?;
        if let Some(Ok(value)) = now {
            out.items.insert(name, value);
            continue;
        }
        if now.is_some() {
            let at = (SystemTime::now().duration_since(UNIX_EPOCH)).map_or(0, |d| d.as_secs());
            fs::rename(&path, dir.join(format!("{name}.broken-{at}")))?;
        }
        match read(&dir.join(format!("{name}.old")))? {
            Some(Ok(value)) => {
                if now.is_some() {
                    out.older.push(name.clone());
                }
                out.items.insert(name, value);
            }
            _ => out.broken.push(name),
        }
    }
    Ok(out)
}

/// Takes over what lay in the storage of the window: written, read back and compared. Only then
/// the files are what counts.
fn adopt(root: &Path, items: &BTreeMap<String, String>) -> io::Result<()> {
    for (name, value) in items {
        write(root, Shelf::Data, name, value)?;
    }
    let back = load(root, Shelf::Data)?.items;
    if (items.iter()).any(|(name, value)| back.get(name) != Some(value)) {
        return Err(io::Error::other("read back other than written"));
    }
    fs::create_dir_all(root)?;
    put(&root.join(MOVED), b"")
}

pub fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn store_load(app: AppHandle, shelf: Shelf) -> Result<Loaded, String> {
    let _alone = alone();
    load(&root(&app)?, shelf).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn store_adopt(app: AppHandle, items: BTreeMap<String, String>) -> Result<(), String> {
    let _alone = alone();
    adopt(&root(&app)?, &items).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn store_write(app: AppHandle, shelf: Shelf, name: &str, value: &str) -> Result<(), String> {
    let _alone = alone();
    write(&root(&app)?, shelf, name, value).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn store_remove(app: AppHandle, shelf: Shelf, name: &str) -> Result<(), String> {
    let _alone = alone();
    remove(&root(&app)?, shelf, name).map_err(|e| e.to_string())
}

/// One item of a shelf that is not loaded as a whole.
#[tauri::command(async)]
pub fn store_read(app: AppHandle, shelf: Shelf, name: &str) -> Result<Option<String>, String> {
    named(name).map_err(|e| e.to_string())?;
    let path = shelf.of(&root(&app)?).join(format!("{name}.json"));
    let item = read(&path).map_err(|e| e.to_string())?;
    Ok(item.and_then(Result::ok))
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// An empty folder of its own, gone with the test.
    pub struct Dir(pub PathBuf);
    impl Dir {
        pub fn new(name: &str) -> Dir {
            let d = std::env::temp_dir().join(format!("kerf-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&d);
            fs::create_dir_all(&d).unwrap();
            Dir(d)
        }
    }
    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn keeps_the_state_before_and_goes_back_to_it() {
        let d = Dir::new("store");
        let at = |f: &str| d.0.join("data").join(f);
        write(&d.0, Shelf::Data, "kerf.library", "one").unwrap();
        write(&d.0, Shelf::Data, "kerf.library", "two").unwrap();
        assert_eq!(
            load(&d.0, Shelf::Data).unwrap().items["kerf.library"],
            "two"
        );
        // Cut off in the middle, as after a power cut.
        fs::write(at("kerf.library.json"), r#"{"value":"tw"#).unwrap();
        let l = load(&d.0, Shelf::Data).unwrap();
        assert_eq!(l.items["kerf.library"], "one");
        assert_eq!(l.older, ["kerf.library"]);
        assert!(l.broken.is_empty());
        // Stopped between the two renames.
        write(&d.0, Shelf::Data, "kerf.library", "three").unwrap();
        fs::remove_file(at("kerf.library.json")).unwrap();
        fs::write(at("kerf.library.old"), r#"{"value":"two"}"#).unwrap();
        let l = load(&d.0, Shelf::Data).unwrap();
        assert_eq!(l.items["kerf.library"], "two");
        assert!(l.older.is_empty());
    }

    #[test]
    fn sets_a_damaged_file_aside() {
        let d = Dir::new("aside");
        write(&d.0, Shelf::Data, "a", "one").unwrap();
        fs::write(d.0.join("data/a.json"), "nonsense").unwrap();
        let l = load(&d.0, Shelf::Data).unwrap();
        assert_eq!(l.broken, ["a"]);
        assert!(l.items.is_empty());
        let left: Vec<_> = (fs::read_dir(d.0.join("data")).unwrap().flatten())
            .map(|f| f.file_name().into_string().unwrap())
            .collect();
        assert_eq!(left.len(), 1);
        assert!(left[0].starts_with("a.broken-"));
        // Not told again.
        assert!(load(&d.0, Shelf::Data).unwrap().broken.is_empty());
    }

    #[test]
    fn takes_over_what_lay_in_the_window() {
        let d = Dir::new("adopt");
        assert!(!load(&d.0, Shelf::Data).unwrap().moved);
        let items = BTreeMap::from([("kerf.cuts.my-own@x".into(), "{\"ä\": 1}".into())]);
        adopt(&d.0, &items).unwrap();
        let l = load(&d.0, Shelf::Data).unwrap();
        assert!(l.moved);
        assert_eq!(l.items, items);
    }

    #[test]
    fn stays_in_its_folder() {
        let d = Dir::new("names");
        for name in ["", "../x", "a/b", "a\\b", ".x", "a..b", "ä"] {
            assert!(write(&d.0, Shelf::Data, name, "x").is_err(), "{name}");
            assert!(remove(&d.0, Shelf::Data, name).is_err(), "{name}");
        }
        remove(&d.0, Shelf::History, "never-there").unwrap();
    }
}
