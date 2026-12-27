//! A real photo through the tracer, for a look at what it makes of it. The picture as binary PPM.
//! `cargo run --release -p kerf-trace --example photo -- <photo.ppm> [thickness in mm] [wider] [lens] [drawing]`
//! `lens`: focal length against the longer side, as the photo names it.
//! Prints the shapes, the unsure places and the frame as JSON.

use kerf_trace::outline::Ask;
use kerf_trace::photo::Photo;

fn main() -> Result<(), String> {
    let arg = |i| std::env::args().nth(i);
    let file = std::fs::read(arg(1).ok_or("photo missing")?).map_err(|e| e.to_string())?;
    let mut at = 0;
    let mut word = || {
        let from = at;
        while !file[at].is_ascii_whitespace() {
            at += 1;
        }
        at += 1;
        String::from_utf8_lossy(&file[from..at - 1]).into_owned()
    };
    let head: [String; 4] = std::array::from_fn(|_| word());
    let size = |i: usize| head[i].parse::<usize>().map_err(|e| e.to_string());
    let (w, h) = (size(1)?, size(2)?);
    let rgba: Vec<u8> = file[at..]
        .as_chunks::<3>()
        .0
        .iter()
        .flat_map(|p| [p[0], p[1], p[2], 255])
        .collect();
    let photo = Photo::read(&rgba, w, h, 1.0, arg(4).and_then(|l| l.parse().ok()))
        .map_err(|n| format!("only {n} marks"))?;
    let part = photo
        .trace(Ask {
            thick: arg(2).and_then(|t| t.parse().ok()).unwrap_or(0.0),
            wider: arg(3).and_then(|t| t.parse().ok()).unwrap_or(0),
            drawing: arg(5).is_some(),
            ..Ask::default()
        })
        .ok_or("no part")?;
    println!(
        "{}",
        serde_json::to_string(&part).map_err(|e| e.to_string())?
    );
    Ok(())
}
