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

## Nicht verändert
- der Python-Core (`core/`)
- die IFC-Dateien
- andere Ordner und Branches des Repos
