%
(THC-Soll: 160 V)
(Zuendungen: 6, Schnittlaenge: 2266 mm, Zeit ca. 15:28)
(Kerf: Vergleich)
(Material: Baustahl 20 mm, 45 A, Maschinenbrenner)
(Teile: 2, Fuge 2 mm)
(Vorschub 170 mm/min, Schnitthoehe 3,2 mm, kein Einstechen: Anschnitt an der Blechkante, Wartezeit 1,5 s)
(Vorher bohren: 4 Startbohrungen D8 mm, Mass ab Tafelecke)
(Startbohrung 1: X75 Y95)
(Startbohrung 2: X255 Y95)
(Startbohrung 3: X420 Y255)
(Startbohrung 4: X420 Y75)
(Antasten ab Z6 bis Z-20, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/6 - Platte 1: Bohrung 1, D30, klein, ohne THC)
G0 X95 Y95 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X75 Y95 (zur Startbohrung)
G0 Z3.2 (Schnitthoehe ueber der Startbohrung)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis der Rand durch ist)
G1 X89 Y95 F102 (Anschnitt)
G3 X61 Y95 I-14 J0
G3 X89 Y95 I14 J0
G3 X88.92 Y96.497 I-14 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/6 - Platte 1: Bohrung 2, D30, klein, ohne THC)
G0 X275 Y95 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X255 Y95 (zur Startbohrung)
G0 Z3.2 (Schnitthoehe ueber der Startbohrung)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis der Rand durch ist)
G1 X269 Y95 F102 (Anschnitt)
G3 X241 Y95 I-14 J0
G3 X269 Y95 I14 J0
G3 X268.92 Y96.497 I-14 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/6 - Teil 2: Bohrung 2, D30, klein, ohne THC)
G0 X440 Y255 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X420 Y255 (zur Startbohrung)
G0 Z3.2 (Schnitthoehe ueber der Startbohrung)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis der Rand durch ist)
G1 X420 Y269 F102 (Anschnitt)
G3 X420 Y241 I0 J-14
G3 X420 Y269 I0 J14
G3 X418.503 Y268.92 I0 J-14 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/6 - Teil 2: Bohrung 1, D30, klein, ohne THC)
G0 X440 Y75 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X420 Y75 (zur Startbohrung)
G0 Z3.2 (Schnitthoehe ueber der Startbohrung)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis der Rand durch ist)
G1 X420 Y89 F102 (Anschnitt)
G3 X420 Y61 I0 J-14
G3 X420 Y89 I0 J14
G3 X418.503 Y88.92 I0 J-14 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/6 - Teil 2: Aussenkontur)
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

(Kontur 6/6 - Platte 1: Aussenkontur)
G0 X305 Y7 (zum Antasten)
G0 Z6 (Antasten ab)
G38.2 Z-20 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 Z6 (abheben)
G0 X305 Y0 (zur Blechkante)
G0 Z3.2 (Schnitthoehe ueber der Blechkante)
M3 S1000 (Brenner ein)
G4 P1.5 (warten, bis die Kante durch ist)
G1 X305 Y14 F170 (Anschnitt)
M62 P0 (THC ein)
X25 Y14
G2 X14 Y25 I0 J11
G1 X14 Y165
G2 X25 Y176 I11 J0
G1 X305 Y176
G2 X316 Y165 I0 J-11
G1 X316 Y25
G2 X305 Y14 I-11 J0
M63 P0 (THC aus, Hoehe halten)
G3 X303 Y12 I0 J-2 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 6 Konturen geschnitten)
M30
%
