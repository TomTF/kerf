%
(THC target: 137 V)
(Pierces: 27, cut length: 5851 mm, time approx. 3:17)
(Kerf: Vergleich)
(Material: Baustahl 3 mm, 45 A, Maschinenbrenner)
(Parts: 8, kerf width 0.8 mm)
(Feed 3500 mm/min, pierce height 3.8 mm, cut height 3.2 mm, pierce delay 0.4 s)
(Probe from Z6 to Z-8, F1000, switch travel 1.5 mm)
(Rapids: round cut parts, air 10 mm)
(Lead-in 4 mm, lead-out 2 mm, overburn 1.5 mm)
(Work zero: X0 Y0 = sheet corner, Z0 = sheet surface, probed before each contour)
(Made with Kerf 0.1.0)
G17 G21 G90 G94 (XY plane, mm, absolute, mm/min)
G0 Z15 (safe height)

(Contour 1/27 - Flansch 1: round hole 6, D14)
G0 X118.6 Y35 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X118.6 Y35 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X126.6 Y35 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X113.4 Y35 I-6.6 J0
G3 X126.6 Y35 I6.6 J0
M63 P0 (THC off, hold height)
G3 X124.95 Y36.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 2/27 - Flansch 1: round hole 5, D14)
G0 X58.496 Y59.896 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X58.496 Y59.896 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X66.496 Y59.896 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X53.296 Y59.896 I-6.6 J0
G3 X66.496 Y59.896 I6.6 J0
M63 P0 (THC off, hold height)
G3 X64.846 Y61.546 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 3/27 - Flansch 1: round hole 4, D14)
G0 X33.6 Y120 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X33.6 Y120 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X41.6 Y120 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X28.4 Y120 I-6.6 J0
G3 X41.6 Y120 I6.6 J0
M63 P0 (THC off, hold height)
G3 X39.95 Y121.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 4/27 - Flansch 1: round hole 3, D14)
G0 X58.496 Y180.104 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X58.496 Y180.104 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X66.496 Y180.104 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X53.296 Y180.104 I-6.6 J0
G3 X66.496 Y180.104 I6.6 J0
M63 P0 (THC off, hold height)
G3 X64.846 Y181.754 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 5/27 - Flansch 1: round hole 2, D14)
G0 X118.6 Y205 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X118.6 Y205 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X126.6 Y205 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X113.4 Y205 I-6.6 J0
G3 X126.6 Y205 I6.6 J0
M63 P0 (THC off, hold height)
G3 X124.95 Y206.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 6/27 - Flansch 1: round hole 9, D14)
G0 X178.704 Y180.104 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X178.704 Y180.104 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X186.704 Y180.104 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X173.504 Y180.104 I-6.6 J0
G3 X186.704 Y180.104 I6.6 J0
M63 P0 (THC off, hold height)
G3 X185.054 Y181.754 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 7/27 - Flansch 1: round hole 1, D80)
G0 X155.6 Y116 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X155.6 Y116 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X159.6 Y120 I0 J4 F3500 (lead-in)
M62 P0 (THC on)
G3 X80.4 Y120 I-39.6 J0
G3 X159.6 Y120 I39.6 J0
M63 P0 (THC off, hold height)
G3 X157.6 Y122 I-2 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 8/27 - Flansch 1: round hole 7, D14)
G0 X181.8 Y94.6 (out of contour 7)
G0 X178.704 Y59.896 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X178.704 Y59.896 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X186.704 Y59.896 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X173.504 Y59.896 I-6.6 J0
G3 X186.704 Y59.896 I6.6 J0
M63 P0 (THC off, hold height)
G3 X185.054 Y61.546 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 9/27 - Flansch 1: round hole 8, D14)
G0 X203.6 Y120 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X203.6 Y120 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X211.6 Y120 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X198.4 Y120 I-6.6 J0
G3 X211.6 Y120 I6.6 J0
M63 P0 (THC off, hold height)
G3 X209.95 Y121.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 10/27 - Flansch 1: outline)
G0 X227.422 Y159.547 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X227.422 Y159.547 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X224.872 Y154.497 I1.25 J-3.8 F3500 (lead-in)
M62 P0 (THC on)
G2 X230.4 Y120 I-104.872 J-34.497
G2 X9.6 Y120 I-110.4 J0
G2 X224.872 Y154.497 I110.4 J0
M63 P0 (THC off, hold height)
G3 X227.397 Y153.222 I1.9 J0.625 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 11/27 - Knotenblech 1: outline)
G0 X264.273 Y143.277 (out of contour 10)
G0 X392.283 Y15.94 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X392.283 Y15.94 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X392.283 Y10.283 I2.828 J-2.828 F3500 (lead-in)
M62 P0 (THC on)
G2 X392 Y9.6 I-0.283 J-0.283
G1 X257 Y9.6
G2 X256.717 Y9.717 I0 J0.4
G1 X241.717 Y24.717
G2 X241.6 Y25 I0.283 J0.283
G1 X241.6 Y160
G2 X242.283 Y160.283 I0.4 J0
G1 X392.283 Y10.283
M63 P0 (THC off, hold height)
G3 X395.111 Y10.283 I1.414 J1.414 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 12/27 - Knotenblech 2: outline)
G0 X554.283 Y15.94 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X554.283 Y15.94 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X554.283 Y10.283 I2.828 J-2.828 F3500 (lead-in)
M62 P0 (THC on)
G2 X554 Y9.6 I-0.283 J-0.283
G1 X419 Y9.6
G2 X418.717 Y9.717 I0 J0.4
G1 X403.717 Y24.717
G2 X403.6 Y25 I0.283 J0.283
G1 X403.6 Y160
G2 X404.283 Y160.283 I0.4 J0
G1 X554.283 Y10.283
M63 P0 (THC off, hold height)
G3 X557.111 Y10.283 I1.414 J1.414 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 13/27 - Knotenblech 3: outline)
G0 X716.283 Y15.94 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X716.283 Y15.94 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X716.283 Y10.283 I2.828 J-2.828 F3500 (lead-in)
M62 P0 (THC on)
G2 X716 Y9.6 I-0.283 J-0.283
G1 X581 Y9.6
G2 X580.717 Y9.717 I0 J0.4
G1 X565.717 Y24.717
G2 X565.6 Y25 I0.283 J0.283
G1 X565.6 Y160
G2 X566.283 Y160.283 I0.4 J0
G1 X716.283 Y10.283
M63 P0 (THC off, hold height)
G3 X719.111 Y10.283 I1.414 J1.414 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 14/27 - Fussplatte 1: round hole 1, D14)
G0 X746.6 Y30 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X746.6 Y30 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X754.6 Y30 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X741.4 Y30 I-6.6 J0
G3 X754.6 Y30 I6.6 J0
M63 P0 (THC off, hold height)
G3 X752.95 Y31.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 15/27 - Fussplatte 1: round hole 3, D14)
G0 X746.6 Y110 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X746.6 Y110 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X754.6 Y110 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X741.4 Y110 I-6.6 J0
G3 X754.6 Y110 I6.6 J0
M63 P0 (THC off, hold height)
G3 X752.95 Y111.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 16/27 - Fussplatte 1: round hole 4, D14)
G0 X906.6 Y110 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X906.6 Y110 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X914.6 Y110 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X901.4 Y110 I-6.6 J0
G3 X914.6 Y110 I6.6 J0
M63 P0 (THC off, hold height)
G3 X912.95 Y111.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 17/27 - Fussplatte 1: round hole 2, D14)
G0 X906.6 Y30 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X906.6 Y30 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X914.6 Y30 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X901.4 Y30 I-6.6 J0
G3 X914.6 Y30 I6.6 J0
M63 P0 (THC off, hold height)
G3 X912.95 Y31.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 18/27 - Fussplatte 1: outline)
G0 X932.4 Y24 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X932.4 Y24 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X928.4 Y20 I0 J-4 F3500 (lead-in)
M62 P0 (THC on)
G2 X918 Y9.6 I-10.4 J0
G1 X738 Y9.6
G2 X727.6 Y20 I0 J10.4
G1 X727.6 Y120
G2 X738 Y130.4 I10.4 J0
G1 X918 Y130.4
G2 X928.4 Y120 I0 J-10.4
G1 X928.4 Y20
M63 P0 (THC off, hold height)
G3 X930.4 Y18 I2 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 19/27 - Fussplatte 2: round hole 1, D14)
G0 X958.6 Y30 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X958.6 Y30 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X966.6 Y30 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X953.4 Y30 I-6.6 J0
G3 X966.6 Y30 I6.6 J0
M63 P0 (THC off, hold height)
G3 X964.95 Y31.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 20/27 - Fussplatte 2: round hole 3, D14)
G0 X958.6 Y110 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X958.6 Y110 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X966.6 Y110 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X953.4 Y110 I-6.6 J0
G3 X966.6 Y110 I6.6 J0
M63 P0 (THC off, hold height)
G3 X964.95 Y111.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 21/27 - Fussplatte 2: round hole 4, D14)
G0 X1118.6 Y110 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1118.6 Y110 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1126.6 Y110 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X1113.4 Y110 I-6.6 J0
G3 X1126.6 Y110 I6.6 J0
M63 P0 (THC off, hold height)
G3 X1124.95 Y111.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 22/27 - Fussplatte 2: round hole 2, D14)
G0 X1118.6 Y30 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1118.6 Y30 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1126.6 Y30 I4 J0 F3500 (lead-in)
M62 P0 (THC on)
G3 X1113.4 Y30 I-6.6 J0
G3 X1126.6 Y30 I6.6 J0
M63 P0 (THC off, hold height)
G3 X1124.95 Y31.65 I-1.65 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 23/27 - Fussplatte 2: outline)
G0 X1144.4 Y24 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1144.4 Y24 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1140.4 Y20 I0 J-4 F3500 (lead-in)
M62 P0 (THC on)
G2 X1130 Y9.6 I-10.4 J0
G1 X950 Y9.6
G2 X939.6 Y20 I0 J10.4
G1 X939.6 Y120
G2 X950 Y130.4 I10.4 J0
G1 X1130 Y130.4
G2 X1140.4 Y120 I0 J-10.4
G1 X1140.4 Y20
M63 P0 (THC off, hold height)
G3 X1142.4 Y18 I2 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 24/27 - Ring 1: round hole 1, D60)
G0 X1237.6 Y66 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1237.6 Y66 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1241.6 Y70 I0 J4 F3500 (lead-in)
M62 P0 (THC on)
G3 X1182.4 Y70 I-29.6 J0
G3 X1241.6 Y70 I29.6 J0
M63 P0 (THC off, hold height)
G3 X1239.6 Y72 I-2 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 25/27 - Ring 1: outline)
G0 X1276.4 Y74 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1276.4 Y74 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1272.4 Y70 I0 J-4 F3500 (lead-in)
M62 P0 (THC on)
G2 X1151.6 Y70 I-60.4 J0
G2 X1272.4 Y70 I60.4 J0
M63 P0 (THC off, hold height)
G3 X1274.4 Y68 I2 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 26/27 - Ring 2: round hole 1, D60)
G0 X1369.6 Y66 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1369.6 Y66 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1373.6 Y70 I0 J4 F3500 (lead-in)
M62 P0 (THC on)
G3 X1314.4 Y70 I-29.6 J0
G3 X1373.6 Y70 I29.6 J0
M63 P0 (THC off, hold height)
G3 X1371.6 Y72 I-2 J0 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(Contour 27/27 - Ring 2: outline)
G0 X1386.709 Y118.366 (to pierce point)
G0 Z6 (probe start)
G38.2 Z-8 F1000 (probe sheet)
G53 G0 Z#5063 (back to the contact)
G10 L20 P1 Z-1.5 (Z0 = sheet)
G0 X1386.709 Y118.366 Z3.8 (pierce height)
M3 S1000 (torch on)
G4 P0.4 (pierce)
G1 Z3.2 F500 (cut height)
G3 X1386.709 Y112.709 I2.828 J-2.828 F3500 (lead-in)
M62 P0 (THC on)
G2 X1404.4 Y70 I-42.709 J-42.709
G2 X1283.6 Y70 I-60.4 J0
G2 X1386.709 Y112.709 I60.4 J0
M63 P0 (THC off, hold height)
G3 X1389.538 Y112.709 I1.414 J1.414 (lead-out)
M5 (torch off)
G0 Z15 (safe height)

(End: 27 contours cut)
M30
%
