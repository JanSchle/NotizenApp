# Sichten

## Wozu

Aufgaben kommen von überall: aus der Schnellerfassung, vom Notizbuch-Scan, über Claude oder Copilot, von Kollegen. Viele haben kein Datum und bleiben deshalb in „Weitere offene Aufgaben“ liegen, ohne dass je jemand entschieden hat, wann sie drankommen. **Sichten** zeigt dir diese Aufgaben einzeln, und du entscheidest mit einem Knopfdruck: heute, diese Woche, delegieren, erledigt oder weg damit. Zehn Aufgaben dauern so etwa zwei Minuten.

## Was zum Sichten kommt

- **Eigene offene Aufgaben ohne Datum** (Status „offen“, keine Gesprächsthemen, nichts Delegiertes).
- **Alles, was seit dem letzten Sichten neu angelegt wurde**, auch wenn es schon ein Datum hat. Diese Aufgaben tragen auf der Karte den Hinweis **neu**.

Nicht dabei sind:

- blockierte Aufgaben (eine Voraussetzung ist noch offen),
- Unteraufgaben einer noch offenen Aufgabe (die sichtest du mit der Eltern-Aufgabe),
- Aufgaben, die heute schon unter Top 3 stehen,
- Aufgaben, die du bewusst **ohne Datum behalten** hast. Sie kommen erst wieder, wenn du an ihnen etwas änderst.

Auf **Heute** steht ein kleiner Hinweis „5 zum Sichten“ mit dem Knopf **Jetzt sichten**, sobald es etwas zu sichten gibt. Außerdem findest du **Sichten** im Menü und direkt unter `#/sichten`.

## So geht's

1. Öffne **Sichten**. Oben steht, wo du bist, zum Beispiel „3 von 12“.
2. Die Karte zeigt Titel, Notiz, Personen, Rolle, wann und wie die Aufgabe angelegt wurde (von Hand, Notizbuch-Scan, über Claude/Copilot, von einem Kollegen). **Details öffnen** zeigt die ganze Aufgabe.
3. Entscheide mit einem der Knöpfe. Danach kommt sofort die nächste Karte.

| Knopf | Taste | Was passiert |
|---|---|---|
| **Heute** | h | fällig heute |
| **Morgen** | m | fällig morgen |
| **Diese Woche** | w | fällig am Freitag; ab Freitag am Sonntag (wie im Kanban). Am Sonntag nicht möglich |
| **Nächste Woche** | n | fällig am Montag der nächsten Woche |
| **Datum …** | d | eigenes Datum, im Kalender oder als Kurzform wie `fr`, `15.1.`, `+3`, `kw3` |
| **Delegieren an …** | a | Person suchen und wählen; die Aufgabe wartet dann auf sie. Nachhaken nach der üblichen Frist der Person, sonst nach 3 Werktagen |
| **Top 3 heute** | t | markiert die Aufgabe als Top 3 für heute (höchstens drei) |
| **Rolle …** | r | ändert die Rolle; die Karte bleibt stehen, damit du danach noch das Datum wählst |
| **Erledigt** | e | erledigt die Aufgabe, wie sonst auch (offene Unteraufgaben werden nachgefragt, Wiederkehrendes legt die nächste an) |
| **Verwerfen** | v | verwirft die Aufgabe |
| **Ohne Datum behalten** | b | bleibt ohne Datum und kommt nicht wieder zum Sichten, bis du sie änderst. Bei neuen Aufgaben mit Datum heißt der Knopf **So behalten** |
| **Später** | Leertaste oder → | überspringen, ohne etwas zu ändern |

Weitere Tasten: **←** geht eine Karte zurück, **z** macht die letzte Entscheidung rückgängig. Die Tasten stehen am Mac auf den Knöpfen; auf dem iPhone sind sie ausgeblendet, die Knöpfe stehen dort zweispaltig unter der Karte, gut mit dem Daumen erreichbar.

**Rückgängig:** Unten gibt es **Rückgängig** für die letzte Entscheidung, auch mehrfach hintereinander. Erledigen und Verwerfen zeigen außerdem die übliche Meldung mit **Rückgängig**.

**Am Ende** siehst du eine Zusammenfassung, zum Beispiel „4 für heute, 3 delegiert, 2 verworfen, 1 übersprungen“. **Übersprungene noch einmal** startet eine neue Runde mit dem, was noch offen ist. **Beenden** springt direkt zur Zusammenfassung.

Erst wenn du bis zur Zusammenfassung kommst, merkt sich die App den Zeitpunkt. Beim nächsten Mal gelten nur Aufgaben als neu, die danach angelegt wurden.

## Beispiele

- Montagmorgen, 9 Aufgaben aus dem Notizbuch-Scan vom Freitag: „Angebot Max Muster prüfen“ → **h**, „Schulungsplan“ → **a**, Martina Muster wählen, „Idee Wiki-Struktur“ → **b**, „Rückruf Lieferant“ → **e**, weil schon erledigt.
- Abends im Zug auf dem iPhone: Hinweis „6 zum Sichten“ auf Heute antippen und mit dem Daumen durchgehen.

## Einstellungen

- Ein- und ausschalten unter **Einstellungen → Funktionen → Sichten**. Ausgeschaltet verschwinden Menüpunkt, Seite und der Hinweis auf Heute. Deine Aufgaben bleiben unverändert.
- Die übliche Nachhakfrist je Person (in Werktagen) pflegst du bei der Person. Ohne eigene Frist gelten 3 Werktage.

## Per API und MCP

Sichten ist eine Oberfläche über die bekannten Funktionen; es gibt keine eigenen Routen. Was die Knöpfe tun, geht genauso mit `PATCH /api/aufgaben/{id}` (`faellig`, `fokus`, `rolle`, `wartet_auf_id` mit `status: "wartet"` und `nachhaken`, `status: "erledigt"`/`"verworfen"`) bzw. per MCP mit `aufgabe_aendern` und `aufgabe_erledigen`.

Gespeichert werden zwei Benutzereinstellungen: `alltag:sichten_zuletzt` (Zeitpunkt der zuletzt zu Ende geführten Sichtung) und `alltag:sichten_behalten` (bewusst ohne Datum behaltene Aufgaben, nur Ids und Änderungsstand), lesbar unter `GET /api/einstellungen/{key}`.

## Datenschutz

- Vertrauliche Aufgaben zeigt die Karte nur als „Vertrauliche Aufgabe“ ohne Notiz, solange das Auge oben geschlossen ist.
- Die beiden Einstellungen enthalten keine Inhalte, nur einen Zeitpunkt bzw. Aufgaben-Ids.
