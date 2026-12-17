# Entscheidungen

## Wozu

Im Weekly, im Jour fixe oder zwischen Tür und Angel wird ständig etwas entschieden. Drei Monate später weiß niemand mehr genau, **wer wann was** entschieden hat und **warum**. Das **Entscheidungslog** hält jede Entscheidung mit Datum, Beteiligten und Begründung fest. Mit einem **Prüfdatum** kommt sie rechtzeitig wieder auf den Tisch: Dann bestätigst du sie, hebst sie auf oder ersetzt sie durch eine neue.

Aus einer Entscheidung entstehen oft Aufgaben. Diese **Folgeaufgaben** legst du direkt an der Entscheidung an; sie sind ganz normale Aufgaben und verweisen in ihrem Verlauf zurück auf die Entscheidung.

## So geht's

**Frei festhalten:**

1. Öffne **Entscheidungen** in der Navigation (auf dem iPhone unter **Mehr**).
2. Tippe auf **+ Entscheidung**.
3. Trage ein, **was** entschieden wurde. Das **Datum** steht auf heute.
4. Optional: **Entschieden von** (z. B. „Max Muster“ oder „Weekly“), **Person oder Runde**, **Beteiligte** (mit Komma getrennt) und die **Begründung**.
5. Optional ein **Prüfdatum**: direkt wählen oder schnell mit **+3 Monate**, **+6 Monate** oder **+1 Jahr**.
6. Optional **Folgeaufgaben** in Kurzschrift wie in der Schnellerfassung, z. B. `>Martina Richtlinie anpassen bis kw3`. Ohne Rolle im Text gilt die Rolle aus der Auswahl daneben. **Dazu** sammelt sie, angelegt werden sie mit dem Speichern.
7. **Speichern.**

**Im Gesprächsmodus:** Neben „>Name“, „Ich“ und „+Name“ gibt es den vierten Knopf **Entscheidung**. Er öffnet ein Feld für den Text, wer entschieden hat (im Jour fixe der Chef, im Weekly die Runde, sonst du) und eine Begründung. **Festhalten** merkt sie im Gespräch vor. Wenn du das Gespräch beendest, stehen die Entscheidungen im Protokoll unter „Entscheidungen“ und landen im Entscheidungslog, mit der Person bzw. Runde und dem Gespräch als Quelle. Die Teilnehmer gelten als Beteiligte.

**Aus der Chef-Mappe:** Bei Themen in der Gruppe **Entscheiden lassen** steht der Knopf **Entscheidung festhalten**. Er öffnet das Formular, vorbelegt mit dem Thema und dem Chef. Speichern legt die Entscheidung an und hakt das Thema ab.

**Prüfen:** Ist das Prüfdatum erreicht, steht die Entscheidung auf **Heute** unter **Entscheidungen prüfen** und im **Kalender** an diesem Tag. Du hast drei Möglichkeiten:

- **Bestätigen:** Sie gilt weiter. Du wählst das nächste Prüfdatum (3 Monate, 6 Monate, 1 Jahr) oder „Nicht mehr prüfen“.
- **Aufheben:** Sie gilt nicht mehr und bleibt mit Status „aufgehoben“ im Log.
- **Ersetzen:** Du hältst die neue Entscheidung fest. Die alte bekommt den Status „ersetzt“ und verweist auf die neue.

**Suchen und filtern:** Auf der Seite **Entscheidungen** durchsucht das Suchfeld Text, Begründung, Beteiligte und „entschieden von“. Filter gibt es für den **Status** (gültig, aufgehoben, ersetzt), **Person oder Runde** (eine Person findet auch die Entscheidungen ihrer Runden), den **Zeitraum** und **zu prüfen**. Ein Tipp auf eine Entscheidung öffnet die Details mit Quelle, Folgeaufgaben und den Knöpfen **Bestätigen**, **Bearbeiten**, **Aufheben**, **Ersetzen** und **Löschen**.

**Exportieren:** Unter der Liste laden **Markdown** und **CSV** die angezeigten Entscheidungen herunter (mit Filter nur die Treffer). Die CSV-Datei nutzt Semikolons und öffnet sich direkt in Excel.

## Beispiele

- **Jour fixe:** Max Muster entscheidet, dass der Pentest-Dienstleister gewechselt wird. Im Gesprächsmodus **Entscheidung** tippen, Begründung „Preis und Verfügbarkeit“. Danach an der Entscheidung die Folgeaufgabe `>Martina Ausschreibung vorbereiten bis +14` anlegen.
- **Weekly:** Die Runde beschließt, dass die Rufbereitschaft am Wochenende bleibt, Prüfdatum in 6 Monaten. Im Juni steht sie auf „Heute“ und wird bestätigt oder ersetzt.
- **Chef-Mappe:** Das Thema „Budget Schulungen 2027“ steht unter „Entscheiden lassen“. Nach dem Gespräch **Entscheidung festhalten**: „Budget freigegeben, 20.000 €“. Das Thema ist danach erledigt.

## Einstellungen

Ein- und ausschalten unter **Einstellungen → Funktionen → Entscheidungen**. Ausgeschaltet verschwinden der Menüpunkt, der Abschnitt auf „Heute“, die Einträge im Kalender, der Knopf im Gesprächsmodus und der Knopf in der Chef-Mappe. Die Entscheidungen bleiben gespeichert; API und MCP bleiben nutzbar.

## Per API und MCP

- REST:
  - `GET /api/entscheidungen`: alle Entscheidungen, neueste zuerst; Filter `status` (gueltig, aufgehoben, ersetzt, alle), `person`, `von`, `bis`, `zu_pruefen=1`, `suche`, `aufgabe` (Quelle oder Folgeaufgabe)
  - `GET /api/entscheidungen/{id}`: eine Entscheidung mit Folgeaufgaben
  - `POST /api/entscheidungen` mit `{text, datum?, entschieden_von?, beteiligte?, begruendung?, person_id?, pruefen_am?, aufgabe_id?, folgeaufgaben?: ["Kurzschrift", …], rolle?}`
  - `PATCH /api/entscheidungen/{id}`: ändern; bestätigen mit neuem `pruefen_am` (oder `null`), aufheben mit `status: "aufgehoben"`
  - `POST /api/entscheidungen/{id}/ersetzen` mit der neuen Entscheidung; die alte wird „ersetzt“
  - `POST /api/entscheidungen/{id}/aufgaben` mit `{kurzschrift, rolle?}` (neue Folgeaufgabe) oder `{task_id}` (vorhandene Aufgabe verknüpfen); `DELETE /api/entscheidungen/{id}/aufgaben/{task}` löst die Verknüpfung
  - `DELETE /api/entscheidungen/{id}`: löschen (Folgeaufgaben bleiben)
  - `POST /api/gespraeche` nimmt im Protokoll die Liste `entscheidungen` an (`titel` = Entscheidung, `notiz` = Begründung, `wer` = entschieden von).
- MCP:
  - `entscheidungen` (lesen): suchen und filtern (`suche`, `status`, `person`, `von`, `bis`, `zu_pruefen`) oder mit `id` eine einzelne
  - `entscheidung_anlegen` (schreibt): z. B. `text: "Pentest-Dienstleister wird gewechselt", person: "Max", pruefen_am: "30.6."` (Datum oder Kurzform wie `+12w`), `folgeaufgaben: ["S >Martina Ausschreibung vorbereiten"]`
  - `entscheidung_aendern` (schreibt): Felder, `status`, `ersetzt_durch`, `pruefen_am` (bestätigen), `ersetzen: {text, …}` für eine neue Entscheidung, weitere `folgeaufgaben`
  - `gespraech_protokoll_speichern` nimmt `entscheidungen` an und legt sie im Log an.
  - Beispiel an Claude: „Was haben wir im letzten Jahr zum Thema Homeoffice entschieden?“ oder „Welche Entscheidungen muss ich diese Woche prüfen?“

## Datenschutz

Text, Begründung, „entschieden von“ und Beteiligte sind mit deinem Datenschlüssel verschlüsselt (AES-256-GCM). Im Klartext stehen nur Datum, Status, Prüfdatum und die Verweise auf Person, Gespräch und Aufgabe, weil der Server sie für „Heute“, Kalender und Filter braucht. Die Suche läuft über die entschlüsselten Inhalte, nicht in der Datenbank. Stammt eine Entscheidung aus einer vertraulichen Aufgabe, ist sie wie diese verdeckt: in der App, solange das Auge zu ist, und für API-Zugänge ohne Recht „vertraulich“ (nur Datum und Status, keine Änderungen). Entscheidungen und ihre Folgeaufgaben sind Teil der Sicherung.
