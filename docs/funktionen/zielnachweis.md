# Nachweis beim Abhaken

## Wozu

Vieles, was ein Mitarbeiter im Jahr leistet, steht schon als Aufgabe in der App: der Vortrag beim Kundenevent, das abgenommene Playbook, die Schulung für das neue Team. Hakst du so eine Aufgabe ab, fragt die App, ob sie ein **Nachweis für ein Ziel** auf der [Zielkarte](zielkarten.md) dieser Person ist. Ein Tipp genügt, und der Nachweis steht in der Zielkarte, statt dass du ihn im Dezember mühsam zusammensuchst.

Gefragt wird nur, wenn

- an der Aufgabe eine Person hängt (Hauptperson oder weitere Person, `@Name`, `>Name`, `+Name`),
- diese Person eine **vereinbarte** Zielkarte hat, deren Zeitraum heute einschließt,
- du für diese Aufgabe noch nicht „Nein“ gesagt hast und sie noch kein Nachweis ist.

## So geht's, Schritt für Schritt

1. Hake die Aufgabe ab, wie immer (in der Liste, auf „Heute“, im Detail).
2. Passt sie zu einer Zielkarte, erscheint ein kleines Fenster **„Als Nachweis für Martinas Zielkarte?“** mit einem Knopf je Ziel („Ziel 1 · Fachliche Sichtbarkeit …“).
3. Wähle das Ziel. Die App legt einen **unbestätigten Nachweis** an:
   - Datum: Tag der Erledigung
   - Art: „Erledigte Aufgabe“
   - Titel: Titel der Aufgabe
   - Fundstelle: „Aufgabe #123“ (in der Zielkarte ein Link zurück zur Aufgabe)
   - Herkunft: „FAKT – System“
   - Wert: bei Mengenzielen 1, bei Stufenzielen 0
4. In der Zielkarte steht der Nachweis ausgegraut mit „zählt nach Bestätigung“. Prüfe dort Wert und Titel und tippe **Bestätigen**. Erst dann zählt er.
5. **Nein** merkt sich die Aufgabe: Die App fragt für sie nie wieder. **Später** schließt das Fenster nur; beim nächsten Abhaken (etwa nach „Wieder öffnen“) fragt die App erneut.

Die Ziele sind vertraulich wie die ganze Zielkarte. Ist das Auge oben rechts geschlossen, zeigt das Fenster nur „Ziel 1“, „Ziel 2“ usw.; mit **Titel zeigen** blendest du sie ein.

## Beispiele

- **Vortrag:** „Vortrag beim Partner-Meetup @Martina“ abgehakt. Martina hat das Ziel „20 Punkte durch Veröffentlichungen“. Tippe auf Ziel 1; in der Zielkarte änderst du die Art auf „Vortrag Kundenevent / Meetup“ (3 Punkte) und bestätigst.
- **Lieferziel:** „Playbook v2 freigeben @Max“ abgehakt. Max hat das Stufenziel „Playbook v2 bis 30.06.“. Der Nachweis dokumentiert die Abnahme; bewertet wird am Jahresende in der Zielkarte.
- **Kein Nachweis:** „Urlaubsantrag von Max freigeben“ betrifft Max, gehört aber zu keinem Ziel. **Nein**, und die App fragt für diese Aufgabe nicht mehr.

## Kurzschrift

Keine eigene. Entscheidend ist, dass die Person an der Aufgabe hängt, etwa mit `@Martina`, `>Martina` oder `+Martina`.

## Einstellungen

- **Ein- und ausschalten:** **Einstellungen → Funktionen → Nachweis beim Abhaken** (standardmäßig an). Wirkt nur, wenn auch **Zielkarten** eingeschaltet sind.
- Ausgeschaltet fragt die App nicht mehr; REST antwortet für diese Funktion mit 403, MCP nennt keine Ziele mehr.

## Per API und MCP

- `GET /api/zielnachweis/vorschlag?aufgabe=<id>`: mögliche Ziele (`karten` mit Person, Zielkarte und Zielen mit Nummer und Titel). Leer, wenn die Aufgabe nicht erledigt ist, „Nein“ gesagt wurde oder sie schon Nachweis ist.
- `POST /api/zielnachweis` mit `{"aufgabe_id": 123, "ziel_id": 45}`: legt den unbestätigten Nachweis an.
- `POST /api/zielnachweis/nein` mit `{"aufgabe_id": 123}`: nicht mehr fragen.
- Mit API-Token nur mit dem Recht „vertraulich“, wie bei den Zielkarten.
- **MCP:** Über `aufgabe_erledigen` wird nie automatisch ein Nachweis angelegt. Passt die Aufgabe, nennt die Antwort unter `moegliche_nachweise` die Ziele (nur mit Recht „vertraulich“). Anlegen kannst du ihn dann in der App oder mit `nachweis_erfassen` als Vorschlag.

Beispiel in Claude: „Hake ‚Vortrag beim Partner-Meetup‘ ab.“ Claude meldet dann, dass die Aufgabe zu Martinas Ziel 1 passen könnte.
