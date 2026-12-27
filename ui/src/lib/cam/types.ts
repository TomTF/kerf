/** Mirrors of the kerf-cam types (crates/kerf-cam), as JSON crosses the WASM boundary. */
import type { Lang } from '../i18n/languages';

/** Bulge: 0 = line to the next vertex, else tan(sweep / 4), positive counter-clockwise. */
export interface Vertex {
  x: number;
  y: number;
  b: number;
}

export interface Contour {
  verts: Vertex[];
}

export interface Shape {
  outer: Contour;
  holes: Contour[];
}

export interface Placement {
  shape: Shape;
  x: number;
  y: number;
  rot: number;
  name: string;
}

export interface CutParams {
  /** 'Maschinenbrenner' or 'Handbrenner'. */
  torch: string;
  /** 'Standard' (45 A cartridge), 'FineCut' or 'FineCut langsam'. */
  cartridge: string;
  material: string;
  thickness: number;
  current: number;
  feed: number;
  pierceHeight: number;
  pierceDelay: number;
  cutHeight: number;
  kerf: number;
  volts: number;
  checked: boolean;
  /** Too thick to pierce (chart: "Edge Start"): the cut has to start at the sheet edge. */
  edgeStart?: boolean;
}

export interface CamOptions {
  leadIn: number;
  leadOut: number;
  holeFactor: number;
  holeFeedPct: number;
  overburn: number;
  probeOffset: number;
  safeZ: number;
  /** Height above the sheet the probe starts from (mm), at least 3. */
  probeStart: number;
  plungeFeed: number;
  probeFeed: number;
  /** Air between a part already cut and the torch's edge on a rapid (mm, M13); 0: straight rapids. */
  rapidClearance: number;
  /** Radius of the torch with its holder (mm), a machine value: rapids keep the air plus this. */
  torchRadius: number;
  /** Distance of the table slats (mm), a machine value: a hole wider than this counts as a part for rapids. */
  slatSpacing: number;
  /**
   * The machine the job is for (profile/): its rates set feed and time, its THC the M62/M63.
   * Set per plan, never stored here. Missing: the machine Kerf was built for.
   */
  machine?: { rateXy: number; rateZ: number; accelXy: number; accelZ: number; junctionDeviation: number; thc: boolean; thcOutput: number };
  /**
   * Language of the G-code comments, plan warnings, default part names and errors. Not stored
   * with the other options and not part of the sheet's fingerprint: a switch changes no job.
   */
  lang?: Lang;
  /**
   * A hole pattern ("Nur Löcher"): only the holes are cut, the outline stands for the drawing's
   * extent. Set for that one plan, never stored.
   */
  holesOnly?: boolean;
  /**
   * For a sheet too thick to pierce (`CutParams.edgeStart`): the sheet's outline (sheet
   * coordinates), so the outlines can start at its edge; how holes are cut; and the areas cut
   * before, which a lead from the edge must not cross. Set per plan, never stored here.
   */
  sheet?: [number, number][];
  edgeHoles?: EdgeHoles;
  avoid?: [number, number, number, number][];
  /** Places on bend lines to be marked before the cut (sheet coordinates); the program only lists them. Set per plan. */
  bendPoints?: [number, number][];
  /** Middles of holes to be drilled later, marked before the cut the same way. */
  markPoints?: [number, number][];
}

/** Holes in a sheet too thick to pierce: from drilled start holes, or not cut (outline only). */
export type EdgeHoles = 'drill' | 'skip';

/** Diameter of a start hole drilled before the job (mm), as the planner takes it. */
export const DRILL_DIAMETER = 8;

export type PathKind = 'outer' | 'hole' | 'smallHole';

export interface Toolpath {
  part: number;
  kind: PathKind;
  pierce: [number, number];
  leadIn: Vertex[];
  path: Contour;
  leadOut: Vertex[];
  feed: number;
  thc: boolean;
  /** How the cut starts; absent: a pierce. `edge`: over the sheet edge, `drill`: over a start hole. */
  start?: 'edge' | 'drill';
  /** Where the sheet is probed before an edge or start-hole start. */
  probe?: [number, number];
  /** The rapid to this path goes through these points, around parts already cut (M13). */
  via?: [number, number][];
  /** With `via`: the path (index in the job) the rapid goes around. */
  around?: number;
}

export interface PlannedJob {
  gcode: string;
  toolpaths: Toolpath[];
  warnings: string[];
}

export interface Sheet {
  w: number;
  h: number;
  margin: number;
  gap: number;
  /**
   * A sheet of free shape (measured at the machine, Design-Konzept 4a): its polygon in sheet
   * coordinates, inside 0…w × 0…h, the zero at the lower left of its box. Absent for a rectangle.
   */
  outline?: [number, number][];
}

export type Template =
  | { kind: 'rect'; w: number; h: number; r: number }
  | { kind: 'circle'; d: number }
  | { kind: 'ring'; d: number; dIn: number }
  | { kind: 'flange'; d: number; dIn: number; n: number; pcd: number; holeD: number }
  | { kind: 'holePlate'; w: number; h: number; r: number; holeD: number; inset: number; nx: number; ny: number }
  | { kind: 'slot'; l: number; w: number }
  | { kind: 'gusset'; a: number; b: number; c: number }
  | { kind: 'angle'; a: number; b: number; t: number }
  /** A drawn or imported shape (DXF, SVG), or a bent sheet laid flat, which knows its bends. */
  | { kind: 'custom'; shape: Shape; bent?: BentInfo; /** Middles of holes that are only marked, to be drilled later. */ marks?: [number, number][] };

/** The built-in templates (not imported shapes). */
export type TemplateKind = Exclude<Template['kind'], 'custom'>;

export interface ImportedPart {
  /** Moved so its box starts at (0, 0). */
  shape: Shape;
  /** Where it was in the drawing. */
  x: number;
  y: number;
  /** Holes whose outline is open in the drawing: they are not cut. Absent: none. */
  missing?: number;
}

/** A place in a drawing to look at: an end that meets no other, or a line that belongs to no shape. */
export interface Spot {
  /** Its number, the same whatever is repaired. */
  id: number;
  kind: 'gap' | 'over' | 'line' | 'run';
  /** `auto`: with one button for all; `single`: only one by one, it may be meant. */
  fix: 'auto' | 'single' | 'none';
  state: 'open' | 'done' | 'left';
  /** What there is once its outline is closed. */
  closes: 'hole' | 'part' | null;
  /** The gap, how far the line reaches over, or the length of the open line (mm). */
  size: number;
  x: number;
  y: number;
  /** Lines (open, first to last vertex) the repair adds, and those it cuts off. */
  add: Contour[];
  cut: Contour[];
}

/** What a drawing holds besides its parts (kerf-cam, ends.rs). */
export interface DrawingRest {
  /** What was put right without asking. */
  notes: string[];
  spots: Spot[];
  /** Lines that are not cut, open from the first to the last vertex. */
  lines: Contour[];
  /** How many of `lines`, from the first on, belong to no shape. */
  loose: number;
  /** Outlines within an open one: neither parts nor holes until it is closed. */
  stranded: Contour[];
  /** Outlines still open that would be parts. */
  missingParts: number;
}

/** What to do with the spots, by their numbers. */
export interface SpotChoice {
  repair: number[];
  leave: number[];
}

/** Parts read from a drawing, a sketch or a text. */
export interface Import {
  parts: ImportedPart[];
  warnings: string[];
  unit: string;
}

export interface DxfImport extends Import, DrawingRest {
  /** The file states its unit; if not, `unit` is what the operator chose. */
  unitStated: boolean;
}

export interface SvgImport extends Import, DrawingRest {
  /** The file states its size in mm, cm, inches or points. */
  sized: boolean;
  /** Without a real size: the scale that takes the numbers in the file as mm. */
  mmScale: number | null;
}

/** Where a face of a part looks. */
export type Side = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' | 'slanted';

/** One thing that can be cut of a part of a model, wherever it comes from (kerf-cam, solid.rs). */
export interface Cut {
  /** `flat`, `unfold` (a bent sheet laid flat by Kerf), `face:` with its id, `view:` with `top`, `front` or `side`; of a sketch `sketch:` with its number. */
  key: string;
  side: Side | null;
  shape: Shape;
  /** Of the sheet it is for (mm); null if the part does not say. */
  thickness: number | null;
  /** Of an outline: how deep the whole part is behind it (mm). */
  depth: number | null;
  /** Of `unfold`, with the K factors and marks of the operator (models/bending.svelte.ts). */
  bent?: BentInfo;
}

/** The triangles of a part (kerf-cam, mesh.rs), counter-clockwise from outside; read by models/solid-picture.ts. */
export interface PartMesh {
  /** Three 32-bit floats a corner (mm), base64. */
  points: string;
  /** Three 32-bit numbers of corners a triangle, base64. */
  corners: string;
  /** How many triangles there are up to the end of each face. */
  ends: number[];
  faces: string[];
}

/** Places marked on the bend lines: notches at the rim, dots, or nothing. */
export type BendMark = 'none' | 'notches' | 'dots';

/** A bend line in a flat sheet (kerf-cam, unfold.rs). */
export interface BendLine {
  /** Its pieces from end to end; more than one where an opening breaks it. */
  parts: [[number, number], [number, number]][];
  /** Of the strip that is bent (mm). */
  width: number;
  /** Degrees from flat. */
  angle: number;
  /** Inside (mm). */
  radius: number;
  /** The model has a sharp edge there, the radius is only taken for it; missing in parts kept earlier. */
  sharp?: boolean;
  /** Towards the eye, as the sheet lies on the table. */
  up: boolean;
  /** It has the notch or dot that was asked for. */
  marked: boolean;
}

/** Distances over the bend lines of one direction (mm). */
export interface BendChain {
  /** Rim, bend lines, rim; empty: no bend line in this direction. */
  at: number[];
  /** The sides of the bent part, each measured outside; empty: they do not follow each other. */
  legs: number[];
}

/** A bent sheet laid flat, as `cam.unfold` answers. */
export interface FlatSheet {
  shape: Shape;
  bends: BendLine[];
  dots: [number, number][];
  across: BendChain;
  up: BendChain;
}

/** Where a K factor came from. */
export type KFrom = 'estimated' | 'typed' | 'measured';

/** What a flat sheet knows of its bends, kept with the part. */
export interface BentInfo extends Omit<FlatSheet, 'shape'> {
  mark: BendMark;
  /** For each inner radius the K it was laid flat with. */
  k: { r: number; k: number; from: KFrom }[];
}

/** A bent sheet taken apart by the core, to lay it flat with any K. */
export interface BentSheet {
  thickness: number;
  /** Its inner radii (mm) with an estimated K each. `sharp`: drawn as a sharp edge, the radius is only taken for it. */
  radii: { r: number; k: number; sharp: boolean }[];
  /** Only for the core. */
  sides: unknown;
}

export interface StudioPart {
  id: string;
  name: string;
  /** `bent`: a sheet with its flat form, from its source or worked out; `solid`: anything else, of which a face or the outline is cut. */
  kind: 'flat' | 'bent' | 'solid';
  /** Faces first, the largest at the top, then outlines. */
  cuts: Cut[];
  /** The key of the one to begin with. */
  proposed: string | null;
  notes: ('pockets' | 'slanted' | 'unread' | 'noPattern' | 'bentUneven' | 'bentClosed' | 'bentOverlap' | 'bentRelief' | 'bentCurved')[];
  /** With a cut `unfold`. */
  bent: BentSheet | null;
  mesh: PartMesh | null;
}

/** A sketch of a Part Studio (kerf-cam, sketches.rs). */
export interface StudioSketch {
  id: string;
  name: string;
  parts: ImportedPart[];
  /** What does not close, each open from its first to its last vertex. */
  lines: Contour[];
  /** Curves Kerf cannot read. */
  unread: number;
  /** The sketch as a drawing, if something is open. */
  dxf?: string;
}

/** A sketch segment from `a` to `z`; `b` is the bulge (0 = line). */
export interface SketchSeg {
  a: [number, number];
  z: [number, number];
  b: number;
}

export interface TextOptions {
  text: string;
  /** Height of capital letters (mm). */
  height: number;
  /** Extra space between letters (mm). */
  spacing: number;
  /** Letters as single parts, or a sign plate with the text cut out. */
  mode: 'letters' | 'plate';
  /** Plate: material around the text (mm). */
  margin: number;
  /** Plate: corner radius (mm). */
  radius: number;
  /** Plate: width of the bridges that hold inner forms (mm). */
  bridge: number;
}
