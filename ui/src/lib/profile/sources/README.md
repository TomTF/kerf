# Plasma source presets

One JSON file per plasma source. The choice in the app (first start, **Settings › Plasma source**) is made from these files: to add a source, add a file. No code to change. The file name is the id that machine profiles store, so do not rename a file later.

Tests check every file (`../sources.test.ts`): `npx vitest run ui/src/lib/profile`. An error names the file and the field. The list of titles there is written out; add yours.

## Smallest file

```json
{
  "maker": "Maker",
  "label": "Model 60",
  "name": "Model 60",
  "chart": "Manual 2024, p. 30",
  "consumable": "nozzle",
  "consumables": [{ "key": "1.0 mm", "part": "12345" }],
  "tables": [
    {
      "consumable": "1.0 mm", "material": "Baustahl", "current": 60, "cutHeight": 1.5,
      "columns": ["thickness", "pierceHeight", "pierceDelay", "feed", "volts", "kerf"],
      "rows": [[3, 4, 0.3, 4200, 118, 1.5], [6, 4, 0.5, 1900, 121, 1.7]]
    }
  ]
}
```

## Fields

| Field | What |
|---|---|
| `maker`, `label` | as the choice shows it |
| `name` | short, for texts such as "set it at the Powermax" |
| `chart` | where the values come from, shown beside them |
| `consumable` | `cartridge` or `nozzle` |
| `consumables` | the strongest first: `key`, `part` number. Optional: `hint` and `limit` (`de`, `en`), the text below the choice and the one where it does not fit the sheet; `slow`, the key of a second, slower chart for the same part |
| `torches` | `Maschinenbrenner` (default), `Handbrenner`: the rows count for each of them |
| `keepCartridge` | `true`: the first cartridge cuts every thickness and stays fitted. Otherwise the cartridge follows the thickness |
| `marking` | `consumable`, `amps`, `height`, `dwell` for marking drill points, or `null` |
| `extends` | id of another preset. Its consumables, tables and all fields left out here are taken over |
| `tables` | the cut chart, see below |

A table names the `columns` of its `rows`; what is the same for all rows stands beside them. Every row needs `consumable`, `material` (`Baustahl`, `Edelstahl`, `Aluminium`), `current` (A), `thickness`, `cutHeight`, `pierceHeight`, `kerf` (mm), `pierceDelay` (s), `feed` (mm/min) and `volts`. With `"edgeStart": true` the sheet is too thick to pierce: no `pierceHeight`, and `pierceDelay` is the wait at the edge.

## Where the values come from

The four Powermax SYNC files are from Hypertherm's cut charts guide 810500MU, revision 4: metric tables, air, "best quality" speed, FineCut fast and slow. The charts for F5 gas and the HyAccess cartridges are left out.

Not from the guide:

- The wait at the edge for the Powermax65, 85 and 105 SYNC. The guide gives none. It is the last pierce delay plus 0.065 s for each mm beyond that sheet.
- Marking is only in the guide for the Powermax45 SYNC, so the others have none.

Sources without a preset get estimated values, see `../estimate.ts`.
