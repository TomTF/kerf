# Machine profile

Everything Kerf has to know about one machine, as data. CAM, UI and simulator read the same profile.

| File | What |
|---|---|
| `profile.ts` | the format, `readProfile` (checks a stored or imported one) |
| `templates/*.json` | where a profile starts: the built-in machine and one's own |
| `sources/*.json`, `sources.ts` | the plasma sources with a preset: cartridges, marking, cut chart ([how to add one](sources/README.md)) |
| `estimate.ts` | estimated cut values for a source without a preset |
| `read.ts` | limits and reading shared by profiles and presets |
| `profile.svelte.ts` | `profiles`: the ones on this device and the one in use |
| `switch.ts` | choosing and changing a machine; connection, THC, laser offset and sheet follow |
| `words.ts` | texts that depend on the machine (Powermax or plasma cutter, cartridge or nozzle, laser or torch tip) |
| `file.ts`, `fluidnc-config.ts` | profile files, values out of a FluidNC `config.yaml` |

Rules:

- Read machine values through `../machine-limits.ts` when they are needed, never into a constant.
- Use `switch.ts` to change a machine, not `profiles.select` or `profiles.update`: something would stay behind.
- Whatever is measured or kept at the machine goes under `profiles.key('kerf.…')`, not into the profile. The first machine keeps the keys from before there were profiles.
- `Maschinenbrenner`, `Baustahl`, `Standard`, `FineCut` are data keys. They stand in stored data and G-code heads: never rename them, only their display (`dataName`).
- `crates/kerf-cam/src/machine.rs` has the built-in machine as its default. A test holds it equal to `templates/corgi-powermax45.json`.
- `crates/kerf-cam/tests/golden/` holds programs from before there were profiles. The built-in machine has to give exactly these.

A new template: add the JSON here and to `TEMPLATES` in `profile.ts`.
