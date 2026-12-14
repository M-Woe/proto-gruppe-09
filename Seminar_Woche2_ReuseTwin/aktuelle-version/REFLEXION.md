# Reflexion

## 14.12.2026 – Chat entfernt und Oberfläche eingedeutscht

**Was hat gut geklappt?**  
Die Chat-Einbindung ließ sich entfernen, ohne das Chat-Modul zu löschen oder die Inventar-, Anker- und Lagerfunktionen anzutasten. Die bestehenden Seitenkomponenten und Layoutregeln konnten weiterverwendet werden.

**Was hat nicht geklappt oder war schwierig?**  
Die sichtbaren Texte lagen verteilt in HTML, TypeScript und dynamischen Statusmeldungen. Besonders Importfortschritt, Fehlermeldungen und Barrierefreiheitsbeschriftungen mussten zusätzlich zu den sichtbaren Knöpfen geprüft werden. Für das Bauteillager war außerdem wichtig, den verfügbaren Platz klar vom scrollbaren Lagerinhalt abzugrenzen.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Lösbarkeitsannahmen und Bestandsgruppen zeigen, welche Bauteile für den Entwurf tatsächlich infrage kommen. Die Anker und ihre geometrisch freien Richtungen geben Hinweise auf mögliche Anschluss- und Montagewege. So kann zuerst mit verfügbaren, lösbaren Teilen und den vorhandenen Anschlussmöglichkeiten geplant werden, statt ungeeignete Bauteile oder Verbindungen vorauszusetzen.

## 14.12.2026 – Studio: Fundamente mit Ankern platzieren (Schritt 2b)

**Was hat gut geklappt?**  
Die vorhandene 3D-Ansicht und die Freiheitsgrad-Analyse konnten für die Platzierung wiederverwendet werden. Punktfundamente CFE/CFF werden nun als lösbar behandelt; ihre Anker lassen sich über die bestehende Zuordnung zum Trägerbauteil gemeinsam mit dem Fundament in den Entwurf übernehmen.

**Was hat nicht geklappt oder war schwierig?**  
Die Bauteile liegen im 3D-Viewer in Y-aufwärts gerichteten Ansichtskoordinaten, während die IFC-Achse Z nach oben zeigt. Raster, Drehung und Richtungsbeschriftungen mussten deshalb dieselbe Koordinatenumrechnung beachten. Außerdem müssen lokale Entwurfs-Kopien klar von der unveränderten IFC-Geometrie getrennt bleiben.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Punktfundamente bilden einen wiederverwendbaren Ausgangspunkt; ihre zugeordneten Anker und geometrisch freien Richtungen zeigen, wo und wie der weitere Entwurf anschließen kann. Der Lagerzähler macht unmittelbar sichtbar, welche Fundamente bereits verwendet werden. Die Richtungs-Pfeile helfen bei Entscheidungen, bleiben aber ausdrücklich geometrische Hinweise und keine Bestätigung einer mechanisch sicheren Verbindung.

## 14.12.2026 – Studio: Platziermodus korrigiert

**Was hat gut geklappt?**  
Die Originalmodelle lassen sich mit der vorhandenen Viewer-Funktion ausblenden und bei Bedarf als nicht anklickbare, transparente Referenz zeigen. Die Fundamentkopie kann nun als Mausvorschau bewegt und am Raster gesetzt werden; Drehen, Abbrechen, Auswahl und Browser-Speicherung bleiben im selben Studio-Workflow.

**Was hat nicht geklappt oder war schwierig?**  
Der bisherige Lagerklick hat sofort eine fertige Platzierung erzeugt und keine Vorschau gestartet. Für die Korrektur mussten daher Vorschau, Zeigerereignisse und Abbruch/Speichern als getrennte Zustände behandelt werden. Im geprüften Browserzustand haben die 16 erkannten Anker noch keine Trägerbauteil-Zuordnung; ihre automatische Mitnahme lässt sich deshalb erst nach dieser Zuordnung verifizieren.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Das leere Raster schafft einen klaren Entwurfsraum, während der optionale Bestand nur als Referenz dient. Das Lager und die Lösbarkeitsannahmen zeigen, welche Fundamente verwendet werden können; zugeordnete Anker und ihre Richtungen sollen später die Anschlussentscheidungen leiten. Ohne bestätigte Trägerbauteil-Zuordnung bleibt diese Verbindung bewusst offen, statt eine falsche Zuordnung vorzutäuschen.

## 14.12.2026 – Studio: Materialfarben, Raster und Ausrichtung

**Was hat gut geklappt?**  
Die Viewer-Farbzuordnung konnte beim Klonen wiederverwendet werden, ohne das transparente Material der Bestandsansicht zu übernehmen. Die IFC-Elementrahmen liefern außerdem eine nachvollziehbare Grundausrichtung, auf die weiterhin die gespeicherten 90°-Drehungen aufsetzen.

**Was hat nicht geklappt oder war schwierig?**  
Die Punkte hatten zwei unterschiedliche Ursachen: die dekorative Ripple-Fläche im Studiohintergrund und die sichtbaren Kugeln an Ankern. Zusätzlich übernahm eine Klonkopie die ausgeblendete Sichtbarkeit des Quellmeshes. Diese Zustände mussten getrennt korrigiert werden, damit nur die Richtungspfeile und der unsichtbare Hover-Bereich bleiben. Die vorhandenen Browserdaten enthalten weiterhin keine Trägerbauteil-Zuordnungen, deshalb lässt sich das Zusammenspiel der Anker an einem platzierten Fundament derzeit nicht visuell prüfen.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Deckende Materialfarben machen die vorhandenen Bauteile im Entwurf leichter unterscheidbar; das 10-cm-Raster mit markierten Metern erleichtert das Maßnehmen und die Ausrichtung. Die Ankerpfeile bleiben als Anschlussinformation erhalten, während das Lager und die Lösbarkeitsannahmen zeigen, welche Teile eingesetzt werden können. Eine bestätigte Trägerbauteil-Zuordnung bleibt wichtig, damit diese Anschlussinformationen dem richtigen Fundament folgen.

## 14.12.2026 – Studio: Raster, Ausrichtung und einzeln platzierbare Anker

**Was hat gut geklappt?**  
Die tatsächlichen Mesh-Kanten lieferten für Fundamente und Wände einen gemeinsamen Winkel von 7,6824°. Nach der Korrektur lag das getestete Fundament mit einem Restwinkel von rund 0,000002° praktisch parallel zum Raster. Die Platzierung eines einzelnen Ankers, seine Trägerbeziehung, der Lagerzähler und die Wiederherstellung nach dem Neuladen funktionierten im Browser.

**Was hat nicht geklappt oder war schwierig?**  
Die IFC- und Viewer-Koordinaten müssen beim Ausrichten und bei der Flächenorientierung der Anker zusammenpassen. Die bestehende geometrische Freiheitsgradanalyse ergab für den geprüften Anker keine freie Verschieberichtung; dafür werden folglich keine Richtungspfeile angezeigt. Die Analyse bleibt geometrisch und ersetzt keinen mechanischen Nachweis.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Fundamente können unabhängig von ihren Ankern platziert werden; Anker werden gezielt auf einem Trägerbauteil befestigt und folgen dessen Bewegung. Zähler und gespeicherte Trägerbeziehungen machen den Materialeinsatz sichtbar. Lösbarkeitsannahmen grenzen den Bestand ein, während die geometrischen Ankerhinweise mögliche Anschlussrichtungen beschreiben, ohne die technische Eignung vorwegzunehmen.

## 14.12.2026 – Studio: Ankerwinkel und Rasterlinien

**Was hat gut geklappt?**  
Die gemessene Gebäudewinkelkorrektur ließ sich auch auf die Ankerkopie anwenden. Bei sechs getesteten Ankertypen lag der Restwinkel zum Träger jeweils unter 0,1° (maximal rund 0,0103°); R-Drehung und Wiederherstellung der gespeicherten Platzierung blieben funktionsfähig. Die fehlenden Achsenrasterlinien ließen sich auf die übersprungene Null-Linie zurückführen.

**Was hat nicht geklappt oder war schwierig?**  
Die IFC-Ausrichtung allein beschrieb die tatsächlichen Kanten der Anker nicht ausreichend. Deshalb war die Prüfung der geklonten Geometrie nach Flächenausrichtung nötig. Beim Raster mussten die Achsenpfeile von den Rasterlinien getrennt bleiben, damit die durchgehenden Null-Linien ergänzt werden konnten.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Anker bleiben einzeln verwendbar und werden präzise an den Kanten des Trägerfundaments ausgerichtet; Winkelkorrektur und gespeicherte Drehung unterstützen wiederholbare Platzierung. Das Raster erleichtert die Orientierung und das Ablesen von Maßen. Lagerbestand und Lösbarkeitsannahmen bleiben die Grundlage dafür, welche Bauteile überhaupt für den Entwurf eingesetzt werden.

## 14.12.2026 – Studio: Schritt 2c – lösbare Bauteile platzieren

**Was hat gut geklappt?**  
Die vorhandene Platzierlogik für Fundamente ließ sich für alle lösbaren Bauteile wiederverwenden. Vorschau, 7,68°-Ausrichtung, Rasterfang, 90°-Drehung, Verschieben, Entfernen und Wiederherstellen gespeicherter Platzierungen nutzen weiterhin denselben Ablauf.

**Was hat nicht geklappt oder war schwierig?**  
Die Platzierung war an mehreren Stellen ausdrücklich auf den Typ „Fundament“ begrenzt. Diese Schranken mussten sowohl im Lager als auch beim Laden gespeicherter Entwürfe entfernt werden. Die Anker werden weiterhin separat platziert; automatisches Einrasten und eine gespeicherte Verbindung zwischen Anker und neu platziertem Bauteil waren nicht Teil dieses freigegebenen Umfangs.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Das Lager lässt nun die lösbaren Wände, Träger und Platten neben den Fundamenten in denselben Entwurfsablauf einfließen. Die Lösbarkeitsannahme grenzt den verwendbaren Bestand ein, während Raster und Winkelkorrektur die Bauteile ausrichten. Ankerinformationen bleiben sichtbar und separat platzierbar, geben für diese freie Platzierung aber noch keine automatische Anschlussposition oder Verknüpfung vor.

## 14.12.2026 – Studio: Schritt 2c – Bauteile an Anker anschließen

**Was hat gut geklappt?**  
Die bestehende Freiheitsgradanalyse und die Geometrie im Viewer konnten für eine nachvollziehbare Anschlussprüfung wiederverwendet werden. Regeln für Bauteilgruppen und Maßtoleranz sind nun zentral änderbar und in der Oberfläche klar als Annahmen markiert. Vorschau und Lagerzähler wurden im Browser geprüft; eine Testplatzierung ließ sich anschließend wieder ins Lager zurücklegen.

**Was hat nicht geklappt oder war schwierig?**  
Die IFC-Datei enthält keine Verknüpfungen zwischen den Ankern und ihren Nachbarbauteilen. Außerdem sind bei allen 16 untersuchten Ankern die geometrisch geprüften Freiheitsgrade gesperrt. Deshalb konnte kein echter, erfolgreicher Anschluss demonstriert werden; weder wurden Richtungen freigegeben noch Maße passend gemacht, um das Ergebnis künstlich zu erzwingen. Anker- und Bauteilstärken beruhen auf Bounding-Box-/Geometriedaten, wenn keine explizite Materialdicke vorliegt.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Lösbarkeitsannahme grenzt die auswählbaren Bestandsbauteile ein; Typ- und Maßregeln machen sichtbar, warum ein Bauteil als passend gilt oder abgelehnt wird. Offene Freiheitsgrade sollen die zulässige Ausrichtung bestimmen, während geometrische Nachbarn nur als unverbindlicher Hinweis dienen. Solange die IFC-Verbindungsdaten und freien Anschlussrichtungen fehlen, verhindert die rote Vorschau unbelegte Verbindungen und zeigt, welche Bestandsdaten für einen belastbaren Entwurf noch benötigt werden.

## 14.12.2026 – Studio: Bauteile auf Flächen platzieren

**Was hat gut geklappt?**  
Auch eine als nicht lösbar gekennzeichnete Wand ließ sich auswählen; die K-Taste änderte die Vorschauausrichtung. Eine Vorschau auf einem platzierten Fundament wurde im Browser durch Raycast erkannt. Das Platzieren, der Zähler „verfügbar / verwendet“, das Wiederherstellen nach Neuladen und das anschließende Zurücklegen des Testfundaments funktionierten.

**Was hat nicht geklappt oder war schwierig?**  
Die Viewer-Koordinaten sind Y-aufwärts, während die Oberfläche als IFC-Z nach oben beschriftet wird. Dadurch müssen Boden, Raster, Oberflächennormale und Kippachse konsistent unterschieden werden. Das Fangen an Kanten und Ecken basiert auf Welt-Bounding-Boxen; bei stark gedrehten oder unregelmäßigen Bauteilen ist das nur eine Näherung und sollte mit weiteren Geometrien geprüft werden.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Lösbarkeit sperrt die Planung nicht mehr, sondern macht sichtbar, bei welchen Teilen Wiederverwendung zusätzlichen Aufwand bedeutet. Das Lager zeigt weiterhin den verfügbaren Bestand; Oberflächenfang und Raster erleichtern, daraus schrittweise einen räumlichen Entwurf aufzubauen. Anker- und Anschlussinformationen bleiben als eigene Hinweise wichtig, ersetzen aber keine technische Prüfung der Verbindung.

## 14.12.2026 – Studio: Schritt 2c – Anschlussrichtung und Kontaktfläche

**Was hat gut geklappt?**  
Die Oberflächennormale eines befestigten Ankers liefert eine nachvollziehbare angenommene Anschlussrichtung. Im Browser wurde auf der Oberseite eines Fundaments +Z angezeigt, obwohl die Bestands-Freiheitsgrade alle gesperrt waren. Kandidaten mit vergleichbarer Stärke erschienen; ein Test mit fehlenden Maßen bestätigte, dass sie als „Maß ungeprüft“ zulässig bleiben. Ältere gespeicherte Anker konnten ihre Montageflächennormale aus der Ausrichtung wiederherstellen.

**Was hat nicht geklappt oder war schwierig?**  
Der Bestand enthält keine belastbaren IFC-Verknüpfungen zwischen Ankern und Bauteilen; deshalb ersetzen die angenommenen Typ- und Maßregeln keine geprüfte Verbindung. Die Kontaktfläche und Bauteilstärke werden teils über Bounding-Boxen angenähert. Unregelmäßige oder stark geformte Teile sowie komplexe Anschlussdetails benötigen weiterhin eine fachliche Sichtprüfung.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Montagefläche gibt nun eine klare Ausgangsrichtung vor, während die Freiheitsgrade des Bestands als Kontext sichtbar bleiben. Typ- und Maßangaben helfen, mögliche Wände, Stützen und Schwellen im Lager zu finden; fehlende Maße führen zu transparenter Unsicherheit statt zu einem leeren Ergebnis. Das Lager und die 10-cm-Verschiebung unterstützen die konkrete Positionierung, ohne eine statische Freigabe vorzutäuschen.

## 14.12.2026 – Studio: Geführter Entwurf

**Was hat gut geklappt?**  
Die sieben Entwurfsschritte lassen sich aus einer separaten JSON-Datei darstellen. Auswahl und Begründung blieben nach einem Neuladen erhalten; die Zusammenfassung und „Neu beginnen“ funktionierten im Browser. Der bestehende Platziermodus ließ sich über den Umschalter erreichbar lassen, ohne seine Platzierlogik im freien Modus zu verändern.

**Was hat nicht geklappt oder war schwierig?**  
Der geführte Ablauf hat vorerst keine Bauteil-IDs, daher kann er noch keine Bauteile aus dem Lager vorschlagen oder Entscheidungen automatisch prüfen. Außerdem musste der freie Modus im geführten Zustand nicht nur unsichtbar, sondern auch gegen Zeiger-, Tastatur- und Lageraktionen gesperrt sein, damit keine verdeckten Platzierungen entstehen.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**  
Die Fragen und Begründungen machen die Entwurfsentscheidungen nachvollziehbar. Anker, Lösbarkeit und Lager liefern künftig Kontext für die Wahl konkreter Fundamente und Bauteile; in diesem Schritt bleiben die Listen absichtlich leer und es gibt noch keine technische Bewertung. So kann zuerst die gewünschte Richtung des Entwurfs festgehalten werden, bevor Bestandsdaten zugeordnet werden.

## 14.12.2026 – Studio: Folgen und Downloads im geführten Entwurf

**Was hat gut geklappt?**
Die Kennzahlen werden aus den ausgewählten IDs, dem Bauteilkatalog und den bestehenden Lösbarkeits- und Ankerregeln abgeleitet. Ein Browser-Test bestätigte sowohl die Kennzahlen und Warnungen mit Testdaten als auch das Markdown-Protokoll und die JSON-Auswahl. Die Downloads enthalten die gewählte Begründung und die verworfenen Optionen; „Neu beginnen“ stellt den ursprünglichen leeren Fortschritt wieder her.

**Was hat nicht geklappt oder war schwierig?**
Die Bauteil-ID-Listen in `src/guided-steps.json` sind noch leer. Deshalb zeigt der aktuelle Beispieldurchlauf null Bauteile und die JSON-Auswahl enthält noch keine Teile, bis echte Bestands-IDs eingetragen werden. Die Ankerpassung ist eine Annahme aus Typ und Maß und kein Nachweis einer bestehenden IFC-Verbindung.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**
Die Übersicht macht sichtbar, wie viel Bestand eine Auswahl beansprucht und was im Lager verbleibt. Lösbarkeit und Maßprüfung kennzeichnen den Wiederverwendungsaufwand; die Ankerregeln geben einen transparenten ersten Hinweis auf mögliche Anschlüsse. Fehlende IDs und ungeprüfte Maße bleiben als Unsicherheit sichtbar, statt als bestätigte Eignung ausgegeben zu werden.

## 14.12.2026 – Studio: Automatische Wandvorschläge

**Was hat gut geklappt?**
Die 61 ARC-Wände mit messbarer lokaler Länge konnten zu Zielmaßen in 10-cm-Schritten kombiniert werden. Für beide Zielgrundflächen ließen sich alle vier Seiten mit jeweils unterschiedlichen Wand-IDs innerhalb der ±10-cm-Toleranz belegen. Die geführten Karten zeigen die automatisch vorgeschlagenen Kombinationen zusätzlich zu den bisherigen Optionen.

**Was hat nicht geklappt oder war schwierig?**
Die IFC-Beziehungen belegen Wandöffnungen, aber keine Fensterfüllungen. Deshalb kann der Vorschlag „mit Öffnung“ keine tatsächlich eingesetzten Fenster bestätigen. Im ST-Modell fehlten messbare Wandlängen; diese Teile können erst berücksichtigt werden, wenn belastbare Maße vorliegen. Die sehr hohen Kombinationszahlen zählen unterschiedliche ID-Sets pro Zielmaß, nicht mögliche räumliche Anordnungen.

**Wie beeinflussen die Zusatzinfos (Anker, Lösbarkeit, Lager) den Entwurf oder Workflow?**
Lagerverfügbarkeit und bereits verwendete IDs steuern, welche Wände für die nächsten Seiten vorgeschlagen werden. Öffnungsbeziehungen und Lösbarkeitsregeln machen die Folgen der Varianten sichtbar, bleiben aber als Datenhinweise bzw. Annahmen gekennzeichnet. Die Auswahl erleichtert den Entwurf, ersetzt jedoch keine Prüfung von Anschlussdetails, tatsächlichem Einbau oder Tragfähigkeit.
