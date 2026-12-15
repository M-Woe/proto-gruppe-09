# Änderungen – Stand 13.12.2026

**Dies ist der aktuelle Stand des Reuse Twin** (Ordner `Seminar_Woche2_ReuseTwin/aktuelle-version`, Git-Tag
`stand-2026-12-13`). Ältere Stände (`22.11.2026/`, Dateien direkt im Seminar-Ordner, Oktober-Skripte, Ordner
`Anker-Explorer/` und andere Branches) bleiben unverändert erhalten.

Starten wie bisher: Doppelklick auf „Start Reuse Twin (Mac/Windows)“. Wer schon ein `node_modules` hat, braucht
nichts neu zu installieren (keine neuen Pakete).

## 1. Versionen zusammengeführt
- Der **Anker-Explorer** (vom Branch `add-anker-explorer`) ist jetzt Teil dieser Version, mit dem 2D/3D-Katalog.
  Er steht in der linken Spalte, der Chat ist darunter einklappbar.

## 2. Fehler behoben
- **3D:** Die Sichtweite passt sich an, im Katalog ist alles sichtbar. Der Drehpunkt liegt wieder am Gebäude.
  Das Zoomen folgt der Maus.
- **2D-Katalog:** Echte Zeichnungen im gemeinsamen Maßstab, gleiche Ordnung wie im 3D. Die Sortierungen
  funktionieren. „Fokus“ zoomt auf alle gewählten Bauteile, neben dem Katalogfeld.
- **Filter:** Der Materialfilter funktioniert. Das Filterfeld bleibt offen und behält die Werte, das Feld ist breiter.
- **Modellnamen:** Statt Windows-Dateipfaden stehen kurze Namen (ST / ARC).

## 3. Materialien (von uns zugeordnet)
Viele Bauteile haben in der IFC-Datei kein Material. Die Gruppe hat festgelegt:

| Bauteile | Material |
|---|---|
| Fundamente (CFF/CFE) | Stahlbeton |
| Paletten | Holz |
| Anker („anclajes metálicos“) und N1b | Stahl |
| CLT-Platten | Brettsperrholz |
| Zeichnungsteile: Bodenplatten EG (01.bak, 02, 03.dwg, 05.dwg, 0000003_) und U-Wand (06.dwg) | Beton |

- Diese Werte sind überall orange markiert und als „von uns zugeordnet“ gekennzeichnet, nie als IFC-Daten.
- Ändern oder ergänzen: `src/material-assignments.ts` (eine Zeile pro Regel).
- **Offen:** das Material der Treppe.

## 4. Übersichtlicher
- **Infokarte und Eigenschaften:** weniger Text. Abschnitte sind einklappbar, leere Werte werden in einer Zeile
  zusammengefasst, die IFC-Angaben stehen zugeklappt unten.
- **Legende** für die Herkunftspunkte: grün IFC, blau berechnet, orange von uns zugeordnet, grau nicht vorhanden.
- **Bauteiltabelle (rechts):**
  - Ordner je Bauteiltyp, zum Aufklappen.
  - Darin stehen gleiche Bauteile in einer Zeile mit „Anzahl“; ein Klick wählt alle.
  - Materialien und Geschosse sind einklappbare Gruppen.

## 5. Anker-Explorer
- Die Anker werden **automatisch über den IFC-Namen erkannt** (16 Stück im Tragwerksmodell).
- **Trägerbauteil:**
  - Wird vorgeschlagen: das größte berührende Bauteil im selben Modell. Das ist nur geometrisch und so gekennzeichnet.
  - Lässt sich ohne Abfragefenster selbst festlegen.
- **Freiheitsgrade:** zeigen pro Richtung, welches Nachbarteil sperrt. Drehungen bleiben „nicht bestimmbar“.
- Alles ist auf Deutsch: „Anker A2-A2“ statt „A2-A2_anclajes metálicos“, Hüllbox statt AABB usw.
- Die Angaben werden nur im Browser gespeichert; die IFC-Dateien bleiben unverändert.

## 6. Neues Aussehen
- **Farbpalette:** #28332B · #53634C · #879477 · #B8B99A · #E1D8BC · #F7F1E5, dazu **Terrakotta #C8643B** als Akzent
  für Auswahl, aktive Reiter und wichtige Knöpfe.
- **Schrift:** Outfit, lokal in `src/fonts/`, freie Lizenz OFL.
- **Seitenspalten und Bedienfelder** sind runde Karten.
- Alles steht in `src/theme.css`. Wird diese Datei aus den drei HTML-Seiten entfernt, gilt das alte Aussehen.
- **Bauteile nach Material eingefärbt** (3D und 2D):
  - Familien: Holz, Beton, Stahl, Dämmung, Glas, Sonstiges, ohne Material.
  - Bei Schichtaufbauten zählt die dickste Schicht.
  - Die Legende steht unten links; „IFC-Farben“ schaltet auf die Originalfarben zurück. Das alte Grün und Gelb
    waren Revit-Anzeigefarben ohne Bedeutung.
  - Die Farben lassen sich in `src/material-colors.ts` ändern.

## 7. Studio: Bauteillager (Schritt 1)
- Links im Studio zeigt das Bauteillager dieselben gruppierten Bauteile wie die Tabelle im Inventory: Typ, Maße,
  Material und Anzahl. Die vorhandene Gruppierungslogik wird von beiden Ansichten gemeinsam genutzt.
- Die Startregeln nehmen Holz, Brettsperrholz und Stahl als lösbar an; Ortbeton-Bodenplatten und die U-Wand sowie
  Bauteile ohne passende Regel gelten vorerst als nicht lösbar. Diese Annahmen stehen in `src/dismantling-rules.ts`
  und sind im Studio entsprechend gekennzeichnet.
- Nicht lösbare Einträge sind ausgegraut; „Nur lösbare“ blendet sie aus. Pro Typ wird „verfügbar / verwendet“
  angezeigt; verwendet ist zunächst 0.
- Anker stehen in einem eigenen Ordner nach Ankertyp. Die geometrisch freien Richtungen stammen aus derselben
  Boxprüfung wie im Anker-Explorer; sie sind kein mechanischer Nachweis.

## Nicht verändert
- der Python-Core (`core/`)
- die IFC-Dateien
- andere Ordner und Branches des Repos

## 8. Chat entfernt und Oberfläche eingedeutscht (14.12.2026)
- Das Chatfenster samt Eingabefeldern und Bedienelementen ist aus Inventar und Studio entfernt; beide Seiten binden das Chat-Modul nicht mehr ein.
- Der Ollama-Proxy wurde aus Vite entfernt. Die Startdateien starten oder prüfen Ollama nicht; sie starten weiterhin nur den Core und die Webapp.
- `src/chat.ts` bleibt erhalten, wird aber von keiner Seite mehr eingebunden und ist derzeit ungenutzt.
- Seitentitel, Menüs, Steuerelemente, Statusanzeigen, Hinweise und Fehlermeldungen der drei Seiten sind auf Deutsch; IFC-Fachbegriffe und originale IFC-Werte bleiben unverändert.
- Das Bauteillager nutzt den freien Platz in der Studio-Seitenleiste; der Lagerinhalt ist innerhalb des Panels scrollbar. `src/theme.css` blieb unverändert.

## 9. Studio: Fundamente mit Ankern platzieren (Schritt 2b, 14.12.2026)
- Punktfundamente CFE/CFF gelten nun als lösbar, da sie ausgegraben und über Anker neu gesetzt werden können. Ortbeton-Bodenplatten und die U-Wand bleiben nicht lösbar.
- Die Studio-Arbeitsfläche zeigt ein 10-cm-Raster mit beschrifteten Achsen. Fundamente lassen sich aus dem Lager ziehen oder anklicken, am Raster platzieren, verschieben, in 90°-Schritten drehen und wieder ins Lager zurücklegen. Bei Klick wird ein freier Rasterplatz ohne Überlagerung mit der Ausgangsgeometrie gewählt.
- Die Originalgeometrie des Fundaments und die im Anker-Explorer über das Trägerbauteil zugeordneten Anker werden als unabhängige Kopien dargestellt. Geometrisch freie Bewegungsrichtungen erscheinen als Pfeile mit Hinweisen; sie sind kein mechanischer Nachweis.
- Der Lagerzähler unterscheidet verfügbare und verwendete Fundamente sowie die automatisch platzierten Anker. Der Entwurf wird lokal im Browser als Liste aus Bauteil-ID, Position und Drehung gespeichert und nach erneutem Laden wiederhergestellt.
- Der abgeschnittene linken Panel-Überschrift wurde zusätzlicher Innenabstand gegeben. `src/theme.css` und die anderen Seiten blieben unverändert.

## 10. Studio: Platziermodus korrigiert (14.12.2026)
- Die Studio-Arbeitsfläche startet ohne sichtbares Bestandsgebäude. „Bestand einblenden“ zeigt die Originalmodelle transparent und nicht anklickbar.
- Ein Klick oder Enter auf ein Fundament im Lager startet eine Vorschau, die der Maus folgt und am 10-cm-Raster einrastet. R bzw. „Drehen 90°“ dreht die Vorschau; ein Klick setzt ab, Esc bricht ab. Ein Ziehen aus dem Lager bleibt als direkte Platzierung möglich.
- Platzierte Fundamente können ausgewählt, verschoben, gedreht und mit Entf zurück ins Lager gelegt werden. Zähler und Speicherung im Browser bleiben erhalten.
- Anker werden weiterhin aus den im Anker-Explorer gespeicherten Trägerbauteil-Zuordnungen mitgeklont. Im geprüften Browserzustand waren bei allen 16 erkannten Ankern die Trägerbauteile noch nicht zugeordnet; daher können diese Anker aktuell keinem Fundament sicher zugeordnet werden. Es wurden keine Zuordnungen geraten.
- Nur Studio-Dateien und `src/student.css` wurden angepasst; `src/theme.css` und andere Seiten blieben unverändert.

## 11. Studio: Materialfarben, Raster und Ausrichtung (14.12.2026)
- Platzierungskopien verwenden nun die Materialfarben aus dem Viewer statt des transparenten Ghost-Anzeigematerials; sie werden deckend dargestellt. Auch die vom ausgeblendeten Quellmesh übernommene Sichtbarkeit wird für die Kopie zurückgesetzt.
- Das 10-cm-Raster bleibt erhalten; Linien im 1-m-Abstand sind durch eine kräftigere Palettenfarbe und höhere Deckkraft besser ablesbar.
- Die sichtbaren Hintergrundpunkte kamen von der dekorativen Ripple-Fläche, nicht aus einer Modell-Punktwolke. Sie ist nur im Studio deaktiviert. Sichtbare Ankerkugeln wurden entfernt; unsichtbare Hover-Ziele und Richtungspfeile bleiben.
- Die Kopie wird anhand der längsten waagrechten IFC-Elementachse gegen die Rasterachsen ausgerichtet. Die gespeicherten 90°-Drehungen bleiben relativ zu dieser Grundausrichtung; danach rastet die Position weiterhin am Raster ein.
- `src/theme.css` und die anderen Seiten blieben unverändert.

## 12. Studio: Raster, Ausrichtung und einzeln platzierbare Anker (14.12.2026)
- Die Sichtbarkeit der 10-cm-, 1-m- und 10-m-Rasterlinien passt sich weich an den Zoom an; die Linienbreite bleibt gleich.
- Die längsten waagrechten Kanten der Fundamente und Wände werden aus den tatsächlichen GLB-Meshes gemessen. Die Messwerte und der gemeinsame Gebäudewinkel erscheinen in der Browserkonsole. Für das geladene Modell beträgt der Winkel 7,6824°; die Platzierungskopie des getesteten Fundaments liegt mit einem Restwinkel von rund 0,000002° innerhalb der 0,1°-Toleranz.
- Fundamente werden ohne automatisch mitgeklonte Anker gesetzt. Die 16 erkannten Anker sind eigenständige IFC-Geometrien; sie lassen sich einzeln auf platzierte Bauteile setzen, drehen, bewegen, lösen und zurück ins Lager legen. Beim Entfernen eines Trägerfundaments gehen befestigte Anker ebenfalls zurück ins Lager.
- Ankerbelegung, Trägerbauteil, Position und Drehung werden im Browser gespeichert. Der Lagerzähler unterscheidet verfügbare und verwendete Fundamente und Anker.
- Pfeile und Hinweise zeigen geometrisch freie Richtungen aus der bestehenden Ankeranalyse; sie sind kein mechanischer Nachweis. `src/theme.css`, IFC-Daten und andere Seiten blieben unverändert.

## 13. Studio: Ankerwinkel und Rasterlinien (14.12.2026)
- Auf die Ankergeometrie wird vor der Flächenausrichtung dieselbe gemessene Gebäudewinkelkorrektur von 7,6824° angewendet. Der Restwinkel wird in der Flächenebene gegen die Trägerkante geprüft; bei sechs getesteten Ankertypen lag er zwischen rund 0,000002° und 0,0103° und damit jeweils unter 0,1°. Ältere gespeicherte Ankerplatzierungen werden einmalig gekennzeichnet und aktualisiert.
- Die Rasterlinien verwenden die vorhandenen Salbeigrün- und Textfarben aus `src/theme.css`. 10-cm-Linien sind dunkler, 1-m-Linien bleiben am kräftigsten; das zoomabhängige Ausblenden bleibt erhalten.
- Die bisher ausgelassene Null-Linie wird als 1-m-Achsenraster ergänzt. Achsenpfeile bleiben darüber sichtbar. `src/theme.css` und andere Seiten wurden nicht verändert.

## 14. Studio: Schritt 2c – lösbare Bauteile platzieren
- Die Platzierung aus dem Lager ist nicht mehr auf Fundamente beschränkt. Alle lösbaren Bauteile mit verfügbarer 3D-Geometrie lassen sich per Klick, Tastatur oder Drag-and-drop mit derselben Vorschau und den bestehenden Raster-, Dreh-, Verschiebe- und Entfernen-Funktionen einsetzen.
- Bereits gespeicherte Platzierungen aller Bauteiltypen werden nach dem Neuladen wiederhergestellt. Statusmeldungen benennen das jeweilige Bauteil statt pauschal ein Fundament.
- Es wurde keine neue automatische Verbindung oder Einrastlogik an Ankern ergänzt; Anker werden weiterhin separat auf bereits platzierte Bauteile gesetzt.

## 15. Studio: Schritt 2c – Bauteile an Anker anschließen (14.12.2026)
- `src/anchor-rules.ts` enthält die editierbaren, als Annahmen gekennzeichneten Anschlussregeln: zulässige Bauteilgruppen, nur geometrisch offene Freiheitsgrade und Maßvergleich zwischen kleinster Anker-Bounding-Box-Ausdehnung und Bauteilstärke mit ±10 mm Toleranz.
- Ein ausgewählter platzierter Anker zeigt mögliche Bauteile, Ankermaß, offene und gesperrte Richtungen sowie geometrische Bestandsnachbarn. Die Nachbarn sind ausdrücklich nur Bounding-Box-Hinweise und kein Nachweis einer früheren Verbindung.
- Anschlussvorschauen richten das Bauteil nach einer erlaubten Anker-Richtung aus. Unpassende Typen, Maße oder gesperrte Richtungen werden rot dargestellt; die Platzierung wird verhindert. R wechselt nur zwischen erlaubten Richtungen.
- Die Verbindung samt Anker-ID und ankerlokaler Position/Ausrichtung wird im Browser gespeichert. Beim Wiederherstellen und Bewegen des Trägerbauteils bleibt das angeschlossene Bauteil mit dem Anker verbunden; Entfernen gibt es ins Lager zurück.
- Im geprüften IFC-Bestand sind die Freiheitsgrade aller 16 Anker geometrisch gesperrt; Anker-IFC-Verknüpfungen zu Bauteilen fehlen. Daher werden derzeit keine Bauteile als passend angeboten und Anschlussversuche bleiben gesperrt, statt eine Verbindung zu behaupten. `src/theme.css`, IFC-Daten und andere Seiten blieben unverändert.

## 16. Studio: Bauteile auf Flächen platzieren (14.12.2026)
- Die Lösbarkeit ist nur noch eine Kennzeichnung und sperrt Bauteile oder Anker nicht mehr. Nicht lösbare Einträge bleiben auswählbar und werden nicht ausgegraut; der optionale Filter „Nur lösbare“ bleibt erhalten.
- Die ursprüngliche IFC-Ausrichtung bleibt erhalten. R dreht um 90° um die Hochachse, K kippt um 90°; der Kippwinkel wird zusammen mit der Position und Drehung im bestehenden Browserentwurf gespeichert.
- Vorschau und Verschieben erkennen per Raycast die Oberfläche platzierter Bauteile und richten die Geometrie dort bündig aus; ohne Treffer wird auf das 10-cm-Bodenraster bei z = 0 zurückgefallen.
- Beim Verschieben wird zusätzlich mit 5-cm-Toleranz an den Welt-Bounding-Box-Flächen, -Kanten und -Ecken vorhandener Bauteile gefangen. Der Arbeitsbereich zeigt kurz an, woran gefangen wurde.
- `ÄNDERUNGEN.md` und `REFLEXION.md` ergänzt; `src/theme.css`, andere Seiten und IFC-Daten blieben unverändert.

## 17. Studio: Schritt 2c – Anschlussrichtung und Kontaktfläche (14.12.2026)
- Die Anschlussrichtung im neuen Entwurf wird nun als Annahme aus der Montagefläche des Ankers bestimmt: Sie zeigt von der Fläche weg. Die geometrischen Freiheitsgrade des Bestands bleiben sichtbar, sind aber ausdrücklich nur Information und sperren keine Richtung.
- Wände, Stützen und Schwellen aus den für den Ankertyp angenommenen Gruppen bleiben bei fehlenden oder nicht vergleichbaren Maßen in der Kandidatenliste und werden als „Maß ungeprüft“ gekennzeichnet. Vergleichbare Maße werden weiterhin mit ±10 mm Toleranz geprüft; bekannte Abweichungen werden abgelehnt.
- Eine Anschlussvorschau legt die Anschlussfläche bündig an die abgewandte Ankerfläche. R dreht das Bauteil in 90°-Schritten auf dieser Fläche; Links/Rechts verschiebt es entlang seiner Achse in 10-cm-Schritten. Verbindung und Ankerposition bleiben im Browserentwurf gespeichert.
- Gespeicherte ältere Anker ohne Montageflächennormale werden aus ihrer gespeicherten Ausrichtung migriert. Der Browser-Test bestätigte auf einer Fundamentoberseite die angenommene Richtung +Z, obwohl die Bestandsanalyse alle Freiheitsgrade als gesperrt meldete.
- Typische Geometrie und Maßangaben werden aus IFC-/Bounding-Box-Daten abgeleitet; sie sind keine Verbindungs- oder Sicherheitsnachweise. `src/theme.css`, andere Seiten und IFC-Daten blieben unverändert.

## 18. Studio: Geführter Entwurf (14.12.2026)
- Ein geführter Ablauf mit den sieben Schritten Größe, Fundamente, Wände Nord/Ost/Süd/West und Dach ist im Studio der Standard. Die zwei Beispieloptionen pro Schritt liegen in `src/guided-steps.json`; die Bauteil-ID-Listen sind zunächst leer.
- Optionen, Begründungen und aktueller Schritt werden im Browser gespeichert und nach erneutem Laden wiederhergestellt. Die Zusammenfassung zeigt alle Entscheidungen; „Neu beginnen“ setzt den Ablauf zurück.
- Der Umschalter „Geführter Entwurf | Freies Platzieren“ lässt die bestehende 3D-Platzierung unverändert erreichbar. Im geführten Modus sind 3D-Steuerung und Platzieraktionen deaktiviert; im freien Modus wird der bisherige Arbeitsablauf wieder freigegeben.
- Die Oberfläche nutzt bestehende Theme-Variablen und Studio-spezifische Regeln in `src/student.css`. Es wurden keine Berechnungen, 3D- oder Grundrissfunktionen ergänzt; `src/theme.css` und andere Seiten blieben unverändert.

## 19. Studio: Folgen und Downloads im geführten Entwurf (14.12.2026)
- Optionskarten zeigen Kennzahlen zu Bauteilanzahl, Lösbarkeit, Passung zu Ankerregeln und neu nötigen Verbindungen. Nicht verfügbare Bauteil-IDs werden rot aufgeführt; bereits in früheren gewählten Schritten verwendete IDs werden gekennzeichnet.
- Eine Gesamtleiste fasst verwendete Teile, Wiederverwendungsanteil am Lager, nicht lösbare Teile, neue Verbindungen und Restlager zusammen. Werte werden aus dem Bestand und den gewählten IDs berechnet.
- In der Zusammenfassung können ein Markdown-Protokoll mit gewählten und verworfenen Optionen sowie ein JSON mit Bauteil-ID, Typ, Material, Maßen und Schritt heruntergeladen werden. Fehlende IDs bleiben im JSON mit nicht verfügbaren Metadaten erkennbar.
- Die Anker-Kennzahl verwendet die angenommenen Typ- und Maßregeln aus `src/anchor-rules.ts`; sie behauptet keine bestätigte IFC-Verbindung. `src/guided-steps.json` und die 3D-Platzierung blieben unverändert.

## 20. Studio: Automatische Wandvorschläge (14.12.2026)
- Die Größenoptionen enthalten jetzt die Grundflächen Kompakt 3 × 4 m und Großzügig 4 × 5 m. Für Nord/Süd wird die Länge, für Ost/West die Breite verwendet.
- `src/wall-suggestions.ts` schlägt je Wandseite bis zu drei Kombinationen aus noch nicht verwendeten Lagerwänden vor. Die Ziele sind möglichst viele IFC-Öffnungen, möglichst wenige lange geschlossene Wände und möglichst wenige nicht lösbare Wände; die Längentoleranz beträgt ±10 cm. Die statischen JSON-Optionen bleiben erhalten.
- Bei 61 ARC-Wänden mit messbarer Länge sind auf allen vier Seiten sowohl 3 × 4 m als auch 4 × 5 m mit unterschiedlichen Bauteilen belegbar. Im geprüften ST-Modell gab es keine Wände mit messbarer Geometrie.
- Die IFC-Daten belegen Öffnungen über `IfcRelVoidsElement`, aber keinen Fenstereinbau; die Oberfläche nennt die Gruppe deshalb „mit Öffnung“. Die automatische Auswahl ist ein Vorschlag, kein Nachweis einer baulichen oder statischen Eignung.

## 21. Studio: Bauteillager als Rhino-Datei exportieren (15.12.2026)
- Im Studio-Bauteillager steht „Als .3dm herunterladen“ zur Verfügung. Der Export enthält die im Lager sichtbaren Bauteile und Anker; der Filter „Nur lösbare“ wird berücksichtigt. Teile ohne 3D-Geometrie werden ausgelassen und in der Rückmeldung gezählt.
- Die Meshes verwenden Meter und ihre ursprünglichen IFC-Weltkoordinaten. Layer sind nach Bauteiltyp und darunter nach Material geordnet; ihre Farben nutzen die Theme- und Materialpalette.
- Jedes Objekt erhält die IFC-Bauteil-ID als Namen sowie User Text für ID, Typ, Material, Maße, Lösbarkeit und Modell. Der Dateiname enthält das Exportdatum.
- `rhino3dm` und die WebAssembly-Datei werden erst beim Export geladen. Die IFC-Import-, Inventar- und übrigen Studio-Funktionen bleiben unverändert.
- Die `.3dm`-Datei wird im Rhino-8-Format geschrieben, damit Rhino 8 sie öffnen kann.

## 22. Studio: Bauteillager im Kataloglayout und NURBS-Quader (15.12.2026)
- Die exportierten Bauteile werden nach Typ in Katalogorientierung auf Reihen verteilt, mit 0,5 m Abstand und Typ-/ID-Textobjekten. Quader mit höchstens 2 % Volumenabweichung werden als Brep/NURBS ausgegeben; andere Geometrien bleiben Meshes. Der Exporthinweis nennt die Anzahlen beider Geometrietypen.

## 23. Neuer Reiter Analyse: Entwurf gegen das Bauteillager auswerten (15.12.2026)
- Neben „Studio“ gibt es den Reiter „Analyse“ (`analyse.html`, `src/analyse.ts`, `src/analyse.css`). Das Studio bleibt unverändert; in den anderen Seiten kam nur der Link in der Reiterleiste dazu.
- „Rhino-Entwurf hochladen (.3dm)“ liest eine in Rhino 8 entworfene Datei im Browser (`src/rhino-import.ts`, rhino3dm wird erst beim Upload geladen). Gezählt werden Körper (Brep, Extrusion, Mesh, SubD, Block); Texte und Kurven nicht.
- Jedes Objekt wird über seine GlobalId mit dem Lager abgeglichen: User Text „GlobalId“ (Pavillon-Skripte) oder „ID“ (Export aus dem Studio), sonst der Objektname. Mehrere Objekte mit derselben ID (zerschnittene oder kopierte Teile) zählen als ein Lagerbauteil. Objekte ohne bekannte ID zählen als „neu“ und werden nach Ebene gruppiert.
- Lager = alle Bauteile mit 3D-Geometrie aus den importierten Modellen ohne Öffnungen; doppelte GlobalIds zählen einmal (`src/analyse-core.ts`). Volumen: berechnetes Volumen, sonst Hüllquader bis 5 m³, sonst unbekannt.
- Auch der Studio-Entwurf lässt sich auswerten: „Studio: Freies Platzieren“ liest die platzierten Bauteile und Anker, „Studio: Geführter Entwurf“ die gewählten Bauteile je Schritt. Dafür legt der geführte Entwurf seine Auswahl zusätzlich unter `reuseTwin.guidedDesign.selection.v1` im Browser ab; sonst ändert sich am Studio nichts.
- Die Auswertung zeigt Kennzahlen (Stück und Volumen in %), die Übersicht je Bauteiltyp mit Balken, neue Teile, verbaute Bauteile nach Typ (GlobalId, Material, Lagermaß, Stücke, Ebene) und einklappbar die nicht verwendeten Lagerteile. „Als PDF speichern“ öffnet den Druckdialog (A4, helles Design aus `src/theme.css`).
- Test mit `pavillon-v5.3dm`: 188 von 300 Lagerbauteilen (63 %), 281 Stücke; zwei zusätzlich gezeichnete Quader ohne ID erscheinen als „neu“.
