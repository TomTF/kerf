# UI language (German / English)

Kerf speaks German or English. The operator picks one on the start card or under Einstellungen
(Settings); the choice is kept in `localStorage['kerf.lang']`. Without a choice a German system
gets German, every other system English. In the browser preview `?lang=en` or `?lang=de` sets it
for that load only (screenshots).

## Files

| File | What |
| --- | --- |
| `de.ts` | The German texts: the source. Its type is `Messages`. Holds the shared areas (`common`, `nav`, `status`, `codes`, `arc`, `run`, `thc`, `connection`, `start`, `notice`, `data`, `keypad`, `lang`). |
| `en.ts` | The same texts in English, typed `Messages`, so a missing or extra key is a type error. The glossary is its top comment. |
| `areas/<area>.de.ts`, `.en.ts` | The texts of one part of the app, spread into `de.ts` / `en.ts`: `job`, `machine`, `cut`, `draw`. |
| `i18n.svelte.ts` | `locale.lang` (reactive), `m()`, `setLang()`, `detectLang()`, `dataName()`, `LANG_NAMES`. |
| `format.ts` | Numbers in the current language: `num()`, `fixed()`, `minus()`, `decimalSign()`. |

## Using a text

```svelte
<script lang="ts">
  import { m } from '../i18n/i18n.svelte';
  const t = $derived(m().cut);
</script>

<h2>{t.board.label}</h2>
<Button>{m().common.cancel}</Button>
```

In `.ts` logic, call `m()` where the text is made, never at module level. `m()` reads reactive
state, so a component, a `$derived` or a function called from one follows a switch at once.

- **No text constants.** `export const NOTE = '…'` is read once and keeps its language.
- **No text in state.** Keep the facts (a code, a kind) and make the text where it is shown. Where
  a text must be handed on, hand on a function: `job.sequence(lines, () => m().machine.probingZ)`.
- **Never parse a text** the app or the backend wrote. Use codes. Where a backend text must be
  recognised, accept both wordings and test it.
- **`m` as a local name** (`for (const m of marks)`) hides the import: rename the local.
- **Undo** in a notice: `notice.show(text, undoAction(() => …))`.

## Adding a text

1. Add the key to the German file, then to the English one. `svelte-check` reports what is missing.
2. A word used in many places (Cancel, Apply, Undo, Connect) goes to `common`. Reuse an existing
   key before making a new one (`cut.blocker.loading` says "CAM core loading" in every view).
3. Names in camelCase, by meaning, not by wording: `lossNote`, `block.moving`.
4. A short doc comment where it is not obvious where the text shows.

A text with values is a function. Counts come in as numbers, decimals as strings the caller
formats, so the message never decides on rounding. Plurals are handled per language:

```ts
parts: (n: number) => (n === 1 ? '1 Teil' : `${n} Teile`),   // de
parts: (n: number) => (n === 1 ? '1 part' : `${n} parts`),   // en
t.lost(fixed(Math.abs(s.lost), 2))                            // call site
```

Lists of codes (alarms, THC hold reasons) are objects with the same keys in both languages; look
them up with a cast: `(t.holdReason as Record<string, string | undefined>)[code]`.

## Numbers and data names

German writes `446,15`, English `446.15`. Never `replace('.', ',')` or `toLocaleString()`:

| Helper | German | English |
| --- | --- | --- |
| `num(2.5)` (at most n decimals) | `2,5` | `2.5` |
| `fixed(446.1, 2)` (exactly n decimals) | `446,10` | `446.10` |
| `minus(fixed(-3, 2))` | `−3,00` | `−3.00` |

No thousands separator. Units (mm, s, V, min, %) are the same in both languages.

Cut-table names (`Baustahl`, `Maschinenbrenner` …) are data keys: German in the backend, in stored
layouts and in comparisons. Show them with `dataName(key)`; add new ones to `data` in both files.

## Backend, G-code and THC

- App.svelte tells the backend the language at start and on every switch (`backend.setLanguage`);
  errors and notices from Rust and from the mock then come in the UI language.
- The CAM core gets the language before every call. `cam.plan` passes `options.lang`, so G-code
  comments, plan warnings and default part names follow the UI. A program's head line is
  `(THC-Soll: 127 V)` or `(THC target: 127 V)`; `jobThcTarget` reads both.
- Planner warnings are confirmed by their German text (`plate.warnKey`), so a switch does not ask
  for "Gesehen" again.
- The THC sends `state` in its own language (a firmware setting; kerf-sim follows `kerf-i18n`).
  Show it at most; decide on `code` and `hold`, which are the same in both languages.
- `ui/index.html` paints the splash before the bundle loads: German in the HTML, English in
  `data-en`; `ui/public/splash.js` picks by the same rule.

## Tests

- `ui/src/test-setup.ts` sets German before every test file; tests assert the German texts.
- Where a test checks that a text is used, compare with the message: `toBe(m().common.undo)`.
- English: set `locale.lang = 'en'` and put it back in `afterEach`. After `vi.resetModules()`, set
  it on the freshly imported module.
- `render(Component, { props })` from `svelte/server` renders without a DOM (`StartCard.test.ts`).
- Check a changed view at 1024 × 768 in both languages.
