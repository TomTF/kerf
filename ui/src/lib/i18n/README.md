# UI language (German / English)

Kerf speaks German or English. The operator switches on the start card or in Maschine › Verbindung;
the choice is kept in `localStorage['kerf.lang']`. Without a choice a German system gets German,
every other system English. In the browser preview `?lang=en` or `?lang=de` sets it for that load
(screenshots), without saving it.

## Files

| File | What |
| --- | --- |
| `de.ts` | All texts in German: the source. `Messages` is its type. |
| `en.ts` | The same texts in English, typed `Messages`: a missing or extra key is a type error. The glossary is at its top. |
| `i18n.svelte.ts` | `locale.lang` (reactive), `m()`, `setLang()`, `detectLang()`, `dataName()`, `LANG_NAMES`. |
| `format.ts` | Numbers in the current language: `num()`, `fixed()`, `minus()`, `decimalSign()`. |
| `../components/LanguageSwitch.svelte` | The Deutsch / English choice. |

## Using a text

```svelte
<script lang="ts">
  import { m } from '../i18n/i18n.svelte';
</script>

<h2>{m().start.title}</h2>
<Button>{m().common.cancel}</Button>
<button aria-label={m().notice.close}>…</button>
```

In plain `.ts` logic, call `m()` where the text is made, not at module level:

```ts
import { m } from '../i18n/i18n.svelte';

export function lossText(r: Reconnect): string {
  const t = m().connection;
  return r.inSeconds > 0 ? t.lossIn(r.inSeconds) : t.lossNow;
}
```

`m()` reads reactive state, so a component, a `$derived` or a function called from one follows a
switch at once. No need to pass the language around.

- **No text constants.** `export const LOSS_NOTE = '…'` is read once and never changes language.
  Make it a function (`lossNote()`) or read `m().x.y` where it is used.
- **Text kept in state** (`this.result = '…'`) stays in the language it was made in. Prefer keeping
  the facts (a code, a kind) in state and making the text where it is shown.
- **`m` as a local name** (`const m = …`, `for (const m of marks)`, `{#each … as m}`) hides the
  import. Rename the local (`mark`, `mat`, `found`).

## Adding texts

1. Add the key to `de.ts` in its area, then to `en.ts`. `svelte-check` reports what `en.ts` lacks.
2. Areas: `common` (Cancel, Apply, Connect … used in many places), `nav`, `status`, `codes`,
   `arc`, `run`, `thc`, `connection`, `start`, `notice`, `keypad`, `lang`, `data`. Add new ones
   per area as you convert it: `machine`, `job`, `preflight`, `checks`, `sim`, `draw`, `sketch`,
   `text`, `dxf`, `cut`, `library`, `console`. Nest further where an area is large
   (`connection.ask`, `connection.panel`).
3. Names: camelCase, by meaning, not by wording: `lossNote`, `block.moving`, `action.retry`.
   A one-word button that means the same everywhere goes to `common`.
4. A short doc comment over an area or a key that is not obvious (where it shows, what it means).

### Texts with values

A text with values is a function. Counts come in as numbers, decimals as strings that the caller
formats (`num()`, `fixed()`), so the message never decides on rounding:

```ts
// de.ts
contour: (n: number, total: number) => `Kontur ${n}/${total}`,
lost: (mm: string) => `Korrektur von ${mm} mm verloren: …`,
// call site
t.lost(fixed(Math.abs(s.lost), 2))
```

Plurals are handled in the function, per language:

```ts
parts: (n: number) => (n === 1 ? '1 Teil' : `${n} Teile`),       // de.ts
parts: (n: number) => (n === 1 ? '1 part' : `${n} parts`),       // en.ts
```

Lists of codes (alarms, THC hold reasons) are objects with fixed keys, so both languages must have
the same codes; look them up with a cast: `(t.holdReason as Record<string, string | undefined>)[code]`.

### Data names

Cut-table names (`Baustahl`, `Maschinenbrenner` …) are data keys: German in the backend, in stored
layouts and in comparisons. Show them with `dataName(key)`; add new table names to `data` in both
files. Unknown names (an own entry) show as they are.

## Numbers

German writes `446,15`, English `446.15`. Never `.replace('.', ',')` or `toLocaleString('de-AT')`;
use `format.ts`:

| Helper | German | English |
| --- | --- | --- |
| `num(2.5)`, `num(v, 1)` (at most n decimals, no trailing zeros) | `2,5` | `2.5` |
| `fixed(446.1, 2)` (exactly n decimals, for columns) | `446,10` | `446.10` |
| `minus(fixed(-3, 2))` (real minus sign) | `−3,00` | `−3.00` |
| `decimalSign()` | `,` | `.` |

No thousands separator in either language: `1500 mm` stays `1500`. Already converted:
`formatMm`, `formatSeconds` (machine-format.ts), `formatVolts`, `formatOffset` (thc-format.ts),
`fmt` (cam/draw.svelte.ts), NumberField and its keypad (`.` is the decimal key in both languages,
`,` only in German), JogPad. Still to convert (each with its area): the `replace('.', ',')` and
`toLocaleString('de-AT')` calls in cam/catalog.ts, cam/plate.svelte.ts (`layoutText`),
cam/textcheck.ts, job/checks.ts, job/preflight.ts, job/program.ts, job/sheet-job.ts,
job/transform.ts, SheetDialog, SketchCanvas, EdgeAlign, JobPanel, CutView, SimulationView.
Units (mm, s, V, min, %) stay the same in both languages.

## Backend and G-code

- App.svelte tells the backend the language (`backend.setLanguage`, Tauri `set_language`) at start
  and on every switch; the mock follows it too. Errors and notices from Rust then come in the UI
  language: never compare such a text with a German string. If you must recognise one, accept both
  wordings (see `connectFailure`, `blockLine`) and add a test.
- The CAM core (`cam/wasm.ts`) gets the language before every call; `cam.plan` passes
  `options.lang`, so the G-code comments, plan warnings and default part names follow the UI.
  `lang` is not stored with the options and not part of the sheet fingerprint.
- A program's head line is `(THC-Soll: 127 V)` or `(THC target: 127 V)`; `jobThcTarget` reads both.
- Planner warnings are confirmed by their German text (`plate.warnKey`, `plate.ackWarnings()`), so a
  switch does not ask for "Gesehen" again.

## The splash screen

`ui/index.html` paints before the bundle loads. Its one line is German in the HTML, the English one
in `data-en`; `ui/public/splash.js` picks the language by the same rule and sets `<html lang>`.

## Tests

- `ui/src/test-setup.ts` (vitest `setupFiles`) sets German before every test file, and a German
  system language for tests that load modules afresh with `vi.resetModules()`. Existing tests keep
  asserting the German texts.
- Compare with the message, not a copy of it, where a test checks that a text is used:
  `expect(x).toBe(m().connection.ask.mayRunOn)`.
- To test English, set it and put it back:

  ```ts
  import { locale } from '../i18n/i18n.svelte';
  afterEach(() => { locale.lang = 'de'; });
  it('speaks English', () => { locale.lang = 'en'; expect(lossText(r)).toBe('Connection lost · reconnecting …'); });
  ```

  After `vi.resetModules()` import the fresh module (`await import('../i18n/i18n.svelte')`) and set
  `locale.lang` on that one.
- A component can be rendered to HTML without a DOM: `render(StartCard, { props })` from
  `svelte/server` (see `components/StartCard.test.ts`).

## Glossary

The full list is the comment at the top of `en.ts`; the main terms:

| German | English |
| --- | --- |
| Zeichnen / Schneiden / Maschine / Bibliothek | Draw / Cut / Machine / Library |
| Tafel | sheet (the layout to cut) |
| Blech | sheet (the metal) |
| Teil / Kontur / Loch | part / contour / hole |
| Zündung, Einstechen | pierce |
| Nullpunkt | work zero (zero) |
| Antasten / Schwimmer | probe / float switch |
| Referenzfahrt | homing |
| Eilgang / Vorschub / Verfahrweg | rapid / feed / travel |
| Schnitthöhe / Einstechhöhe / Fugenbreite | cut height / pierce height / kerf width |
| Lichtbogen / Brenner | arc / torch |
| Soll (THC) | target |
| Steuerung / Endschalter / Not-Aus | controller / limit switch / E-stop |
| Stopp / Pause / Weiter | Stop / Pause / Resume |
| Rückgängig / Übernehmen / Abbrechen | Undo / Apply / Cancel |
| WLAN | Wi-Fi |

German "du" becomes plain "you". Keep English texts about as long as the German ones; check the
view at 1024 × 768 in both languages (`?lang=en`).
