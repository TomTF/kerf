/**
 * A small job in the shape of the Fusion plasma post (V1.0.49): a 50 mm plate with a hole. Like
 * the post, it sets X and Y again after each probe.
 */
export const PLATE_WITH_HOLE = `%
(Kerf Testplatte 50x50 mit Loch)
G90 G21
G0 Z15
(Loch)
G0 X25 Y20
G38.2 Z-50 F1000
G10 L20 P1 Z-1.5
G0 X25 Y20 Z3.8
M3 S1000
G4 P0.5
G1 Z1.5 F500
M62 P0
G2 X25 Y20 I0 J5 F2500
M63 P0
M5
G0 Z15
(Aussenkontur)
G0 X-2 Y0
G38.2 Z-50 F1000
G10 L20 P1 Z-1.5
G0 X-2 Y0 Z3.8
M3 S1000
G4 P0.5
G1 Z1.5 F500
M62 P0
G1 X50 Y0 F2500
G1 X50 Y50
G1 X0 Y50
G1 X0 Y0
M63 P0
M5
G0 Z15
G0 X0 Y0
%
`;

/**
 * A finished file from a CAM program that ignites without probing (Design-Konzept M4): two L-shaped
 * brackets of 110 × 80 mm with five holes each, 12 pierces, inner contours first. Torch at Z3.8 to
 * pierce, Z1.5 to cut, no G38.2 anywhere.
 */
export const FILE_WITHOUT_PROBE = withoutProbe();

function withoutProbe(): string {
  const out = ['%', '(fusion-halter)', 'G90 G21', 'G0 Z15'];
  const pierce = (x: number, y: number) => out.push(`G0 X${x} Y${y}`, 'G0 Z3.8', 'M3 S1000', 'G4 P0.5', 'G1 Z1.5 F500');
  const off = () => out.push('M5', 'G0 Z15');
  for (const dx of [0, 130]) {
    for (const [hx, hy] of [[20, 20], [55, 20], [90, 20], [20, 60], [10, 45]] as const) {
      const x = 10 + dx + hx;
      const y = 10 + hy;
      pierce(x + 4, y);
      out.push(`G2 X${x + 4} Y${y} I-4 J0 F2900`);
      off();
    }
    // The L: 110 wide at the bottom, 40 wide and 80 high on the left.
    const x0 = 10 + dx;
    // Starts and ends at the right foot, so the rapid on does not cross the part.
    pierce(x0 + 110, 10);
    out.push(`G1 X${x0 + 110} Y40 F2900`, `G1 X${x0 + 40}`, `G1 Y90`, `G1 X${x0}`, `G1 Y10`, `G1 X${x0 + 110}`);
    off();
  }
  out.push('G0 X0 Y0', 'M30', '%');
  return `${out.join('\n')}\n`;
}

/**
 * A bracket from another CAM (an L of 650 × 485 with a hole), for the free sheet shape it does not
 * fit (M9d, `?job=wide`): too big for PREVIEW_SHAPE even turned, a 5 mm margin would do.
 */
export const WIDE_BRACKET = `%
(Halter 650x485)
G90 G21
G0 Z15
(Loch)
G0 X200 Y130
G38.2 Z-50 F1000
G10 L20 P1 Z-1.5
G0 X200 Y130 Z3.8
M3 S1000
G4 P0.5
G1 Z1.5 F500
M62 P0
G2 X200 Y130 I0 J20 F2500
M63 P0
M5
G0 Z15
(Aussenkontur)
G0 X0 Y0
G38.2 Z-50 F1000
G10 L20 P1 Z-1.5
G0 X0 Y0 Z3.8
M3 S1000
G4 P0.5
G1 Z1.5 F500
M62 P0
G1 X650 Y0 F2500
G1 X650 Y265
G1 X405 Y265
G1 X405 Y485
G1 X0 Y485
G1 X0 Y0
M63 P0
M5
G0 Z15
G0 X0 Y0
%
`;

/**
 * A rest piece traced at the mock machine (machine X/Y, mm), for the screenshots of the free sheet
 * shape (`?form=…`): six points clockwise from the back left; the mock's torch stands near where
 * point 5 goes.
 */
export const PREVIEW_SHAPE: [number, number][] = [
  [180, 860],
  [700, 900],
  [960, 620],
  [860, 200],
  [452, 234],
  [180, 420],
];
/** The same four points and a fifth whose line crosses line 1–2 (M9c). */
export const PREVIEW_CROSSING: [number, number][] = [...PREVIEW_SHAPE.slice(0, 4), [400, 980]];
