//! One language beyond German and English: what each English text is there.
//!
//! The texts reach this crate finished, with their values in them (`Not sent: timeout`), so an
//! entry holds places for the values: `"Not sent: {1}": "Non envoyé : {1}"`. The places are
//! numbered in the order of the English text and may stand in another order in the translation.

use serde::Deserialize;
use std::collections::HashMap;

/// `lang/<code>.json`.
#[derive(Deserialize)]
struct File {
    /// The decimal sign of numbers in the texts; `.` when missing.
    #[serde(default = "point")]
    decimal: String,
    /// English text → text in this language; an empty one is still to be translated.
    texts: HashMap<String, String>,
}

fn point() -> String {
    ".".into()
}

#[derive(Default)]
pub struct Catalog {
    comma: bool,
    /// Texts without a value.
    fixed: HashMap<String, String>,
    /// Texts with values, the one with the most words first: it is the closest match.
    made: Vec<Made>,
}

struct Made {
    /// What stands before, between and after the values of the English text.
    between: Vec<String>,
    to: Vec<Piece>,
}

enum Piece {
    Words(String),
    Value(usize),
}

impl Catalog {
    pub fn read(json: &str) -> Result<Self, String> {
        let file: File = serde_json::from_str(json).map_err(|e| e.to_string())?;
        let mut out = Self {
            comma: file.decimal == ",",
            ..Self::default()
        };
        for (en, own) in file.texts {
            if own.is_empty() {
                continue;
            }
            let from = pieces(&en);
            let to = pieces(&own);
            let (a, b) = (places(&from), places(&to));
            if a != (0..a.len()).collect::<Vec<_>>() || !b.iter().all(|p| a.contains(p)) {
                return Err(format!("the places of \"{en}\" and \"{own}\" do not match"));
            }
            if a.is_empty() {
                out.fixed.insert(en, own);
            } else {
                out.made.push(Made {
                    between: between(from),
                    to,
                });
            }
        }
        out.made
            .sort_by_key(|m| std::cmp::Reverse(m.between.iter().map(String::len).sum::<usize>()));
        Ok(out)
    }

    /// A text without values.
    pub fn fixed(&self, en: &str) -> Option<&str> {
        self.fixed.get(en).map(String::as_str)
    }

    /// Any text, with or without values.
    pub fn text(&self, en: &str) -> Option<String> {
        if let Some(t) = self.fixed(en) {
            return Some(t.into());
        }
        self.made.iter().find_map(|m| {
            let values = values(&m.between, en)?;
            Some(
                m.to.iter()
                    .map(|p| match p {
                        Piece::Words(w) => w.clone(),
                        Piece::Value(i) => self.number(values[*i]),
                    })
                    .collect(),
            )
        })
    }

    /// A value as this language writes it: `1.5` with its decimal sign, anything else as it is.
    fn number(&self, value: &str) -> String {
        let one_point = value.matches('.').count() == 1
            && value.starts_with(|c: char| c.is_ascii_digit() || c == '-')
            && value.ends_with(|c: char| c.is_ascii_digit())
            && value
                .trim_start_matches('-')
                .chars()
                .all(|c| c.is_ascii_digit() || c == '.');
        if self.comma && one_point {
            value.replace('.', ",")
        } else {
            value.into()
        }
    }
}

/// `Not sent: {1}` in words and places (`{1}` is place 0).
fn pieces(text: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut words = String::new();
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let place = rest
            .strip_prefix('{')
            .and_then(|r| r.split_once('}'))
            .and_then(|(n, after)| Some((n.parse::<usize>().ok()?.checked_sub(1)?, after)));
        if let Some((n, after)) = place {
            out.push(Piece::Words(std::mem::take(&mut words)));
            out.push(Piece::Value(n));
            rest = after;
        } else {
            words.push(c);
            rest = &rest[c.len_utf8()..];
        }
    }
    out.push(Piece::Words(words));
    out
}

fn places(pieces: &[Piece]) -> Vec<usize> {
    pieces
        .iter()
        .filter_map(|p| match p {
            Piece::Value(i) => Some(*i),
            Piece::Words(_) => None,
        })
        .collect()
}

fn between(pieces: Vec<Piece>) -> Vec<String> {
    pieces
        .into_iter()
        .filter_map(|p| match p {
            Piece::Words(w) => Some(w),
            Piece::Value(_) => None,
        })
        .collect()
}

/// The values of `text` if it is made of the words in `between`.
fn values<'a>(between: &[String], text: &'a str) -> Option<Vec<&'a str>> {
    let (first, rest) = between.split_first()?;
    let (last, middle) = rest.split_last()?;
    let mut left = text.strip_prefix(first.as_str())?;
    let mut out = Vec::with_capacity(rest.len());
    for words in middle {
        let (value, after) = left.split_once(words.as_str())?;
        out.push(value);
        left = after;
    }
    out.push(left.strip_suffix(last.as_str())?);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog() -> Catalog {
        Catalog::read(
            r#"{ "decimal": ",", "texts": {
                "Connection lost": "Connexion perdue",
                "Not sent: {1}": "Non envoyé : {1}",
                "Not sent: no answer for {1} s": "Non envoyé : pas de réponse depuis {1} s",
                "{1}: {2} of {3} holes left out": "{3} trous, dont {2} omis ({1})",
                "no values": ""
            } }"#,
        )
        .unwrap()
    }

    #[test]
    fn fixed_texts_and_texts_with_values() {
        let c = catalog();
        assert_eq!(c.fixed("Connection lost"), Some("Connexion perdue"));
        assert_eq!(c.text("Connection lost").unwrap(), "Connexion perdue");
        assert_eq!(c.text("Not sent: timeout").unwrap(), "Non envoyé : timeout");
        assert_eq!(
            c.text("Flange 2: 1 of 8 holes left out").unwrap(),
            "8 trous, dont 1 omis (Flange 2)"
        );
    }

    #[test]
    fn the_closest_text_wins_and_numbers_take_the_decimal_sign() {
        assert_eq!(
            catalog().text("Not sent: no answer for 2.5 s").unwrap(),
            "Non envoyé : pas de réponse depuis 2,5 s"
        );
        // An address or a version is no number.
        assert_eq!(
            catalog().text("Not sent: 192.168.0.1").unwrap(),
            "Non envoyé : 192.168.0.1"
        );
    }

    #[test]
    fn nothing_for_a_text_that_is_missing_or_still_empty() {
        let c = catalog();
        assert_eq!(c.text("The job is empty"), None);
        assert_eq!(c.text("no values"), None);
        assert_eq!(c.text("Not se"), None);
    }

    #[test]
    fn a_translation_with_other_places_is_refused() {
        for bad in [
            r#"{ "texts": { "Not sent: {1}": "Non envoyé : {2}" } }"#,
            r#"{ "texts": { "Not sent: {2}": "Non envoyé : {2}" } }"#,
            r#"{ "texts": 3 }"#,
        ] {
            assert!(Catalog::read(bad).is_err(), "{bad}");
        }
    }
}
