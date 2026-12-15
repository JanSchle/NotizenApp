# Liegengebliebenes

## Wozu

Manche Aufgaben haben kein Datum und keinen, der drängelt. Sie stehen in der Liste, bis sie niemand mehr bemerkt. Die App fragt einmal pro Woche nach Aufgaben, an denen sich seit 14 Tagen nichts getan hat: Willst du sie erledigen, einplanen, abgeben, verwerfen oder später noch einmal gefragt werden? So bleibt die Liste ehrlich.

**Liegengeblieben** ist eine offene Aufgabe (kein Gesprächsthema, nichts Delegiertes), die seit mindestens 14 Tagen nicht geändert wurde. Jede Änderung zählt als Bewegung, auch ein Verlaufseintrag.

Nicht gefragt wird nach Aufgaben,

- deren Fälligkeit in der Zukunft liegt (die sind geplant),
- die heute zu deinen Top 3 gehören,
- bei denen du „Später fragen“ gewählt hast (bis zum gesetzten Tag).

## So geht's, Schritt für Schritt

1. Gibt es liegengebliebene Aufgaben, erscheint unten auf **Heute** die Karte **Liegengeblieben**, die ältesten zuerst, mit der Zahl der Tage ohne Bewegung.
2. Entscheide je Aufgabe:
   - **Erledigt**: abhaken (bei offenen Unteraufgaben fragt die App nach),
   - **Diese Woche**: fällig am Freitag dieser Woche (am Wochenende am nächsten Freitag),
   - **Delegieren …**: öffnet die Aufgabe, dort wählst du unter „Delegiert an“ die Person,
   - **Verwerfen**: bleibt im Rückblick sichtbar, aber nicht mehr in deinen Listen,
   - **Später fragen**: 30 Tage Ruhe, danach fragt die App wieder.
3. Die Aufgabe verschwindet aus der Karte, sobald du entschieden hast.
4. **Diese Woche nicht mehr zeigen** blendet die Karte bis zum nächsten Montag aus.
5. Mit den Knöpfen **7 / 14 / 21 / 30 Tage** unter der Liste stellst du die Schwelle ein. Sie gilt auf allen Geräten, in der Wochenplanung und in der Erinnerungs-Mail.

Dieselbe Liste ist Schritt 3 der [Wochenplanung](wochenplanung.md).

## Beispiele

- **Die halbe Idee:** „Konzept Netzsegmentierung“ steht seit sechs Wochen ohne Datum da. Ehrlich: Das passiert dieses Quartal nicht. **Verwerfen**, oder **Später fragen**, wenn es nach dem Budget wieder Thema wird.
- **Etwas für Max:** „Awareness-Kampagne planen“ liegt seit drei Wochen. **Delegieren …**, Max wählen, Nachhaken in drei Werktagen.
- **Kleinkram, der stört:** „Zertifikat für das Wiki verlängern“ ist eine Viertelstunde. **Diese Woche** und Freitag erledigen.
- **Wiederkehrende Aufgaben** ohne Datum (z. B. `%m` ohne „bis“) können auch liegen bleiben. Gib ihnen ein Datum, dann gelten sie als geplant (siehe [Wiederkehrende Aufgaben](wiederholung.md)).

## Kurzschrift

Liegengebliebenes hat keine eigene Kurzschrift. Wer beim Erfassen gleich ein Datum oder eine Wiederholung setzt, bekommt die Frage gar nicht erst:

| Kurzschrift | Bedeutung |
|---|---|
| `bis fr`, `15.1.`, `+2w`, `kw3` | Fälligkeit (in der Zukunft: gilt als geplant) |
| `%t` / `%14t` / `%wt` | täglich / alle 14 Tage / jeden Werktag |
| `%w` / `%2w` | jede Woche / alle 2 Wochen |
| `%mo` `%di` `%mi` `%do` `%fr` `%sa` `%so` | jede Woche an diesem Tag, fällig am nächsten |
| `%m` / `%q` / `%j` | jeden Monat / jedes Quartal / jedes Jahr |
| `>Name` | delegiert (zählt nicht als liegengeblieben) |
| `+Name` | Gesprächsthema (zählt nicht als liegengeblieben) |

## Einstellungen

- **Ein- und ausschalten:** **Einstellungen → Funktionen → Liegengebliebenes**. Ausgeschaltet verschwinden die Karte auf „Heute“, der Schritt in der Wochenplanung und die Zeile in der Erinnerungs-Mail.
- **Schwelle:** 7, 14 (Standard), 21 oder 30 Tage, unter der Liste auf „Heute“ oder in der Wochenplanung.
- **Erinnerungs-Mail:** Hast du die tägliche Erinnerung an, steht am Planungstag (Montag, oder Freitag, wenn du in der Wochenplanung so eingestellt hast) eine Zeile wie „3 Aufgaben liegen seit über 14 Tagen ohne Bewegung“. Titel stehen dort nicht.

## Per API und MCP

- **MCP-Werkzeug `liegengeblieben`** (nur lesen): optional `tage` (1–365, Standard deine Schwelle) und `datum` (Stichtag). Liefert die Aufgaben mit `ohne_bewegung_seit_tagen`, die ältesten zuerst. Vertrauliche Aufgaben sind ohne das Recht „vertraulich“ verdeckt, zählen aber mit.
- **Ruhe setzen:** `aufgabe_aendern` mit `ruhe_bis` als Datum oder Kurzform, z. B. `"ruhe_bis": "+30"` oder `"2027-02-01"`; `null` hebt die Ruhe auf. Per REST: `PATCH /api/aufgaben/{id}` mit `{"ruhe_bis": "2027-02-01"}`.
- Das Werkzeug `wochenplanung` enthält die Liste ebenfalls (Abschnitt `liegengeblieben`).
- `wiederholung` in `aufgabe_anlegen`/`aufgabe_aendern` nimmt Kurzform (`"%m"`) oder Objekt, siehe [Wiederkehrende Aufgaben](wiederholung.md).
- Die Einstellungen liegen unter `/api/einstellungen/alltag:liegen_tage` (7, 14, 21, 30) und `alltag:liegen_gesehen` (Woche, in der die Karte ausgeblendet wurde).

Beispiel in Claude: „Was liegt bei mir seit über drei Wochen herum?“
