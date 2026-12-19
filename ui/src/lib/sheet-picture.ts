/**
 * The sheet picture of the step "Blech" (Design-Konzept rule 5, M1, M6): the sheet as it lies on
 * the table, the job's outline on it and the front left corner as the zero. X to the right, Y away
 * from the operator (up in the picture). A rotated sheet is drawn turned around its corner, the job
 * turned with it, with the angle against the machine's X axis; the edge measurement adds its two
 * points.
 */
import type { Box } from './job/program';

export interface PictureFacts {
  /** Sheet size (mm). */
  sheet: { w: number; h: number };
  /** Job extent on the sheet, unrotated, relative to the corner (mm); null without a job. */
  job: Box | null;
  /** Sheet rotation (degrees, counter-clockwise). */
  rotation: number;
  /** Distance of point 2 from point 1 along the front edge (mm); null without the edge points. */
  point2: number | null;
  /** Locked areas of earlier jobs (sheet mm, unrotated): drawn as blocks. */
  locked?: readonly Box[];
  /**
   * The part of the sheet to show (sheet mm, the zoom rule of 11.4); the whole sheet when null.
   * Ignored for a turned sheet: its picture shows the angle against the axis, so all of it.
   */
  view?: Box | null;
  /** Picture size, the room kept free around the drawing, and below it for labels (px). */
  size: { w: number; h: number; pad: number; foot: number };
}

export interface Picture {
  /** Polygon points of the sheet, `x,y x,y …` in picture coordinates. */
  sheet: string;
  /** Polygon points of the job's outline; null without a job. */
  job: string | null;
  /** Polygon points of each locked area. */
  locked: string[];
  /** The corner (point 1) in the picture. */
  corner: Pt;
  /** The two short legs along the front and left edge from the corner (an SVG path). */
  legs: string;
  /** Point 2 on the front edge; null without it. */
  point2: Pt | null;
  /**
   * The angle of a turned sheet: the machine's X axis from the corner (a dashed line), the arc
   * from it to the front edge and where its number goes; null for a straight sheet.
   */
  angle: { axis: string; arc: string; label: Pt } | null;
}

type Pt = [number, number];

/** Corners of a box, counter-clockwise from its front left one. */
function corners(b: Box): Pt[] {
  return [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.maxX, b.maxY],
    [b.minX, b.maxY],
  ];
}

export function sheetPicture(f: PictureFacts): Picture {
  const a = (f.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const turned = Math.abs(f.rotation) > 1e-9;
  const turn = ([x, y]: Pt): Pt => [x * cos - y * sin, x * sin + y * cos];
  const sheet = corners({ minX: 0, minY: 0, maxX: f.sheet.w, maxY: f.sheet.h }).map(turn);
  const job = f.job ? corners(f.job).map(turn) : null;
  // The machine's X axis from the corner, as long as the sheet's front edge.
  const axisEnd: Pt = [f.sheet.w * 0.6, 0];
  // Fit the sheet, the job (it may reach beyond the sheet) and the axis line, keeping the aspect.
  const cropped = !turned && f.view ? corners(f.view) : null;
  const all = cropped ?? [...sheet, ...(job ?? []), ...(turned ? [axisEnd] : [])];
  const minX = Math.min(...all.map((p) => p[0]));
  const maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1]));
  const maxY = Math.max(...all.map((p) => p[1]));
  const { w, h, pad, foot } = f.size;
  const s = Math.min((w - 2 * pad) / Math.max(maxX - minX, 1), (h - 2 * pad - foot) / Math.max(maxY - minY, 1));
  // Centred across, the lowest point on the bottom line above the labels.
  const ox = (w - (maxX - minX) * s) / 2;
  const to = ([x, y]: Pt): Pt => [round(ox + (x - minX) * s), round(h - pad - foot - (y - minY) * s)];
  const pts = (list: Pt[]) => list.map((p) => to(p).join(',')).join(' ');
  const corner = to([0, 0]);
  // Legs of 14 % of the shorter sheet side, along the front and the left edge.
  const leg = Math.min(f.sheet.w, f.sheet.h) * 0.14;
  const front = to(turn([leg, 0]));
  const left = to(turn([0, leg]));
  const point2 = f.point2 !== null ? to(turn([Math.min(f.point2, f.sheet.w), 0])) : null;
  return {
    sheet: pts(sheet),
    job: job && pts(job),
    locked: (f.locked ?? []).map((b) => pts(corners(b).map(turn))),
    corner,
    legs: `M${left.join(' ')}L${corner.join(' ')}L${front.join(' ')}`,
    point2,
    angle: turned ? angleMarks(corner, to(axisEnd), f.rotation) : null,
  };
}

/** The dashed X axis, the arc from it to the turned front edge, and the place of its number. */
function angleMarks(corner: Pt, axisEnd: Pt, deg: number): Picture['angle'] {
  const r = Math.max((axisEnd[0] - corner[0]) * 0.55, 12);
  const a = (deg * Math.PI) / 180;
  // Picture Y runs down: a counter-clockwise turn goes up.
  const end: Pt = [round(corner[0] + r * Math.cos(a)), round(corner[1] - r * Math.sin(a))];
  const sweep = deg > 0 ? 0 : 1;
  const mid = a / 2;
  return {
    axis: `M${corner.join(' ')}L${axisEnd.join(' ')}`,
    arc: `M${round(corner[0] + r)} ${corner[1]}A${round(r)} ${round(r)} 0 0 ${sweep} ${end.join(' ')}`,
    label: [round(corner[0] + (r + 6) * Math.cos(mid)), round(corner[1] - (r + 6) * Math.sin(mid))],
  };
}

function round(v: number): number {
  return Math.round(v * 10) / 10;
}
