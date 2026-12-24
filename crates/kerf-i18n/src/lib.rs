//! The language of the texts Kerf's Rust side shows the operator: errors, job end reasons,
//! planner and import warnings. One setting for the whole process, German until the UI sets
//! it: `set_language` in the desktop app, `setLanguage` in the web view's wasm.
//!
//! German and English stand in the code, side by side ([`pick`]). Any other language has a file
//! `lang/<code>.json` that says for each English text what it is there ([`Catalog`]); without the
//! file, or for a text it does not have, the English one shows.
//!
//! The G-code comments do not follow this setting: the language of a program file is a CAM
//! option (`CamOptions::lang` in kerf-cam), so a file says the same whatever the UI shows later.
//! They are German or English only ([`Lang::pick`]), as Kerf reads some of them again.

mod catalog;

use catalog::Catalog;
use serde::{Deserialize, Serialize};
use std::cell::Cell;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU8, Ordering};

/// The languages beyond German and English: code and file (tools/language.mjs adds them).
const FILES: &[(&str, &str)] = &[
    // New languages go above this line.
];

/// A language; its code in JSON (`"de"`). One the Rust side has no file for is English.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(from = "String", into = "String")]
pub enum Lang {
    #[default]
    De,
    En,
    /// The one with this place in [`FILES`].
    Other(u8),
}

impl Lang {
    /// The language with this code; English for one the Rust side does not know.
    pub fn of(code: &str) -> Self {
        match code {
            "de" => Self::De,
            "en" => Self::En,
            _ => FILES
                .iter()
                .position(|(c, _)| *c == code)
                .and_then(|i| u8::try_from(i).ok())
                .map_or(Self::En, Self::Other),
        }
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::De => "de",
            Self::En => "en",
            Self::Other(i) => FILES.get(usize::from(i)).map_or("en", |(c, _)| c),
        }
    }

    /// The text for a program file: German, or English for every other language.
    pub fn pick<T>(self, de: T, en: T) -> T {
        match self {
            Self::De => de,
            _ => en,
        }
    }

    /// The text for the operator, in every language there is a file for.
    pub fn say<T: Text>(self, de: T, en: T) -> T {
        match self {
            Self::De => de,
            Self::En => en,
            Self::Other(i) => match catalogs().get(usize::from(i)) {
                Some(c) => en.translated(c),
                None => en,
            },
        }
    }

    fn from_u8(v: u8) -> Self {
        match v {
            0 => Self::De,
            1 => Self::En,
            n => Self::Other(n - 2),
        }
    }

    fn to_u8(self) -> u8 {
        match self {
            Self::De => 0,
            Self::En => 1,
            Self::Other(i) => i.saturating_add(2),
        }
    }
}

impl From<String> for Lang {
    fn from(code: String) -> Self {
        Self::of(&code)
    }
}

impl From<Lang> for String {
    fn from(lang: Lang) -> Self {
        lang.code().into()
    }
}

/// What [`pick`] takes: a text as it stands in the code, or one made with values.
pub trait Text {
    fn translated(self, catalog: &'static Catalog) -> Self;
}

impl Text for &'static str {
    fn translated(self, catalog: &'static Catalog) -> Self {
        catalog.fixed(self).unwrap_or(self)
    }
}

impl Text for String {
    fn translated(self, catalog: &'static Catalog) -> Self {
        catalog.text(&self).unwrap_or(self)
    }
}

fn catalogs() -> &'static [Catalog] {
    static ALL: OnceLock<Vec<Catalog>> = OnceLock::new();
    ALL.get_or_init(|| {
        FILES
            .iter()
            .map(|(_, json)| Catalog::read(json).unwrap_or_default())
            .collect()
    })
}

static LANG: AtomicU8 = AtomicU8::new(0);

thread_local! {
    /// A language for this thread only, set by [`scoped`].
    static SCOPED: Cell<Option<Lang>> = const { Cell::new(None) };
}

/// Sets the language for the whole process.
pub fn set(lang: Lang) {
    LANG.store(lang.to_u8(), Ordering::Relaxed);
}

/// The language texts are made in now.
pub fn lang() -> Lang {
    SCOPED
        .get()
        .unwrap_or_else(|| Lang::from_u8(LANG.load(Ordering::Relaxed)))
}

/// The text for the current language. Both are built; these are short messages, not hot paths.
pub fn pick<T: Text>(de: T, en: T) -> T {
    lang().say(de, en)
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
    fn json_is_the_code_and_a_language_without_a_file_is_english() {
        assert_eq!(serde_json::to_string(&Lang::En).unwrap(), "\"en\"");
        assert_eq!(serde_json::from_str::<Lang>("\"de\"").unwrap(), Lang::De);
        assert_eq!(serde_json::from_str::<Lang>("\"xx\"").unwrap(), Lang::En);
        assert_eq!(Lang::Other(200).code(), "en");
        assert_eq!(Lang::Other(200).say("Teil", "Part"), "Part");
        assert_eq!(Lang::Other(200).pick("Teil", "Part"), "Part");
        for v in 0..=u8::MAX {
            assert_eq!(Lang::from_u8(v).to_u8(), v);
        }
    }

    /// Every file reads, and each text in it has the places of its English one.
    #[test]
    fn every_file_is_in_order() {
        for (code, json) in FILES {
            Catalog::read(json).unwrap_or_else(|e| panic!("lang/{code}.json: {e}"));
            assert_eq!(Lang::of(code).code(), *code);
        }
    }
}
