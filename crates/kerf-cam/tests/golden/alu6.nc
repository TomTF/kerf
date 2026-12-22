%
(THC-Soll: 146 V)
(Zuendungen: 27, Schnittlaenge: 5730 mm, Zeit ca. 4:25)
(Kerf: Vergleich)
(Material: Aluminium 6 mm, 45 A, Maschinenbrenner)
(Teile: 8, Fuge 1 mm)
(Vorschub 2050 mm/min, Zuendhoehe 3,8 mm, Schnitthoehe 3,2 mm, Einstechzeit 0,2 s)
(Antasten ab Z6 bis Z-11, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/27 - Flansch 1: Bohrung 6, D14, klein, ohne THC)
G0 X120 Y35 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X120 Y35 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X126.5 Y35 F1230 (Anschnitt)
G3 X113.5 Y35 I-6.5 J0
G3 X126.5 Y35 I6.5 J0
G3 X126.328 Y36.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/27 - Flansch 1: Loch 5, klein, ohne THC)
G0 X59.896 Y59.896 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X59.896 Y59.896 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X59.896 Y66.396 F1230 (Anschnitt)
G3 X53.396 Y59.896 I0 J-6.5
G3 X66.396 Y59.896 I6.5 J0
G3 X59.896 Y66.396 I-6.5 J0
G3 X58.409 Y66.224 I0 J-6.5 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/27 - Flansch 1: Bohrung 4, D14, klein, ohne THC)
G0 X35 Y120 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X35 Y120 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X41.5 Y120 F1230 (Anschnitt)
G3 X28.5 Y120 I-6.5 J0
G3 X41.5 Y120 I6.5 J0
G3 X41.328 Y121.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/27 - Flansch 1: Bohrung 3, D14, klein, ohne THC)
G0 X59.896 Y180.104 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X59.896 Y180.104 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X66.396 Y180.104 F1230 (Anschnitt)
G3 X53.396 Y180.104 I-6.5 J0
G3 X66.396 Y180.104 I6.5 J0
G3 X66.224 Y181.591 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/27 - Flansch 1: Bohrung 2, D14, klein, ohne THC)
G0 X120 Y205 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X120 Y205 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X126.5 Y205 F1230 (Anschnitt)
G3 X113.5 Y205 I-6.5 J0
G3 X126.5 Y205 I6.5 J0
G3 X126.328 Y206.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 6/27 - Flansch 1: Bohrung 9, D14, klein, ohne THC)
G0 X180.104 Y180.104 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X180.104 Y180.104 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X186.604 Y180.104 F1230 (Anschnitt)
G3 X173.604 Y180.104 I-6.5 J0
G3 X186.604 Y180.104 I6.5 J0
G3 X186.432 Y181.591 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 7/27 - Flansch 1: Bohrung 1, D80)
G0 X155.5 Y116 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X155.5 Y116 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X159.5 Y120 I0 J4 F2050 (Anschnitt)
M62 P0 (THC ein)
G3 X80.5 Y120 I-39.5 J0
G3 X159.5 Y120 I39.5 J0
M63 P0 (THC aus, Hoehe halten)
G3 X157.5 Y122 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 8/27 - Flansch 1: Bohrung 7, D14, klein, ohne THC)
G0 X181.5 Y94.5 (aus Kontur 7 heraus)
G0 X180.104 Y59.896 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X180.104 Y59.896 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X186.604 Y59.896 F1230 (Anschnitt)
G3 X173.604 Y59.896 I-6.5 J0
G3 X186.604 Y59.896 I6.5 J0
G3 X186.432 Y61.383 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 9/27 - Flansch 1: Bohrung 8, D14, klein, ohne THC)
G0 X205 Y120 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X205 Y120 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X211.5 Y120 F1230 (Anschnitt)
G3 X198.5 Y120 I-6.5 J0
G3 X211.5 Y120 I6.5 J0
G3 X211.328 Y121.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 10/27 - Flansch 1: Aussenkontur)
G0 X227.507 Y159.604 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X227.507 Y159.604 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X224.958 Y154.554 I1.251 J-3.799 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X230.5 Y120 I-104.958 J-34.554
G2 X9.5 Y120 I-110.5 J0
G2 X224.958 Y154.554 I110.5 J0
M63 P0 (THC aus, Hoehe halten)
G3 X227.483 Y153.28 I1.9 J0.625 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 11/27 - Knotenblech 1: Aussenkontur)
G0 X262.19 Y145.421 (aus Kontur 10 heraus)
G0 X392.354 Y16.01 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X392.354 Y16.01 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X392.354 Y10.354 I2.828 J-2.828 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X392 Y9.5 I-0.354 J-0.354
G1 X257 Y9.5
G2 X256.646 Y9.646 I0 J0.5
G1 X241.646 Y24.646
G2 X241.5 Y25 I0.354 J0.354
G1 X241.5 Y160
G2 X242.354 Y160.354 I0.5 J0
G1 X392.354 Y10.354
M63 P0 (THC aus, Hoehe halten)
G3 X395.182 Y10.354 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 12/27 - Knotenblech 2: Aussenkontur)
G0 X554.354 Y16.01 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X554.354 Y16.01 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X554.354 Y10.354 I2.828 J-2.828 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X554 Y9.5 I-0.354 J-0.354
G1 X419 Y9.5
G2 X418.646 Y9.646 I0 J0.5
G1 X403.646 Y24.646
G2 X403.5 Y25 I0.354 J0.354
G1 X403.5 Y160
G2 X404.354 Y160.354 I0.5 J0
G1 X554.354 Y10.354
M63 P0 (THC aus, Hoehe halten)
G3 X557.182 Y10.354 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 13/27 - Knotenblech 3: Aussenkontur)
G0 X716.354 Y16.01 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X716.354 Y16.01 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X716.354 Y10.354 I2.828 J-2.828 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X716 Y9.5 I-0.354 J-0.354
G1 X581 Y9.5
G2 X580.646 Y9.646 I0 J0.5
G1 X565.646 Y24.646
G2 X565.5 Y25 I0.354 J0.354
G1 X565.5 Y160
G2 X566.354 Y160.354 I0.5 J0
G1 X716.354 Y10.354
M63 P0 (THC aus, Hoehe halten)
G3 X719.182 Y10.354 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 14/27 - Fussplatte 1: Bohrung 1, D14, klein, ohne THC)
G0 X748 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X748 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X754.5 Y30 F1230 (Anschnitt)
G3 X741.5 Y30 I-6.5 J0
G3 X754.5 Y30 I6.5 J0
G3 X754.328 Y31.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 15/27 - Fussplatte 1: Bohrung 3, D14, klein, ohne THC)
G0 X748 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X748 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X754.5 Y110 F1230 (Anschnitt)
G3 X741.5 Y110 I-6.5 J0
G3 X754.5 Y110 I6.5 J0
G3 X754.328 Y111.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 16/27 - Fussplatte 1: Bohrung 4, D14, klein, ohne THC)
G0 X908 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X908 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X914.5 Y110 F1230 (Anschnitt)
G3 X901.5 Y110 I-6.5 J0
G3 X914.5 Y110 I6.5 J0
G3 X914.328 Y111.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 17/27 - Fussplatte 1: Bohrung 2, D14, klein, ohne THC)
G0 X908 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X908 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X914.5 Y30 F1230 (Anschnitt)
G3 X901.5 Y30 I-6.5 J0
G3 X914.5 Y30 I6.5 J0
G3 X914.328 Y31.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 18/27 - Fussplatte 1: Aussenkontur)
G0 X932.5 Y24 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X932.5 Y24 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X928.5 Y20 I0 J-4 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X918 Y9.5 I-10.5 J0
G1 X738 Y9.5
G2 X727.5 Y20 I0 J10.5
G1 X727.5 Y120
G2 X738 Y130.5 I10.5 J0
G1 X918 Y130.5
G2 X928.5 Y120 I0 J-10.5
G1 X928.5 Y20
M63 P0 (THC aus, Hoehe halten)
G3 X930.5 Y18 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 19/27 - Fussplatte 2: Bohrung 1, D14, klein, ohne THC)
G0 X960 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X960 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X966.5 Y30 F1230 (Anschnitt)
G3 X953.5 Y30 I-6.5 J0
G3 X966.5 Y30 I6.5 J0
G3 X966.328 Y31.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 20/27 - Fussplatte 2: Bohrung 3, D14, klein, ohne THC)
G0 X960 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X960 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X966.5 Y110 F1230 (Anschnitt)
G3 X953.5 Y110 I-6.5 J0
G3 X966.5 Y110 I6.5 J0
G3 X966.328 Y111.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 21/27 - Fussplatte 2: Bohrung 4, D14, klein, ohne THC)
G0 X1120 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1120 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X1126.5 Y110 F1230 (Anschnitt)
G3 X1113.5 Y110 I-6.5 J0
G3 X1126.5 Y110 I6.5 J0
G3 X1126.328 Y111.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 22/27 - Fussplatte 2: Bohrung 2, D14, klein, ohne THC)
G0 X1120 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1120 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
X1126.5 Y30 F1230 (Anschnitt)
G3 X1113.5 Y30 I-6.5 J0
G3 X1126.5 Y30 I6.5 J0
G3 X1126.328 Y31.487 I-6.5 J0 (Ueberbrennen)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 23/27 - Fussplatte 2: Aussenkontur)
G0 X1144.5 Y24 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1144.5 Y24 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1140.5 Y20 I0 J-4 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X1130 Y9.5 I-10.5 J0
G1 X950 Y9.5
G2 X939.5 Y20 I0 J10.5
G1 X939.5 Y120
G2 X950 Y130.5 I10.5 J0
G1 X1130 Y130.5
G2 X1140.5 Y120 I0 J-10.5
G1 X1140.5 Y20
M63 P0 (THC aus, Hoehe halten)
G3 X1142.5 Y18 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 24/27 - Ring 1: Bohrung 1, D60)
G0 X1237.5 Y66 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1237.5 Y66 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1241.5 Y70 I0 J4 F2050 (Anschnitt)
M62 P0 (THC ein)
G3 X1182.5 Y70 I-29.5 J0
G3 X1241.5 Y70 I29.5 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1239.5 Y72 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 25/27 - Ring 1: Aussenkontur)
G0 X1276.5 Y74 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1276.5 Y74 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1272.5 Y70 I0 J-4 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X1151.5 Y70 I-60.5 J0
G2 X1272.5 Y70 I60.5 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1274.5 Y68 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 26/27 - Ring 2: Bohrung 1, D60)
G0 X1369.5 Y66 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1369.5 Y66 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1373.5 Y70 I0 J4 F2050 (Anschnitt)
M62 P0 (THC ein)
G3 X1314.5 Y70 I-29.5 J0
G3 X1373.5 Y70 I29.5 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1371.5 Y72 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 27/27 - Ring 2: Aussenkontur)
G0 X1386.78 Y118.437 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-11 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1386.78 Y118.437 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.2 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1386.78 Y112.78 I2.828 J-2.828 F2050 (Anschnitt)
M62 P0 (THC ein)
G2 X1404.5 Y70 I-42.78 J-42.78
G2 X1283.5 Y70 I-60.5 J0
G2 X1386.78 Y112.78 I60.5 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1389.608 Y112.78 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 27 Konturen geschnitten)
M30
%
