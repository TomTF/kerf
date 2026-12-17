//! Minimal G-code word parser: enough for the commands Kerf and the plasma post emit.

/// One word such as `G1`, `X10.5` or `F2540`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Word {
    pub letter: char,
    pub value: f64,
}

/// Splits a line into words. Comments in `( )` and after `;` are dropped.
/// Returns `None` if a letter has no valid number.
pub fn words(line: &str) -> Option<Vec<Word>> {
    let mut clean = String::with_capacity(line.len());
    let mut depth = 0u32;
    for c in line.chars() {
        match c {
            ';' if depth == 0 => break,
            '(' => depth += 1,
            ')' => depth = depth.saturating_sub(1),
            _ if depth == 0 && !c.is_whitespace() => clean.push(c.to_ascii_uppercase()),
            _ => {}
        }
    }
    let mut out = Vec::new();
    let mut chars = clean.chars().peekable();
    while let Some(letter) = chars.next() {
        if !letter.is_ascii_alphabetic() {
            return None;
        }
        let mut num = String::new();
        while let Some(&c) = chars.peek() {
            if c.is_ascii_digit() || c == '.' || c == '-' || c == '+' {
                num.push(c);
                chars.next();
            } else {
                break;
            }
        }
        out.push(Word {
            letter,
            value: num.parse().ok()?,
        });
    }
    Some(out)
}

/// Value of the first word with `letter`, if present.
pub fn get(words: &[Word], letter: char) -> Option<f64> {
    words.iter().find(|w| w.letter == letter).map(|w| w.value)
}

/// True if a `G`/`M` word with exactly this code is present (`has(w, 'G', 38.2)`).
pub fn has(words: &[Word], letter: char, code: f64) -> bool {
    words
        .iter()
        .any(|w| w.letter == letter && (w.value - code).abs() < 1e-6)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_words_and_comments() {
        let w = words("G0 X10 y-2.5 (move) F2540 ; rest").unwrap();
        assert_eq!(get(&w, 'X'), Some(10.0));
        assert_eq!(get(&w, 'Y'), Some(-2.5));
        assert_eq!(get(&w, 'F'), Some(2540.0));
        assert!(has(&words("G38.2 Z-15 F100").unwrap(), 'G', 38.2));
        assert!(words("G1 X").is_none());
        assert!(words("G1 #5").is_none());
    }
}
