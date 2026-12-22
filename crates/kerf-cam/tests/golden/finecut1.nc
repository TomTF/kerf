%
(THC-Soll: 64 V)
(Zuendungen: 27, Schnittlaenge: 5870 mm, Zeit ca. 2:37)
(Kerf: Vergleich)
(Material: Edelstahl 1 mm, 40 A, Maschinenbrenner, FineCut)
(Teile: 8, Fuge 0,3 mm)
(Vorschub 8900 mm/min, Zuendhoehe 3,5 mm, Schnitthoehe 0,5 mm, Einstechzeit 0,1 s)
(Antasten ab Z6 bis Z-6, F1000, Schaltweg 1,5 mm)
(Eilgaenge: um geschnittene Teile, Luft 10 mm)
(Anschnitt 4 mm, Auslauf 2 mm, Overburn 1,5 mm)
(Nullpunkt: X0 Y0 = Tafelecke, Z0 = Blechoberflaeche, vor jeder Kontur angetastet)
(Erzeugt mit Kerf 0.1.0)
G17 G21 G90 G94 (XY-Ebene, mm, absolut, mm/min)
G0 Z15 (sichere Hoehe)

(Kontur 1/27 - Flansch 1: Bohrung 6, D14)
G0 X118.85 Y35 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X118.85 Y35 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X126.85 Y35 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X113.15 Y35 I-6.85 J0
G3 X126.85 Y35 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X125.137 Y36.713 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 2/27 - Flansch 1: Bohrung 5, D14)
G0 X58.746 Y59.896 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X58.746 Y59.896 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X66.746 Y59.896 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X53.046 Y59.896 I-6.85 J0
G3 X66.746 Y59.896 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X65.033 Y61.608 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 3/27 - Flansch 1: Bohrung 4, D14)
G0 X33.85 Y120 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X33.85 Y120 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X41.85 Y120 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X28.15 Y120 I-6.85 J0
G3 X41.85 Y120 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X40.138 Y121.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 4/27 - Flansch 1: Bohrung 3, D14)
G0 X58.746 Y180.104 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X58.746 Y180.104 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X66.746 Y180.104 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X53.046 Y180.104 I-6.85 J0
G3 X66.746 Y180.104 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X65.033 Y181.817 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 5/27 - Flansch 1: Bohrung 2, D14)
G0 X118.85 Y205 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X118.85 Y205 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X126.85 Y205 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X113.15 Y205 I-6.85 J0
G3 X126.85 Y205 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X125.137 Y206.713 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 6/27 - Flansch 1: Bohrung 9, D14)
G0 X178.954 Y180.104 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X178.954 Y180.104 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X186.954 Y180.104 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X173.254 Y180.104 I-6.85 J0
G3 X186.954 Y180.104 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X185.242 Y181.817 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 7/27 - Flansch 1: Bohrung 1, D80)
G0 X155.85 Y116 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X155.85 Y116 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X159.85 Y120 I0 J4 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X80.15 Y120 I-39.85 J0
G3 X159.85 Y120 I39.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X157.85 Y122 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 8/27 - Flansch 1: Bohrung 7, D14)
G0 X182.55 Y94.85 (aus Kontur 7 heraus)
G0 X178.954 Y59.896 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X178.954 Y59.896 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X186.954 Y59.896 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X173.254 Y59.896 I-6.85 J0
G3 X186.954 Y59.896 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X185.242 Y61.608 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 9/27 - Flansch 1: Bohrung 8, D14)
G0 X203.85 Y120 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X203.85 Y120 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X211.85 Y120 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X198.15 Y120 I-6.85 J0
G3 X211.85 Y120 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X210.138 Y121.712 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 10/27 - Flansch 1: Aussenkontur)
G0 X227.208 Y159.403 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X227.208 Y159.403 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X224.655 Y154.355 I1.248 J-3.8 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X230.15 Y120 I-104.655 J-34.355
G2 X9.85 Y120 I-110.15 J0
G2 X224.655 Y154.355 I110.15 J0
M63 P0 (THC aus, Hoehe halten)
G3 X227.179 Y153.079 I1.9 J0.624 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 11/27 - Knotenblech 1: Aussenkontur)
G0 X264.213 Y143.184 (aus Kontur 10 heraus)
G0 X392.106 Y15.763 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X392.106 Y15.763 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X392.106 Y10.106 I2.828 J-2.828 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X392 Y9.85 I-0.106 J-0.106
G1 X257 Y9.85
G2 X256.894 Y9.894 I0 J0.15
G1 X241.894 Y24.894
G2 X241.85 Y25 I0.106 J0.106
G1 X241.85 Y160
G2 X242.106 Y160.106 I0.15 J0
G1 X392.106 Y10.106
M63 P0 (THC aus, Hoehe halten)
G3 X394.934 Y10.106 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 12/27 - Knotenblech 2: Aussenkontur)
G0 X554.106 Y15.763 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X554.106 Y15.763 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X554.106 Y10.106 I2.828 J-2.828 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X554 Y9.85 I-0.106 J-0.106
G1 X419 Y9.85
G2 X418.894 Y9.894 I0 J0.15
G1 X403.894 Y24.894
G2 X403.85 Y25 I0.106 J0.106
G1 X403.85 Y160
G2 X404.106 Y160.106 I0.15 J0
G1 X554.106 Y10.106
M63 P0 (THC aus, Hoehe halten)
G3 X556.934 Y10.106 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 13/27 - Knotenblech 3: Aussenkontur)
G0 X716.106 Y15.763 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X716.106 Y15.763 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X716.106 Y10.106 I2.828 J-2.828 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X716 Y9.85 I-0.106 J-0.106
G1 X581 Y9.85
G2 X580.894 Y9.894 I0 J0.15
G1 X565.894 Y24.894
G2 X565.85 Y25 I0.106 J0.106
G1 X565.85 Y160
G2 X566.106 Y160.106 I0.15 J0
G1 X716.106 Y10.106
M63 P0 (THC aus, Hoehe halten)
G3 X718.934 Y10.106 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 14/27 - Fussplatte 1: Bohrung 1, D14)
G0 X746.85 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X746.85 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X754.85 Y30 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X741.15 Y30 I-6.85 J0
G3 X754.85 Y30 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X753.138 Y31.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 15/27 - Fussplatte 1: Bohrung 3, D14)
G0 X746.85 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X746.85 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X754.85 Y110 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X741.15 Y110 I-6.85 J0
G3 X754.85 Y110 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X753.138 Y111.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 16/27 - Fussplatte 1: Bohrung 4, D14)
G0 X906.85 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X906.85 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X914.85 Y110 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X901.15 Y110 I-6.85 J0
G3 X914.85 Y110 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X913.138 Y111.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 17/27 - Fussplatte 1: Bohrung 2, D14)
G0 X906.85 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X906.85 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X914.85 Y30 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X901.15 Y30 I-6.85 J0
G3 X914.85 Y30 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X913.138 Y31.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 18/27 - Fussplatte 1: Aussenkontur)
G0 X932.15 Y24 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X932.15 Y24 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X928.15 Y20 I0 J-4 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X918 Y9.85 I-10.15 J0
G1 X738 Y9.85
G2 X727.85 Y20 I0 J10.15
G1 X727.85 Y120
G2 X738 Y130.15 I10.15 J0
G1 X918 Y130.15
G2 X928.15 Y120 I0 J-10.15
G1 X928.15 Y20
M63 P0 (THC aus, Hoehe halten)
G3 X930.15 Y18 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 19/27 - Fussplatte 2: Bohrung 1, D14)
G0 X958.85 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X958.85 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X966.85 Y30 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X953.15 Y30 I-6.85 J0
G3 X966.85 Y30 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X965.138 Y31.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 20/27 - Fussplatte 2: Bohrung 3, D14)
G0 X958.85 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X958.85 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X966.85 Y110 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X953.15 Y110 I-6.85 J0
G3 X966.85 Y110 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X965.138 Y111.713 I-1.712 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 21/27 - Fussplatte 2: Bohrung 4, D14)
G0 X1118.85 Y110 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1118.85 Y110 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1126.85 Y110 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X1113.15 Y110 I-6.85 J0
G3 X1126.85 Y110 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1125.137 Y111.712 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 22/27 - Fussplatte 2: Bohrung 2, D14)
G0 X1118.85 Y30 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1118.85 Y30 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1126.85 Y30 I4 J0 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X1113.15 Y30 I-6.85 J0
G3 X1126.85 Y30 I6.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1125.137 Y31.712 I-1.713 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 23/27 - Fussplatte 2: Aussenkontur)
G0 X1144.15 Y24 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1144.15 Y24 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1140.15 Y20 I0 J-4 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X1130 Y9.85 I-10.15 J0
G1 X950 Y9.85
G2 X939.85 Y20 I0 J10.15
G1 X939.85 Y120
G2 X950 Y130.15 I10.15 J0
G1 X1130 Y130.15
G2 X1140.15 Y120 I0 J-10.15
G1 X1140.15 Y20
M63 P0 (THC aus, Hoehe halten)
G3 X1142.15 Y18 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 24/27 - Ring 1: Bohrung 1, D60)
G0 X1237.85 Y66 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1237.85 Y66 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1241.85 Y70 I0 J4 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X1182.15 Y70 I-29.85 J0
G3 X1241.85 Y70 I29.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1239.85 Y72 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 25/27 - Ring 1: Aussenkontur)
G0 X1276.15 Y74 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1276.15 Y74 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1272.15 Y70 I0 J-4 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X1151.85 Y70 I-60.15 J0
G2 X1272.15 Y70 I60.15 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1274.15 Y68 I2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 26/27 - Ring 2: Bohrung 1, D60)
G0 X1369.85 Y66 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1369.85 Y66 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1373.85 Y70 I0 J4 F8900 (Anschnitt)
M62 P0 (THC ein)
G3 X1314.15 Y70 I-29.85 J0
G3 X1373.85 Y70 I29.85 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1371.85 Y72 I-2 J0 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Kontur 27/27 - Ring 2: Aussenkontur)
G0 X1386.532 Y118.189 (zum Einstich)
G0 Z6 (Antasten ab)
G38.2 Z-6 F1000 (Blech antasten)
G53 G0 Z#5063 (zurueck zum Kontakt)
G10 L20 P1 Z-1.5 (Z0 = Blech)
G0 X1386.532 Y118.189 Z3.5 (Zuendhoehe)
M3 S1000 (Brenner ein)
G4 P0.1 (Einstechen)
G1 Z0.5 F500 (Schnitthoehe)
G3 X1386.532 Y112.532 I2.828 J-2.828 F8900 (Anschnitt)
M62 P0 (THC ein)
G2 X1404.15 Y70 I-42.532 J-42.532
G2 X1283.85 Y70 I-60.15 J0
G2 X1386.532 Y112.532 I60.15 J0
M63 P0 (THC aus, Hoehe halten)
G3 X1389.361 Y112.532 I1.414 J1.414 (Auslauf)
M5 (Brenner aus)
G0 Z15 (sichere Hoehe)

(Ende: 27 Konturen geschnitten)
M30
%
