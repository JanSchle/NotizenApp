# Wiederkehrende Aufgaben

## Wozu

Manche Aufgaben kommen immer wieder: der Monatsreport, die Vorbereitung auf den Jour fixe, das Quartals-Budget, die jährlichen Mitarbeitergespräche. Du legst sie einmal als wiederkehrend an. Sobald du eine erledigst, legt die App die nächste an, mit dem nächsten Termin. So musst du nichts neu abtippen und nichts im Kopf behalten.

Die nächste Aufgabe übernimmt Titel, Notiz, Rolle, Priorität, Tags, Personen und eine Delegation. Ein Nachhak-Datum wird um denselben Abstand verschoben. Unteraufgaben und Abhängigkeiten werden nicht übernommen.

## So geht's, Schritt für Schritt

**Beim Erfassen per Kurzschrift**

1. Schreib die Aufgabe wie immer und häng ein Wiederholungszeichen an, z. B. `K Monatsreport an die GF %m`.
2. In der Vorschau unter dem Eingabefeld siehst du den Chip „↻ jeden Monat“.
3. Speichern. In Listen trägt die Aufgabe das Zeichen „↻“. Fährst du mit der Maus darüber, siehst du die Regel.

**Im Aufgaben-Detail**

1. Tippe die Aufgabe an.
2. Unter **Wiederholt sich** wählst du: nie, täglich, an Werktagen, wöchentlich, alle 2 Wochen, monatlich, jedes Quartal, jährlich oder **eigene …** (alle n Tage, Werktage, Wochen, Monate, Quartale oder Jahre).
3. Bei wöchentlich und alle 2 Wochen wählst du den Wochentag, z. B. „am Freitag“. Hat die Aufgabe noch keine Fälligkeit, setzt die App sie auf den nächsten passenden Tag.
4. Wähle, wovon aus gerechnet wird:
   - **ab Fälligkeit** (Standard): Der nächste Termin folgt auf die Fälligkeit dieser Aufgabe. Erledigst du sie zu spät, rechnet die App weiter, bis der Termin in der Zukunft liegt. Es entsteht also nie ein Stapel überfälliger Kopien.
   - **ab Erledigung**: Der nächste Termin zählt ab dem Tag, an dem du erledigst. Gut für „alle 4 Wochen Berechtigungen prüfen“, wenn es auf den Abstand ankommt und nicht auf das Datum.
5. Darunter steht die Regel in Worten („jede Woche am Freitag“) und die Vorschau „Nächste: Fr 25.12.“.

**Erledigen**

- Hak die Aufgabe ab, wie immer (Liste, Detail, Kanban). Die Meldung unten zeigt „Nächste fällig am …“.
- **Rückgängig** in dieser Meldung öffnet die Aufgabe wieder und entfernt die gerade angelegte nächste.
- **Verwerfen** legt keine nächste an. Damit endet die Serie.
- Um die Serie zu beenden und die aktuelle trotzdem zu erledigen: erst **Wiederholt sich → nie**, dann erledigen.

Aufgaben einer Serie zeigen im Detail „Teil einer Serie“ und wie viele schon erledigt sind.

## Beispiele

| Was | Kurzschrift | Ergebnis |
|---|---|---|
| Monatsreport an die Geschäftsführung | `K Monatsreport %m bis 5.1.` | fällig am 5. jedes Monats |
| Jour-fixe-Vorbereitung mit dem Chef | `C Jour fixe vorbereiten %do` | jeden Donnerstag, ohne Datum ab dem nächsten Donnerstag |
| Quartals-Budget prüfen | `K Budget-Forecast prüfen %q bis 31.3.` | 31.3., 30.6., 30.9., 31.12. |
| Jährliche Mitarbeitergespräche | `P Mitarbeitergespräch Max %j bis 15.2.` | jedes Jahr am 15.2. |
| Delegiertes Lagebild | `S >Martina Lagebild %fr` | jeden Freitag, wartet auf Martina, Nachhaken wandert mit |
| Postfach der Funktionsadresse | `S Funktionspostfach sichten %wt` | jeden Werktag (Mo–Fr) |
| Rechte-Review alle zwei Wochen | `S Admin-Rechte prüfen %2w` | alle 14 Tage ab Fälligkeit |

Monatsende: Fällt der Termin auf den 31., nimmt die App im kürzeren Monat den letzten Tag (31.1. → 28.2.). Danach bleibt es beim 28., weil vom letzten Termin aus weitergerechnet wird. Wenn du immer den Monatsletzten brauchst, setz die Fälligkeit nach dem Erledigen von Hand.

Feiertage kennt die App nicht. „Werktage“ heißt Montag bis Freitag.

## Kurzschrift

Das Zeichen ist `%` (Umschalt + 5). Davor darf eine Zahl stehen: „alle n“.

| Kurzschrift | Bedeutung |
|---|---|
| `%t` | täglich |
| `%14t` | alle 14 Tage (beliebige Zahl 1–52) |
| `%wt` | jeden Werktag (Mo–Fr) |
| `%w` | jede Woche, am Wochentag der Fälligkeit |
| `%2w` | alle 2 Wochen |
| `%mo` `%di` `%mi` `%do` `%fr` `%sa` `%so` | jede Woche an diesem Tag; ohne Datum fällig am nächsten dieser Tage (heute eingeschlossen) |
| `%2fr` | jeden zweiten Freitag |
| `%m` | jeden Monat |
| `%3m` | alle 3 Monate |
| `%q` | jedes Quartal |
| `%j` | jedes Jahr |

Langformen gehen auch: `%woche`, `%monatlich`, `%quartal`, `%jahr`, `%täglich`, `%werktags`. Ein Datum in derselben Zeile (`bis 5.1.`, `fr`, `kw3`) hat Vorrang vor dem Wochentag.

## Einstellungen

Unter **Einstellungen → Funktionen → Wiederkehrende Aufgaben** schaltest du die Funktion aus und wieder ein. Ausgeschaltet verschwinden das Feld im Detail, das Zeichen „↻“ und die Zeilen in der Kurzschrift-Hilfe. Bestehende Serien laufen weiter. Willst du eine Serie beenden, stell sie im Detail auf „nie“.

## Per API und MCP

**MCP:** `aufgabe_anlegen` und `aufgabe_aendern` haben das Feld `wiederholung`:

- als Kurzform: `"%m"`, `"%2w"`, `"%fr"`, `"%wt"` (das `%` darf fehlen: `"m"`),
- als Objekt: `{ "einheit": "woche", "alle": 1, "wochentag": 5, "ab": "erledigt" }` mit `einheit` = `tag`, `woche`, `monat`, `quartal` oder `jahr`, `alle` 1–52, `wochentag` 1 (Montag) bis 7 (Sonntag, nur bei `woche`), `werktage: true` (nur bei `tag`), `ab` = `faellig` (Standard) oder `erledigt`,
- `null` beendet die Wiederholung.

Auch die Kurzschrift im Titel von `aufgabe_anlegen` versteht `%m` usw. `aufgabe_erledigen` legt die nächste an, auch mit `mit_unteraufgaben` für wiederkehrende Unteraufgaben. In den Antworten steht die Regel als Text, z. B. `"wiederholung": "jede Woche am Freitag"`.

**REST:** `PATCH /api/aufgaben/{id}` mit `{"wiederholung": {"einheit": "monat", "alle": 1}}` oder `null`. Hier nur als Objekt.

Beispiel in Claude: „Leg eine Aufgabe ‚Monatsreport‘ in Rolle K an, monatlich, erstmals am 5.1.“

Eine Aufgabe, nach der die App nicht fragen soll, ob sie liegengeblieben ist, bekommt `ruhe_bis` (siehe [Liegengebliebenes](liegengeblieben.md)).
