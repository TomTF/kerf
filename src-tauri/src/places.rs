//! Where drawings and models lie: folders of this computer, among them those of OneDrive and
//! Google Drive, and FTP servers. The UI browses all of them the same way. Nothing is ever written
//! there, and only files Kerf can open are read.
//!
//! What was opened is kept in the cache folder, so it is still there while its place is away.
//! Address, name and password of a server are one entry in the credential store of Windows; the UI
//! names a server by its id only.

use crate::{backup, kept};
use kerf_ftp::{Client, Server};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque, hash_map::DefaultHasher};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};

const STORE: &str = "Kerf FTP";
/// What Kerf opens; everything else is only counted.
const OURS: [&str; 5] = ["dxf", "svg", "step", "stp", "p21"];
/// A file is not read beyond this (bytes).
const FILE: u64 = 500 << 20;
/// A search ends with so many hits, folders or after that time.
const HITS: usize = 200;
const FOLDERS: usize = 20_000;
const SEARCH: Duration = Duration::from_secs(20);

/// What the UI gets when something fails; `kind` as in `kerf_ftp::Kind`, or `away` (the drive is
/// not there), `denied`, `store`.
#[derive(Debug, Serialize)]
pub struct Failure {
    kind: serde_json::Value,
    detail: String,
}

fn failed(kind: &str, detail: impl ToString) -> Failure {
    Failure {
        kind: kind.into(),
        detail: detail.to_string(),
    }
}

impl From<kerf_ftp::Error> for Failure {
    fn from(e: kerf_ftp::Error) -> Self {
        Self {
            kind: serde_json::to_value(e.kind).unwrap_or_default(),
            detail: e.detail,
        }
    }
}

impl From<keyring::Error> for Failure {
    fn from(e: keyring::Error) -> Self {
        failed("store", e)
    }
}

/// A folder or file: of the server `ftp`, or of this computer.
#[derive(Debug, Clone, Hash, Deserialize)]
pub struct At {
    ftp: Option<String>,
    /// Whole. Empty: the folder a server starts in.
    path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Item {
    name: String,
    size: u64,
    /// Milliseconds since 1970.
    modified: Option<u64>,
    /// Only in the cloud: reading it fetches it first.
    cloud: bool,
}

#[derive(Debug, Default, Serialize)]
pub struct Listing {
    path: String,
    folders: Vec<String>,
    files: Vec<Item>,
    /// The other files, counted by their ending.
    others: BTreeMap<String, usize>,
}

/// A hit of a search, and the folder it is in.
#[derive(Debug, Serialize)]
pub struct Found {
    folder: String,
    #[serde(flatten)]
    item: Item,
}

/// A folder to start from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Spot {
    /// `downloads`, `desktop`, `documents`; `onedrive`, `google`; `drive`, `stick`.
    kind: &'static str,
    path: PathBuf,
    /// The folder's or drive's own name.
    name: String,
}

#[derive(Default)]
pub struct PlacesState {
    /// Open connections nobody uses at the moment, by server.
    idle: Mutex<HashMap<String, Client>>,
    /// What was called off.
    stopped: Mutex<HashSet<String>>,
}

impl PlacesState {
    fn take(&self, id: &str) -> Option<Client> {
        let c = self.idle.lock().ok()?.remove(id)?;
        c.fresh().then_some(c)
    }
    fn put(&self, id: &str, c: Client) {
        if let Ok(mut idle) = self.idle.lock() {
            idle.insert(id.into(), c);
        }
    }
    fn drop(&self, id: &str) {
        if let Ok(mut idle) = self.idle.lock() {
            idle.remove(id);
        }
    }
    fn goes_on(&self, task: &str) -> bool {
        self.stopped.lock().is_ok_and(|s| !s.contains(task))
    }
}

fn ending(name: &str) -> String {
    let end = name.rsplit_once('.').filter(|(n, _)| !n.is_empty());
    end.map_or_else(String::new, |(_, e)| e.to_lowercase())
}
fn ours(name: &str) -> bool {
    OURS.contains(&ending(name).as_str())
}
/// Of the system or of a storage box, not of the operator.
fn inner(name: &str) -> bool {
    name.starts_with(['.', '@', '$']) || name.starts_with("#recycle") || name.starts_with("~$")
}
fn millis(t: SystemTime) -> Option<u64> {
    Some(t.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

impl Listing {
    fn add(&mut self, name: String, folder: bool, size: u64, at: Option<SystemTime>, cloud: bool) {
        if inner(&name) {
        } else if folder {
            self.folders.push(name);
        } else if ours(&name) {
            self.files.push(Item {
                name,
                size,
                modified: at.and_then(millis),
                cloud,
            });
        } else {
            let end = ending(&name).to_uppercase();
            *self.others.entry(end).or_default() += 1;
        }
    }
}

/// Hidden, or belonging to Windows; and only in the cloud. Told without opening it.
#[cfg(windows)]
fn marks(m: &fs::Metadata) -> (bool, bool) {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN_OR_SYSTEM: u32 = 0x2 | 0x4;
    const OFFLINE_OR_RECALL: u32 = 0x1000 | 0x4_0000 | 0x40_0000;
    let a = m.file_attributes();
    (a & HIDDEN_OR_SYSTEM != 0, a & OFFLINE_OR_RECALL != 0)
}
#[cfg(not(windows))]
fn marks(_: &fs::Metadata) -> (bool, bool) {
    (false, false)
}

/// Why a folder or file of this computer gave nothing.
fn why(path: &Path, e: &io::Error) -> Failure {
    // The drive itself is not there: a stick was taken out.
    let drive = path.ancestors().last().is_some_and(Path::exists);
    match e.kind() {
        _ if !drive => failed("away", e),
        io::ErrorKind::NotFound | io::ErrorKind::NotADirectory => failed("gone", e),
        io::ErrorKind::PermissionDenied => failed("denied", e),
        // OneDrive and Google Drive without internet.
        _ => failed("offline", e),
    }
}

fn whole(path: &str) -> Result<PathBuf, Failure> {
    let p = PathBuf::from(path);
    let ok = p.is_absolute() && !p.components().any(|c| c.as_os_str() == "..");
    ok.then_some(p).ok_or_else(|| failed("gone", ""))
}

fn folder(path: &Path) -> io::Result<Listing> {
    let mut l = Listing {
        path: path.to_string_lossy().into_owned(),
        ..Listing::default()
    };
    for f in fs::read_dir(path)? {
        // One that cannot be looked at does not hide the others.
        let Ok(f) = f else { continue };
        let Ok(mut m) = f.metadata() else { continue };
        let (hidden, cloud) = marks(&m);
        let Ok(name) = f.file_name().into_string() else {
            continue;
        };
        if hidden {
            continue;
        }
        if m.is_symlink()
            && let Ok(to) = fs::metadata(f.path())
        {
            m = to;
        }
        l.add(name, m.is_dir(), m.len(), m.modified().ok(), cloud);
    }
    Ok(l)
}

/// Files below a folder with all of `words` in their name, near ones first.
fn search(from: &Path, words: &str, on: impl Fn() -> bool) -> Vec<Found> {
    let words: Vec<String> = words.split_whitespace().map(str::to_lowercase).collect();
    let end = Instant::now() + SEARCH;
    let mut out = vec![];
    let mut next = VecDeque::from([from.to_path_buf()]);
    for _ in 0..FOLDERS {
        let Some(dir) = next.pop_front() else { break };
        if Instant::now() > end || !on() {
            break;
        }
        let Ok(l) = folder(&dir) else { continue };
        for item in l.files {
            let name = item.name.to_lowercase();
            if words.iter().all(|w| name.contains(w)) {
                out.push(Found {
                    folder: l.path.clone(),
                    item,
                });
            }
        }
        if out.len() >= HITS {
            out.truncate(HITS);
            break;
        }
        next.extend(l.folders.iter().map(|f| dir.join(f)));
    }
    out
}

/// The folders of the clouds as their programs set them up, each once.
fn clouds(env: impl Fn(&str) -> Option<PathBuf>) -> Vec<Spot> {
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned());
    let spot = |kind, path: PathBuf| {
        let name = name(&path)?;
        path.is_dir().then_some(Spot { kind, path, name })
    };
    let one = ["OneDriveConsumer", "OneDrive", "OneDriveCommercial"];
    let mut all: Vec<Spot> = (one.iter().filter_map(|k| env(k)))
        .filter(|p| !p.as_os_str().is_empty())
        .filter_map(|p| spot("onedrive", p))
        .collect();
    if let Some(user) = env("USERPROFILE") {
        let own = ["Google Drive", "My Drive", "Meine Ablage"];
        all.extend(own.iter().find_map(|n| spot("google", user.join(n))));
    }
    let mut seen = HashSet::new();
    all.retain(|s| seen.insert(s.path.clone()));
    all
}

/// Drives and sticks; Google Drive makes a drive of its own.
fn drives() -> Vec<Spot> {
    let mut all: Vec<_> = backup::drives().into_iter().collect();
    all.sort_by(|a, b| a.0.cmp(&b.0));
    let mut out = vec![];
    for (letter, d) in all {
        let root = PathBuf::from(format!("{letter}\\"));
        let own = ["My Drive", "Meine Ablage"].iter().map(|n| root.join(n));
        if let Some(path) = own.into_iter().find(|p| p.is_dir()) {
            out.push(Spot {
                kind: "google",
                path,
                name: "Google Drive".into(),
            });
        } else if root.is_dir() {
            out.push(Spot {
                kind: if d.stick { "stick" } else { "drive" },
                path: root,
                name: d.name,
            });
        }
    }
    out
}

/// Away from the threads that answer the UI: a server or a stick can take its time.
async fn off<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, Failure> + Send + 'static,
) -> Result<T, Failure> {
    (tauri::async_runtime::spawn_blocking(f).await).map_err(|e| failed("server", e))?
}

fn entry(id: &str) -> Result<keyring::Entry, Failure> {
    Ok(keyring::Entry::new(STORE, id)?)
}

fn server(id: &str) -> Result<Server, Failure> {
    match entry(id)?.get_password() {
        Ok(s) => serde_json::from_str(&s).map_err(|e| failed("store", e)),
        // Set up on another computer, or taken out there.
        Err(keyring::Error::NoEntry) => Err(failed("login", "")),
        Err(e) => Err(e.into()),
    }
}

/// Asks a server; over a connection that is open, or a new one should that have been closed.
fn ask<T>(
    s: &PlacesState,
    id: &str,
    mut f: impl FnMut(&mut Client) -> Result<T, kerf_ftp::Error>,
) -> Result<T, Failure> {
    use kerf_ftp::Kind::{Gone, Offline, Server, Timeout};
    if let Some(mut c) = s.take(id) {
        match f(&mut c) {
            Err(e) if matches!(e.kind, Offline | Timeout | Server) => {}
            r => {
                if r.is_ok() || matches!(&r, Err(e) if e.kind == Gone) {
                    s.put(id, c);
                }
                return Ok(r?);
            }
        }
    }
    let mut c = Client::connect(&server(id)?)?;
    let r = f(&mut c);
    if r.is_ok() || matches!(&r, Err(e) if e.kind == Gone) {
        s.put(id, c);
    }
    Ok(r?)
}

fn cache(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_cache_dir().ok()?.join("places"))
}

/// The part of a file name that says which file a copy is of.
fn what(at: &At) -> String {
    let mut h = DefaultHasher::new();
    at.hash(&mut h);
    let place = kept::plain(at.ftp.as_deref().unwrap_or("pc"));
    format!("{place}-{:016x}", h.finish())
}

/// The folders of this computer and of the clouds, as far as they are known at once.
#[tauri::command]
pub async fn place_spots(app: AppHandle) -> Result<Vec<Spot>, Failure> {
    off(move || {
        let p = app.path();
        let own = [
            ("downloads", p.download_dir()),
            ("desktop", p.desktop_dir()),
            ("documents", p.document_dir()),
        ];
        let mut all: Vec<Spot> = own
            .into_iter()
            .filter_map(|(kind, path)| {
                let path = path.ok().filter(|p| p.is_dir())?;
                let name = path.file_name()?.to_string_lossy().into_owned();
                Some(Spot { kind, path, name })
            })
            .collect();
        all.extend(clouds(|k| std::env::var_os(k).map(PathBuf::from)));
        Ok(all)
    })
    .await
}

/// The drives. Windows takes a moment to name them.
#[tauri::command]
pub async fn place_drives() -> Result<Vec<Spot>, Failure> {
    off(|| Ok(drives())).await
}

#[tauri::command]
pub async fn place_list(app: AppHandle, at: At) -> Result<Listing, Failure> {
    off(move || {
        let Some(id) = &at.ftp else {
            let p = whole(&at.path)?;
            return folder(&p).map_err(|e| why(&p, &e));
        };
        ask(&app.state::<PlacesState>(), id, |c| {
            let path = if at.path.is_empty() {
                c.home().to_owned()
            } else {
                at.path.clone()
            };
            let all = c.list(&path)?;
            let mut l = Listing {
                path,
                ..Listing::default()
            };
            for e in all {
                l.add(e.name, e.folder, e.size, e.modified, false);
            }
            Ok(l)
        })
    })
    .await
}

#[tauri::command]
pub async fn place_find(
    app: AppHandle,
    path: String,
    words: String,
    task: String,
) -> Result<Vec<Found>, Failure> {
    off(move || {
        let s = app.state::<PlacesState>();
        Ok(search(&whole(&path)?, &words, || s.goes_on(&task)))
    })
    .await
}

fn read(path: &Path, mut on: impl FnMut(u64) -> bool) -> Result<Vec<u8>, Failure> {
    let bad = |e: io::Error| why(path, &e);
    let mut from = fs::File::open(path).map_err(bad)?;
    let mut all = vec![];
    let mut part = vec![0; 1 << 20];
    loop {
        let n = from.read(&mut part).map_err(bad)?;
        if n == 0 {
            return Ok(all);
        }
        all.extend_from_slice(&part[..n]);
        if all.len() as u64 > FILE {
            return Err(failed("large", ""));
        }
        if !on(all.len() as u64) {
            return Err(failed("stopped", ""));
        }
    }
}

/// A whole file. `on` hears how much is here; `keep`: a copy stays for the time its place is away.
#[tauri::command]
pub async fn place_read(
    app: AppHandle,
    at: At,
    task: String,
    keep: bool,
    on: Channel<u64>,
) -> Result<Response, Failure> {
    if !ours(&at.path) {
        return Err(failed("gone", ""));
    }
    let bytes = off(move || {
        let s = app.state::<PlacesState>();
        let mut told = Instant::now();
        let mut tell = |n: u64| {
            if told.elapsed() > Duration::from_millis(100) {
                told = Instant::now();
                let _ = on.send(n);
            }
            s.goes_on(&task)
        };
        let bytes = match &at.ftp {
            Some(id) => ask(&s, id, |c| c.read(&at.path, &mut tell))?,
            None => read(&whole(&at.path)?, tell)?,
        };
        if keep
            && let Some(dir) = cache(&app)
            && let Err(e) = kept::keep_model(&dir, &what(&at), "0", &bytes)
        {
            tracing::info!(%e, "no copy kept");
        }
        Ok(bytes)
    })
    .await?;
    Ok(Response::new(bytes))
}

/// Calls off what goes under this name.
#[tauri::command]
pub fn place_stop(s: State<'_, PlacesState>, task: String) {
    if let Ok(mut all) = s.stopped.lock() {
        all.insert(task);
    }
}

/// The copy of a file opened before.
#[tauri::command]
pub async fn place_kept(app: AppHandle, at: At) -> Result<Response, Failure> {
    off(move || {
        (cache(&app).and_then(|dir| kept::model(&dir, &what(&at), "0")))
            .map(Response::new)
            .ok_or_else(|| failed("gone", ""))
    })
    .await
}

/// The picture of a model opened before, a data URL; `picture` puts it there.
#[tauri::command]
pub async fn place_picture(
    app: AppHandle,
    at: At,
    state: String,
    picture: Option<String>,
) -> Result<Option<String>, Failure> {
    off(move || {
        let Some(dir) = cache(&app) else {
            return Ok(None);
        };
        let (what, state) = (format!("{}-pic", what(&at)), kept::plain(&state));
        if let Some(p) = &picture {
            if p.starts_with("data:image/")
                && p.len() < 1 << 20
                && let Err(e) = kept::keep(&dir, &what, &state, p.as_bytes())
            {
                tracing::info!(%e, "picture not kept");
            }
            return Ok(picture);
        }
        Ok(kept::get(&dir, &what, &state).and_then(|b| String::from_utf8(b).ok()))
    })
    .await
}

/// Tries a server and stores it once it lets Kerf in; until then the old one stays. True if the way
/// is encrypted.
#[tauri::command]
pub async fn ftp_connect(app: AppHandle, id: String, server: Server) -> Result<bool, Failure> {
    off(move || {
        let mut c = Client::connect(&server)?;
        let home = c.home().to_owned();
        c.list(&home)?;
        let line = serde_json::to_string(&server).map_err(|e| failed("store", e))?;
        entry(&id)?.set_password(&line)?;
        app.state::<PlacesState>().put(&id, c);
        Ok(!server.plain)
    })
    .await
}

/// Forgets a server, and what was kept of it.
#[tauri::command]
pub async fn ftp_forget(app: AppHandle, id: String) -> Result<(), Failure> {
    off(move || {
        app.state::<PlacesState>().drop(&id);
        match entry(&id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(e) => return Err(e.into()),
        }
        let start = format!("{}-", kept::plain(&id));
        let kept = cache(&app).and_then(|d| fs::read_dir(d).ok());
        for f in kept.into_iter().flatten().flatten() {
            if f.file_name().to_string_lossy().starts_with(&start) {
                let _ = fs::remove_file(f.path());
            }
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::tests::Dir;

    fn some(name: &str) -> Dir {
        let d = Dir::new(name);
        fs::create_dir_all(d.0.join("Zaun/alt")).unwrap();
        fs::create_dir_all(d.0.join(".git")).unwrap();
        for f in [
            "Halter.STEP",
            "platte.dxf",
            "liste.pdf",
            "Rippe.SLDPRT",
            "ohne",
            "Zaun/alt/Halter links.dxf",
            "Zaun/bild.svg",
        ] {
            fs::write(d.0.join(f), b"0").unwrap();
        }
        d
    }

    #[test]
    fn a_folder_says_what_can_be_opened_and_counts_the_rest() {
        let d = some("places");
        let l = folder(&d.0).unwrap();
        assert_eq!(l.folders, ["Zaun"]);
        let mut names: Vec<_> = l.files.iter().map(|f| f.name.as_str()).collect();
        names.sort();
        assert_eq!(names, ["Halter.STEP", "platte.dxf"]);
        assert!(l.files.iter().all(|f| f.modified.is_some() && !f.cloud));
        let others: Vec<_> = l.others.keys().map(String::as_str).collect();
        assert_eq!(others, ["", "PDF", "SLDPRT"]);
    }

    #[test]
    fn a_search_goes_down_and_near_ones_come_first() {
        let d = some("search");
        let hits = search(&d.0, "halt", || true);
        let names: Vec<_> = hits.iter().map(|f| f.item.name.as_str()).collect();
        assert_eq!(names, ["Halter.STEP", "Halter links.dxf"]);
        assert!(hits[1].folder.ends_with("alt"));
        assert_eq!(search(&d.0, "links halt", || true).len(), 1);
        assert!(search(&d.0, "halt", || false).is_empty());
    }

    #[test]
    fn why_a_folder_gives_nothing() {
        let d = some("why");
        let kind = |p: &Path| why(p, &folder(p).unwrap_err()).kind;
        assert_eq!(kind(&d.0.join("weg")), "gone");
        #[cfg(windows)]
        assert_eq!(kind(Path::new("B:\\Zaun")), "away");
        assert!(whole("Zaun").is_err());
        assert!(whole(&d.0.join("..").to_string_lossy()).is_err());
    }

    #[test]
    fn a_cloud_is_there_once_and_only_with_its_folder() {
        let d = some("clouds");
        fs::create_dir(d.0.join("Meine Ablage")).unwrap();
        let all = clouds(|k| match k {
            "OneDrive" | "OneDriveConsumer" => Some(d.0.join("Zaun")),
            "OneDriveCommercial" => Some(d.0.join("weg")),
            "USERPROFILE" => Some(d.0.clone()),
            _ => None,
        });
        let got: Vec<_> = all.iter().map(|s| (s.kind, s.name.as_str())).collect();
        assert_eq!(got, [("onedrive", "Zaun"), ("google", "Meine Ablage")]);
    }

    #[test]
    fn each_file_has_its_own_copy() {
        let at = |ftp: Option<&str>, path: &str| At {
            ftp: ftp.map(Into::into),
            path: path.into(),
        };
        let a = what(&at(Some("ab"), "/x.dxf"));
        assert!(a.starts_with("ab-"));
        assert_ne!(a, what(&at(Some("ab"), "/y.dxf")));
        assert_ne!(a, what(&at(None, "/x.dxf")));
    }
}
