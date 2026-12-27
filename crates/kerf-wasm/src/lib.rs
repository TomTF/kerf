//! `kerf-cam` for the web view. Every function takes and returns JSON text, so the TypeScript
//! side has one small, typed wrapper (`ui/src/lib/cam/wasm.ts`) and no generated classes.
//! Errors come back as `{"error": "…"}` with text for the operator, in the language set with
//! `setLanguage` (German until then). `planJob` speaks the language of its CAM options
//! (`options.lang`), like the program it writes.

mod photo;
mod sim;

use kerf_cam::cam::{CamOptions, plan};
use kerf_cam::nest::{Sheet, Used, arrange_around};
use kerf_cam::table::CutParams;
use kerf_cam::templates::Template;
use kerf_cam::{Lang, Placement, Shape, gcode};
use serde::Deserialize;
use serde_json::{Value, json};
use wasm_bindgen::prelude::*;

fn run<T: for<'de> Deserialize<'de>>(
    input: &str,
    f: impl FnOnce(T) -> Result<Value, String>,
) -> String {
    let out = match serde_json::from_str::<T>(input) {
        Ok(v) => f(v).unwrap_or_else(|e| json!({ "error": e })),
        Err(e) => {
            json!({ "error": kerf_i18n::pick(format!("Eingabe nicht lesbar: {e}"), format!("Input not readable: {e}")) })
        }
    };
    out.to_string()
}

/// Language of the messages, by its code; English for one there is no file for.
#[wasm_bindgen(js_name = setLanguage)]
pub fn set_language(lang: &str) {
    kerf_i18n::set(Lang::of(lang));
}

/// `Template` → `Shape`.
#[wasm_bindgen(js_name = templateShape)]
pub fn template_shape(input: &str) -> String {
    run(input, |t: Template| t.shape().map(|s| json!(s)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JobIn {
    name: String,
    parts: Vec<Placement>,
    cut: CutParams,
    #[serde(default)]
    options: CamOptions,
}

/// Plans the job: `{ gcode, toolpaths, warnings }`.
#[wasm_bindgen(js_name = planJob)]
pub fn plan_job(input: &str) -> String {
    run(input, |mut j: JobIn| {
        if j.parts.is_empty() {
            return Err(j
                .options
                .lang
                .say("Keine Teile auf der Tafel", "No parts on the sheet")
                .into());
        }
        if !j.options.machine.usable() {
            return Err(j
                .options
                .lang
                .say(
                    "Maschinenprofil mit ungültigen Achswerten",
                    "Machine profile with invalid axis values",
                )
                .into());
        }
        // The chart has feeds above what the machine drives (thin sheet); FluidNC would clip them.
        j.cut.feed = j.cut.feed.min(j.options.machine.rate_xy);
        let p = plan(&j.parts, &j.cut, &j.options);
        let gcode = gcode::program(&j.name, &p, &j.cut, &j.options)?;
        Ok(json!({ "gcode": gcode, "toolpaths": p.toolpaths, "warnings": p.warnings }))
    })
}

#[derive(Deserialize)]
struct NestIn {
    shapes: Vec<(Shape, String)>,
    sheet: Sheet,
    #[serde(default)]
    rotate: bool,
    /// A sheet of free shape: its polygon in sheet coordinates (the rectangle `sheet` otherwise).
    #[serde(default)]
    outline: Option<Vec<[f64; 2]>>,
    /// Areas cut already (`{minX, minY, maxX, maxY}`), with their safety distance: no part on them.
    #[serde(default)]
    used: Vec<Used>,
}

/// Arranges parts on the sheet, a rectangle or the polygon `outline`, around the `used` areas:
/// `{ placements, left }`.
#[wasm_bindgen(js_name = nestParts)]
pub fn nest_parts(input: &str) -> String {
    run(input, |n: NestIn| {
        let (placements, left) =
            arrange_around(&n.shapes, &n.sheet, n.outline.as_deref(), &n.used, n.rotate);
        Ok(json!({ "placements": placements, "left": left }))
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WayIn {
    from: (f64, f64),
    to: (f64, f64),
    /// Cut lines of the parts that are free, as closed polygons.
    free: Vec<Vec<(f64, f64)>>,
    hard: f64,
    want: f64,
    /// Where the torch may go.
    area: Used,
}

/// A rapid round free parts, outside a planned job: `{ via: [[x, y]], over }`.
#[wasm_bindgen(js_name = wayRound)]
pub fn way_round(input: &str) -> String {
    run(input, |w: WayIn| {
        let area = kerf_cam::geom::BBox {
            min_x: w.area.min_x,
            min_y: w.area.min_y,
            max_x: w.area.max_x,
            max_y: w.area.max_y,
        };
        let (via, over) = kerf_cam::way_round(w.from, w.to, &w.free, w.hard, w.want, area);
        Ok(json!({ "via": via, "over": over }))
    })
}

/// A part placed on the sheet, for drawing: `Shape` in sheet coordinates.
#[wasm_bindgen(js_name = placedShape)]
pub fn placed_shape(input: &str) -> String {
    run(input, |p: Placement| {
        Ok(json!(kerf_cam::cam::placed(&p.shape, &p)))
    })
}

/// Reads a DXF drawing: `{ parts: [{shape, x, y}], warnings, unit, unitStated }`. Without a unit in
/// the file its numbers are inches (`inch`) or mm. With them what is open in the drawing: `{ notes,
/// spots, lines, stranded, missingParts }`; `choice` (`{ repair, leave }`, numbers of spots) says
/// what of it to repair.
#[wasm_bindgen(js_name = importDxf)]
pub fn import_dxf(text: &str, inch: bool, choice: &str) -> String {
    run(choice, |c: kerf_cam::ends::Choice| {
        kerf_cam::dxf::import_in(text, inch, &c).map(|r| json!(r))
    })
}

/// Reads an SVG drawing, `scale` times the size it states: as `importDxf`, with `sized` (it states a
/// real size) and `mmScale` (the scale that takes its numbers as mm).
#[wasm_bindgen(js_name = importSvg)]
pub fn import_svg(text: &str, scale: f64, choice: &str) -> String {
    run(choice, |c: kerf_cam::ends::Choice| {
        kerf_cam::svg::import_choosing(text, scale, &c).map(|r| json!(r))
    })
}

fn answer(out: Result<Value, String>) -> String {
    out.unwrap_or_else(|e| json!({ "error": e })).to_string()
}

/// The parts of a Part Studio and what can be cut of each, from Onshape's answers
/// `{ parts, bodies, flat, mesh }`: `{ parts }`. For the stand-in of Onshape; the app has its core
/// read the real ones.
#[wasm_bindgen(js_name = importStudio)]
pub fn import_studio(input: &str) -> String {
    answer(kerf_onshape::read::model(input).map(|m| json!({ "parts": m.parts() })))
}

/// The parts in a STEP file and what can be cut of each: `{ parts }`. One without a name in it goes
/// by `name`.
#[wasm_bindgen(js_name = importStep)]
pub fn import_step(text: &str, name: &str) -> String {
    use kerf_step::Trouble;
    let why = |t| match t {
        Trouble::Other => kerf_i18n::pick(
            "Das ist keine STEP-Datei, oder sie ist beschädigt.",
            "This is not a STEP file, or it is damaged.",
        ),
        Trouble::Empty => kerf_i18n::pick(
            "In der Datei ist kein 3D-Teil.",
            "There is no 3D part in the file.",
        ),
    };
    answer(
        kerf_step::model(text)
            .map(|mut m| {
                for b in m.bodies.iter_mut().filter(|b| b.name.is_empty()) {
                    b.name = name.into();
                }
                json!({ "parts": m.parts() })
            })
            .map_err(|t| why(t).to_string()),
    )
}

/// A bent sheet laid flat: `{ bent, k: [one for each radius], mark }` → its shape, bend lines and
/// distances, or an error where it would overlap itself with these K.
#[wasm_bindgen(js_name = unfoldSheet)]
pub fn unfold_sheet(input: &str) -> String {
    #[derive(Deserialize)]
    struct Input {
        bent: kerf_cam::unfold::Bent,
        k: Vec<f64>,
        #[serde(default)]
        mark: kerf_cam::unfold::Mark,
    }
    run(input, |i: Input| {
        i.bent.flat(&i.k, i.mark).map(|f| json!(f)).map_err(|_| {
            kerf_i18n::pick(
                "Mit diesem Biegefaktor überdeckt sich das flache Blech.",
                "With this K factor the flat sheet overlaps itself.",
            )
            .to_string()
        })
    })
}

/// The sketches of a Part Studio, from Onshape's answer: `{ sketches }`.
#[wasm_bindgen(js_name = importSketches)]
pub fn import_sketches(input: &str) -> String {
    run(input, |v: Value| {
        let all = kerf_onshape::read::sketches(&v);
        let cut: Vec<_> = all.iter().filter_map(kerf_cam::sketches::read).collect();
        Ok(json!({ "sketches": cut }))
    })
}

/// Parts from sketch segments `[{a, z, b}]`: `{ parts, warnings, unit }`.
#[wasm_bindgen(js_name = sketchShapes)]
pub fn sketch_shapes(input: &str) -> String {
    run(input, |segs: Vec<kerf_cam::sketch::SketchSeg>| {
        kerf_cam::sketch::shapes(&segs).map(|r| json!(r))
    })
}

/// Text in the given font (file bytes): `{ parts, warnings, unit }`.
#[wasm_bindgen(js_name = textShapes)]
pub fn text_shapes(font: &[u8], input: &str) -> String {
    run(input, |o: kerf_cam::text::TextOptions| {
        kerf_cam::text::text(font, &o).map(|r| json!(r))
    })
}

/// The name stored in a font file, or an empty string.
#[wasm_bindgen(js_name = fontName)]
pub fn font_name(font: &[u8]) -> String {
    kerf_cam::text::font_name(font).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn job(options: Value) -> Value {
        job_at_feed(options, None)
    }

    fn job_at_feed(options: Value, feed: Option<f64>) -> Value {
        let ring = Placement {
            shape: Template::Ring {
                d: 80.0,
                d_in: 30.0,
            }
            .shape()
            .unwrap(),
            x: 20.0,
            y: 20.0,
            rot: 0.0,
            name: "Ring".into(),
        };
        let mut cut = kerf_cam::table::builtin().swap_remove(0);
        if let Some(f) = feed {
            cut.feed = f;
        }
        let mut input = json!({ "name": "T", "parts": [ring], "cut": cut });
        if !options.is_null() {
            input["options"] = options;
        }
        serde_json::from_str(&plan_job(&input.to_string())).unwrap()
    }

    #[test]
    fn plan_job_caps_the_feed_at_the_machine_rate() {
        let g = job_at_feed(Value::Null, Some(9000.0))["gcode"]
            .as_str()
            .unwrap()
            .to_string();
        assert!(!g.contains("F9000") && g.contains("F8000"), "{g}");
    }

    #[test]
    fn plan_job_comments_in_the_language_of_the_options() {
        let gcode = |v: Value| v["gcode"].as_str().unwrap().to_string();
        let en = gcode(job(json!({ "lang": "en" })));
        assert!(en.contains("(THC target: "), "{en}");
        for de in [json!({ "lang": "de" }), json!({ "leadIn": 4 }), Value::Null] {
            let de = gcode(job(de));
            assert!(de.contains("(THC-Soll: "), "{de}");
        }
        // A language of the UI beyond the two: the program is in English.
        let other = gcode(job(json!({ "lang": "xx" })));
        assert_eq!(other, en);
    }

    #[test]
    fn nest_parts_keeps_inside_a_polygon_outline() {
        let sq = Template::Rect {
            w: 100.0,
            h: 100.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        let shapes: Vec<_> = (0..3).map(|i| (sq.clone(), i.to_string())).collect();
        let sheet = json!({ "w": 1000, "h": 1000, "margin": 10, "gap": 10 });
        let nest = |outline: Value| {
            let mut input = json!({ "shapes": shapes, "sheet": sheet, "rotate": false });
            if !outline.is_null() {
                input["outline"] = outline;
            }
            serde_json::from_str::<Value>(&nest_parts(&input.to_string())).unwrap()
        };
        // On the rectangle all three fit in one row; on a narrow triangle only one.
        assert_eq!(nest(Value::Null)["placements"].as_array().unwrap().len(), 3);
        let tri = nest(json!([[0, 0], [300, 0], [0, 300]]));
        assert_eq!(tri["placements"].as_array().unwrap().len(), 1, "{tri}");
        assert_eq!(tri["left"].as_array().unwrap().len(), 2, "{tri}");
    }

    #[test]
    fn nest_parts_keeps_off_the_used_areas() {
        let sq = Template::Rect {
            w: 100.0,
            h: 100.0,
            r: 0.0,
        }
        .shape()
        .unwrap();
        let shapes: Vec<_> = (0..2).map(|i| (sq.clone(), i.to_string())).collect();
        let sheet = json!({ "w": 1000, "h": 300, "margin": 10, "gap": 10 });
        let used = json!([{ "minX": 0, "minY": 0, "maxX": 400, "maxY": 300 }]);
        let input = json!({ "shapes": shapes, "sheet": sheet, "rotate": false, "used": used });
        let out = serde_json::from_str::<Value>(&nest_parts(&input.to_string())).unwrap();
        let xs: Vec<f64> = out["placements"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["x"].as_f64().unwrap())
            .collect();
        assert_eq!(xs, vec![400.0, 510.0], "{out}");
        // On a polygon too; a sheet cut all over leaves both parts out.
        let input = json!({ "shapes": shapes, "sheet": sheet, "outline": [[0, 0], [1000, 0], [1000, 300], [0, 300]],
            "used": [{ "minX": 0, "minY": 0, "maxX": 1000, "maxY": 300 }] });
        let out = serde_json::from_str::<Value>(&nest_parts(&input.to_string())).unwrap();
        assert_eq!(out["left"], json!([0, 1]), "{out}");
    }
}
