//! What was fetched and need not be fetched again, as files in the cache folder. Each name has a
//! part that says what it is and one that says in which state; a new state takes the old one's
//! place. Beyond a number and a size the ones longest unused go.

use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Part Studios kept, and how large they may be together (bytes).
const MODELS: usize = 30;
const ROOM: u64 = 300 << 20;
const MODEL: &str = ".gz";

/// A part of a file name of nothing but letters, digits and `-`.
pub fn plain(s: &str) -> String {
    (s.chars())
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

/// Writes it in place of the older states of the same thing.
pub fn keep(dir: &Path, what: &str, state: &str, bytes: &[u8]) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let same = format!("{what}@");
    for f in fs::read_dir(dir)?.flatten() {
        if f.file_name().to_string_lossy().starts_with(&same) {
            let _ = fs::remove_file(f.path());
        }
    }
    // Never half a file under its name.
    let part = dir.join(format!("{same}.part"));
    fs::write(&part, bytes)?;
    fs::rename(part, dir.join(format!("{same}{state}")))
}

pub fn get(dir: &Path, what: &str, state: &str) -> Option<Vec<u8>> {
    fs::read(dir.join(format!("{what}@{state}"))).ok()
}

/// A large text, packed.
pub fn keep_model(dir: &Path, what: &str, state: &str, text: &[u8]) -> io::Result<()> {
    let mut z = GzEncoder::new(Vec::new(), Compression::fast());
    z.write_all(text)?;
    keep(dir, what, &format!("{state}{MODEL}"), &z.finish()?)?;
    let mut all: Vec<(SystemTime, u64, PathBuf)> = (fs::read_dir(dir)?.flatten())
        .filter(|f| f.file_name().to_string_lossy().ends_with(MODEL))
        .filter_map(|f| {
            let m = f.metadata().ok()?;
            Some((m.modified().ok()?, m.len(), f.path()))
        })
        .collect();
    all.sort_by_key(|a| std::cmp::Reverse(a.0));
    let mut size = 0;
    for (i, (_, len, path)) in all.into_iter().enumerate() {
        size += len;
        if i >= MODELS || (i > 0 && size > ROOM) {
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

pub fn model(dir: &Path, what: &str, state: &str) -> Option<Vec<u8>> {
    let packed = get(dir, what, &format!("{state}{MODEL}"))?;
    let mut out = vec![];
    // Damaged: fetched again.
    GzDecoder::new(packed.as_slice())
        .read_to_end(&mut out)
        .ok()?;
    // Used now, so it goes last.
    let file = fs::File::options()
        .append(true)
        .open(dir.join(format!("{what}@{state}{MODEL}")));
    let _ = file.and_then(|f| f.set_modified(SystemTime::now()));
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<_> = (fs::read_dir(dir).unwrap().flatten())
            .map(|f| f.file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn a_new_state_takes_the_place_of_the_old_one() {
        let dir = std::env::temp_dir().join(format!("kerf-kept-{}", std::process::id()));
        for (w, s) in [("a", "1"), ("b", "1"), ("a", "2")] {
            keep(&dir, w, s, b"x").unwrap();
        }
        assert_eq!(names(&dir), ["a@2", "b@1"]);
        keep_model(&dir, "m", "1", b"{}").unwrap();
        assert_eq!(model(&dir, "m", "1").as_deref(), Some(&b"{}"[..]));
        assert_eq!(model(&dir, "m", "2"), None);
        // A damaged one is none.
        fs::write(dir.join("m@1.gz"), b"nonsense").unwrap();
        assert_eq!(model(&dir, "m", "1"), None);
        for i in 0..MODELS + 5 {
            keep_model(&dir, &format!("n{i}"), "1", b"{}").unwrap();
        }
        let left = names(&dir);
        assert_eq!(left.iter().filter(|n| n.ends_with(MODEL)).count(), MODELS);
        // The pictures stay.
        assert!(left.contains(&"a@2".into()));
        fs::remove_dir_all(&dir).unwrap();
    }
}
