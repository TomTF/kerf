/**
 * The sheet being prepared: parts with their templates and positions, sheet size, cut data and
 * CAM options. Kept (store/kept), so a restart does not lose the layout.
 */
import { contourBox, contourPoints, freeSpot, inside, overlap, roomIn, shapePath, type Box } from './layout';
import { templateInfo } from './catalog';
import { centreIn, cutAreas, onArea, readUsed, type UsedArea } from './used-area';
import { sheetFingerprint } from './fingerprint';
import { applyOverride, cartridgeKeys, cartridgeOf, cutKey, markChecked, readOverrides, setValue, standardKey, type CutField, type CutOverride, type CutOverrides } from './cut-overrides';
import type { CamOptions, CutParams, EdgeHoles, PlannedJob, Shape, Sheet, Template } from './types';
import { cam, CamError, loadCam } from './wasm';
import { thinWeb, webFor } from './web';
import { dataName, locale, m, type Lang } from '../i18n/i18n.svelte';
import { holePlacement, readHolePattern, type HolePattern } from '../sketch/holes';
import { num } from '../i18n/format';
import { joinWarnings } from './warnings';
import { camMachine, tableSize, turnToTable } from '../machine-limits';
import { CAM_KEYS, HOME_ID, OWN_TORCH, templateOf } from '../profile/profile';
import { profiles } from '../profile/profile.svelte';
import { estimateRows, withIgnition } from '../profile/estimate';
import { sourceOf } from '../profile/sources';
import { kept } from '../store/kept';
import { hashText } from './fingerprint';
import { validSource, type PartSource } from './library.svelte';

export interface Part {
  id: number;
  name: string;
  template: Template;
  x: number;
  y: number;
  rot: number;
  /** What it was drawn from, by its key in `plate.sources`; absent for a template, or when nobody knows. */
  src?: string;
}

/** The own values of one cut table entry before a change, for "Rückgängig". */
export interface CutBefore {
  key: string;
  override: CutOverride | undefined;
}

/**
 * A part taken off the sheet, with its place in the list, for "Rückgängig": its index and its
 * neighbours then, so parts taken off one by one come back in their order too.
 */
export interface Removed {
  part: Part;
  index: number;
  /** Id of the part before it in the list (null: it was the first). */
  after: number | null;
  /** Id of the part after it (null: it was the last). */
  next: number | null;
}

/** Where a part stood, for the undo of "Anordnen". */
export interface Spot {
  id: number;
  x: number;
  y: number;
  rot: number;
}

/** The four about the machine (CAM_KEYS) come from the machine profile. */
export const DEFAULT_OPTIONS: CamOptions = {
  leadIn: 4,
  leadOut: 2,
  holeFactor: 2.5,
  holeFeedPct: 60,
  overburn: 1.5,
  probeOffset: 1.5,
  safeZ: 15,
  probeStart: 6,
  plungeFeed: 500,
  probeFeed: 1000,
  rapidClearance: 10,
  torchRadius: 18,
  slatSpacing: 60,
};

const KEY = 'kerf.plate';
/** Beside it, as they change with a new part only and not with every move. */
const SOURCES_KEY = 'kerf.plate-sources';
/** The operator's own cut values, apart from the sheet: they hold for every sheet cut on this machine. */
const cutsKey = () => profiles.cutsKey;
/** A full sheet on the table (X to the right, Y to the back). */
const fullSheet = (): Sheet => ({ ...tableSize(), margin: 10, gap: 10 });
/** Why the layout holds the job back; "Anordnen" next to it fixes all four. */
export function layoutText(f: { beyond: Set<number>; edge: Set<number>; close: Set<number>; used?: Set<number> }, clearance: number): string {
  const t = m().cut.blocker;
  if (f.beyond.size) return t.beyond;
  if (f.used?.size) return t.used;
  return f.edge.size ? t.edge(num(clearance)) : t.close(num(clearance));
}

/** Pierce crater allowance beyond the lead-in and kerf (mm). */
export const CRATER = 1.5;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

interface Saved {
  parts: Part[];
  sheet: Sheet;
  torch: string;
  /** Absent in data saved before the FineCut cartridge: the standard one. */
  cartridge?: string;
  material: string;
  thickness: number;
  options: CamOptions;
  /** Areas cut already on this sheet (S1). */
  used: UsedArea[];
  /** The hole pattern Schneiden shows instead of the sheet (6b); null: the sheet. */
  holes?: HolePattern | null;
  /** Holes of a sheet too thick to pierce; absent in data saved before: start holes. */
  edgeHoles?: EdgeHoles;
  /** The entry in the history that cut the parts; absent when none did. */
  cutJob?: string | null;
}

/** The stored layout; anything but an object (also `null`, a list or a number) counts as none. */
function read(): Partial<Saved> {
  try {
    const raw = JSON.parse(kept.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<Saved>) : {};
  } catch {
    return {};
  }
}

function readSources(): Record<string, PartSource> {
  try {
    const raw = JSON.parse(kept.getItem(SOURCES_KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).flatMap(([k, v]) => (validSource(v) ? [[k, v as PartSource]] : [])));
  } catch {
    return {};
  }
}

function readCuts(): CutOverrides {
  try {
    return readOverrides(JSON.parse(kept.getItem(cutsKey()) ?? '{}'));
  } catch {
    return {};
  }
}

/** A stored sheet: its numbers, and a free shape only when every point is two numbers. */
function readSheet(raw: Partial<Sheet>): Sheet {
  const { outline, ...rest } = { ...fullSheet(), ...raw };
  if (![rest.w, rest.h, rest.margin, rest.gap].every(finite)) return fullSheet();
  const sheet: Sheet = { w: rest.w, h: rest.h, margin: rest.margin, gap: rest.gap };
  const ok = Array.isArray(outline) && outline.length >= 3 && outline.every((p) => Array.isArray(p) && p.length === 2 && p.every(finite));
  return ok ? { ...sheet, outline } : sheet;
}

const sameRow = (a: CutParams, b: CutParams) => cutKey(a) === cutKey(b);

/** A row of the table that is neither from a chart nor the operator's own (estimate.ts). */
function isEstimate(c: CutParams): boolean {
  const { source, rows } = profiles.active.plasma;
  return source === null && !rows.includes(c);
}

/** What of the machine goes into a program, as one text. */
const machineText = (m: object) => JSON.stringify(m);
const HOME_MACHINE = machineText(camMachine(templateOf(HOME_ID)!));

class Plate {
  /** The WASM core is loaded. */
  ready = $state(false);
  /** Why the WASM core did not load (its own message); `loadError` says it in the UI language. */
  loadFailure = $state<string | null>(null);
  loadError = $derived(this.loadFailure === null ? null : m().cut.blocker.loadError(this.loadFailure));
  /**
   * The table of the machine in use: the chart of its plasma source and the own rows. Without a
   * chart, estimated values stand in wherever there is no own row.
   */
  table = $derived.by((): CutParams[] => {
    const { plasma, equipment } = profiles.active;
    const { rows } = plasma;
    const given = sourceOf(plasma.source)?.rows;
    const chart = given && !equipment.arcOk ? withIgnition(given) : given;
    if (!chart) return [...rows, ...this.#estimates.filter((e) => !rows.some((r) => sameRow(r, e)))];
    return [...chart, ...rows.filter((r) => !chart.some((c) => sameRow(c, r)))];
  });

  #estimates = $derived.by((): CutParams[] => {
    const { plasma, equipment } = profiles.active;
    return plasma.source === null ? plasma.consumables.flatMap((c) => (c.amps ? estimateRows(c.key, c.amps, equipment.arcOk) : [])) : [];
  });

  parts = $state<Part[]>([]);
  sheet = $state<Sheet>(fullSheet());
  torch = $state(OWN_TORCH as string);
  cartridge = $state<string>(standardKey());
  material = $state('Baustahl');
  thickness = $state(3);
  #options = $state<CamOptions>({ ...DEFAULT_OPTIONS });
  /** The CAM options; the ones about the machine are kept in its profile. */
  options = $derived.by((): CamOptions => {
    const { probeOffset, probeFeed, torchRadius, slatSpacing } = profiles.active.equipment;
    return { ...this.#options, probeOffset, probeFeed, torchRadius, slatSpacing };
  });
  selected = $state<number | null>(null);
  /** Own cut values and "checked" marks, by `cutKey`. */
  overrides = $state<CutOverrides>(readCuts());
  /**
   * Areas of this sheet cut already (S1): each part of an earlier job as its box plus the safety
   * distance. New parts keep out of them; a new sheet clears them.
   */
  used = $state<UsedArea[]>([]);
  /** Holes of a sheet too thick to pierce: from drilled start holes, or the outlines only. */
  edgeHoles = $state<EdgeHoles>('drill');
  /** The parts the last markCut took off the list, for "Dieselben noch einmal" (not kept over a restart). */
  again = $state.raw<Removed[]>([]);
  /**
   * "Nur Löcher" (Design-Konzept 6b): a hole pattern for a part on the table. While it is set,
   * Schneiden shows it instead of the sheet and it is the job: no nesting, no sheet margin, no
   * rest sheet; the parts on the sheet wait.
   */
  holes = $state<HolePattern | null>(null);
  /** The entry in the history that cut the parts here, or some of them (history/on-table); null: none of them. */
  cutJob = $state<string | null>(null);
  /** The hole pattern the last add replaced, for the undo in its notice (takeReplaced). */
  #replaced: HolePattern | null = null;

  #nextId = 1;

  /** The sketch, text or file the parts came from (`Part.src`), each once. Never changed in place. */
  sources: Readonly<Record<string, PartSource>> = {};

  constructor() {
    // Stored data may come from an older version: take only what is complete.
    const s = read();
    if (Array.isArray(s.parts)) {
      let id = 1;
      this.parts = s.parts
        .filter((p) => p && typeof p.template === 'object' && p.template !== null && finite(p.x) && finite(p.y))
        .map((p) => ({ ...p, id: id++, name: String(p.name ?? ''), rot: finite(p.rot) ? p.rot : 0 }));
    }
    // A rectangle saved before X became the long axis (1000 × 1500) only fits turned.
    if (s.sheet) {
      const sh = readSheet(s.sheet);
      this.sheet = sh.outline ? sh : turnToTable(sh);
    }
    if (typeof s.torch === 'string') this.torch = s.torch;
    if (typeof s.cartridge === 'string') this.cartridge = s.cartridge;
    if (typeof s.material === 'string') this.material = s.material;
    if (finite(s.thickness)) this.thickness = s.thickness;
    this.used = readUsed(s.used);
    this.holes = readHolePattern(s.holes);
    if (typeof s.cutJob === 'string') this.cutJob = s.cutJob;
    if (s.edgeHoles === 'skip') this.edgeHoles = 'skip';
    if (s.options) {
      const merged = { ...DEFAULT_OPTIONS, ...s.options };
      this.#options = Object.values(merged).every(finite) ? merged : { ...DEFAULT_OPTIONS };
    }
    this.#nextId = this.parts.length + 1;
    const used = new Set(this.parts.map((p) => p.src));
    this.sources = Object.fromEntries(Object.entries(readSources()).filter(([k]) => used.has(k)));
  }

  /** What part `p` was drawn from: opens in Zeichnen again. */
  sourceOf(p: Pick<Part, 'src'>): PartSource | undefined {
    return p.src === undefined ? undefined : this.sources[p.src];
  }

  #source(s: PartSource | undefined): { src?: string } {
    if (!s) return {};
    const text = JSON.stringify(s);
    const src = hashText(text);
    if (!this.sources[src]) {
      this.sources = { ...this.sources, [src]: JSON.parse(text) as PartSource };
      try {
        kept.setItem(SOURCES_KEY, JSON.stringify(this.sources));
      } catch {
        // Full: known until Kerf is closed.
      }
    }
    return { src };
  }

  async load() {
    try {
      await loadCam();
      this.ready = true;
      // A stored choice the table no longer has falls back to the nearest entry.
      const torch = this.table.some((c) => c.torch === this.torch) ? this.torch : (this.table[0]?.torch ?? this.torch);
      this.setCut(torch, this.material, this.thickness, this.cartridge);
    } catch (e) {
      this.loadFailure = e instanceof Error ? e.message : String(e);
    }
  }

  save() {
    const s: Saved = {
      parts: this.parts,
      sheet: this.sheet,
      torch: this.torch,
      cartridge: this.cartridge,
      material: this.material,
      thickness: this.thickness,
      options: this.options,
      used: this.used,
      holes: this.holes,
      edgeHoles: this.edgeHoles,
    };
    try {
      kept.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private mode: the layout is just not remembered.
    }
  }

  /** All materials of the torch, whatever the cartridge: choosing aluminium leaves FineCut (setCut). */
  materials = $derived([...new Set(this.table.filter((c) => c.torch === this.torch).map((c) => c.material))]);
  thicknesses = $derived(
    [
      ...new Set(
        this.table
          .filter((c) => c.torch === this.torch && (this.#anyNozzle || cartridgeOf(c) === this.cartridge) && c.material === this.material)
          .map((c) => c.thickness),
      ),
    ].sort((a, b) => a - b),
  );
  /**
   * A thickness often has just one nozzle or cartridge, so every thickness is offered and the
   * nozzle follows it. Not where the first cartridge has them all (`keepCartridge`).
   */
  get #anyNozzle(): boolean {
    return !sourceOf(profiles.active.plasma.source)?.keepCartridge;
  }
  /** The cartridges the table has an entry for with this torch, material and thickness (switch of Schneiden). */
  cartridges = $derived(
    cartridgeKeys().filter((k) => this.table.some((c) => c.torch === this.torch && cartridgeOf(c) === k && c.material === this.material && c.thickness === this.thickness)),
  );
  /** The cut table entry (guide values) for torch, material and thickness. */
  tableCut = $derived(this.table.find((c) => c.torch === this.torch && cartridgeOf(c) === this.cartridge && c.material === this.material && c.thickness === this.thickness) ?? null);
  /** The chosen entry is a row of the operator's own. */
  ownRow = $derived(this.tableCut && profiles.active.plasma.rows.includes(this.tableCut) ? this.tableCut : null);
  /** The chosen entry is only estimated from current and thickness. */
  estimated = $derived(this.tableCut !== null && isEstimate(this.tableCut));
  /** The operator's changes to it, if any. */
  cutOverride = $derived(this.tableCut ? this.overrides[cutKey(this.tableCut)] : undefined);
  /** The cut data the job is planned with: the table entry with the operator's values. */
  cut = $derived(this.tableCut ? applyOverride(this.tableCut, this.cutOverride) : null);

  /** Part shapes on the sheet, by id. */
  placed = $derived.by(() => {
    const out = new Map<number, Shape>();
    if (!this.ready) return out;
    for (const p of this.parts) {
      try {
        out.set(p.id, cam.placed({ shape: cam.shape(p.template), x: p.x, y: p.y, rot: p.rot, name: p.name }));
      } catch {
        // A stored template that no longer validates: listed in `broken`.
      }
    }
    return out;
  });

  /** Parts whose stored template no longer makes a shape. */
  broken = $derived(new Set(this.ready ? this.parts.filter((p) => !this.placed.has(p.id)).map((p) => p.id) : []));

  /**
   * Room the lead-in needs around a part (mm): it pierces lead-in radius plus half the kerf
   * outside the edge, its own kerf and the pierce crater reach further. Parts closer together
   * than this, or closer to the sheet edge, get cut into or pierce beside the sheet.
   */
  clearance = $derived(Math.ceil((this.options.leadIn + (this.cut?.kerf ?? 1.5) + CRATER) * 10) / 10);

  /** The sheet as layout uses it: margin and gap at least the clearance. */
  room = $derived<Sheet>({
    ...this.sheet,
    margin: Math.max(this.sheet.margin, this.clearance),
    gap: Math.max(this.sheet.gap, this.clearance),
  });

  boxes = $derived(new Map([...this.placed].map(([id, s]) => [id, contourBox(s.outer)] as const)));

  /**
   * Parts that reach beyond the sheet, stand in its margin, come too close to another one, or lie
   * on an area cut already.
   */
  layoutFaults = $derived.by(() => {
    const beyond = new Set<number>();
    const edge = new Set<number>();
    const close = new Set<number>();
    const used = new Set<number>();
    const list = [...this.boxes];
    const need = Math.max(this.sheet.margin, this.clearance);
    const margin = { ...this.sheet, margin: need };
    const outline = this.sheet.outline;
    list.forEach(([id, box], i) => {
      // A free shape: the part's own outline against it, so slanted edges can be used.
      const shape = outline ? this.placed.get(id) : undefined;
      const room = outline && shape ? roomIn(contourPoints(shape.outer), outline) : null;
      if (room !== null ? room < 0 : !inside(box, { ...this.sheet, margin: 0 })) beyond.add(id);
      else if (room !== null ? room < need - 1e-6 : !inside(box, margin)) edge.add(id);
      if (this.used.some((a) => onArea(box, a))) used.add(id);
      for (const [other, b] of list.slice(i + 1)) {
        // The set gap is a recommendation; closer than the clearance is the fault.
        if (overlap(box, b, this.clearance - 1e-6)) {
          close.add(id);
          close.add(other);
        }
      }
    });
    return { beyond, edge, close, used };
  });

  /** Parts that overlap another one (with the gap), leave the usable sheet or lie on a cut area. */
  clashes = $derived(
    new Set([...this.layoutFaults.beyond, ...this.layoutFaults.edge, ...this.layoutFaults.close, ...this.layoutFaults.used]),
  );

  /** The layout is what holds the job back: "Anordnen" fixes it. */
  arrangeHelps = $derived(this.ready && this.parts.length > 0 && !this.broken.size && !!this.cut && this.clashes.size > 0);

  /** Narrowest webs measured so far, by template and least web: moving parts measures nothing again. */
  #webs = new Map<string, number | null>();
  /**
   * Kinds of parts whose narrowest web is too thin for this sheet (5 mm, at least its thickness):
   * checked here because the sheet may be thicker than when the part was drawn.
   */
  thinWebs = $derived.by(() => {
    if (!this.ready) return [];
    // A thick sheet cut as outlines only: no hole is cut, no web between hole and edge.
    if (this.cut?.edgeStart && this.edgeHoles === 'skip') return [];
    const min = webFor(this.thickness);
    const out = new Map<string, { name: string; w: number; ids: number[] }>();
    for (const p of this.parts) {
      const key = `${JSON.stringify(p.template)}|${min}`;
      let w = this.#webs.get(key);
      if (w === undefined) {
        try {
          w = thinWeb(cam.shape(p.template), min);
        } catch {
          // A part the core cannot build is a fault of its own (`broken`).
          w = null;
        }
        this.#webs.set(key, w);
      }
      if (w === null) continue;
      const kind = out.get(key);
      if (kind) kind.ids.push(p.id);
      else out.set(key, { name: p.name, w, ids: [p.id] });
    }
    return [...out.values()];
  });

  /** Why no job can be made, or null. */
  blocker = $derived.by(() => {
    const t = m().cut.blocker;
    if (!this.ready) return this.loadError ?? t.loading;
    // A hole pattern has no layout: only the cut data must be there.
    if (this.holes) return this.cut ? null : t.chooseCut;
    if (this.parts.length === 0) return t.noParts;
    if (this.broken.size) return t.broken;
    if (!this.cut) return t.chooseCut;
    if (this.clashes.size) return layoutText(this.layoutFaults, this.clearance);
    const thin = this.thinWebs[0];
    return thin ? t.thinWeb(num(thin.w, 1), num(this.thickness, 1), thin.name) : null;
  });

  /**
   * A sheet too thick to pierce (Entwurf Kanten-Anschnitt): the planner gets the sheet edge, the
   * choice for the holes and the areas cut before. A hole pattern has no outline to start from
   * and is cut from start holes only.
   */
  #edge(pattern: boolean): Partial<CamOptions> {
    if (!this.cut?.edgeStart) return {};
    const { w, h, outline } = this.sheet;
    return {
      sheet: outline ?? [[0, 0], [w, 0], [w, h], [0, h]],
      edgeHoles: pattern ? 'drill' : this.edgeHoles,
      avoid: this.used.map((a) => [a.minX, a.minY, a.maxX, a.maxY]),
    };
  }

  setEdgeHoles(v: EdgeHoles) {
    this.edgeHoles = v;
    this.save();
  }

  /** Dots on the bend lines of the parts, to be marked before the cut (sheet mm). */
  bendPoints = $derived.by(() => this.#dots((t) => t.bent?.dots));
  /** Middles of the holes that are drilled later, likewise. */
  markPoints = $derived.by(() => this.#dots((t) => t.marks));

  #dots(of: (t: Extract<Template, { kind: 'custom' }>) => [number, number][] | undefined): [number, number][] {
    if (!this.ready) return [];
    return this.parts.flatMap((p) => {
      const t = p.template;
      const dots = t.kind === 'custom' ? of(t) : undefined;
      if (t.kind !== 'custom' || !dots?.length || this.broken.has(p.id)) return [];
      // Turned and moved with the part: as holes, whose two corners lie at either side of the dot.
      const holes = dots.map(([x, y]) => ({ verts: [{ x: x - 1, y, b: 1 }, { x: x + 1, y, b: 1 }] }));
      return cam.placed({ shape: { outer: t.shape.outer, holes }, x: p.x, y: p.y, rot: p.rot, name: '' }).holes.map((h): [number, number] => {
        const b = contourBox(h);
        return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
      });
    });
  }

  /** A part on the sheet has holes or inner shapes (the choice for a thick sheet matters). */
  partsHaveHoles = $derived([...this.placed.values()].some((s) => s.holes.length > 0));

  /** Toolpaths and G-code for the current layout, its comments and warnings in `lang`. */
  #plan(lang: Lang): PlannedJob | { error: string } | null {
    if (this.blocker || !this.cut) return null;
    try {
      const holes = this.holes;
      return cam.plan({
        name: this.jobName,
        parts: holes ? [holePlacement(holes)] : this.parts.map((p) => ({ shape: cam.shape(p.template), x: p.x, y: p.y, rot: p.rot, name: p.name })),
        cut: this.cut,
        // Not part of the stored options or the fingerprint: a switch changes no sheet. The
        // program zero of a hole pattern is its reference point (see holePlacement).
        options: { ...this.options, lang, machine: camMachine(), ...(!holes && this.bendPoints.length ? { bendPoints: this.bendPoints } : {}), ...(!holes && this.markPoints.length ? { markPoints: this.markPoints } : {}), ...(holes ? { holesOnly: true } : {}), ...this.#edge(!!holes) },
      });
    } catch (e) {
      return { error: e instanceof CamError ? e.message : String(e) };
    }
  }

  /** Toolpaths and G-code for the current layout, in the UI language. */
  planned = $derived(this.#plan(locale.lang));

  /** Start holes to drill before the job, in cutting order (sheet mm). */
  drills = $derived(this.planned && !('error' in this.planned) ? this.planned.toolpaths.filter((t) => t.start === 'drill').map((t) => t.pierce) : []);

  /** Name of the job file and program, in the UI language: `Kerf Baustahl 3 mm` / `Kerf Mild steel 3 mm`. */
  jobName = $derived(this.holes ? this.holes.name : `Kerf ${dataName(this.material)} ${num(this.thickness, 3)} mm`);

  /** Key of the current sheet state; a job from the sheet keeps it to notice later changes. */
  fingerprint = $derived(
    sheetFingerprint({
      parts: this.holes ? [{ ...holePlacement(this.holes), template: { kind: 'custom', shape: this.holes.shape } }] : this.parts,
      holes: this.holes ? true : undefined,
      torch: this.torch,
      cartridge: this.cartridge === 'Standard' ? undefined : this.cartridge,
      material: this.material,
      thickness: this.thickness,
      options: this.options,
      cut: this.cut,
      ...(this.cut?.edgeStart && !this.holes ? { edgeHoles: this.edgeHoles } : {}),
      // Absent for the machine Kerf was built for, so the keys of its jobs stay as they were.
      machine: machineText(camMachine()) === HOME_MACHINE ? undefined : camMachine(),
    }),
  );

  /**
   * Planner warnings (a hole left out …) joined, the same text once with its count
   * (`2 × Ring: …`); they must be seen once before the job goes on.
   */
  warnText = $derived(this.planned && !('error' in this.planned) ? joinWarnings(this.planned.warnings) : '');
  /**
   * The warnings in German, whatever the UI shows: "Gesehen" is kept by them, so a language
   * switch does not ask again. In English the layout is planned a second time, only while there
   * are warnings.
   */
  warnKey = $derived.by(() => {
    if (!this.warnText || locale.lang === 'de') return this.warnText;
    const de = this.#plan('de');
    return de && !('error' in de) ? joinWarnings(de.warnings) : this.warnText;
  });
  /** The warnings the operator confirmed with "Gesehen" (their `warnKey`). */
  warningsSeen = $state('');
  needsAck = $derived(this.warnText !== '' && this.warningsSeen !== this.warnKey);

  /** "Gesehen": the warnings shown now need no confirmation again, in either language. */
  ackWarnings() {
    this.warningsSeen = this.warnKey;
  }

  /** Checks a template; the CAM core's reason (in the UI language) if it cannot be made. */
  check(t: Template): string | null {
    try {
      cam.shape(t);
      return null;
    } catch (e) {
      return e instanceof CamError ? e.message : String(e);
    }
  }

  /** Puts `count` parts (turned by `rot`) on the first free spots. Returns how many did not fit. */
  add(template: Template, name: string, count: number, rot = 0, source?: PartSource): number {
    const shape = cam.shape(template);
    const src = this.#source(source);
    this.#dropHoles();
    const box = contourBox(cam.placed({ shape, x: 0, y: 0, rot, name }).outer);
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const taken: Box[] = [...this.boxes.values()];
    let missing = 0;
    for (let i = 0; i < count; i++) {
      const spot = freeSpot(w, h, taken, this.room, this.used);
      if (!spot) {
        missing++;
        continue;
      }
      taken.push({ minX: spot.x, minY: spot.y, maxX: spot.x + w, maxY: spot.y + h });
      const id = this.#nextId++;
      this.parts.push({ id, name: name || (template.kind === 'custom' ? m().cut.shapeName : templateInfo(template.kind).name), template, x: spot.x, y: spot.y, rot, ...src });
      this.selected = id;
    }
    this.save();
    return missing;
  }

  /**
   * Puts a group (letters of a text, parts of a sketch) `count` times on the sheet, each copy
   * at the first free spot, keeping the parts where they are to each other. Returns how many
   * copies did not fit.
   */
  addGroup(items: { template: Template; name: string; x: number; y: number }[], count: number, source?: PartSource): number {
    if (items.length === 0) return count;
    const src = this.#source(source);
    this.#dropHoles();
    const boxes = items.map((i) => {
      const b = contourBox(cam.shape(i.template).outer);
      return { minX: i.x + b.minX, minY: i.y + b.minY, maxX: i.x + b.maxX, maxY: i.y + b.maxY };
    });
    const g = boxes.reduce((a, b) => ({
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY),
    }));
    const taken: Box[] = [...this.boxes.values()];
    let missing = 0;
    for (let c = 0; c < count; c++) {
      const spot = freeSpot(g.maxX - g.minX, g.maxY - g.minY, taken, this.room, this.used);
      if (!spot) {
        missing++;
        continue;
      }
      taken.push({ minX: spot.x, minY: spot.y, maxX: spot.x + g.maxX - g.minX, maxY: spot.y + g.maxY - g.minY });
      items.forEach((i, k) => {
        const id = this.#nextId++;
        const b = boxes[k]!;
        this.parts.push({ id, name: i.name, template: i.template, x: spot.x + b.minX - g.minX, y: spot.y + b.minY - g.minY, rot: 0, ...src });
        this.selected = id;
      });
    }
    this.save();
    return missing;
  }

  move(id: number, x: number, y: number) {
    const p = this.parts.find((q) => q.id === id);
    if (!p) return;
    p.x = Math.round(x);
    p.y = Math.round(y);
    this.save();
  }

  /** Turns by 90° around the part's own corner, keeping it where it was. */
  rotate(id: number) {
    const p = this.parts.find((q) => q.id === id);
    if (!p) return;
    p.rot = (p.rot + 90) % 360;
    this.save();
  }

  duplicate(id: number): boolean {
    const p = this.parts.find((q) => q.id === id);
    if (!p) return false;
    try {
      return this.add($state.snapshot(p.template), p.name, 1, p.rot, this.sourceOf(p)) === 0;
    } catch {
      return false;
    }
  }

  /** Removes the part; returns it with its place in the list, for undo. */
  remove(id: number): Removed | null {
    const index = this.parts.findIndex((p) => p.id === id);
    if (index < 0) return null;
    const part = $state.snapshot(this.parts[index]!);
    const r: Removed = { part, index, after: this.parts[index - 1]?.id ?? null, next: this.parts[index + 1]?.id ?? null };
    this.parts.splice(index, 1);
    if (this.selected === id) this.selected = null;
    this.save();
    return r;
  }

  /**
   * Puts removed parts back where they were, given in any order; parts already there stay once.
   * Each goes before the part that followed it, or after the one before it, and only when
   * neither is there by its index.
   */
  restore(removed: Removed | Removed[]) {
    const list = (Array.isArray(removed) ? removed : [removed]).toSorted((a, b) => a.index - b.index);
    let last: number | null = null;
    for (const r of list) {
      if (this.parts.some((p) => p.id === r.part.id)) continue;
      this.parts.splice(this.#placeOf(r), 0, r.part);
      last = r.part.id;
    }
    if (last !== null) this.selected = last;
    this.save();
  }

  #placeOf(r: Removed): number {
    const at = (id: number | null) => (id === null ? -1 : this.parts.findIndex((p) => p.id === id));
    const next = at(r.next);
    if (next >= 0) return next;
    const after = at(r.after);
    if (after >= 0) return after + 1;
    if (r.after === null) return 0;
    if (r.next === null) return this.parts.length;
    return Math.min(r.index, this.parts.length);
  }

  /** Takes every part off the sheet; returns them for undo. */
  clear(): Removed[] {
    const all = $state.snapshot(this.parts);
    const removed = all.map((part, index) => ({ part, index, after: all[index - 1]?.id ?? null, next: all[index + 1]?.id ?? null }));
    this.parts = [];
    this.selected = null;
    this.save();
    return removed;
  }

  /** Everything on the sheet and what it is set to, to put it back (`putState`). */
  state() {
    return $state.snapshot({
      parts: this.parts,
      sheet: this.sheet,
      used: this.used,
      holes: this.holes,
      torch: this.torch,
      cartridge: this.cartridge,
      material: this.material,
      thickness: this.thickness,
      cutJob: this.cutJob,
    });
  }
  putState(s: ReturnType<Plate['state']>) {
    Object.assign(this, s);
    this.selected = null;
    this.save();
  }

  /** A sheet as it was once, with every part where it lay; nothing of it is cut. */
  putSheet(sheet: { w: number; h: number }, parts: { template: Template; name: string; x: number; y: number; rot: number; source?: PartSource }[]) {
    this.sheet = { w: sheet.w, h: sheet.h, margin: this.sheet.margin, gap: this.sheet.gap };
    this.parts = parts.map(({ source, ...p }) => ({ id: this.#nextId++, ...p, ...this.#source(source) }));
    this.used = [];
    this.holes = null;
    this.cutJob = null;
    this.selected = null;
    this.save();
  }

  setCutJob(id: string | null) {
    this.cutJob = id;
    this.save();
  }
  /** The parts here are to be cut, again too: another sheet. Returns the undo. */
  uncut(): () => void {
    const id = this.cutJob;
    this.setCutJob(null);
    return () => this.setCutJob(id);
  }

  /** The row of the cut table for exactly this; null when there is none. */
  rowFor(c: { torch: string; cartridge: string; material: string; thickness: number }): CutParams | null {
    return this.table.find((r) => r.torch === c.torch && cartridgeOf(r) === c.cartridge && r.material === c.material && r.thickness === c.thickness) ?? null;
  }

  /** Where every part stands now, for the undo of "Anordnen". */
  spots(): Spot[] {
    return this.parts.map((p) => ({ id: p.id, x: p.x, y: p.y, rot: p.rot }));
  }

  /** Puts the parts back on `spots`; parts taken off since stay off. */
  placeAt(spots: Spot[]) {
    const byId = new Map(spots.map((s) => [s.id, s]));
    for (const p of this.parts) {
      const s = byId.get(p.id);
      if (s) {
        p.x = s.x;
        p.y = s.y;
        p.rot = s.rot;
      }
    }
    this.save();
  }

  /**
   * Re-arranges all parts in rows, turning long ones flat, around the areas cut already. Returns
   * how many did not fit.
   */
  arrange(): number {
    const parts = this.parts.filter((p) => !this.broken.has(p.id));
    // On a free shape the core keeps the parts inside its polygon.
    const r = cam.nest(
      parts.map((p) => [cam.shape(p.template), String(p.id)] as [Shape, string]),
      this.room,
      true,
      this.used,
    );
    const byId = new Map(r.placements.map((pl) => [Number(pl.name), pl]));
    for (const p of this.parts) {
      const pl = byId.get(p.id);
      if (pl) {
        p.x = pl.x;
        p.y = pl.y;
        p.rot = pl.rot;
      }
    }
    this.save();
    return r.left.length;
  }

  /** FineCut and its slow chart only exist for some materials; without an entry the standard cartridge is chosen. */
  setCut(torch: string, material: string, thickness: number, cartridge: string = this.cartridge) {
    this.torch = torch;
    const mats = [...new Set(this.table.filter((c) => c.torch === torch).map((c) => c.material))];
    this.material = mats.includes(material) ? material : (mats[0] ?? material);
    const rows = this.table.filter((c) => c.torch === torch && c.material === this.material);
    const has = (k: string) => rows.some((c) => cartridgeOf(c) === k);
    this.cartridge = has(cartridge) ? cartridge : standardKey();
    const ts = rows.filter((c) => this.#anyNozzle || cartridgeOf(c) === this.cartridge).map((c) => c.thickness);
    // Keep the thickness if it exists, else the nearest one; of two as near the thicker, whose
    // values surely cut through.
    const nearer = (a: number, b: number) => {
      const da = Math.abs(a - thickness);
      const db = Math.abs(b - thickness);
      return db < da || (db === da && b > a) ? b : a;
    };
    this.thickness = ts.length ? ts.reduce(nearer) : thickness;
    if (this.#anyNozzle) {
      const here = rows.filter((c) => c.thickness === this.thickness).map(cartridgeOf);
      if (here.length && !here.includes(cartridge)) this.cartridge = cartridgeKeys().find((k) => here.includes(k)) ?? standardKey();
    }
    this.save();
  }

  /**
   * Changes one cut value of the current entry; a change takes away the "checked" mark. Returns
   * the state before, for undo. The table's own value drops the operator's one ("↺ 3800").
   */
  setCutValue(field: CutField, v: number): CutBefore | null {
    const before = this.#before();
    if (before && this.tableCut) this.#setOverride(before.key, setValue(this.tableCut, this.cutOverride, field, v));
    return before;
  }

  /**
   * Changes one cut value of `base`, a table entry that need not be the one chosen now (the feed a
   * run cut with, see Fertig); returns the state before, for undo.
   */
  setCutValueOf(base: CutParams, field: CutField, v: number): CutBefore {
    const key = cutKey(base);
    const o = this.overrides[key];
    const before = { key, override: o && $state.snapshot(o) };
    this.#setOverride(key, setValue(base, o, field, v));
    return before;
  }

  /** Marks the current values as checked after a test cut today; returns the state before, for undo. */
  markCutChecked(date = new Date()): CutBefore | null {
    const before = this.#before();
    if (before) this.#setOverride(before.key, markChecked(this.cutOverride, date));
    return before;
  }

  /** Back to the guide values of the table; returns the state before, for undo. */
  resetCut(): CutBefore | null {
    const before = this.cutOverride ? this.#before() : null;
    if (before) this.#setOverride(before.key, undefined);
    return before;
  }

  /** Undo: the entry gets its earlier values back, whichever entry is chosen now. */
  restoreCut(r: CutBefore) {
    this.#setOverride(r.key, r.override);
  }

  #before(): CutBefore | null {
    if (!this.tableCut) return null;
    return { key: cutKey(this.tableCut), override: this.cutOverride && $state.snapshot(this.cutOverride) };
  }

  #setOverride(key: string, o: CutOverride | undefined) {
    const next = { ...this.overrides };
    if (o) next[key] = o;
    else delete next[key];
    this.overrides = next;
    try {
      kept.setItem(cutsKey(), JSON.stringify(next));
    } catch {
      // Private mode: the own values are just not remembered.
    }
  }

  /**
   * "Weitere Teile aus diesem Blech": the areas a job cut (its contour boxes, see cutAreas) are
   * locked on the sheet, with the clearance as safety distance. `fromSheet`: the job is the sheet
   * as it stands, so its parts are the ones cut: they leave the list (returned, to put them back)
   * and their outlines are drawn faintly in the areas. Otherwise only parts whose middle lies in a
   * new area leave it: they would sit on cut metal.
   */
  markCut(contours: Box[], at: number, fromSheet: boolean): { areas: number; removed: Removed[] } {
    // Within the sheet's box: the safety distance does not reach past its edge.
    const { w, h } = this.sheet;
    const areas: UsedArea[] = cutAreas(contours, this.room.gap)
      .map((b) => ({ minX: Math.max(0, b.minX), minY: Math.max(0, b.minY), maxX: Math.min(w, b.maxX), maxY: Math.min(h, b.maxY), at }))
      .filter((b) => b.maxX > b.minX && b.maxY > b.minY);
    const cut = this.parts.filter((p) => {
      const b = this.boxes.get(p.id);
      return this.placed.has(p.id) && (fromSheet || (!!b && areas.some((a) => centreIn(b, a))));
    });
    for (const a of areas) {
      const inArea = cut.filter((p) => {
        const b = this.boxes.get(p.id);
        return !!b && centreIn(b, a);
      });
      const d = inArea.map((p) => shapePath(this.placed.get(p.id)!)).join(' ');
      if (d) a.d = d;
    }
    const all = $state.snapshot(this.parts);
    const removed: Removed[] = [];
    all.forEach((part, index) => {
      if (cut.some((p) => p.id === part.id)) removed.push({ part, index, after: all[index - 1]?.id ?? null, next: all[index + 1]?.id ?? null });
    });
    this.parts = this.parts.filter((p) => !removed.some((r) => r.part.id === p.id));
    if (this.selected !== null && removed.some((r) => r.part.id === this.selected)) this.selected = null;
    this.used = [...this.used, ...areas];
    if (removed.length) this.again = removed;
    this.save();
    return { areas: areas.length, removed };
  }

  /**
   * "Dieselben noch einmal": the parts the last cut took off come back, arranged beside the locked
   * areas. Returns how many did not fit.
   */
  placeAgain(): number {
    const removed = this.again;
    if (!removed.length) return 0;
    this.again = [];
    this.restore(removed);
    return this.arrange();
  }

  /** A test hole for the laser offset (11.9) locks its area; returns it for undo. */
  lockProbe(box: Box, at: number): UsedArea {
    const area: UsedArea = { ...box, at, probe: true };
    this.used = [...this.used, area];
    this.save();
    return area;
  }

  /** A tap on a locked area frees it (parts fell out, or a mistake); returns it for undo. */
  freeUsed(index: number): UsedArea | null {
    const a = this.used[index];
    if (!a) return null;
    this.used = this.used.filter((_, i) => i !== index);
    this.save();
    return $state.snapshot(a);
  }

  /** Frees every locked area; returns them for undo. */
  freeAllUsed(): UsedArea[] {
    const all = $state.snapshot(this.used);
    this.used = [];
    this.save();
    return all;
  }

  /** Undo of freeing: the areas are locked again. */
  restoreUsed(areas: UsedArea[]) {
    this.used = [...this.used, ...areas.filter((a) => !this.used.some((u) => u.minX === a.minX && u.minY === a.minY && u.maxX === a.maxX && u.maxY === a.maxY))];
    this.save();
  }

  setSheet(s: Partial<Sheet>) {
    this.sheet = { ...this.sheet, ...s };
    this.save();
  }

  /**
   * The sheet becomes the free shape `outline` (sheet coordinates, from 0 at the lower left of
   * its box), or a rectangle again (`null`, with `size` or the box it had).
   */
  setShape(outline: [number, number][] | null, size?: { w: number; h: number }) {
    const rest: Sheet = { w: this.sheet.w, h: this.sheet.h, margin: this.sheet.margin, gap: this.sheet.gap };
    if (!outline) {
      this.sheet = { ...rest, ...size };
    } else {
      const w = Math.max(...outline.map((p) => p[0]));
      const h = Math.max(...outline.map((p) => p[1]));
      this.sheet = { ...rest, w: Math.ceil(w), h: Math.ceil(h), outline };
    }
    this.save();
  }

  /**
   * Parts put on the sheet while a hole pattern is the job of Schneiden: the sheet is the job
   * again, so what Schneiden shows and what goes to the machine stay the same.
   */
  #dropHoles() {
    if (!this.holes) return;
    this.#replaced = this.holes;
    this.holes = null;
  }

  /** The hole pattern the last add replaced (once): the notice offers it back. */
  takeReplaced(): HolePattern | null {
    const r = this.#replaced;
    this.#replaced = null;
    return r;
  }

  /** A hole pattern becomes the job of Schneiden (6b), or the sheet again (null). */
  setHoles(p: HolePattern | null) {
    this.holes = p;
    this.save();
  }

  setOptions(o: Partial<CamOptions>) {
    const machine = CAM_KEYS.filter((k) => o[k] !== undefined && o[k] !== this.options[k]);
    if (machine.length) {
      profiles.update((p) => {
        for (const k of machine) p.equipment[k] = o[k]!;
      });
    }
    this.#options = { ...this.#options, ...o };
    this.save();
  }

  /**
   * True if the table has an entry for the same material, thickness and nozzle (or cartridge) as
   * `row`; an estimated one gives way.
   */
  taken(row: CutParams, was: CutParams | null): boolean {
    return this.table.some((c) => sameRow(c, row) && !isEstimate(c) && !(was && sameRow(c, was)));
  }

  /** Drops what was changed in the estimated values of the nozzle `key`: they are for its old current. */
  forgetEstimates(key: string) {
    for (const c of this.table) if (cartridgeOf(c) === key && isEstimate(c)) this.#setOverride(cutKey(c), undefined);
  }

  /**
   * Keeps an own row in the machine profile (in place of `was`, when that one was changed) and
   * chooses it. Its values are new: own changes and the "checked" mark of before are gone.
   */
  saveRow(row: CutParams, was: CutParams | null = null) {
    profiles.update((p) => {
      p.plasma.rows = [...p.plasma.rows.filter((r) => !(was && sameRow(r, was))), row];
    });
    this.#setOverride(cutKey(row), undefined);
    if (was) this.#setOverride(cutKey(was), undefined);
    this.setCut(row.torch, row.material, row.thickness, cartridgeOf(row));
  }

  /** Takes an own row out of the machine profile. */
  removeRow(row: CutParams) {
    profiles.update((p) => {
      p.plasma.rows = p.plasma.rows.filter((r) => !sameRow(r, row));
    });
    this.#setOverride(cutKey(row), undefined);
    this.refresh();
  }

  /** The cartridge or nozzle `from` is called `to` now: the operator's values and marks go with it. */
  renameCartridge(from: string, to: string, chosen: boolean) {
    for (const c of this.table.filter((r) => cartridgeOf(r) === to)) {
      const old = this.overrides[cutKey({ ...c, cartridge: from })];
      if (!old) continue;
      this.#setOverride(cutKey(c), old);
      this.#setOverride(cutKey({ ...c, cartridge: from }), undefined);
    }
    if (chosen) this.setCut(this.torch, this.material, this.thickness, to);
  }

  /** After a change of the machine's table: what it no longer has falls back to the nearest entry. */
  refresh() {
    if (this.ready) this.setCut(this.table.some((c) => c.torch === this.torch) ? this.torch : (this.table[0]?.torch ?? OWN_TORCH), this.material, this.thickness, this.cartridge);
  }

  /**
   * Another machine is in use, or its table has another size; `before` is the size it had. A full
   * sheet becomes a full sheet on this one, a larger one shrinks to the table.
   */
  useMachine(before: { w: number; h: number }) {
    this.overrides = readCuts();
    const size = tableSize();
    const { w, h, outline } = this.sheet;
    const full = w === before.w && h === before.h;
    if (!outline) this.sheet = { ...this.sheet, ...(full ? size : { w: Math.min(w, size.w), h: Math.min(h, size.h) }) };
    this.refresh();
    this.save();
  }
}

export const plate = new Plate();
