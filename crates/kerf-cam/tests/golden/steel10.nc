%
(THC-Soll: 143 V)
(Zuendungen: 6, Schnittlaenge: 2230 mm, Zeit ca. 3:15)
(Kerf: Vergleich)
(Material: Baustahl 10 mm, 45 A, Maschinenbrenner)
(Teile: 2, Fuge 1,4 mm)
(Vorschub 780 mm/min, Zuendhoehe 3,8 mm, Schnitthoehe 3,2 mm, Einstechzeit 0,8 s)
(Antasten ab Z6 bis Z-15, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/6 - Platte 1: Bohrung 1, D30)
G0 X85.3 Y91 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-15 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X85.3 Y91 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.8 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X89.3 Y95 I0 J4 F780 (Anschnitt)
M62 P0 (THC ein)
G3 X60.7 Y95 I-14.3 J0
G3 X89.3 Y95 I14.3 J0
M63 P0 (THC aus, Hoehe halten)
G3 X87.3 Y97 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/6 - Platte 1: Bohrung 2, D30)
G0 X265.3 Y91 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-15 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X265.3 Y91 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.8 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X269.3 Y95 I0 J4 F780 (Anschnitt)
M62 P0 (THC ein)
G3 X240.7 Y95 I-14.3 J0
G3 X269.3 Y95 I14.3 J0
M63 P0 (THC aus, Hoehe halten)
G3 X267.3 Y97 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/6 - Platte 1: Aussenkontur)
G0 X319.7 Y169 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-15 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X319.7 Y169 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.8 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X315.7 Y165 I0 J-4 F780 (Anschnitt)
M62 P0 (THC ein)
G1 X315.7 Y25
G2 X305 Y14.3 I-10.7 J0
G1 X25 Y14.3
G2 X14.3 Y25 I0 J10.7
G1 X14.3 Y165
G2 X25 Y175.7 I10.7 J0
G1 X305 Y175.7
G2 X315.7 Y165 I0 J-10.7
M63 P0 (THC aus, Hoehe halten)
G3 X317.7 Y163 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/6 - Teil 2: Bohrung 2, D30)
G0 X416 Y244.7 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-15 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X416 Y244.7 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.8 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X420 Y240.7 I4 J0 F780 (Anschnitt)
M62 P0 (THC ein)
G3 X420 Y269.3 I0 J14.3
G3 X420 Y240.7 I0 J-14.3
M63 P0 (THC aus, Hoehe halten)
G3 X422 Y242.7 I0 J2 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/6 - Teil 2: Bohrung 1, D30)
G0 X416 Y64.7 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-15 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X416 Y64.7 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.8 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X420 Y60.7 I4 J0 F780 (Anschnitt)
M62 P0 (THC ein)
G3 X420 Y89.3 I0 J14.3
G3 X420 Y60.7 I0 J-14.3
M63 P0 (THC aus, Hoehe halten)
G3 X422 Y62.7 I0 J2 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 6/6 - Teil 2: Aussenkontur)
G0 X503.223 Y17.434 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-15 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X503.223 Y17.434 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.8 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X497.566 Y17.434 I-2.828 J-2.828 F780 (Anschnitt)
M62 P0 (THC ein)
G2 X490 Y14.3 I-7.566 J7.566
G1 X350 Y14.3
G2 X339.3 Y25 I0 J10.7
G1 X339.3 Y305
G2 X350 Y315.7 I10.7 J0
G1 X490 Y315.7
G2 X500.7 Y305 I0 J-10.7
G1 X500.7 Y25
G2 X497.566 Y17.434 I-10.7 J0
M63 P0 (THC aus, Hoehe halten)
G3 X497.566 Y14.606 I1.414 J-1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 6 Konturen geschnitten)
M30
%
