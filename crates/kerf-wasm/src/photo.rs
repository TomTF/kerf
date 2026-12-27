//! "Teil abfotografieren": the printed sheet, and a photo of a part on it (crates/kerf-trace).

use kerf_trace::outline::Ask;
use kerf_trace::photo::{Frame, Photo};
use kerf_trace::sheet::SHEETS;
use serde::Deserialize;
use serde_json::json;
use wasm_bindgen::prelude::*;

/// Sheet `n` (from 0) to print: an SVG path in mm, `sheet::WIDTH` × `sheet::HEIGHT`.
#[wasm_bindgen(js_name = photoSheet)]
pub fn photo_sheet(n: usize) -> String {
    kerf_trace::sheet::path(n.min(SHEETS - 1))
}

/// A photo, read once and traced as often as the operator changes something.
#[wasm_bindgen]
pub struct PhotoReader {
    photo: Option<Photo>,
    /// Marks seen when the camera could not be placed.
    few: usize,
    frame: Option<Frame>,
    thick: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TraceIn {
    #[serde(default)]
    thick: f64,
    #[serde(default)]
    wider: i32,
    #[serde(default)]
    pen: Option<f64>,
    #[serde(default)]
    drawing: bool,
}

#[wasm_bindgen]
impl PhotoReader {
    /// `rgba`: the pixels. `scale`: measured over nominal width of the sheet. `lens`: focal length
    /// against the photo's longer side, 0 if it is not known.
    #[wasm_bindgen(constructor)]
    pub fn new(rgba: &[u8], width: usize, height: usize, scale: f64, lens: f64) -> PhotoReader {
        let read = Photo::read(rgba, width, height, scale, (lens > 0.0).then_some(lens));
        let few = *read.as_ref().err().unwrap_or(&0);
        PhotoReader {
            photo: read.ok(),
            few,
            frame: None,
            thick: 0.0,
        }
    }

    /// `{ ok, marks, sheets, uneven }`.
    pub fn found(&self) -> String {
        match &self.photo {
            Some(p) => {
                json!({ "ok": true, "marks": p.marks(), "sheets": p.sheets(), "uneven": p.uneven() })
            }
            None => json!({ "ok": false, "marks": self.few, "sheets": 0, "uneven": 0 }),
        }
        .to_string()
    }

    /// `{thick, wider, pen, drawing}` → the part, or `null` when there is none on the sheet.
    pub fn trace(&mut self, input: &str) -> String {
        crate::run(input, |t: TraceIn| {
            let part = self.photo.as_ref().and_then(|p| {
                p.trace(Ask {
                    thick: t.thick,
                    wider: t.wider,
                    pen: t.pen,
                    drawing: t.drawing,
                })
            });
            self.thick = t.thick;
            self.frame = part.as_ref().map(kerf_trace::photo::Part::frame);
            Ok(json!(part))
        })
    }

    /// The photo from straight above, in the directions of the part traced last: RGBA from the
    /// upper left `x`, `y` on, `step` mm a pixel.
    pub fn flat(&self, x: f64, y: f64, step: f64, width: usize, height: usize) -> Vec<u8> {
        match (&self.photo, self.frame) {
            (Some(p), Some(f)) => p.flat(f, self.thick, [x, y], step, width, height),
            _ => Vec::new(),
        }
    }
}
