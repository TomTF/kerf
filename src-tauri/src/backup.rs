//! The second copy of what the operator made: one file for each state, in a folder of their
//! choice (at first `Kerf` in their documents), made after a job, each hour and on closing when
//! something changed.
//!
//! A file is packed: its first line says when, where and how much, the rest is the content. Only
//! what is listed here goes in; keys for services, the paired phone and an interrupted job never do.
//! Only the files of this computer are cleared away, so two may share a folder.

use crate::store::{self, Shelf};
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet, hash_map::DefaultHasher};
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicI32, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

/// What goes in: these, and with a `.` or `@` after it what is kept for each machine.
const KEYS: [&str; 16] = [
    "kerf.library",
    "kerf.gone",
    "kerf.plate",
    "kerf.plate-sources",
    "kerf.sketch",
    "kerf.profile",
    "kerf.cuts",
    "kerf.bending",
    "kerf.photosheet",
    "kerf.form",
    "kerf.laser",
    "kerf.drill",
    "kerf.lang",
    "kerf.theme",
    "kerf.controllerUrl",
    "kerf.thcUrl",
];
const END: &str = ".kerf";
/// Kept of this computer: the newest, one for each day and one for each month.
const NEWEST: usize = 20;
const DAYS: usize = 30;
const MONTHS: usize = 12;
/// A folder in the network may not answer: closing does not wait longer.
const CLOSING: Duration = Duration::from_secs(8);
/// A file is never unpacked beyond this.
const ROOM: u64 = 500 << 20;

/// The first line of a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Head {
    /// Of the format.
    kerf: u32,
    /// Milliseconds since 1970.
    at: u64,
    pc: String,
    parts: usize,
    jobs: usize,
}

#[derive(Default, Serialize, Deserialize)]
struct Body {
    data: BTreeMap<String, String>,
    history: BTreeMap<String, String>,
    programs: BTreeMap<String, String>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Config {
    /// The folder the operator chose.
    dir: Option<PathBuf>,
    /// What the last file held and the folder it is in: the same is not written again.
    hash: String,
    into: PathBuf,
    parts: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct Copy {
    path: PathBuf,
    #[serde(flatten)]
    head: Head,
}

#[derive(Debug, Serialize)]
pub struct State {
    dir: PathBuf,
    /// Where it goes while `dir` cannot be reached.
    instead: Option<PathBuf>,
    /// The name of the cloud `dir` lies in.
    cloud: Option<&'static str>,
    /// `dir` is on the disk Windows is on.
    same_disk: bool,
    /// The newest of this computer, and the newest in `dir`.
    last: Option<Head>,
    there: Option<Head>,
}

/// A folder to choose.
#[derive(Debug, Serialize)]
pub struct Place {
    path: PathBuf,
    cloud: Option<&'static str>,
    #[serde(flatten)]
    drive: Drive,
}

/// What Windows calls a drive, and whether it is a stick.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Drive {
    pub name: String,
    pub stick: bool,
}

/// Minutes the clock on the wall is ahead of UTC, as the window says.
static AHEAD: AtomicI32 = AtomicI32::new(0);

fn now() -> u64 {
    (SystemTime::now().duration_since(UNIX_EPOCH)).map_or(0, |d| d.as_millis() as u64)
}

/// `2026-12-27 16-09-30`.
fn stamp(at: u64, ahead: i32) -> String {
    let s = (at / 1000) as i64 + i64::from(ahead) * 60;
    let (days, s) = (s.div_euclid(86400), s.rem_euclid(86400));
    // Days to a date, with years that begin in March (Howard Hinnant, civil_from_days).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02} {:02}-{:02}-{:02}",
        s / 3600,
        s / 60 % 60,
        s % 60
    )
}

fn pc() -> String {
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    let name = name.replace(|c: char| !c.is_alphanumeric() && c != '-', "");
    if name.is_empty() { "PC".into() } else { name }
}

fn wanted(key: &str) -> bool {
    KEYS.iter().any(|k| {
        (key.strip_prefix(k)).is_some_and(|rest| rest.is_empty() || rest.starts_with(['.', '@']))
    })
}

/// Everything that goes into a file. An error rather than a part of it.
fn collect(root: &Path) -> io::Result<(Head, Body)> {
    let whole = |shelf| {
        let l = store::load(root, shelf)?;
        if l.broken.is_empty() {
            Ok(l.items)
        } else {
            Err(io::Error::other(l.broken.join(", ")))
        }
    };
    let mut data = whole(Shelf::Data)?;
    data.retain(|k, _| wanted(k));
    let history = store::load(root, Shelf::History)?.items;
    let programs = store::load(root, Shelf::Programs)?.items;
    let library = data
        .get("kerf.library")
        .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok());
    let jobs = (history.values())
        .filter(|s| serde_json::from_str::<Value>(s).is_ok_and(|v| v["sim"] != true))
        .count();
    let head = Head {
        kerf: 1,
        at: now(),
        pc: pc(),
        parts: library.map_or(0, |l| l.len()),
        jobs,
    };
    Ok((
        head,
        Body {
            data,
            history,
            programs,
        },
    ))
}

fn pack(head: &Head, body: &[u8]) -> io::Result<Vec<u8>> {
    let mut z = GzEncoder::new(Vec::new(), Compression::default());
    serde_json::to_writer(&mut z, head)?;
    z.write_all(b"\n")?;
    z.write_all(body)?;
    z.finish()
}

fn open(path: &Path) -> io::Result<(Head, impl Read)> {
    let mut r = BufReader::new(GzDecoder::new(fs::File::open(path)?).take(ROOM));
    let mut line = String::new();
    r.by_ref().take(4096).read_line(&mut line)?;
    Ok((serde_json::from_str(&line)?, r))
}

/// The files of a folder, the newest first. One that is none is left out.
fn copies(dir: &Path) -> Vec<Copy> {
    let mut all: Vec<Copy> = (fs::read_dir(dir).into_iter().flatten().flatten())
        .map(|f| f.path())
        .filter(|p| p.to_string_lossy().ends_with(END))
        .filter_map(|path| {
            let (head, _) = open(&path).ok()?;
            Some(Copy { path, head })
        })
        .collect();
    all.sort_by_key(|c| std::cmp::Reverse(c.head.at));
    all
}

/// Which of `stamps` (the newest first) can go.
fn spare(stamps: &[String]) -> Vec<usize> {
    let (mut days, mut months) = (HashSet::new(), HashSet::new());
    let mut out = vec![];
    for (i, s) in stamps.iter().enumerate() {
        // The newest of a day, and of a month: the first one seen.
        let day = days.len() < DAYS && days.insert(&s[..10]);
        let month = months.len() < MONTHS && months.insert(&s[..7]);
        if i >= NEWEST && !day && !month {
            out.push(i);
        }
    }
    out
}

/// Clears away old files this computer (`pc`) made.
fn tidy(dir: &Path, pc: &str) -> io::Result<()> {
    let start = format!("Kerf {pc} ");
    let mut own: Vec<(String, PathBuf)> = (fs::read_dir(dir)?.flatten())
        .filter_map(|f| {
            let name = f.file_name().into_string().ok()?;
            let s = name.strip_prefix(&start)?.strip_suffix(END)?;
            // As `stamp` writes it: not a file the operator gave a name.
            let ours = s.len() == 19
                && (s.bytes().enumerate()).all(|(i, b)| match i {
                    4 | 7 | 13 | 16 => b == b'-',
                    10 => b == b' ',
                    _ => b.is_ascii_digit(),
                });
            ours.then(|| (s.to_owned(), f.path()))
        })
        .collect();
    own.sort_by(|a, b| b.0.cmp(&a.0));
    let stamps: Vec<String> = own.iter().map(|o| o.0.clone()).collect();
    for i in spare(&stamps) {
        fs::remove_file(&own[i].1)?;
    }
    Ok(())
}

struct Backup {
    root: PathBuf,
    /// `Kerf` in the documents of the operator.
    home: PathBuf,
}

/// What a backup did: nothing new, or written; `shrunk` when much of the library is gone since
/// the last one (how many parts it had, and has): then no older file is cleared away.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Done {
    written: bool,
    shrunk: Option<(usize, usize)>,
}

impl Backup {
    fn config(&self) -> Config {
        let read = fs::read(self.root.join("backup.json")).unwrap_or_default();
        serde_json::from_slice(&read).unwrap_or_default()
    }

    fn keep(&self, c: &Config) -> io::Result<()> {
        fs::create_dir_all(&self.root)?;
        store::put(&self.root.join("backup.json"), &serde_json::to_vec(c)?)
    }

    fn make(&self, force: bool) -> io::Result<Done> {
        let (head, body) = {
            let _alone = store::alone();
            collect(&self.root)?
        };
        let mut c = self.config();
        let body = serde_json::to_vec(&body)?;
        let mut h = DefaultHasher::new();
        body.hash(&mut h);
        let hash = format!("{:x}", h.finish());
        let chosen = c.dir.clone().unwrap_or_else(|| self.home.clone());
        let mut done = Done {
            written: false,
            shrunk: None,
        };
        let empty = head.parts == 0 && head.jobs == 0 && c.hash.is_empty();
        if !force && (empty || (c.hash == hash && c.into == chosen && chosen.is_dir())) {
            return Ok(done);
        }
        let packed = pack(&head, &body)?;
        let name = format!(
            "Kerf {} {}{END}",
            head.pc,
            stamp(head.at, AHEAD.load(Ordering::Relaxed))
        );
        let put = |dir: &Path| {
            fs::create_dir_all(dir)?;
            store::put(&dir.join(&name), &packed)
        };
        let into = match put(&chosen) {
            Ok(()) => chosen,
            // There already: only the way back to the folder of choice is open.
            Err(_) if !force && c.hash == hash && c.into == self.home => return Ok(done),
            Err(e) if chosen == self.home => return Err(e),
            Err(_) => put(&self.home).map(|()| self.home.clone())?,
        };
        done.written = true;
        if c.parts > 0 && (head.parts == 0 || c.parts > 5 && head.parts * 2 < c.parts) {
            done.shrunk = Some((c.parts, head.parts));
        } else if let Err(e) = tidy(&into, &head.pc) {
            tracing::warn!(%e, "old backups stay");
        }
        c = Config {
            hash,
            into,
            parts: head.parts,
            ..c
        };
        self.keep(&c)?;
        Ok(done)
    }

    fn state(&self) -> State {
        let dir = self.config().dir.unwrap_or_else(|| self.home.clone());
        // The folder itself is made with the first file; its drive has to be there.
        let away = dir != self.home && fs::create_dir_all(&dir).is_err();
        let own = pc();
        let newest = |d: &Path| (copies(d).into_iter().map(|c| c.head)).find(|h| h.pc == own);
        let there = newest(&dir);
        let here = if dir == self.home {
            there.clone()
        } else {
            newest(&self.home)
        };
        State {
            cloud: cloud(&dir),
            same_disk: disk(&dir) == disk(&self.home),
            instead: away.then(|| self.home.clone()),
            last: there.clone().into_iter().chain(here).max_by_key(|h| h.at),
            there,
            dir,
        }
    }

    /// Another folder from now on: with a file of what is there now, or not at all.
    fn move_to(&self, dir: &Path) -> io::Result<()> {
        if !dir.is_absolute() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "no whole path"));
        }
        fs::create_dir_all(dir)?;
        let test = dir.join("Kerf.part");
        fs::write(&test, b"")?;
        fs::remove_file(test)?;
        self.keep(&Config {
            dir: (dir != self.home).then(|| dir.into()),
            ..self.config()
        })?;
        self.make(true).map(drop)
    }

    fn list(&self) -> Vec<Copy> {
        let dir = self.config().dir;
        let mut all = copies(&self.home);
        if let Some(d) = dir {
            all.extend(copies(&d));
        }
        all.sort_by_key(|c| std::cmp::Reverse(c.head.at));
        all.dedup_by(|a, b| a.head == b.head);
        all
    }
}

fn disk(p: &Path) -> String {
    (p.components().next()).map_or_else(String::new, |c| {
        c.as_os_str().to_string_lossy().to_uppercase()
    })
}

fn cloud(dir: &Path) -> Option<&'static str> {
    let one = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"];
    if (one.iter().filter_map(std::env::var_os)).any(|v| !v.is_empty() && dir.starts_with(v)) {
        return Some("OneDrive");
    }
    let known = [
        "Dropbox",
        "Nextcloud",
        "Google Drive",
        "Meine Ablage",
        "My Drive",
    ];
    let names = [
        "Dropbox",
        "Nextcloud",
        "Google Drive",
        "Google Drive",
        "Google Drive",
    ];
    let i = dir.components().find_map(|c| {
        let c = c.as_os_str().to_string_lossy();
        known.iter().position(|k| c.eq_ignore_ascii_case(k))
    })?;
    Some(names[i])
}

/// The names of the drives, asked of Windows; without an answer they go by their letter alone.
/// Drives in the network are left out: one that is away would hold it up.
#[cfg(windows)]
pub fn drives() -> HashMap<String, Drive> {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    const ASK: &str = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; \
        Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2 or DriveType=3' | \
        ForEach-Object { '{0}|{1}|{2}' -f $_.DeviceID, $_.DriveType, $_.VolumeName }";
    let Some(windows) = std::env::var_os("SystemRoot") else {
        return HashMap::new();
    };
    let shell = Path::new(&windows).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let out = std::process::Command::new(shell)
        .args(["-NoProfile", "-NonInteractive", "-Command", ASK])
        .creation_flags(NO_WINDOW)
        .output();
    out.map(|o| named(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or_default()
}
#[cfg(not(windows))]
pub fn drives() -> HashMap<String, Drive> {
    HashMap::new()
}

/// `E:|2|KINGSTON` for each drive; type 2 can be taken out.
fn named(answer: &str) -> HashMap<String, Drive> {
    let line = |l: &str| {
        let mut f = l.trim().splitn(3, '|');
        let (id, kind, name) = (f.next()?, f.next()?, f.next()?);
        let drive = Drive {
            name: name.trim().to_owned(),
            stick: kind == "2",
        };
        Some((id.to_uppercase(), drive))
    };
    answer.lines().filter_map(line).collect()
}

fn places(home: &Path, drives: &HashMap<String, Drive>) -> Vec<Place> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let mut dirs = vec![home.to_path_buf()];
    dirs.extend(
        ["OneDrive", "OneDriveCommercial"]
            .iter()
            .filter_map(|k| Some(env(k)?.join("Kerf"))),
    );
    if let Some(user) = env("USERPROFILE") {
        dirs.extend(["Dropbox", "Nextcloud", "Google Drive"].map(|n| user.join(n).join("Kerf")));
    }
    // Sticks and other disks; `C:` has the documents already, `A:` and `B:` were floppies.
    dirs.extend(('D'..='Z').map(|c| PathBuf::from(format!("{c}:\\Kerf"))));
    let mut seen = HashSet::new();
    dirs.into_iter()
        .filter(|d| d == home || d.parent().is_some_and(Path::is_dir))
        .filter(|d| seen.insert(d.clone()))
        // The documents may lie in the cloud already.
        .filter(|d| d == home || cloud(d).is_none() || cloud(d) != cloud(home))
        .map(|path| Place {
            cloud: cloud(&path),
            drive: drives.get(&disk(&path)).cloned().unwrap_or_default(),
            path,
        })
        .collect()
}

fn of(app: &AppHandle) -> Result<Backup, String> {
    let docs = app.path().document_dir().map_err(|e| e.to_string())?;
    Ok(Backup {
        root: store::root(app)?,
        home: docs.join("Kerf"),
    })
}

/// When Kerf is closed, unless nothing changed.
pub fn closing(app: &AppHandle) {
    let Ok(b) = of(app) else { return };
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || tx.send(b.make(false).map(drop)));
    match rx.recv_timeout(CLOSING) {
        Ok(Ok(())) => {}
        Ok(Err(e)) => tracing::warn!(%e, "no backup on closing"),
        Err(e) => tracing::warn!(%e, "backup on closing took too long"),
    }
}

/// Tells how far the clock on the wall is ahead of UTC (minutes), for the names of the files.
#[tauri::command(async)]
pub fn backup_state(app: AppHandle, ahead: i32) -> Result<State, String> {
    AHEAD.store(ahead, Ordering::Relaxed);
    Ok(of(&app)?.state())
}

/// `force`: also when nothing changed since the last one.
#[tauri::command(async)]
pub fn backup_make(app: AppHandle, force: bool) -> Result<Done, String> {
    of(&app)?.make(force).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn backup_places(app: AppHandle) -> Result<Vec<Place>, String> {
    Ok(places(&of(&app)?.home, &drives()))
}

#[tauri::command(async)]
pub fn backup_move(app: AppHandle, dir: PathBuf) -> Result<(), String> {
    of(&app)?.move_to(&dir).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn backup_list(app: AppHandle) -> Result<Vec<Copy>, String> {
    Ok(of(&app)?.list())
}

/// The content of a file of `backup_list`.
#[tauri::command(async)]
pub fn backup_read(app: AppHandle, path: PathBuf) -> Result<String, String> {
    if !of(&app)?.list().iter().any(|c| c.path == path) {
        return Err("no backup".into());
    }
    let read = || -> io::Result<String> {
        let mut body = String::new();
        open(&path)?.1.read_to_string(&mut body)?;
        Ok(body)
    };
    read().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::tests::Dir;

    fn setup(name: &str) -> (Dir, Backup) {
        let d = Dir::new(name);
        let b = Backup {
            root: d.0.join("app"),
            home: d.0.join("docs"),
        };
        (d, b)
    }
    fn library(b: &Backup, n: usize) {
        let l = serde_json::to_string(&vec![serde_json::json!({"name": "x"}); n]).unwrap();
        store::write(&b.root, Shelf::Data, "kerf.library", &l).unwrap();
    }

    #[test]
    fn a_stick_goes_by_its_name() {
        let d = named("C:|3|Windows\r\nE:|2|KINGSTON\r\nF:|2|\r\n\r\nnonsense");
        let drive = |name: &str, stick| Drive {
            name: name.into(),
            stick,
        };
        assert_eq!(d.len(), 3);
        assert_eq!(d["C:"], drive("Windows", false));
        assert_eq!(d["E:"], drive("KINGSTON", true));
        assert_eq!(d["F:"], drive("", true));
    }

    #[cfg(windows)]
    #[test]
    fn windows_names_its_drives() {
        let own = std::env::var("SystemDrive").unwrap().to_uppercase();
        assert!(drives().contains_key(&own));
    }

    #[test]
    fn a_date_for_the_name() {
        assert_eq!(stamp(0, 0), "1970-01-01 00-00-00");
        assert_eq!(stamp(1_798_384_170_000, 60), "2026-12-27 16-09-30");
        assert_eq!(stamp(1_709_161_200_000, 60), "2024-02-29 00-00-00");
        assert_eq!(stamp(1_709_161_200_000, -300), "2024-02-28 18-00-00");
    }

    #[test]
    fn writes_when_something_changed_and_reads_it_back() {
        let (_d, b) = setup("backup");
        // Nothing made yet: no file.
        assert!(!b.make(false).unwrap().written);
        library(&b, 2);
        store::write(&b.root, Shelf::Data, "kerf.cuts.my@x", "{}").unwrap();
        store::write(&b.root, Shelf::Data, "kerf.interrupted", "secret").unwrap();
        store::write(&b.root, Shelf::Data, "kerf.onshape", "secret").unwrap();
        store::write(&b.root, Shelf::Data, "kerf.ai", "secret").unwrap();
        store::write(&b.root, Shelf::History, "j1", r#"{"sim":false}"#).unwrap();
        store::write(&b.root, Shelf::History, "j2", r#"{"sim":true}"#).unwrap();
        assert!(b.make(false).unwrap().written);
        assert!(!b.make(false).unwrap().written);
        let all = b.list();
        assert_eq!(all.len(), 1);
        assert_eq!((all[0].head.parts, all[0].head.jobs), (2, 1));
        let mut text = String::new();
        open(&all[0].path)
            .unwrap()
            .1
            .read_to_string(&mut text)
            .unwrap();
        let body: Body = serde_json::from_str(&text).unwrap();
        assert_eq!(
            body.data.keys().collect::<Vec<_>>(),
            ["kerf.cuts.my@x", "kerf.library"]
        );
        assert_eq!(body.history.len(), 2);
        assert!(!text.contains("secret"));
    }

    #[test]
    fn a_stick_that_is_not_there_gets_it_later() {
        let (d, b) = setup("stick");
        let stick = d.0.join("stick");
        library(&b, 1);
        b.move_to(&stick).unwrap();
        assert_eq!(copies(&stick).len(), 1);
        // A file in its place: the folder cannot be made.
        fs::remove_dir_all(&stick).unwrap();
        fs::write(&stick, b"").unwrap();
        library(&b, 2);
        assert!(b.make(false).unwrap().written);
        assert_eq!(copies(&b.home).len(), 1);
        assert_eq!(b.state().instead.as_deref(), Some(b.home.as_path()));
        // The same is not written again and again.
        assert!(!b.make(false).unwrap().written);
        fs::remove_file(&stick).unwrap();
        assert!(b.make(false).unwrap().written);
        assert_eq!(copies(&stick)[0].head.parts, 2);
        assert_eq!(b.state().instead, None);
        assert!(b.move_to(Path::new("Kerf")).is_err());
    }

    #[test]
    fn damaged_data_makes_no_backup() {
        let (_d, b) = setup("damaged");
        library(&b, 3);
        fs::write(b.root.join("data/kerf.library.json"), "{").unwrap();
        assert!(b.make(false).is_err());
        assert!(b.list().is_empty());
    }

    #[test]
    fn keeps_the_newest_and_one_for_each_day_and_month() {
        // Forty on one day, then one a day for sixty days, then one a month.
        let mut s: Vec<String> = (0..40)
            .rev()
            .map(|i| format!("2026-12-27 10-{i:02}-00"))
            .collect();
        s.extend((1..=60).map(|i| stamp(1_798_384_170_000 - i * 86_400_000, 0)));
        s.extend((1..=9).rev().map(|m| format!("2026-{m:02}-01 08-00-00")));
        s.extend((1..=9).rev().map(|m| format!("2025-{m:02}-01 08-00-00")));
        let gone = spare(&s);
        let left: Vec<&String> = (s.iter().enumerate())
            .filter(|(i, _)| !gone.contains(i))
            .map(|(_, s)| s)
            .collect();
        assert_eq!(
            left.iter().filter(|s| s.starts_with("2026-12-27")).count(),
            20
        );
        let days: HashSet<&str> = left.iter().map(|s| &s[..10]).collect();
        assert!(days.contains("2026-11-28") && !days.contains("2026-11-20"));
        let months: HashSet<&str> = left.iter().map(|s| &s[..7]).collect();
        assert_eq!(months.len(), MONTHS);
        assert!(months.contains("2026-01") && !months.contains("2025-09"));
    }

    #[test]
    fn clears_away_only_its_own() {
        let (_d, b) = setup("tidy");
        fs::create_dir_all(&b.home).unwrap();
        for i in 0..30 {
            for pc in ["A", "B"] {
                let name = format!("Kerf {pc} 2026-12-27 10-{i:02}-00{END}");
                fs::write(b.home.join(name), b"").unwrap();
            }
        }
        fs::write(b.home.join("Kerf A vor dem Umbau.kerf"), b"").unwrap();
        tidy(&b.home, "A").unwrap();
        let left = |s: &str| {
            (fs::read_dir(&b.home).unwrap().flatten())
                .filter(|f| f.file_name().to_string_lossy().starts_with(s))
                .count()
        };
        assert_eq!(
            (left("Kerf A 2026"), left("Kerf B"), left("Kerf A v")),
            (20, 30, 1)
        );
    }

    #[test]
    fn tells_when_much_is_gone() {
        let (_d, b) = setup("shrunk");
        library(&b, 10);
        b.make(false).unwrap();
        library(&b, 9);
        assert_eq!(b.make(false).unwrap().shrunk, None);
        library(&b, 0);
        assert_eq!(b.make(false).unwrap().shrunk, Some((9, 0)));
    }
}
