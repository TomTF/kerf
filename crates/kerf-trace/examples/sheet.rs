//! Writes the sheets as an A4 file to print: `cargo run -p kerf-trace --example sheet -- <file.pdf>`
use kerf_trace::sheet::{HEIGHT, MARK, SHEETS, WIDTH, boxes};

fn main() {
    let path = std::env::args().nth(1).expect("a file name");
    let all: Vec<usize> = (0..SHEETS).collect();
    let words = |n: usize| {
        [
            format!("Kerf Fotoblatt {n}"),
            "in Originalgröße drucken".into(),
        ]
    };
    std::fs::write(path, pdf(&all, words)).expect("written");
}

/// The sheets as a PDF, one page each. `words`: what stands on a page, given its number.
fn pdf(sheets: &[usize], words: impl Fn(usize) -> [String; 2]) -> Vec<u8> {
    let (w, h) = (297.0, 210.0);
    let pt = |mm: f64| mm * 72.0 / 25.4;
    let (x0, y0) = ((w - WIDTH) / 2.0, (h - HEIGHT) / 2.0);
    let mut parts: Vec<Vec<u8>> = Vec::new();
    let kids: Vec<String> = (0..sheets.len())
        .map(|i| format!("{} 0 R", 4 + 2 * i))
        .collect();
    parts.push(
        b"<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>".to_vec(),
    );
    parts.push(
        format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            kids.join(" "),
            sheets.len()
        )
        .into_bytes(),
    );
    parts.push(
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
            .to_vec(),
    );
    for (i, &s) in sheets.iter().enumerate() {
        let mut c = String::from("0 g\n");
        for [x, y, w, h] in boxes(s) {
            c += &format!(
                "{:.3} {:.3} {:.3} {:.3} re\n",
                pt(x0 + x),
                pt(y0 + y),
                pt(w),
                pt(h)
            );
        }
        c += "f\n0.45 g\n";
        for (k, line) in words(s + 1).iter().enumerate() {
            // Between the marks of the lower row, where nothing is measured.
            let text: Vec<u8> = line
                .chars()
                .flat_map(|q| match q {
                    '(' | ')' | '\\' => vec![b'\\', q as u8],
                    q if (q as u32) < 256 => vec![q as u32 as u8],
                    '–' => vec![0x96],
                    '„' => vec![0x84],
                    '“' => vec![0x93],
                    '”' => vec![0x94],
                    _ => vec![b'?'],
                })
                .collect();
            let hex: String = text.iter().map(|b| format!("{b:02x}")).collect();
            let gap = (WIDTH - MARK) / 4.0;
            c += &format!(
                "BT /F1 8 Tf {:.3} {:.3} Td <{hex}> Tj ET\n",
                pt(x0 + MARK + 3.0 + gap * k as f64),
                pt(y0 + 2.0)
            );
        }
        parts.push(
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {:.3} {:.3}] /Resources << /Font << /F1 3 0 R >> >> /Contents {} 0 R >>",
                pt(w),
                pt(h),
                5 + 2 * i
            )
            .into_bytes(),
        );
        parts.push(format!("<< /Length {} >>\nstream\n{c}endstream", c.len()).into_bytes());
    }
    let mut out = b"%PDF-1.4\n".to_vec();
    let mut at = Vec::new();
    for (i, p) in parts.iter().enumerate() {
        at.push(out.len());
        out.extend(format!("{} 0 obj\n", i + 1).bytes());
        out.extend(p);
        out.extend(b"\nendobj\n");
    }
    let table = out.len();
    out.extend(format!("xref\n0 {}\n0000000000 65535 f \n", parts.len() + 1).bytes());
    for a in at {
        out.extend(format!("{a:010} 00000 n \n").bytes());
    }
    out.extend(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n",
            parts.len() + 1
        )
        .bytes(),
    );
    out
}
