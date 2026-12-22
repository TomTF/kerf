%
(THC-Soll: 160 V)
(Zuendungen: 2, Schnittlaenge: 1853 mm, Zeit ca. 11:05)
(Kerf: Vergleich)
(Material: Baustahl 20 mm, 45 A, Maschinenbrenner)
(Teile: 2, Fuge 2 mm)
(Vorschub 170 mm/min, Schnitthoehe 3,2 mm, kein Einstechen: Anschnitt an der Blechkante, Wartezeit 1,5 s)
(Antasten ab Z6 bis Z-20, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/2 - Platte 1: Aussenkontur)
G0 X305.959 Y7.021 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X305.959 Y0 (zur Blechkante)
G0 Z3.2 (Schnitthoehe ueber der Blechkante)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis die Kante durch ist)
G1 X305.959 Y14.042 F170 (Anschnitt)
M62 P0 (THC ein)
G2 X305 Y14 I-0.959 J10.958
G1 X25 Y14
G2 X14 Y25 I0 J11
G1 X14 Y165
G2 X25 Y176 I11 J0
G1 X305 Y176
G2 X316 Y165 I0 J-11
G1 X316 Y25
G2 X305.959 Y14.042 I-11 J0
M63 P0 (THC aus, Hoehe halten)
G3 X304.141 Y11.875 I0.174 J-1.992 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/2 - Teil 2: Aussenkontur)
G0 X350 Y7 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X350 Y0 (zur Blechkante)
G0 Z3.2 (Schnitthoehe ueber der Blechkante)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis die Kante durch ist)
G1 X350 Y14 F170 (Anschnitt)
M62 P0 (THC ein)
G2 X339 Y25 I0 J11
G1 X339 Y305
G2 X350 Y316 I11 J0
G1 X490 Y316
G2 X501 Y305 I0 J-11
G1 X501 Y25
G2 X490 Y14 I-11 J0
G1 X350 Y14
M63 P0 (THC aus, Hoehe halten)
G3 X348 Y12 I0 J-2 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 2 Konturen geschnitten)
M30
%
