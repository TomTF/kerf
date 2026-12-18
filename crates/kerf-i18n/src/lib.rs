//! The language of the texts Kerf's Rust side shows the operator: errors, job end reasons,
//! planner and import warnings. One setting for the whole process, German until the UI sets
//! it: `set_language` in the desktop app, `setLanguage` in the web view's wasm.
//!
//! The G-code comments do not follow this setting: the language of a program file is a CAM
//! option (`CamOptions::lang` in kerf-cam), so a file says the same whatever the UI shows later.

use serde::{Deserialize, Serialize};
use std::cell::Cell;
use std::sync::atomic::{AtomicU8, Ordering};

/// German or English; `"de"` / `"en"` in JSON.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    #[default]
    De,
    En,
}

impl Lang {
    /// The text for this language.
    pub fn pick<T>(self, de: T, en: T) -> T {
        match self {
            Lang::De => de,
            Lang::En => en,
        }
    }
}

static LANG: AtomicU8 = AtomicU8::new(Lang::De as u8);

thread_local! {
    /// A language for this thread only, set by [`scoped`].
    static SCOPED: Cell<Option<Lang>> = const { Cell::new(None) };
}

/// Sets the language for the whole process.
pub fn set(lang: Lang) {
    LANG.store(lang as u8, Ordering::Relaxed);
}

/// The language texts are made in now.
pub fn lang() -> Lang {
    SCOPED.get().unwrap_or_else(|| {
        if LANG.load(Ordering::Relaxed) == Lang::En as u8 {
            Lang::En
        } else {
            Lang::De
        }
    })
}

/// The text for the current language. Both are built; these are short messages, not hot paths.
pub fn pick<T>(de: T, en: T) -> T {
    lang().pick(de, en)
}

/// Runs `f` with `lang` on this thread only. For tests: they check both languages side by side
/// while other tests of the same binary run in parallel with the process-wide one.
pub fn scoped<T>(lang: Lang, f: impl FnOnce() -> T) -> T {
    struct Restore(Option<Lang>);
    impl Drop for Restore {
        fn drop(&mut self) {
            SCOPED.set(self.0);
        }
    }
    let _restore = Restore(SCOPED.replace(Some(lang)));
    f()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One test for everything that reads the process-wide setting: tests run in parallel.
    #[test]
    fn german_until_set_then_both_ways_and_scoped_per_thread() {
        assert_eq!(lang(), Lang::De);
        assert_eq!(
            pick("Verbindung getrennt", "Connection lost"),
            "Verbindung getrennt"
        );
        let inner = scoped(Lang::En, || {
            let nested = scoped(Lang::De, lang);
            (lang(), nested, std::thread::spawn(lang).join().unwrap())
        });
        assert_eq!(
            inner,
            (Lang::En, Lang::De, Lang::De),
            "scoped is for this thread only"
        );
        assert_eq!(lang(), Lang::De, "scoped restores");
        set(Lang::En);
        assert_eq!(
            pick("Verbindung getrennt", "Connection lost"),
            "Connection lost"
        );
        assert_eq!(std::thread::spawn(lang).join().unwrap(), Lang::En);
        assert_eq!(scoped(Lang::De, lang), Lang::De);
        set(Lang::De);
        assert_eq!(lang(), Lang::De);
    }

    #[test]
    fn json_is_de_and_en() {
        assert_eq!(serde_json::to_string(&Lang::En).unwrap(), "\"en\"");
        assert_eq!(serde_json::from_str::<Lang>("\"de\"").unwrap(), Lang::De);
        assert!(serde_json::from_str::<Lang>("\"fr\"").is_err());
    }
}
