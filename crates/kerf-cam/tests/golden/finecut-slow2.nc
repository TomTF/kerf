%
(THC-Soll: 91 V)
(Zuendungen: 27, Schnittlaenge: 5840 mm, Zeit ca. 3:53)
(Kerf: Vergleich)
(Material: Baustahl 2 mm, 40 A, Maschinenbrenner, FineCut langsam)
(Teile: 8, Fuge 1,1 mm)
(Vorschub 2370 mm/min, Zuendhoehe 3,5 mm, Schnitthoehe 3,5 mm, Einstechzeit 0,3 s)
(Antasten ab Z6 bis Z-7, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/27 - Flansch 1: Bohrung 6, D14)
G0 X118.45 Y35 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X118.45 Y35 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X126.45 Y35 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X113.55 Y35 I-6.45 J0
G3 X126.45 Y35 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X124.837 Y36.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/27 - Flansch 1: Bohrung 5, D14)
G0 X58.346 Y59.896 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X58.346 Y59.896 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X66.346 Y59.896 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X53.446 Y59.896 I-6.45 J0
G3 X66.346 Y59.896 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X64.733 Y61.508 I-1.613 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/27 - Flansch 1: Bohrung 4, D14)
G0 X33.45 Y120 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X33.45 Y120 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X41.45 Y120 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X28.55 Y120 I-6.45 J0
G3 X41.45 Y120 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X39.838 Y121.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/27 - Flansch 1: Bohrung 3, D14)
G0 X58.346 Y180.104 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X58.346 Y180.104 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X66.346 Y180.104 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X53.446 Y180.104 I-6.45 J0
G3 X66.346 Y180.104 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X64.733 Y181.717 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/27 - Flansch 1: Bohrung 2, D14)
G0 X118.45 Y205 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X118.45 Y205 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X126.45 Y205 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X113.55 Y205 I-6.45 J0
G3 X126.45 Y205 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X124.838 Y206.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 6/27 - Flansch 1: Bohrung 9, D14)
G0 X178.554 Y180.104 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X178.554 Y180.104 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X186.554 Y180.104 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X173.654 Y180.104 I-6.45 J0
G3 X186.554 Y180.104 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X184.942 Y181.717 I-1.613 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 7/27 - Flansch 1: Bohrung 1, D80)
G0 X155.45 Y116 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X155.45 Y116 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X159.45 Y120 I0 J4 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X80.55 Y120 I-39.45 J0
G3 X159.45 Y120 I39.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X157.45 Y122 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 8/27 - Flansch 1: Bohrung 7, D14)
G0 X181.35 Y94.45 (aus Kontur 7 heraus)
G0 X178.554 Y59.896 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X178.554 Y59.896 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X186.554 Y59.896 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X173.654 Y59.896 I-6.45 J0
G3 X186.554 Y59.896 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X184.942 Y61.508 I-1.613 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 9/27 - Flansch 1: Bohrung 8, D14)
G0 X203.45 Y120 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X203.45 Y120 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X211.45 Y120 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X198.55 Y120 I-6.45 J0
G3 X211.45 Y120 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X209.837 Y121.612 I-1.613 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 10/27 - Flansch 1: Aussenkontur)
G0 X227.55 Y159.633 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X227.55 Y159.633 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X225.002 Y154.583 I1.251 J-3.799 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X230.55 Y120 I-105.002 J-34.583
G2 X9.45 Y120 I-110.55 J0
G2 X225.002 Y154.583 I110.55 J0
M63 P0 (THC aus, Hoehe halten)
G3 X227.527 Y153.309 I1.9 J0.626 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 11/27 - Knotenblech 1: Aussenkontur)
G0 X262.201 Y145.441 (aus Kontur 10 heraus)
G0 X392.389 Y16.046 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X392.389 Y16.046 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X392.389 Y10.389 I2.828 J-2.828 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X392 Y9.45 I-0.389 J-0.389
G1 X257 Y9.45
G2 X256.611 Y9.611 I0 J0.55
G1 X241.611 Y24.611
G2 X241.45 Y25 I0.389 J0.389
G1 X241.45 Y160
G2 X242.389 Y160.389 I0.55 J0
G1 X392.389 Y10.389
M63 P0 (THC aus, Hoehe halten)
G3 X395.217 Y10.389 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 12/27 - Knotenblech 2: Aussenkontur)
G0 X554.389 Y16.046 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X554.389 Y16.046 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X554.389 Y10.389 I2.828 J-2.828 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X554 Y9.45 I-0.389 J-0.389
G1 X419 Y9.45
G2 X418.611 Y9.611 I0 J0.55
G1 X403.611 Y24.611
G2 X403.45 Y25 I0.389 J0.389
G1 X403.45 Y160
G2 X404.389 Y160.389 I0.55 J0
G1 X554.389 Y10.389
M63 P0 (THC aus, Hoehe halten)
G3 X557.217 Y10.389 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 13/27 - Knotenblech 3: Aussenkontur)
G0 X716.389 Y16.046 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X716.389 Y16.046 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X716.389 Y10.389 I2.828 J-2.828 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X716 Y9.45 I-0.389 J-0.389
G1 X581 Y9.45
G2 X580.611 Y9.611 I0 J0.55
G1 X565.611 Y24.611
G2 X565.45 Y25 I0.389 J0.389
G1 X565.45 Y160
G2 X566.389 Y160.389 I0.55 J0
G1 X716.389 Y10.389
M63 P0 (THC aus, Hoehe halten)
G3 X719.217 Y10.389 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 14/27 - Fussplatte 1: Bohrung 1, D14)
G0 X746.45 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X746.45 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X754.45 Y30 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X741.55 Y30 I-6.45 J0
G3 X754.45 Y30 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X752.838 Y31.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 15/27 - Fussplatte 1: Bohrung 3, D14)
G0 X746.45 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X746.45 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X754.45 Y110 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X741.55 Y110 I-6.45 J0
G3 X754.45 Y110 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X752.838 Y111.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 16/27 - Fussplatte 1: Bohrung 4, D14)
G0 X906.45 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X906.45 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X914.45 Y110 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X901.55 Y110 I-6.45 J0
G3 X914.45 Y110 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X912.838 Y111.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 17/27 - Fussplatte 1: Bohrung 2, D14)
G0 X906.45 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X906.45 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X914.45 Y30 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X901.55 Y30 I-6.45 J0
G3 X914.45 Y30 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X912.838 Y31.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 18/27 - Fussplatte 1: Aussenkontur)
G0 X932.55 Y24 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X932.55 Y24 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X928.55 Y20 I0 J-4 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X918 Y9.45 I-10.55 J0
G1 X738 Y9.45
G2 X727.45 Y20 I0 J10.55
G1 X727.45 Y120
G2 X738 Y130.55 I10.55 J0
G1 X918 Y130.55
G2 X928.55 Y120 I0 J-10.55
G1 X928.55 Y20
M63 P0 (THC aus, Hoehe halten)
G3 X930.55 Y18 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 19/27 - Fussplatte 2: Bohrung 1, D14)
G0 X958.45 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X958.45 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X966.45 Y30 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X953.55 Y30 I-6.45 J0
G3 X966.45 Y30 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X964.838 Y31.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 20/27 - Fussplatte 2: Bohrung 3, D14)
G0 X958.45 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X958.45 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X966.45 Y110 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X953.55 Y110 I-6.45 J0
G3 X966.45 Y110 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X964.838 Y111.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 21/27 - Fussplatte 2: Bohrung 4, D14)
G0 X1118.45 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1118.45 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1126.45 Y110 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X1113.55 Y110 I-6.45 J0
G3 X1126.45 Y110 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1124.838 Y111.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 22/27 - Fussplatte 2: Bohrung 2, D14)
G0 X1118.45 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1118.45 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1126.45 Y30 I4 J0 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X1113.55 Y30 I-6.45 J0
G3 X1126.45 Y30 I6.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1124.838 Y31.613 I-1.612 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 23/27 - Fussplatte 2: Aussenkontur)
G0 X1144.55 Y24 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1144.55 Y24 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1140.55 Y20 I0 J-4 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X1130 Y9.45 I-10.55 J0
G1 X950 Y9.45
G2 X939.45 Y20 I0 J10.55
G1 X939.45 Y120
G2 X950 Y130.55 I10.55 J0
G1 X1130 Y130.55
G2 X1140.55 Y120 I0 J-10.55
G1 X1140.55 Y20
M63 P0 (THC aus, Hoehe halten)
G3 X1142.55 Y18 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 24/27 - Ring 1: Bohrung 1, D60)
G0 X1237.45 Y66 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1237.45 Y66 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1241.45 Y70 I0 J4 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X1182.55 Y70 I-29.45 J0
G3 X1241.45 Y70 I29.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1239.45 Y72 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 25/27 - Ring 1: Aussenkontur)
G0 X1276.55 Y74 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1276.55 Y74 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1272.55 Y70 I0 J-4 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X1151.45 Y70 I-60.55 J0
G2 X1272.55 Y70 I60.55 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1274.55 Y68 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 26/27 - Ring 2: Bohrung 1, D60)
G0 X1369.45 Y66 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1369.45 Y66 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1373.45 Y70 I0 J4 F2370 (Anschnitt)
M62 P0 (THC ein)
G3 X1314.55 Y70 I-29.45 J0
G3 X1373.45 Y70 I29.45 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1371.45 Y72 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 27/27 - Ring 2: Aussenkontur)
G0 X1386.815 Y118.472 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-7 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1386.815 Y118.472 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.3 (Einstechen)
G1 Z3.5 F500 (Schnitthoehe)
G3 X1386.815 Y112.815 I2.828 J-2.828 F2370 (Anschnitt)
M62 P0 (THC ein)
G2 X1404.55 Y70 I-42.815 J-42.815
G2 X1283.45 Y70 I-60.55 J0
G2 X1386.815 Y112.815 I60.55 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1389.644 Y112.815 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 27 Konturen geschnitten)
M30
%
