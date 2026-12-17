use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn probe() -> f64 {
    kerf_cam::geom::probe()
}
