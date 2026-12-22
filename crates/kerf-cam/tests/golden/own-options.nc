%
(THC-Soll: 137 V)
(Zuendungen: 27, Schnittlaenge: 5843 mm, Zeit ca. 3:15)
(Kerf: Vergleich)
(Material: Baustahl 3 mm, 45 A, Maschinenbrenner)
(Teile: 8, Fuge 0,8 mm)
(Vorschub 3500 mm/min, Zuendhoehe 3,8 mm, Schnitthoehe 3,2 mm, Einstechzeit 0,4 s)
(Antasten ab Z8 bis Z-8, F1000, Schaltweg 1,8 mm)
(Eilgaenge: gerade, Luft 0)
(Anschnitt 5 mm, Auslauf 0 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/27 - Flansch 1: Bohrung 5, D14)
G0 X56.496 Y59.896 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X56.496 Y59.896 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X66.496 Y59.896 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X53.296 Y59.896 I-6.6 J0
G3 X66.496 Y59.896 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/27 - Flansch 1: Bohrung 4, D14)
G0 X31.6 Y120 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X31.6 Y120 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X41.6 Y120 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X28.4 Y120 I-6.6 J0
G3 X41.6 Y120 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/27 - Flansch 1: Bohrung 3, D14)
G0 X56.496 Y180.104 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X56.496 Y180.104 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X66.496 Y180.104 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X53.296 Y180.104 I-6.6 J0
G3 X66.496 Y180.104 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/27 - Flansch 1: Bohrung 2, D14)
G0 X116.6 Y205 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X116.6 Y205 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X126.6 Y205 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X113.4 Y205 I-6.6 J0
G3 X126.6 Y205 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/27 - Flansch 1: Bohrung 9, D14)
G0 X176.704 Y180.104 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X176.704 Y180.104 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X186.704 Y180.104 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X173.504 Y180.104 I-6.6 J0
G3 X186.704 Y180.104 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 6/27 - Flansch 1: Bohrung 1, D80)
G0 X154.6 Y115 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X154.6 Y115 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X159.6 Y120 I0 J5 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X80.4 Y120 I-39.6 J0
G3 X159.6 Y120 I39.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 7/27 - Flansch 1: Bohrung 6, D14)
G0 X116.6 Y35 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X116.6 Y35 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X126.6 Y35 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X113.4 Y35 I-6.6 J0
G3 X126.6 Y35 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 8/27 - Flansch 1: Bohrung 7, D14)
G0 X176.704 Y59.896 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X176.704 Y59.896 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X186.704 Y59.896 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X173.504 Y59.896 I-6.6 J0
G3 X186.704 Y59.896 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 9/27 - Flansch 1: Bohrung 8, D14)
G0 X201.6 Y120 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X201.6 Y120 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X211.6 Y120 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X198.4 Y120 I-6.6 J0
G3 X211.6 Y120 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 10/27 - Flansch 1: Aussenkontur)
G0 X228.059 Y160.809 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X228.059 Y160.809 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X224.872 Y154.497 I1.562 J-4.75 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X230.4 Y120 I-104.872 J-34.497
G2 X9.6 Y120 I-110.4 J0
G2 X224.872 Y154.497 I110.4 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 11/27 - Knotenblech 1: Aussenkontur)
G0 X392.283 Y17.354 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X392.283 Y17.354 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X392.283 Y10.283 I3.536 J-3.536 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X392 Y9.6 I-0.283 J-0.283
G1 X257 Y9.6
G2 X256.717 Y9.717 I0 J0.4
G1 X241.717 Y24.717
G2 X241.6 Y25 I0.283 J0.283
G1 X241.6 Y160
G2 X242.283 Y160.283 I0.4 J0
G1 X392.283 Y10.283
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 12/27 - Knotenblech 2: Aussenkontur)
G0 X554.283 Y17.354 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X554.283 Y17.354 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X554.283 Y10.283 I3.536 J-3.536 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X554 Y9.6 I-0.283 J-0.283
G1 X419 Y9.6
G2 X418.717 Y9.717 I0 J0.4
G1 X403.717 Y24.717
G2 X403.6 Y25 I0.283 J0.283
G1 X403.6 Y160
G2 X404.283 Y160.283 I0.4 J0
G1 X554.283 Y10.283
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 13/27 - Knotenblech 3: Aussenkontur)
G0 X716.283 Y17.354 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X716.283 Y17.354 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X716.283 Y10.283 I3.536 J-3.536 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X716 Y9.6 I-0.283 J-0.283
G1 X581 Y9.6
G2 X580.717 Y9.717 I0 J0.4
G1 X565.717 Y24.717
G2 X565.6 Y25 I0.283 J0.283
G1 X565.6 Y160
G2 X566.283 Y160.283 I0.4 J0
G1 X716.283 Y10.283
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 14/27 - Fussplatte 1: Bohrung 1, D14)
G0 X744.6 Y30 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X744.6 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X754.6 Y30 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X741.4 Y30 I-6.6 J0
G3 X754.6 Y30 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 15/27 - Fussplatte 1: Bohrung 3, D14)
G0 X744.6 Y110 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X744.6 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X754.6 Y110 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X741.4 Y110 I-6.6 J0
G3 X754.6 Y110 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 16/27 - Fussplatte 1: Bohrung 4, D14)
G0 X904.6 Y110 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X904.6 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X914.6 Y110 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X901.4 Y110 I-6.6 J0
G3 X914.6 Y110 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 17/27 - Fussplatte 1: Bohrung 2, D14)
G0 X904.6 Y30 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X904.6 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X914.6 Y30 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X901.4 Y30 I-6.6 J0
G3 X914.6 Y30 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 18/27 - Fussplatte 1: Aussenkontur)
G0 X933.4 Y25 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X933.4 Y25 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X928.4 Y20 I0 J-5 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X918 Y9.6 I-10.4 J0
G1 X738 Y9.6
G2 X727.6 Y20 I0 J10.4
G1 X727.6 Y120
G2 X738 Y130.4 I10.4 J0
G1 X918 Y130.4
G2 X928.4 Y120 I0 J-10.4
G1 X928.4 Y20
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 19/27 - Fussplatte 2: Bohrung 1, D14)
G0 X956.6 Y30 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X956.6 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X966.6 Y30 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X953.4 Y30 I-6.6 J0
G3 X966.6 Y30 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 20/27 - Fussplatte 2: Bohrung 3, D14)
G0 X956.6 Y110 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X956.6 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X966.6 Y110 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X953.4 Y110 I-6.6 J0
G3 X966.6 Y110 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 21/27 - Fussplatte 2: Bohrung 4, D14)
G0 X1116.6 Y110 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1116.6 Y110 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1126.6 Y110 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X1113.4 Y110 I-6.6 J0
G3 X1126.6 Y110 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 22/27 - Fussplatte 2: Bohrung 2, D14)
G0 X1116.6 Y30 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1116.6 Y30 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1126.6 Y30 I5 J0 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X1113.4 Y30 I-6.6 J0
G3 X1126.6 Y30 I6.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 23/27 - Fussplatte 2: Aussenkontur)
G0 X1145.4 Y25 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1145.4 Y25 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1140.4 Y20 I0 J-5 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X1130 Y9.6 I-10.4 J0
G1 X950 Y9.6
G2 X939.6 Y20 I0 J10.4
G1 X939.6 Y120
G2 X950 Y130.4 I10.4 J0
G1 X1130 Y130.4
G2 X1140.4 Y120 I0 J-10.4
G1 X1140.4 Y20
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 24/27 - Ring 1: Bohrung 1, D60)
G0 X1236.6 Y65 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1236.6 Y65 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1241.6 Y70 I0 J5 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X1182.4 Y70 I-29.6 J0
G3 X1241.6 Y70 I29.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 25/27 - Ring 1: Aussenkontur)
G0 X1277.4 Y75 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1277.4 Y75 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1272.4 Y70 I0 J-5 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X1151.6 Y70 I-60.4 J0
G2 X1272.4 Y70 I60.4 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 26/27 - Ring 2: Bohrung 1, D60)
G0 X1368.6 Y65 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1368.6 Y65 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1373.6 Y70 I0 J5 F3500 (Anschnitt)
M62 P0 (THC ein)
G3 X1314.4 Y70 I-29.6 J0
G3 X1373.6 Y70 I29.6 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 27/27 - Ring 2: Aussenkontur)
G0 X1386.709 Y119.78 (zum Einstich)
G0 Z8 (Antasten ab)
G38.2 Z-8 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.8 (Z0 = Blech)
G0 X1386.709 Y119.78 Z3.8 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.4 (Einstechen)
G1 Z3.2 F500 (Schnitthoehe)
G3 X1386.709 Y112.709 I3.536 J-3.536 F3500 (Anschnitt)
M62 P0 (THC ein)
G2 X1404.4 Y70 I-42.709 J-42.709
G2 X1283.6 Y70 I-60.4 J0
G2 X1386.709 Y112.709 I60.4 J0
M63 P0 (THC aus, Hoehe halten)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 27 Konturen geschnitten)
M30
%
