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
