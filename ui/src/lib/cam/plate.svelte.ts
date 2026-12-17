/**
 * The sheet being prepared: parts with their templates and positions, sheet size, cut data and
 * CAM options. Kept in localStorage so a restart does not lose the layout.
 */
import { contourBox, freeSpot, inside, overlap, type Box } from './layout';
import { templateInfo } from './catalog';
import { sheetFingerprint } from './fingerprint';
import type { CamOptions, CutParams, PlannedJob, Shape, Sheet, Template } from './types';
import { cam, CamError, loadCam } from './wasm';

export interface Part {
  id: number;
  name: string;
  template: Template;
  x: number;
  y: number;
  rot: number;
}

export const DEFAULT_OPTIONS: CamOptions = {
  leadIn: 4,
  leadOut: 2,
  holeFactor: 2.5,
  holeFeedPct: 60,
  overburn: 1.5,
  probeOffset: 1.5,
  safeZ: 15,
  plungeFeed: 500,
  probeFeed: 1000,
};

const KEY = 'kerf.plate';
const DEFAULT_SHEET: Sheet = { w: 1000, h: 1500, margin: 10, gap: 10 };
/** Pierce crater allowance beyond the lead-in and kerf (mm). */
const CRATER = 1.5;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

interface Saved {
  parts: Part[];
  sheet: Sheet;
  torch: string;
  material: string;
  thickness: number;
  options: CamOptions;
}

function read(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
  } catch {
    return {};
  }
}

class Plate {
  /** The WASM core is loaded. */
  ready = $state(false);
  loadError = $state<string | null>(null);
  table = $state<CutParams[]>([]);

  parts = $state<Part[]>([]);
  sheet = $state<Sheet>({ ...DEFAULT_SHEET });
  torch = $state('Maschinenbrenner');
  material = $state('Baustahl');
  thickness = $state(3);
  options = $state<CamOptions>({ ...DEFAULT_OPTIONS });
  selected = $state<number | null>(null);

  #nextId = 1;

  constructor() {
    // Stored data may come from an older version: take only what is complete.
    const s = read();
    if (Array.isArray(s.parts)) {
      let id = 1;
      this.parts = s.parts
        .filter((p) => p && typeof p.template === 'object' && finite(p.x) && finite(p.y))
        .map((p) => ({ ...p, id: id++, name: String(p.name ?? ''), rot: finite(p.rot) ? p.rot : 0 }));
    }
    if (s.sheet) {
      const merged = { ...DEFAULT_SHEET, ...s.sheet };
      this.sheet = Object.values(merged).every(finite) ? merged : { ...DEFAULT_SHEET };
    }
    if (typeof s.torch === 'string') this.torch = s.torch;
    if (typeof s.material === 'string') this.material = s.material;
    if (finite(s.thickness)) this.thickness = s.thickness;
    if (s.options) {
      const merged = { ...DEFAULT_OPTIONS, ...s.options };
      this.options = Object.values(merged).every(finite) ? merged : { ...DEFAULT_OPTIONS };
    }
    this.#nextId = this.parts.length + 1;
  }

  async load() {
    try {
      await loadCam();
      this.table = cam.cutTable();
      this.ready = true;
      // A stored choice the table no longer has falls back to the nearest entry.
      const torch = this.table.some((c) => c.torch === this.torch) ? this.torch : (this.table[0]?.torch ?? this.torch);
      this.setCut(torch, this.material, this.thickness);
    } catch (e) {
      this.loadError = `CAM-Kern nicht geladen: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  save() {
    const s: Saved = {
      parts: this.parts,
      sheet: this.sheet,
      torch: this.torch,
      material: this.material,
      thickness: this.thickness,
      options: this.options,
    };
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      // Private mode: the layout is just not remembered.
    }
  }

  materials = $derived([...new Set(this.table.filter((c) => c.torch === this.torch).map((c) => c.material))]);
  thicknesses = $derived(this.table.filter((c) => c.torch === this.torch && c.material === this.material).map((c) => c.thickness));
  cut = $derived(this.table.find((c) => c.torch === this.torch && c.material === this.material && c.thickness === this.thickness) ?? null);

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

  /** Parts that overlap another one (with the gap) or leave the usable sheet. */
  clashes = $derived.by(() => {
    const bad = new Set<number>();
    const list = [...this.boxes];
    const edge = { ...this.sheet, margin: Math.max(this.sheet.margin, this.clearance) };
    list.forEach(([id, box], i) => {
      if (!inside(box, edge)) bad.add(id);
      for (const [other, b] of list.slice(i + 1)) {
        // The set gap is a recommendation; closer than the clearance is the fault.
        if (overlap(box, b, this.clearance - 1e-6)) {
          bad.add(id);
          bad.add(other);
        }
      }
    });
    return bad;
  });

  /** Why no job can be made, or null. */
  blocker = $derived(
    !this.ready
      ? (this.loadError ?? 'CAM-Kern lädt …')
      : this.parts.length === 0
        ? 'Noch keine Teile auf der Tafel'
        : this.broken.size
          ? 'Ein Teil lässt sich nicht mehr berechnen, bitte entfernen'
          : !this.cut
          ? 'Material und Dicke wählen'
          : this.clashes.size
            ? `Teile zu nah beieinander oder am Rand (mindestens ${String(this.clearance).replace('.', ',')} mm)`
            : null,
  );

  /** Toolpaths and G-code for the current layout. */
  planned = $derived.by((): PlannedJob | { error: string } | null => {
    if (this.blocker || !this.cut) return null;
    try {
      return cam.plan({
        name: this.jobName,
        parts: this.parts.map((p) => ({ shape: cam.shape(p.template), x: p.x, y: p.y, rot: p.rot, name: p.name })),
        cut: this.cut,
        options: this.options,
      });
    } catch (e) {
      return { error: e instanceof CamError ? e.message : String(e) };
    }
  });

  jobName = $derived(`Kerf ${this.material} ${String(this.thickness).replace('.', ',')} mm`);

  /** Key of the current sheet state; a job from the sheet keeps it to notice later changes. */
  fingerprint = $derived(
    sheetFingerprint({
      parts: this.parts,
      sheet: this.sheet,
      torch: this.torch,
      material: this.material,
      thickness: this.thickness,
      options: this.options,
      cut: this.cut,
    }),
  );

  /** Planner warnings (a hole left out …) joined; they must be seen once before the job goes on. */
  warnText = $derived(this.planned && !('error' in this.planned) ? this.planned.warnings.join(' · ') : '');
  /** The warnings the operator confirmed with "Gesehen". */
  warningsSeen = $state('');
  needsAck = $derived(this.warnText !== '' && this.warningsSeen !== this.warnText);

  /** Checks a template; the German reason if it cannot be made. */
  check(t: Template): string | null {
    try {
      cam.shape(t);
      return null;
    } catch (e) {
      return e instanceof CamError ? e.message : String(e);
    }
  }

  /** Puts `count` parts (turned by `rot`) on the first free spots. Returns how many did not fit. */
  add(template: Template, name: string, count: number, rot = 0): number {
    const shape = cam.shape(template);
    const box = contourBox(cam.placed({ shape, x: 0, y: 0, rot, name }).outer);
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const taken: Box[] = [...this.boxes.values()];
    let missing = 0;
    for (let i = 0; i < count; i++) {
      const spot = freeSpot(w, h, taken, this.room);
      if (!spot) {
        missing++;
        continue;
      }
      taken.push({ minX: spot.x, minY: spot.y, maxX: spot.x + w, maxY: spot.y + h });
      const id = this.#nextId++;
      this.parts.push({ id, name: name || (template.kind === 'custom' ? 'Form' : templateInfo(template.kind).name), template, x: spot.x, y: spot.y, rot });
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
  addGroup(items: { template: Template; name: string; x: number; y: number }[], count: number): number {
    if (items.length === 0) return count;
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
      const spot = freeSpot(g.maxX - g.minX, g.maxY - g.minY, taken, this.room);
      if (!spot) {
        missing++;
        continue;
      }
      taken.push({ minX: spot.x, minY: spot.y, maxX: spot.x + g.maxX - g.minX, maxY: spot.y + g.maxY - g.minY });
      items.forEach((i, k) => {
        const id = this.#nextId++;
        const b = boxes[k]!;
        this.parts.push({ id, name: i.name, template: i.template, x: spot.x + b.minX - g.minX, y: spot.y + b.minY - g.minY, rot: 0 });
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
      return this.add($state.snapshot(p.template), p.name, 1, p.rot) === 0;
    } catch {
      return false;
    }
  }

  /** Removes the part; returns it with its place in the list, for undo. */
  remove(id: number): { part: Part; index: number } | null {
    const index = this.parts.findIndex((p) => p.id === id);
    if (index < 0) return null;
    const part = $state.snapshot(this.parts[index]!);
    this.parts.splice(index, 1);
    if (this.selected === id) this.selected = null;
    this.save();
    return { part, index };
  }

  /** Puts a removed part back where it was. */
  restore(r: { part: Part; index: number }) {
    if (this.parts.some((p) => p.id === r.part.id)) return;
    this.parts.splice(Math.min(r.index, this.parts.length), 0, r.part);
    this.selected = r.part.id;
    this.save();
  }

  clear() {
    this.parts = [];
    this.selected = null;
    this.save();
  }

  /** Re-arranges all parts in rows, turning long ones flat. Returns how many did not fit. */
  arrange(): number {
    const parts = this.parts.filter((p) => !this.broken.has(p.id));
    const r = cam.nest(
      parts.map((p) => [cam.shape(p.template), String(p.id)] as [Shape, string]),
      this.room,
      true,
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

  setCut(torch: string, material: string, thickness: number) {
    this.torch = torch;
    const mats = [...new Set(this.table.filter((c) => c.torch === torch).map((c) => c.material))];
    this.material = mats.includes(material) ? material : (mats[0] ?? material);
    const ts = this.table.filter((c) => c.torch === torch && c.material === this.material).map((c) => c.thickness);
    // Keep the thickness if it exists, else the nearest one.
    this.thickness = ts.length ? ts.reduce((a, b) => (Math.abs(b - thickness) < Math.abs(a - thickness) ? b : a)) : thickness;
    this.save();
  }

  setSheet(s: Partial<Sheet>) {
    this.sheet = { ...this.sheet, ...s };
    this.save();
  }

  setOptions(o: Partial<CamOptions>) {
    this.options = { ...this.options, ...o };
    this.save();
  }
}

export const plate = new Plate();
