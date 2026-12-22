%
(THC-Soll: 149 V)
(Zuendungen: 6, Schnittlaenge: 2247 mm, Zeit ca. 6:53)
(Kerf: Vergleich)
(Material: Edelstahl 12 mm, 45 A, Maschinenbrenner)
(Teile: 2, Fuge 1,7 mm)
(Vorschub 380 mm/min, Zuendhoehe 4,6 mm, Schnitthoehe 3,2 mm, Einstechzeit 1 s)
(Antasten ab Z6 bis Z-17, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/6 - Platte 1: Bohrung 1, D30)
G0 X85.15 Y91 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-17 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X85.15 Y91 Z4.6 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P1 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X89.15 Y95 I0 J4 F380 (Anschnitt)
M62 P0 (THC ein)
G3 X60.85 Y95 I-14.15 J0
G3 X89.15 Y95 I14.15 J0
M63 P0 (THC aus, Hoehe halten)
G3 X87.15 Y97 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/6 - Platte 1: Bohrung 2, D30, klein, ohne THC)
G0 X255 Y95 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-17 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X255 Y95 Z4.6 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P1 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X269.15 Y95 F228 (Anschnitt)
G3 X240.85 Y95 I-14.15 J0
G3 X269.15 Y95 I14.15 J0
G3 X269.071 Y96.497 I-14.15 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/6 - Platte 1: Aussenkontur)
G0 X319.85 Y29 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-17 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X319.85 Y29 Z4.6 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P1 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X315.85 Y25 I0 J-4 F380 (Anschnitt)
M62 P0 (THC ein)
G2 X305 Y14.15 I-10.85 J0
G1 X25 Y14.15
G2 X14.15 Y25 I0 J10.85
G1 X14.15 Y165
G2 X25 Y175.85 I10.85 J0
G1 X305 Y175.85
G2 X315.85 Y165 I0 J-10.85
G1 X315.85 Y25
M63 P0 (THC aus, Hoehe halten)
G3 X317.85 Y23 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/6 - Teil 2: Loch 1, klein, ohne THC)
G0 X420 Y75 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-17 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X420 Y75 Z4.6 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P1 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X434.15 Y75 F228 (Anschnitt)
G3 X420 Y89.15 I-14.15 J0
G3 X420 Y60.85 I0 J-14.15
G3 X434.15 Y75 I0 J14.15
G3 X434.071 Y76.497 I-14.15 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/6 - Teil 2: Bohrung 2, D30, klein, ohne THC)
G0 X420 Y255 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-17 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X420 Y255 Z4.6 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P1 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X420 Y269.15 F228 (Anschnitt)
G3 X420 Y240.85 I0 J-14.15
G3 X420 Y269.15 I0 J14.15
G3 X418.503 Y269.071 I0 J-14.15 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 6/6 - Teil 2: Aussenkontur)
G0 X336.671 Y312.672 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-17 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X336.671 Y312.672 Z4.6 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P1 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X342.328 Y312.672 I2.828 J2.828 F380 (Anschnitt)
M62 P0 (THC ein)
G2 X350 Y315.85 I7.672 J-7.672
G1 X490 Y315.85
G2 X500.85 Y305 I0 J-10.85
G1 X500.85 Y25
G2 X490 Y14.15 I-10.85 J0
G1 X350 Y14.15
G2 X339.15 Y25 I0 J10.85
G1 X339.15 Y305
G2 X342.328 Y312.672 I10.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X342.328 Y315.501 I-1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 6 Konturen geschnitten)
M30
%
