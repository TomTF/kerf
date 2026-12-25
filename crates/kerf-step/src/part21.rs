//! The text of a STEP file (ISO 10303-21): numbered entities that name each other. Files of large
//! assemblies hold millions of them, so at first only is noted where each one stands; it is read
//! when somebody asks for it.

use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Ref(u64),
    Number(f64),
    Text(String),
    /// `.T.`, `.MILLI.` without the points.
    Word(String),
    List(Vec<Value>),
    /// `LENGTH_MEASURE(25.4)`.
    Typed(Vec<Value>),
    /// `$` and `*`.
    Nothing,
}

impl Value {
    pub fn id(&self) -> Option<u64> {
        match self {
            Value::Ref(id) => Some(*id),
            _ => None,
        }
    }
    pub fn number(&self) -> Option<f64> {
        match self {
            Value::Number(n) => Some(*n),
            Value::Typed(v) => v.first()?.number(),
            _ => None,
        }
    }
    pub fn count(&self) -> Option<usize> {
        self.number().filter(|n| *n >= 0.0).map(|n| n as usize)
    }
    pub fn list(&self) -> &[Value] {
        match self {
            Value::List(v) => v,
            _ => &[],
        }
    }
    pub fn ids(&self) -> impl Iterator<Item = u64> {
        self.list().iter().filter_map(Value::id)
    }
    pub fn numbers(&self) -> Option<Vec<f64>> {
        self.list().iter().map(Value::number).collect()
    }
    pub fn text(&self) -> &str {
        match self {
            Value::Text(t) => t,
            _ => "",
        }
    }
    pub fn word(&self) -> &str {
        match self {
            Value::Word(w) => w,
            _ => "",
        }
    }
    /// `.F.` is no, anything else yes.
    pub fn yes(&self) -> bool {
        self.word() != "F"
    }
}

/// `NAME(…)`, or several of them that say something about the same thing.
#[derive(Debug, Clone, Default)]
pub struct Entity {
    parts: Vec<(String, Vec<Value>)>,
}

const NOTHING: Value = Value::Nothing;

impl Entity {
    pub fn name(&self) -> &str {
        match &*self.parts {
            [(n, _)] => n,
            _ => "",
        }
    }
    /// One of its parts.
    pub fn part(&self, name: &str) -> Option<&[Value]> {
        let p = self.parts.iter().find(|p| p.0 == name)?;
        Some(&p.1)
    }
    /// What stands at a place of an entity with one part.
    pub fn at(&self, i: usize) -> &Value {
        let first = self.parts.first().and_then(|p| p.1.get(i));
        first.unwrap_or(&NOTHING)
    }
}

pub struct File<'a> {
    text: &'a [u8],
    /// From behind the `=` to the `;`.
    places: HashMap<u64, (usize, usize)>,
    /// As they stand in the file.
    order: Vec<u64>,
}

/// The place behind a text or a remark that begins at `i`, else the next one.
fn skip(t: &[u8], i: usize) -> usize {
    let until = |end: &[u8], from: usize| {
        let rest = t.get(from..).unwrap_or_default();
        let found = rest.windows(end.len()).position(|w| w == end);
        found.map_or(t.len(), |p| from + p + end.len())
    };
    match t[i] {
        // A quote in a text is written twice: that is a second text right behind the first.
        b'\'' => until(b"'", i + 1),
        b'/' if t.get(i + 1) == Some(&b'*') => until(b"*/", i + 2),
        _ => i + 1,
    }
}

impl<'a> File<'a> {
    /// None if it is no STEP file.
    pub fn of(text: &'a str) -> Option<File<'a>> {
        let head = text.trim_start_matches('\u{feff}').trim_start();
        if !head.starts_with("ISO-10303-21") {
            return None;
        }
        let t = text.as_bytes();
        let mut f = File {
            text: t,
            places: HashMap::new(),
            order: vec![],
        };
        let (mut i, mut from) = (0, 0);
        while i < t.len() {
            if t[i] != b';' {
                i = skip(t, i);
                continue;
            }
            f.note(from, i);
            i += 1;
            from = i;
        }
        Some(f)
    }

    fn note(&mut self, from: usize, to: usize) {
        let mut r = Reader {
            t: &self.text[..to],
            i: from,
            deep: 0,
        };
        r.blank();
        if r.take(b'#')
            && let Some(id) = r.whole()
            && r.sign(b'=')
        {
            self.order.push(id);
            self.places.insert(id, (r.i, to));
        }
    }

    pub fn get(&self, id: u64) -> Option<Entity> {
        let (from, to) = *self.places.get(&id)?;
        let mut r = Reader {
            t: &self.text[..to],
            i: from,
            deep: 0,
        };
        let mut parts = vec![];
        if r.sign(b'(') {
            while !r.sign(b')') {
                parts.push((r.name()?, r.list()?));
            }
        } else {
            parts.push((r.name()?, r.list()?));
        }
        Some(Entity { parts })
    }

    /// All with one of these names, as they stand in the file; those of several parts by one of them.
    pub fn all(&self, names: &[&str]) -> Vec<(u64, Entity)> {
        let named = |id: &&u64| {
            let (from, to) = self.places[id];
            let mut r = Reader {
                t: &self.text[..to],
                i: from,
                deep: 0,
            };
            r.sign(b'(') || r.name().is_some_and(|n| names.contains(&&*n))
        };
        (self.order.iter().filter(named))
            .filter_map(|id| Some((*id, self.get(*id)?)))
            .filter(|(_, e)| names.iter().any(|n| e.part(n).is_some()))
            .collect()
    }
}

/// Lists in lists: a net of points has three.
const DEEP: usize = 20;

struct Reader<'a> {
    t: &'a [u8],
    i: usize,
    deep: usize,
}

impl Reader<'_> {
    fn peek(&self) -> Option<u8> {
        self.t.get(self.i).copied()
    }
    fn take(&mut self, c: u8) -> bool {
        let is = self.peek() == Some(c);
        self.i += usize::from(is);
        is
    }
    /// Over blanks, line ends and remarks.
    fn blank(&mut self) {
        while let Some(c) = self.peek() {
            if c.is_ascii_whitespace() {
                self.i += 1;
            } else if c == b'/' && self.t.get(self.i + 1) == Some(&b'*') {
                self.i = skip(self.t, self.i);
            } else {
                return;
            }
        }
    }
    fn sign(&mut self, c: u8) -> bool {
        self.blank();
        self.take(c)
    }
    fn run(&mut self, of: impl Fn(u8) -> bool) -> &str {
        let from = self.i;
        while self.peek().is_some_and(&of) {
            self.i += 1;
        }
        std::str::from_utf8(&self.t[from..self.i]).unwrap_or_default()
    }
    fn whole(&mut self) -> Option<u64> {
        self.run(|c| c.is_ascii_digit()).parse().ok()
    }
    fn name(&mut self) -> Option<String> {
        self.blank();
        let n = self.run(|c| c.is_ascii_alphanumeric() || c == b'_');
        (!n.is_empty()).then(|| n.to_ascii_uppercase())
    }
    fn list(&mut self) -> Option<Vec<Value>> {
        if !self.sign(b'(') || self.deep == DEEP {
            return None;
        }
        self.deep += 1;
        let mut out = vec![];
        while !self.sign(b')') {
            out.push(self.value()?);
            self.sign(b',');
        }
        self.deep -= 1;
        Some(out)
    }
    fn value(&mut self) -> Option<Value> {
        self.blank();
        Some(match self.peek()? {
            b'#' => {
                self.i += 1;
                Value::Ref(self.whole()?)
            }
            b'\'' => Value::Text(self.text()),
            b'(' => Value::List(self.list()?),
            b'$' | b'*' => {
                self.i += 1;
                Value::Nothing
            }
            b'.' if self.t.get(self.i + 1).is_some_and(u8::is_ascii_alphabetic) => {
                self.i += 1;
                let w = self.run(|c| c != b'.').to_ascii_uppercase();
                self.i += 1;
                Value::Word(w)
            }
            c if c.is_ascii_alphabetic() => {
                self.name()?;
                Value::Typed(self.list()?)
            }
            _ => {
                let n = self.run(|c| c.is_ascii_digit() || b"+-.eE".contains(&c));
                Value::Number(n.parse().ok()?)
            }
        })
    }
    fn text(&mut self) -> String {
        let from = self.i + 1;
        while self.peek() == Some(b'\'') {
            self.i = skip(self.t, self.i);
        }
        let to = self.i.saturating_sub(1).max(from);
        let raw = String::from_utf8_lossy(&self.t[from..to]).replace("''", "'");
        decoded(&raw)
    }
}

/// Letters beyond ASCII: `\X2\00FC\X0\`, `\X\FC`, `\S\|`.
fn decoded(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(p) = rest.find('\\') {
        out.push_str(&rest[..p]);
        rest = &rest[p..];
        let hex = |s: Option<&str>| u32::from_str_radix(s?, 16).ok();
        if let Some(wide) = rest.strip_prefix("\\X2\\") {
            let end = wide.find("\\X0\\").unwrap_or(wide.len());
            let units: Vec<u16> = (0..end / 4)
                .filter_map(|i| hex(wide.get(i * 4..i * 4 + 4)))
                .map(|u| u as u16)
                .collect();
            out.push_str(&String::from_utf16_lossy(&units));
            rest = wide.get(end + 4..).unwrap_or_default();
        } else if let Some(byte) = rest.strip_prefix("\\X\\") {
            out.extend(hex(byte.get(..2)).and_then(char::from_u32));
            rest = byte.get(2..).unwrap_or_default();
        } else if let Some(high) = rest.strip_prefix("\\S\\") {
            let mut c = high.chars();
            out.extend(c.next().and_then(|c| char::from_u32(c as u32 + 128)));
            rest = c.as_str();
        } else {
            out.push('\\');
            rest = rest[1..].strip_prefix('\\').unwrap_or(&rest[1..]);
        }
    }
    out + rest
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_entities_whatever_stands_in_their_texts() {
        let f = File::of(
            "ISO-10303-21;\nHEADER;ENDSEC;DATA;\n#1=PRODUCT('it''s; \\X2\\00FC\\X0\\ber /* no */',$,(#2,#3));\
             /* #9=X(); */ #2 = ( A(1.E-3) B(.T.,*) );\n#3=C(LENGTH_MEASURE(-25.4),.MILLI.,());ENDSEC;",
        )
        .unwrap();
        let p = f.get(1).unwrap();
        assert_eq!(p.name(), "PRODUCT");
        assert_eq!(p.at(0).text(), "it's; über /* no */");
        assert_eq!(p.at(2).ids().collect::<Vec<_>>(), [2, 3]);
        let two = f.get(2).unwrap();
        assert_eq!(two.name(), "");
        assert_eq!(two.part("A").unwrap()[0].number(), Some(1e-3));
        assert!(two.part("B").unwrap()[0].yes());
        assert_eq!(f.get(3).unwrap().at(0).number(), Some(-25.4));
        assert_eq!(f.all(&["B", "PRODUCT"]).len(), 2);
        assert!(f.get(9).is_none() && f.get(7).is_none());
        assert!(File::of("  0\nSECTION").is_none());
        // Cut off in the middle: what is whole is there.
        assert!(
            File::of("ISO-10303-21;#1=A((((;#2=B('")
                .unwrap()
                .get(1)
                .is_none()
        );
    }
}
