//! Writes the sheets to print: `cargo run -p kerf-trace --example sheet -- <file.pdf>`
use kerf_trace::sheet::{Paper, SHEETS, pdf};
fn main() {
    let path = std::env::args().nth(1).expect("a file name");
    let all: Vec<usize> = (0..SHEETS).collect();
    let words = |n: usize| {
        [
            format!("Kerf Fotoblatt {n}"),
            "in Originalgröße drucken".into(),
        ]
    };
    std::fs::write(path, pdf(Paper::A4, &all, words)).expect("written");
}
