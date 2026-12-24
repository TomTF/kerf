# UI language

Kerf speaks German and English, and more can be added. The operator picks one on the start card or
under Einstellungen (Settings); the choice is kept in `localStorage['kerf.lang']`. Without a choice
the language of the system holds, or English if Kerf does not have it. In the browser preview
`?lang=en` sets it for that load only (screenshots).

## Adding a language

```sh
npm run language -- new fr Français
```

Kerf then speaks it at once, in English words. What to translate, in this order:

| Where | What |
| --- | --- |
| `fr/*.ts` | The app. A text with values is a function, so each language says plurals its own way. |
| `crates/kerf-i18n/lang/fr.json` | Errors and warnings of the Rust side. `{1}`, `{2}` … are the values; they may change places. |
| `crates/kerf-phone/page/page.js` | The page on the phone, block `fr`. |
| `ui/index.html` | The words below the logo while Kerf starts, `data-fr`. |

A text that is left out or empty shows in English, so a language can go in half done and a new
text of Kerf breaks none. `npm run language -- check fr` lists what is still in English.

Look at the views at 1024 × 700, too: the layout is made for German and English words. The
narrowest place is the bar on the left (`nav` in `index.ts`), it takes about nine letters.

Comments in the G-code stay German or English, as Kerf reads some of them again.
Texts kept beside their data (`OwnText`: the hints of a plasma source, the samples of the AI
support) take the language as one more key; without it they show in English.

## Files

| File | What |
| --- | --- |
| `de/index.ts` | The German texts: the source. Its type is `Messages`. Holds the shared areas (`common`, `nav`, `status`, `codes`, `arc`, `run`, `thc`, `connection`, `start`, `notice`, `data`, `keypad`, `lang`). |
| `en/index.ts` | The same texts in English, typed `Messages`, so a missing or extra key is a type error. The glossary is its top comment. |
| `de/<area>.ts`, `en/<area>.ts` | The texts of one part of the app, spread into `index.ts`: `job`, `machine`, `cut`, `draw`, `assist`. |
| `languages.ts` | The list of languages: name, decimal sign, texts. |
| `i18n.svelte.ts` | `locale.lang` (reactive), `m()`, `language()`, `own()`, `setLang()`, `detectLang()`, `dataName()`. |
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
   Other languages can wait: they show the English text until someone translates it.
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

No thousands separator. Units (mm, s, V, min, %) are the same in every language.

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
- In Rust, `kerf_i18n::pick(german, english)` makes a text for the operator; a further language
  looks the English one up in its file. `Lang::pick` is for the G-code: German or English.
- `ui/index.html` paints the splash before the bundle loads: German in the HTML, the others in
  `data-<code>`; `ui/public/splash.js` picks by the same rule.

## Tests

- `ui/src/test-setup.ts` sets German before every test file; tests assert the German texts.
- Where a test checks that a text is used, compare with the message: `toBe(m().common.undo)`.
- English: set `locale.lang = 'en'` and put it back in `afterEach`. After `vi.resetModules()`, set
  it on the freshly imported module.
- `render(Component, { props })` from `svelte/server` renders without a DOM (`StartCard.test.ts`).
- Check a changed view at 1024 × 768 in both languages.
