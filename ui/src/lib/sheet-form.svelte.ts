/**
 * The free sheet shape at the machine (Design-Konzept 4a, M9, M9b, M9c, M9d, S4): the choice
 * Rechteck · Freie Form of the step "Blech", the points traced with the laser crosshair, closing,
 * "Form übernehmen" (the X/Y zero goes on the shape's lower left box corner and Schneiden takes the
 * shape as its sheet), the check at point 1 for a shape taken before the last homing, the laser's
 * offset to the torch, and for a G-code file that does not fit the search for a place.
 * The shape and the laser offset are kept (store/kept) like the sheet in Schneiden.
 */
import { CRATER, plate } from './cam/plate.svelte';
import { m } from './i18n/i18n.svelte';
import { findFit, contoursOutside, contourSegments, place, type Fit } from './job/fit';
import { job } from './job/job.svelte';
import { readProgram } from './job/program';
import { jogBlock } from './jog';
import { machine } from './machine.svelte';
import { notice } from './notice.svelte';
import { phase } from './phase-state.svelte';
import {
  bounds,
  closesAt,
  closingCrossing,
  DEFAULT_MARGIN,
  insetPolygon,
  insideMargin,
  laserPoint,
  lastLineCrossing,
  moveToLines,
  probeSpot,
  repeatsLast,
  sheetCutMargin,
  shapeProblem,
  SMALL_MARGIN,
  type Crossing,
  type Pt,
} from './sheet-shape';
import { hasLaser } from './machine-limits';
import { profiles } from './profile/profile.svelte';
import { zeroing } from './zeroing.svelte';
import { kept } from './store/kept';

const KEY = 'kerf.form';
/** Measured at the machine, so kept per machine profile. */
const laserKey = () => profiles.key('kerf.laser');
const laserMetaKey = () => profiles.key('kerf.laser.meta');
const LASER_USE_KEY = 'kerf.laser.use';

/** What goes onto the corner, or round the outline: the laser crosshair or the torch (Optionen). */
export type Pointer = 'laser' | 'torch';
/** The torch counts as on point 1 within this (mm). */
const ON_POINT = 0.5;
/** The probe spot keeps this far from the job's cuts (mm). */
const PROBE_KEEP = 15;

export type SheetMode = 'rect' | 'free';

/** A shape taken: when, and after which homing (a newer homing wants point 1 checked). */
interface Taken {
  at: number;
  /** `machine.homedAt` when taken or checked; null: never checked on this machine (reused, S4). */
  homedAt: number | null;
  /** The laser offset changed since: point 1 is looked at again (the zero stays). */
  recheck?: boolean;
}

interface Saved {
  mode: SheetMode;
  points: Pt[];
  closed: boolean;
  margin: number;
  taken: Taken | null;
  /** The last shape taken, for "Zuletzt gemessene Form" (S4). */
  last: { points: Pt[]; at: number } | null;
  /** The rectangle Schneiden had before a shape took its place. */
  rect: { w: number; h: number } | null;
  /** The laser offset the points were traced with. */
  tracedWith: Offset | null;
}

type Offset = { x: number; y: number };
/**
 * What is known about the laser offset (11.9): when it was entered, when and for which sheet
 * thickness a test hole checked it. Null times: not known (entered before Kerf noted them) or
 * never checked.
 */
export interface LaserMeta {
  at: number | null;
  checkedAt: number | null;
  thickness: number | null;
}
const sameOffset = (a: Offset, b: Offset) => a.x === b.x && a.y === b.y;
/** Where the surface was probed (machine X/Y) and the Z zero it gave (machine.zero.z). */
interface Probed {
  at: Pt;
  z: number | null;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPts = (v: unknown): v is Pt[] => Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 2 && p.every(finite));

function read<T>(key: string): Partial<T> {
  try {
    const raw = JSON.parse(kept.getItem(key) ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<T>) : {};
  } catch {
    return {};
  }
}

function write(key: string, value: unknown) {
  try {
    kept.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode: just not remembered.
  }
}

/** The sheet in Schneiden: the shape from its box corner, in sheet coordinates. */
export function sheetOutline(points: readonly Pt[]): [number, number][] {
  const b = bounds(points);
  return points.map((p) => [round(p[0] - b.minX), round(p[1] - b.minY)]);
}

const round = (v: number) => Math.round(v * 100) / 100;

class SheetForm {
  mode = $state<SheetMode>('rect');
  /** The points in machine X/Y, where the laser crosshair stood. */
  points = $state<Pt[]>([]);
  closed = $state(false);
  margin = $state(DEFAULT_MARGIN);
  taken = $state<Taken | null>(null);
  last = $state<Saved['last']>(null);
  rect = $state<Saved['rect']>(null);
  /** The laser crosshair's offset to the torch (mm): a point is the torch position plus it. */
  #laser = $state({ x: 0, y: 0 });
  /** The offset in use: none on a machine without a laser crosshair, whatever was entered once. */
  laser = $derived(hasLaser() ? this.#laser : { x: 0, y: 0 });
  /** The laser offset the points were traced with; null without points. */
  tracedWith = $state<Offset | null>(null);
  laserMeta = $state<LaserMeta>({ at: null, checkedAt: null, thickness: null });
  /** Where the surface was probed last and the Z zero that gave; null: not since Kerf knows. */
  probedAt = $state<Probed | null>(null);
  /** "Im Bild wählen": the points in the picture can be tapped (M9c). */
  picking = $state(false);
  /** The point tapped in the picture (its index): "Hinfahren" and "Löschen" are offered. */
  picked = $state<number | null>(null);
  /** What "Passende Lage suchen" found, and for which file. */
  #fit = $state<{ fit: Fit; text: string } | null>(null);
  /** What "Passende Lage suchen" found for the loaded file; null before (or after a change). */
  fit = $derived(this.#fit && this.#fit.text === job.text ? this.#fit.fit : null);
  /** The place found, as the file's cuts would lie there (machine X/Y), for the picture; null without one. */
  ghost = $derived.by((): [Pt, Pt][] | null => {
    const f = this.fit;
    if (f?.kind !== 'fits' || !job.text) return null;
    const on = (p: Pt) => place(p, f.rot, f.zero);
    return [...contourSegments(readProgram(job.text)).values()].flat().map(([a, b]) => [on(a), on(b)] as [Pt, Pt]);
  });
  /** The question before the traced points go ("Neu abfahren", to Rechteck): what follows a yes. */
  asking = $state<'again' | 'rect' | null>(null);

  constructor() {
    const s = read<Saved>(KEY);
    if (s.mode === 'free') this.mode = 'free';
    if (isPts(s.points)) this.points = s.points;
    this.closed = s.closed === true && this.points.length >= 3;
    if (finite(s.margin) && s.margin >= 0 && s.margin <= 50) this.margin = s.margin;
    if (s.taken && finite(s.taken.at) && this.closed)
      this.taken = { at: s.taken.at, homedAt: finite(s.taken.homedAt) ? s.taken.homedAt : null, recheck: s.taken.recheck === true };
    if (s.last && isPts(s.last.points) && s.last.points.length >= 3 && finite(s.last.at)) this.last = s.last;
    if (s.rect && finite(s.rect.w) && finite(s.rect.h)) this.rect = s.rect;
    if (s.tracedWith && finite(s.tracedWith.x) && finite(s.tracedWith.y)) this.tracedWith = { x: s.tracedWith.x, y: s.tracedWith.y };
    this.#readLaser();
    const use = read<{ corner?: unknown; trace?: unknown }>(LASER_USE_KEY);
    if (use.corner === 'torch') this.cornerBy = 'torch';
    if (use.trace === 'torch') this.traceBy = 'torch';
  }

  #readLaser() {
    const l = read<{ x: number; y: number }>(laserKey());
    this.#laser = finite(l.x) && finite(l.y) ? { x: l.x, y: l.y } : { x: 0, y: 0 };
    const lm = read<LaserMeta>(laserMetaKey());
    const time = (v: unknown) => (finite(v) ? v : null);
    this.laserMeta = { at: time(lm.at), checkedAt: time(lm.checkedAt), thickness: time(lm.thickness) };
  }

  /**
   * Another machine profile is in use: its own laser offset holds, and a shape traced on the other
   * machine is checked at point 1 before it counts.
   */
  useMachine() {
    this.#readLaser();
    if (this.taken) this.taken = { ...this.taken, recheck: true };
    this.#save();
  }

  /** Optionen: laser crosshair or torch for the corner and for "Umriss abfahren"; kept. */
  setPointer(what: 'corner' | 'trace', by: Pointer) {
    if (what === 'corner') this.cornerBy = by;
    else this.traceBy = by;
    write(LASER_USE_KEY, { corner: this.cornerBy, trace: this.traceBy });
  }

  #save() {
    const s: Saved = {
      mode: this.mode,
      points: this.points,
      closed: this.closed,
      margin: this.margin,
      taken: this.taken,
      last: this.last,
      rect: this.rect,
      tracedWith: this.tracedWith,
    };
    write(KEY, s);
  }

  free = $derived(this.mode === 'free');
  /** A laser crosshair sits on the torch (its offset is entered). */
  laserSet = $derived(this.laser.x !== 0 || this.laser.y !== 0);
  /** Optionen: the corner is found with the laser crosshair or the torch. */
  cornerBy = $state<Pointer>('laser');
  /** Optionen: "Umriss abfahren" takes the laser crosshair or the torch round the outline. */
  traceBy = $state<Pointer>('laser');
  /** The corner (and Ausrichten's points) are found with the laser crosshair. */
  cornerWithLaser = $derived(this.laserSet && this.cornerBy === 'laser');
  /** "Umriss abfahren" takes the laser crosshair round the outline. */
  traceWithLaser = $derived(this.laserSet && this.traceBy === 'laser');
  /** Where the laser crosshair points now; null without a position. */
  here = $derived.by((): Pt | null => {
    const p = machine.status?.mpos;
    return p && !machine.stale ? laserPoint(p, this.laser) : null;
  });
  /** A line that crosses another (M9c): the last one, or the closing one once closed. */
  crossing = $derived.by((): Crossing | null => lastLineCrossing(this.points) ?? (this.closed ? closingCrossing(this.points) : null));
  /** The shape is closed and makes a sheet. */
  valid = $derived(this.closed && shapeProblem(this.points) === null);
  /** The margin line inside the edge; null while open or when the margin eats the shape. */
  inner = $derived(this.valid ? insetPolygon(this.points, this.margin) : null);
  /** Taken before the last homing, reused, or the laser offset changed: point 1 waits to be checked. */
  check = $derived(this.taken !== null && (this.taken.homedAt === null || this.taken.homedAt !== machine.homedAt || this.taken.recheck === true));
  /** The laser crosshair stands on point 1. */
  onPoint1 = $derived.by(() => {
    const p = this.points[0];
    return !!p && !!this.here && Math.hypot(this.here[0] - p[0], this.here[1] - p[1]) <= ON_POINT;
  });
  /** Why the torch may not be jogged, zeroed or moved now; null when it may. */
  #jog = $derived(jogBlock({ connected: machine.link === 'connected', stale: machine.stale, run: job.run, state: machine.status?.state.kind }));
  /**
   * Why Kerf may not move the torch to a point now; null when it may. G53 moves need the homing:
   * unlocked without it, machine X/Y are not where the shape was traced.
   */
  moveBlock = $derived(this.#jog ?? (!machine.homed ? m().machine.block.homeFirst : null));
  /** A point is read at standstill only: while a jog still runs the position is not the one shown. */
  #still = $derived(machine.status?.state.kind === 'idle' ? null : m().machine.form.stillMoving);
  /** The laser offset changed since the points were traced: they do not fit together. */
  laserChanged = $derived(this.points.length > 0 && !this.taken && !!this.tracedWith && !sameOffset(this.tracedWith, this.laser));
  /** Why "Punkt N hier" is locked; null when it can be tapped. */
  pointBlock = $derived(
    this.moveBlock ?? this.#still ?? (this.laserChanged ? m().machine.form.laserChanged : this.crossing ? m().machine.form.crossFirst : null),
  );
  /** Why "Form schließen" is locked; null when it can be tapped. */
  closeBlock = $derived(this.points.length < 3 ? m().machine.form.minPoints : this.crossing ? m().machine.form.crossFirst : null);
  /** Why taking the shape is locked (a zero is set); null when it can be done. */
  takeBlock = $derived(
    this.#jog ?? phase.cornerLock ?? (machine.offsetPending ? m().jobPanel.hint.zeroPending : this.laserChanged ? m().machine.form.laserChanged : null),
  );
  /**
   * Why "Punkt 1 stimmt" is locked. After a new homing the zero stays (G54 survives it), so only
   * the look at point 1 is asked, also while a rest job locks the zero; a shape reused from
   * Schneiden has no zero yet, so that takes it.
   */
  confirmBlock = $derived(
    this.moveBlock ?? this.#still ?? (this.taken?.homedAt === null ? this.takeBlock : null) ?? (this.onPoint1 ? null : m().machine.form.notOnPoint1),
  );
  /** "Neu abfahren", "Anderes Blech", "Neues Blech …": not while the zero is locked (rest job). */
  againBlock = $derived(phase.zeroLock);

  /** The first pierce of the job, in machine X/Y; null without a job or zero. */
  #firstPierce = $derived.by((): Pt | null => {
    const wco = machine.status?.wco;
    const at = job.program?.marks.find((k) => k.kind === 'pierce')?.at;
    return wco && at ? [at[0] + wco.x, at[1] + wco.y] : null;
  });
  /** The job's cuts in machine X/Y; empty without a job or zero. */
  #jobSegs = $derived.by((): [Pt, Pt][] => {
    const wco = machine.status?.wco;
    if (!job.program || !wco) return [];
    const at = (p: Pt): Pt => [p[0] + wco.x, p[1] + wco.y];
    return [...contourSegments(job.program).values()].flat().map(([a, b]) => [at(a), at(b)] as [Pt, Pt]);
  });
  /** Where Kerf probes the surface: inside the shape and margin, off the cuts, near the first part (M9b). */
  probeSpot = $derived(this.valid ? probeSpot(this.points, this.margin, this.#firstPierce, this.#jobSegs, PROBE_KEEP) : null);
  /** The torch stands inside the shape and margin, so it can probe here. */
  torchInside = $derived.by(() => {
    const p = machine.status?.mpos;
    return !!p && this.valid && insideMargin([p.x, p.y], this.points, this.margin);
  });
  /** The Z zero now is the one probed inside the shape and margin. */
  probeInside = $derived(
    !!this.probedAt && this.probedAt.z === machine.zero.z && this.valid && insideMargin(this.probedAt.at, this.points, this.margin),
  );

  /**
   * How near the cuts may come to the edge. A Kerf sheet job keeps its parts out of the margin,
   * their lead-ins and kerf reach into it (sheetCutMargin); a file's cuts keep the whole margin.
   */
  #cutMargin = $derived(
    job.origin?.kind === 'sheet'
      ? sheetCutMargin({ margin: this.margin, clearance: plate.clearance, leadIn: plate.options.leadIn, kerf: plate.cut?.kerf ?? 1.5, crater: CRATER })
      : this.margin,
  );
  /**
   * Contours of the loaded job that reach over the margin, with the zero where it is now; null
   * while the shape is not taken or there is no job or zero.
   */
  outside = $derived.by((): number[] | null => {
    const wco = machine.status?.wco;
    if (!this.free || !this.taken || !this.valid || !job.program || !wco) return null;
    return contoursOutside(job.program, 0, [wco.x, wco.y], this.points, this.#cutMargin);
  });
  /** Parts over the margin as Schneiden counts them, for a job from the sheet; else the contours. */
  outsideCount = $derived.by(() => {
    if (!this.outside?.length) return 0;
    if (job.origin?.kind === 'sheet') {
      const f = plate.layoutFaults;
      const parts = new Set([...f.beyond, ...f.edge]).size;
      if (parts) return parts;
    }
    return this.outside.length;
  });

  /** The job on the shape, for the picture: its contours in machine X/Y, those over the margin marked. */
  jobPicture = $derived.by((): { segs: [Pt, Pt][]; out: boolean }[] | null => {
    const wco = machine.status?.wco;
    if (!this.taken || this.check || !job.program || !wco) return null;
    const out = new Set(this.outside ?? []);
    const at = (p: Pt): Pt => [p[0] + wco.x, p[1] + wco.y];
    return [...contourSegments(job.program)].map(([i, segs]) => ({ segs: segs.map(([a, b]) => [at(a), at(b)] as [Pt, Pt]), out: out.has(i) }));
  });

  #changed() {
    this.#fit = null;
    this.#save();
  }

  /** Rechteck · Freie Form. Leaving traced points asks first (rule 7). */
  setMode(mode: SheetMode) {
    if (mode === this.mode) return;
    if (mode === 'rect' && this.points.length) {
      this.asking = 'rect';
      return;
    }
    this.mode = mode;
    this.#changed();
  }

  /** "Neu abfahren", "Anderes Blech": asks first while there are points. */
  again() {
    if (this.points.length && !this.againBlock) this.asking = 'again';
  }

  /** The answer to the question: yes drops the points (and the shape in Schneiden). */
  answer(yes: boolean) {
    const what = this.asking;
    this.asking = null;
    if (!yes || !what) return;
    this.#drop();
    if (what === 'rect') this.mode = 'rect';
    this.#changed();
  }

  #drop() {
    this.points = [];
    this.closed = false;
    this.taken = null;
    this.tracedWith = null;
    this.#unpick();
    if (plate.sheet.outline) plate.setShape(null, this.rect ?? undefined);
  }

  /**
   * "Punkt N hier": the crosshair's X/Y (Z stays); back near point 1 it closes the shape. A second
   * tap on the same spot (gloves) adds nothing: a point twice would read as a crossing.
   */
  addPoint() {
    const here = this.here;
    if (!here || this.pointBlock || this.closed || repeatsLast(this.points, here)) return;
    if (closesAt(this.points, here)) {
      this.close();
      return;
    }
    if (!this.points.length) this.tracedWith = { ...this.laser };
    this.points = [...this.points, [round(here[0]), round(here[1])]];
    this.taken = null;
    this.#unpick();
    this.#changed();
  }

  /** "Letzten löschen", "Punkt N löschen": the last point goes, the shape is open again. */
  removeLast() {
    this.removeAt(this.points.length - 1);
  }

  /**
   * "Löschen" on a point tapped in the picture: it goes; a closed shape stays closed while it
   * keeps three points, else it is open again.
   */
  removeAt(i: number) {
    if (i < 0 || i >= this.points.length) return;
    const last = i === this.points.length - 1;
    this.points = this.points.filter((_, k) => k !== i);
    if (last || this.points.length < 3) this.closed = false;
    if (!this.points.length) this.tracedWith = null;
    this.taken = null;
    this.#unpick();
    this.#changed();
  }

  /** "Im Bild wählen": the points in the picture can be tapped; again: they cannot. */
  pick() {
    this.picking = !this.picking;
    this.picked = null;
  }

  /** A point tapped in the picture. */
  choose(i: number) {
    if (i >= 0 && i < this.points.length) this.picked = i;
  }

  #unpick() {
    this.picking = false;
    this.picked = null;
  }

  /** "Form schließen". A closing line that crosses shows as a crossing (M9c). */
  close() {
    if (this.closeBlock) return;
    this.closed = true;
    this.#changed();
  }

  /**
   * "Form übernehmen", and the check at point 1: the X/Y zero on the lower left corner of the
   * shape's box (G10, nothing moves) and Schneiden takes the shape as its sheet.
   */
  async take(): Promise<boolean> {
    if (!this.valid || this.takeBlock) return false;
    const b = bounds(this.points);
    const ok = await zeroing.zero(['x', 'y'], true, { x: b.minX, y: b.minY, rot: 0 });
    if (!ok) return false;
    this.#keep();
    this.tracedWith = { ...this.laser };
    this.taken = { at: Date.now(), homedAt: machine.homedAt };
    this.last = { points: [...this.points], at: this.taken.at };
    this.#changed();
    return true;
  }

  /** Schneiden takes the shape as its sheet, keeping the rectangle it had. */
  #keep() {
    if (!plate.sheet.outline) this.rect = { w: plate.sheet.w, h: plate.sheet.h };
    plate.setSheet({ margin: this.margin });
    plate.setShape(sheetOutline(this.points));
  }

  /**
   * "Punkt 1 stimmt": the laser crosshair stands on point 1. After a new homing the zero is still
   * the shape's (G54 survives the homing), so only the check is noted, and a fit and turn taken
   * before stay; a shape reused from Schneiden gets its zero now (take).
   */
  async confirmPoint1(): Promise<boolean> {
    if (!this.taken || !this.check || this.confirmBlock) return false;
    if (this.taken.homedAt === null) return this.take();
    this.taken = { at: this.taken.at, homedAt: machine.homedAt };
    this.tracedWith = { ...this.laser };
    this.#save();
    return true;
  }

  /** "Zuletzt gemessene Form" (S4): back as taken, but point 1 is checked before it counts. */
  reuseLast() {
    if (!this.last || this.againBlock) return;
    this.mode = 'free';
    this.points = this.last.points.map((p) => [p[0], p[1]]);
    this.closed = true;
    this.tracedWith = { ...this.laser };
    this.taken = { at: this.last.at, homedAt: null };
    this.#keep();
    this.#changed();
  }

  /** "Freie Form" from Schneiden (S4): a new shape to trace at the machine. */
  startFree() {
    if (this.againBlock) return;
    this.mode = 'free';
    this.#drop();
    this.#changed();
  }

  /** A rectangle W × H from Schneiden (S4): its corner is set at the machine. */
  useRect(w: number, h: number) {
    if (this.againBlock) return;
    this.mode = 'rect';
    this.#drop();
    plate.setShape(null, { w, h });
    this.#changed();
  }

  /** "Zu Punkt 1 fahren", "Hinfahren": the torch so the crosshair stands on point `i`, Z lifted first. */
  async goTo(i: number) {
    const p = this.points[i];
    if (!p || this.moveBlock) return;
    await this.#move([p[0] - this.laser.x, p[1] - this.laser.y]);
  }

  /** "Zum Antastpunkt": the torch over the probe spot, Z lifted first. */
  async goToProbe() {
    const p = this.probeSpot;
    if (!p || this.moveBlock) return;
    await this.#move(p);
  }

  async #move(p: Pt) {
    const why = await job.sequence(moveToLines(p), () => m().machine.form.moving);
    if (why) notice.show(why, null, 'warn');
  }

  /** The surface was probed with the torch at `at` (machine X/Y); the Z zero it gave is the one now. */
  probed(at: Pt) {
    this.probedAt = { at, z: machine.zero.z };
  }

  setMargin(mm: number) {
    this.margin = mm;
    if (this.taken) plate.setSheet({ margin: mm });
    this.#changed();
  }

  /**
   * The laser offset. Points traced with another one do not fit to new ones (laserChanged asks
   * to trace again); a taken shape is checked at point 1 again with the new offset, like after a
   * homing: the zero, a fit and its turn stay, so this works with a rest job loaded too.
   */
  setLaser(x: number, y: number, meta?: LaserMeta) {
    const changed = x !== this.laser.x || y !== this.laser.y;
    this.#laser = { x, y };
    write(laserKey(), this.#laser);
    // Typed in: a new value nobody checked yet. A measured one comes with its own facts.
    if (meta || changed) this.laserMeta = meta ?? { at: Date.now(), checkedAt: null, thickness: null };
    write(laserMetaKey(), this.laserMeta);
    if (this.taken && this.tracedWith && !sameOffset(this.tracedWith, this.laser)) {
      this.taken = { ...this.taken, recheck: true };
      this.#save();
    }
  }

  /** "Passende Lage suchen": a turn and a place for the loaded file inside the shape (M9d). */
  findFit() {
    if (!this.valid || !job.text) return;
    const pts = [...contourSegments(readProgram(job.text)).values()].flat().flat();
    const fit = findFit(pts, this.points, this.margin, SMALL_MARGIN, job.rotation);
    this.#fit = fit ? { fit, text: job.text } : null;
  }

  /** "Lage übernehmen": the zero and the turn found; the preview wants a new look then. */
  async applyFit() {
    const f = this.fit;
    if (f?.kind !== 'fits' || this.takeBlock) return;
    const ok = await zeroing.zero(['x', 'y'], true, { x: f.zero[0], y: f.zero[1], rot: f.rot });
    if (!ok) return;
    job.unseePreview();
    this.#fit = null;
  }

  /** "Rand auf 5 mm": only offered when that is enough; the search runs again. */
  smallMargin() {
    this.setMargin(SMALL_MARGIN);
    this.findFit();
  }

  /**
   * Browser preview only: a traced shape without the machine (screenshots, App.svelte); `taken`
   * 'reused' as from "Zuletzt gemessene Form", point 1 still to check.
   */
  preview(points: Pt[], closed: boolean, taken: boolean | 'reused') {
    this.mode = 'free';
    this.points = points;
    this.closed = closed;
    this.taken = null;
    this.tracedWith = { ...this.laser };
    if (taken) {
      this.#keep();
      this.taken = { at: Date.now(), homedAt: taken === 'reused' ? null : machine.homedAt };
      this.last = { points: [...points], at: this.taken.at };
    }
    this.#changed();
  }
}

export const sheetForm = new SheetForm();
