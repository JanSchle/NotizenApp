# Hinweis auf Doppeltes

## Wozu

Dieselbe Sache landet schnell zweimal in der Liste: einmal aus dem Notizbuch, einmal aus der Besprechung, einmal nebenbei getippt. Die App vergleicht beim Erfassen den neuen Titel mit deinen bestehenden Aufgaben und sagt Bescheid, wenn es schon etwas Ähnliches gibt. Du entscheidest dann: trotzdem anlegen, die bestehende öffnen oder den neuen Text als Kommentar an die bestehende hängen.

## So geht's

**Schnellerfassung (eine Zeile):**

1. Tippe wie gewohnt, z. B. `S >Max Angebot Pentest nachfassen`.
2. Hältst du kurz inne, erscheint unter der Vorschau ein Hinweis wie „Ähnlich: Pentest-Angebot nachfassen (wartet, bei Max Muster, fällig Fr 18. Dez)“. Gibt es mehrere, steht „und 2 weitere“ dahinter.
3. Wähle:
   - **Trotzdem anlegen:** legt die neue Aufgabe an. <kbd>Enter</kbd> macht dasselbe, der Hinweis hält dich nicht auf.
   - **Zur bestehenden öffnen:** öffnet die vorhandene Aufgabe; dein Text bleibt im Feld stehen.
   - **Als Kommentar anhängen:** legt keine neue Aufgabe an, sondern schreibt deinen Text in den Verlauf der bestehenden. Das Feld wird leer.

**Mehrere Zeilen:** In der Vorschau je Zeile ist eine Zeile mit ähnlicher Aufgabe gelb markiert, mit denselben drei Möglichkeiten. **Trotzdem anlegen** blendet den Hinweis für diese Zeile aus, **Als Kommentar anhängen** hängt den Text an die bestehende Aufgabe und nimmt die Zeile aus der Liste.

**Notizbuch-Scan:** Beim Prüfen steht unter einer Zeile, die als neue Aufgabe vorgeschlagen ist, „Ähnlich: …“ mit dem Knopf **Als Nachtrag zuordnen**. Er stellt die Zeile auf „Nachtrag“ zur ähnlichen Aufgabe um: Der Text kommt in deren Verlauf, eine neue Aufgabe entsteht nicht.

**Copilot-Import und Claude (MCP):** `aufgabe_anlegen` liefert in der Antwort das Feld `aehnlich` mit den ähnlichen Aufgaben (Id, Titel, Status, Ähnlichkeit in Prozent). Claude fragt dann nach, ob die neue bleiben soll oder ob es den Text lieber an die bestehende hängt.

**Prüfen ohne Anlegen:** Das MCP-Werkzeug `doppelte_pruefen` vergleicht eine geplante Aufgabe (Kurzschrift oder Titel) mit dem Bestand und legt nichts an, auch keine unbekannten Personen. Beim Copilot-Import prüft Claude so jede Zeile vorher, zeigt dir den Plan mit „neu“ oder „gibt es schon“ und legt erst nach deinem Ja an.

**Was als ähnlich gilt:**

- Verglichen wird mit **offenen** und **wartenden** Aufgaben und mit Aufgaben, die in den **letzten 14 Tagen erledigt** wurden (der Hinweis sagt dann „erledigt vor 3 Tagen“). Verworfene zählen nicht.
- Die Titel werden vereinfacht: Groß- und Kleinschreibung, Akzente und Satzzeichen spielen keine Rolle, Füllwörter wie „der, die, das, und, für, mit“ und Kurzschrift-Zeichen (`@Name`, `>Name`, `#tag`, `!`, Datumsangaben) fallen weg. „Pentest-Angebot nachfassen“ und „Angebot Pentest nachfassen“ sind gleich.
- Ähnlich ist, was mindestens 60 % der Wörter teilt, oder wenn ein Titel mit mindestens drei Wörtern ganz im anderen steckt. Geht es um **dieselbe Person**, reicht etwas weniger.
- **Vertrauliche Aufgaben** werden mitverglichen. Ihr Titel steht nur da, wenn vertrauliche Inhalte sichtbar sind (Auge offen); sonst heißt es „eine vertrauliche Aufgabe“.

## Beispiele

- **Doppelt notiert:** Im Weekly schreibst du `S Firewall-Review Kunde X bis fr`. Die App meldet „Ähnlich: Review der Firewall für Kunde X (offen, fällig Fr 18. Dez)“. Du tippst **Als Kommentar anhängen**, der Gedanke steht jetzt im Verlauf der bestehenden Aufgabe.
- **Wiederholung gewollt:** „Budget 2027 besprechen“ und „Budget 2026 besprechen“ teilen nur zwei von vier Wörtern, das ist kein Hinweis. Mit derselben Person (`+Martina`) erscheint er; mit <kbd>Enter</kbd> legst du trotzdem an.
- **Schon erledigt:** Du notierst „Zahnarzt anrufen“ und siehst „Ähnlich: Zahnarzt anrufen (gestern erledigt)“. Vielleicht ist es schon erledigt.

## Einstellungen

Ein- und ausschalten unter **Einstellungen → Funktionen → Hinweis auf Doppeltes** (Standard: an). Ausgeschaltet erscheinen nirgends Hinweise, weder in der Schnellerfassung noch im Scan, und `aufgabe_anlegen` liefert kein `aehnlich`.

## Per API und MCP

- MCP `doppelte_pruefen` (Recht „lesen“, legt nichts an): Eingabe `kurzschrift` oder `titel`, optional `personen`. Antwort: `vorschau` (Titel, Rolle, Art, Fälligkeit, Priorität, Delegation, Nachhaken, Personen), `aehnlich` (wie unten), `doppelt_wahrscheinlich`, bei unbekannten Namen `unbekannte_personen`. Prüft auch, wenn der Hinweis in der App ausgeschaltet ist, und sagt das dann in `funktion_aus`.
- MCP `aufgabe_anlegen`: Antwort mit `aehnlich` (Liste mit `id`, `titel`, `status`, ggf. `faellig` oder `erledigt_am`, `aehnlichkeit` in Prozent, `gleiche_person`) und `aehnlich_hinweis`. Die Aufgabe ist da schon angelegt; soll sie doch nicht bleiben, verwirft Claude sie (`aufgabe_erledigen` mit `status: verworfen`) und hängt den Text mit `verlauf_eintragen` an die bestehende.
- Ein Zugang ohne Recht „vertraulich“ sieht bei vertraulichen Treffern nur `titel: "eine vertrauliche Aufgabe"` und `verdeckt: true`.

## Datenschutz

- Der Vergleich läuft in deinem Browser bzw. auf dem Server im Speicher, über deine eigenen Aufgaben. Es wird nichts zusätzlich gespeichert.
- Vertrauliche Titel erscheinen nur, wenn du sie ohnehin sehen darfst.
