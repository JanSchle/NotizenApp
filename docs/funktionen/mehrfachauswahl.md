# Mehrfachauswahl

## Wozu

Am Montag planst du die Woche, nach dem Weekly sortierst du die offenen Punkte: Fünf Aufgaben sollen auf nächste Woche, drei gehen an Martina, zwei sind erledigt. Mit der **Mehrfachauswahl** markierst du mehrere Aufgaben und änderst sie mit einer Aktion, statt jede einzeln zu öffnen.

## So geht's

1. Tippe in **Heute**, **Rollen**, **Wartet auf**, in der **Suche** oder im Detail einer **Person** oben auf **Auswählen**. Oder halte eine Aufgabe in einer Liste kurz gedrückt: Dann beginnt die Auswahl gleich mit ihr.
2. Statt des Erledigt-Kreises hat jede Zeile jetzt ein Kästchen. Antippen wählt eine Aufgabe aus oder ab (Antippen öffnet in diesem Modus nicht das Detail).
3. Unten erscheint eine Leiste mit „N ausgewählt“, **Alle** (alle Aufgaben, die gerade in den Listen der Ansicht stehen), **Keine** und den Aktionen. Auf dem iPhone stehen dort **Erledigen**, **Verschieben** und **Mehr**, am Computer zusätzlich **Delegieren**, **Priorität** und **Top 3**.
4. Wähle die Aktion. Die Meldung danach nennt, wie viele Aufgaben geändert wurden, und bietet **Rückgängig** an, wo das geht.
5. **Fertig**, die Escape-Taste oder der Wechsel in eine andere Ansicht beenden die Auswahl. Beim Scrollen bleibt sie erhalten.

## Die Aktionen

| Aktion | Was passiert |
|---|---|
| **Erledigen** | Alle ausgewählten offenen Aufgaben sind erledigt. Wiederkehrende legen wie sonst ihre nächste an. Offene Unteraufgaben bleiben offen (wie „Nur diese erledigen“). |
| **Verschieben** | Neue Fälligkeit: **Heute**, **Morgen**, **Nächster Montag**, **+ 1 Woche**, **+ 1 Monat**, **Datum wählen** oder **Ohne Datum**. „+ 1 Woche“ und „+ 1 Monat“ rechnen je Aufgabe ab ihrer eigenen Fälligkeit; Überfälliges und Aufgaben ohne Datum ab heute, damit nichts in der Vergangenheit landet. |
| **Delegieren** | An eine Person, mit Nachhak-Datum. Bleibt das Feld leer, gilt wie beim einzelnen Delegieren: ein vorhandenes Nachhak-Datum bleibt, sonst nach der üblichen Frist der Person (Standard 3 Werktage). Ist die Person mit einem Kollegen in der App verknüpft, kannst du die Aufgaben gleich **in seiner App zuweisen**. |
| **Rolle** | Alle bekommen die gewählte Rolle. |
| **Priorität** | normal, hoch (!) oder sehr hoch (!!). |
| **Top 3** | Für heute als Top 3 setzen oder daraus entfernen. Mehr als drei Top-Aufgaben am Tag lehnt die App ab. |
| **Ins Vorhaben** | Nur bei eingeschalteter Funktion **Vorhaben**: Die Aufgaben werden gemeinsame Aufgaben im gewählten Vorhaben (optional an einem Meilenstein) und verschwinden aus deinen eigenen Listen, wie beim Knopf „Ins Vorhaben“ im Detail. Vertrauliche Aufgaben gehen nicht; sind welche ausgewählt, bitte abwählen. |
| **Verwerfen** | Wie „Verwerfen“ im Detail: die Aufgaben bleiben im Rückblick. |
| **Löschen** | Endgültig, mit Verlauf. Vorher fragt die App mit der Anzahl nach („5 Aufgaben endgültig löschen“). Unteraufgaben gelöschter Aufgaben bleiben als eigenständige Aufgaben erhalten. |

Gut zu wissen:

- **Alles oder nichts:** Die App ändert alle ausgewählten Aufgaben in einem Schritt. Geht es bei einer nicht (zum Beispiel weil sie inzwischen gelöscht ist), bleibt auch bei allen anderen alles, wie es war, und die Meldung nennt die Aufgabe.
- **Rückgängig** gibt es nach Erledigen, Verwerfen, Verschieben, Delegieren, Rolle, Priorität und Top 3. Es stellt die vorherigen Werte wieder her; eine beim Erledigen schon angelegte nächste Aufgabe einer Serie bleibt, wie beim einzelnen Rückgängig. Nach Löschen, „Ins Vorhaben“ und Zuweisen in der App gibt es kein Rückgängig.
- Aktionen, die für eine Aufgabe nichts bewirken, lassen sie aus, etwa Erledigen bei schon Erledigtem. Die Meldung nennt dann „(N unverändert)“.
- Höchstens **200 Aufgaben** auf einmal.
- Der **Nachweis beim Abhaken** fragt bei der Mehrfachauswahl nicht nach; Nachweise legst du bei Bedarf in der Zielkarte an.
- Im Kanban und in der Detailansicht gibt es keine Mehrfachauswahl.

## Beispiel

Montag, Wochenplanung: In **Rollen → Alle** tippst du auf **Auswählen**, markierst die vier Aufgaben zum Lieferantenaudit und wählst **Delegieren → Martina Muster**, Nachhaken Freitag. Dann markierst du alles, was diese Woche nicht drankommt, und wählst **Verschieben → Nächster Montag**. Zum Schluss **Fertig**.

## Per API und MCP

- `POST /api/aufgaben/sammel` mit `{ "ids": [12, 15], "aktion": "verschieben", "werte": { "tage": 7 } }`. Aktionen: `erledigen`, `verwerfen`, `verschieben` (`faellig` oder `tage`/`monate`), `delegieren` (`person_id`, optional `nachhaken`, `zuweisen`), `rolle`, `prio`, `top3` (`an`, optional `tag`), `vorhaben` (`vorhaben_id`, optional `meilenstein_id`), `loeschen`, `zuruecksetzen` (`stand` aus `rueckgaengig` einer vorigen Antwort). Die Antwort nennt `geaendert`, `uebersprungen`, `neu` (Folgeaufgaben wiederkehrender Aufgaben) und `rueckgaengig`.
- MCP-Werkzeug `aufgaben_sammel` (Recht „schreiben“) mit denselben Aktionen außer Löschen, z. B. „Verschieb alle Aufgaben zum Lieferantenaudit um eine Woche“.
- Vertrauliche Aufgaben ändert ein API-Zugang ohne Recht „vertraulich“ nicht; ist eine ausgewählt, wird nichts geändert.
