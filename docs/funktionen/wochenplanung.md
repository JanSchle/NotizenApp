# Wochenplanung

## Wozu

Wer viele Termine hat und das meiste delegiert, verliert im Lauf der Woche leicht den Überblick: Überfälliges stapelt sich, Delegiertes versandet, und die eine wichtige Sache kommt nicht dran. Die Wochenplanung führt dich in etwa 15 Minuten durch fünf Schritte. Danach weißt du, was diese Woche zählt, bei wem du nachhaken musst und womit du morgen früh anfängst.

## Vorschlag: so planst du die Woche

- **Montag, erste Viertelstunde (15 Minuten):** Wochenplanung. Fest im Kalender blocken, am besten vor dem ersten Termin.
- **Jeden Abend (5 Minuten):** Tagesabschluss mit Top 3 für morgen.
- **Freitag (30 Minuten):** Wochenrückblick in der Ansicht **Woche**: Erledigtes ansehen, Delegiertes über 14 Tage eskalieren oder ins 1:1 nehmen, das Wichtigste je Rolle für die nächste Woche festlegen.

Wer freitags lieber gleich die nächste Woche plant, stellt den Planungstag auf Freitag (siehe unten). Dann ersetzt die Wochenplanung am Freitag den zweiten Teil des Rückblicks.

## So geht's, Schritt für Schritt

Öffne die Wochenplanung über die Karte **Wochenplanung (15 Min.)** auf „Heute“, über den Knopf in der Ansicht **Woche** oder direkt unter `#/wochenplanung`. Oben siehst du, welche Kalenderwoche du planst.

1. **Überfälliges:** Für jede überfällige Aufgabe eine Entscheidung:
   - neu terminieren: **Morgen** (nächster Werktag), **Freitag**, **Nächste Woche** (Montag) oder ein Datum,
   - **Delegieren an …**: Person wählen; die Aufgabe wartet dann auf sie, Nachhaken nach ihrer üblichen Frist (Standard 3 Werktage),
   - **Erledigt** oder **Verwerfen**.
   Eine Aufgabe verschwindet aus der Liste, sobald sie entschieden ist.
2. **Wartet auf:** Delegiertes je Person, wer fälliges Nachhaken hat, steht oben. Der Name führt zur Person. **+3 WT** setzt das Nachhaken drei Werktage weiter und schreibt „Nachgehakt“ in den Verlauf.
3. **Liegengebliebenes** (nur, wenn die Funktion an ist): Aufgaben ohne Bewegung seit 14 Tagen. Erledigen, diese Woche einplanen, delegieren, verwerfen oder später fragen. Details unter [Liegengebliebenes](liegengeblieben.md).
4. **Wochenziele:** Je Rolle die eine Sache, die diese Woche zählt. Es sind dieselben Ziele wie im Wochenrückblick. Nicht jede Rolle braucht jede Woche ein Ziel. Mit dem Stern markierst du höchstens drei als **Schwerpunkt**. Die Ansicht Woche hebt sie hervor.
5. **Woche vorbereiten:**
   - **Fällig in KW …:** alles, was in der geplanten Woche fällig ist. Bei mehr als zwölf Punkten fragt die App, was sich verschieben oder abgeben lässt.
   - **Gespräche mit offenen Themen:** Personen und Runden mit offenen Gesprächsthemen (1:1, Jour fixe, Weekly), mit **Agenda** zur Person und, wenn der Gesprächsmodus an ist, **Gespräch** zum Führen.
   - **Top 3** für den ersten Arbeitstag der Woche (heute, wenn du montags planst; bei Freitag der kommende Montag). Stern antippen, höchstens drei.

Mit **Planung abschließen** speichert die App, dass die Woche geplant ist, und zeigt eine Zusammenfassung: was du entschieden hast, deine Schwerpunkte, wie viel in der Woche fällig ist und die Top 3. Du kannst die Planung danach jederzeit noch einmal durchgehen.

## Beispiele

- **Montag 8:30, vor dem ersten Termin:** Drei Aufgaben sind überfällig. Den Bericht schiebst du auf Freitag, die Anfrage gibst du an Martina ab, die alte Idee verwirfst du. Bei Max ist das Nachhaken fällig: kurz per Teams fragen, dann „+3 WT“. Schwerpunkt der Woche: Lagebild fertig. Top 3 für heute gesetzt, fertig.
- **Freitag 15 Uhr mit Planungstag Freitag:** Die App plant die kommende Woche. Die Top 3 gelten für Montag, die Ziele für die nächste KW.
- **Vor dem Jour fixe mit dem Chef:** Schritt 5 zeigt, dass für ihn vier Themen offen sind. „Agenda“ öffnen, Reihenfolge überlegen.
- **Wiederkehrendes einplanen:** Steht die Jour-fixe-Vorbereitung als `%do` an, taucht sie jede Woche unter „Fällig in KW …“ auf (siehe [Wiederkehrende Aufgaben](wiederholung.md)).

## Kurzschrift

Die Wochenplanung hat keine eigene Kurzschrift. Für Aufgaben, die sich jede Woche oder jeden Monat wiederholen, nutzt du die Zeichen der wiederkehrenden Aufgaben:

| Kurzschrift | Bedeutung |
|---|---|
| `%t` / `%14t` | täglich / alle 14 Tage |
| `%wt` | jeden Werktag (Mo–Fr) |
| `%w` / `%2w` | jede Woche / alle 2 Wochen |
| `%mo` `%di` `%mi` `%do` `%fr` `%sa` `%so` | jede Woche an diesem Tag (ohne Datum: fällig am nächsten) |
| `%m` / `%3m` | jeden Monat / alle 3 Monate |
| `%q` | jedes Quartal |
| `%j` | jedes Jahr |

Für die Planung nützlich: `bis fr` (Freitag), `kw3` (Freitag der KW 3), `+2w` (in zwei Wochen), `*` (Top 3 für heute).

## Einstellungen

- **Ein- und ausschalten:** **Einstellungen → Funktionen → Wochenplanung**. Ausgeschaltet verschwinden die Karte auf „Heute“, der Knopf in der Ansicht Woche und die Zeile in der Erinnerungs-Mail.
- **Planungstag:** oben in der Wochenplanung. **Montags: diese Woche** (Standard) plant die laufende Woche, **Freitags: nächste Woche** plant die kommende. Am Wochenende gilt immer die kommende Woche.
- **Hinweis auf „Heute“:** am Planungstag und am Tag danach, solange die Woche nicht geplant ist. **Diese Woche nicht** blendet ihn bis zur nächsten Woche aus.
- **Erinnerungs-Mail:** Hast du unter Konto die tägliche Erinnerung an, steht am Planungstag oben „Heute ist Wochenplanung“ mit Link, solange die Planung fehlt. Ist die Funktion Liegengebliebenes an, steht dort auch, wie viele Aufgaben liegen.

## Per API und MCP

- **MCP-Werkzeug `wochenplanung`** (nur lesen, optional `datum`): Überfälliges, Wartet auf nach Person mit fälligem Nachhaken, Liegengebliebenes, Wochenziele je Rolle mit Schwerpunkten, in der geplanten Woche Fälliges, Personen mit offenen Gesprächsthemen, Top 3 des ersten Tages und ob die Planung schon gemacht ist. Beispiel in Claude: „Mach mit mir die Wochenplanung.“ Claude geht die Punkte durch und ändert erst nach deiner Zustimmung etwas.
- Entscheidungen setzt du mit den üblichen Werkzeugen um: `aufgabe_aendern` (`faellig`, `wartet_auf`, `nachhaken`, `top3`, `wiederholung`, `ruhe_bis`), `aufgabe_erledigen`, `wartet_auf`, `agenda`, `wochenrueckblick`.
- `wiederholung` in `aufgabe_anlegen`/`aufgabe_aendern` nimmt die Kurzform (`"%m"`) oder ein Objekt (`{"einheit": "woche", "alle": 1, "wochentag": 1}`), siehe [Wiederkehrende Aufgaben](wiederholung.md).
- Die Einstellungen liegen unter `/api/einstellungen/alltag:planung_tag` (`fr` oder leer), `alltag:wochenplanung` (erledigte Planungen je Woche) und `alltag:wochenziele_top` (Schwerpunkte). Die Ziele selbst stehen wie bisher unter `wochenziel:<Woche>:<Rolle>`.
