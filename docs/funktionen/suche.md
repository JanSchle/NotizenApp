# Suche über alles

## Wozu

Du weißt noch, dass es um „Rechenzentrum“ ging, aber nicht mehr, ob das eine Aufgabe war, eine Entscheidung im Weekly, ein Meilenstein im Vorhaben oder eine Notiz im 1:1. Die **Suche** findet es an einer Stelle: Aufgaben (auch erledigte und verworfene), **Entscheidungen**, **Vorhaben** mit Meilensteinen, gemeinsamen Aufgaben und Verlauf, **Gesprächsprotokolle** und die **Personalakte**.

## So geht's

1. Tippe oben rechts auf die **Lupe** (oder öffne `#/suche`).
2. Gib einen oder mehrere Begriffe ein. **Alle Wörter** müssen vorkommen, egal in welchem Feld; Groß- und Kleinschreibung und Akzente spielen keine Rolle („prufer“ findet „Prüfer“).
3. Oben stehen wie bisher die Aufgaben (**Offen**, **Erledigt und verworfen**) mit Sortierung und Filtern. Darunter folgen ab zwei Zeichen die Abschnitte **Entscheidungen**, **Vorhaben**, **Gespräche** und **Personalakte**, je mit Anzahl.
4. Jede Zeile zeigt den Titel, einen kurzen Ausschnitt um den Treffer (die Suchwörter sind gelb markiert), die Art (z. B. „Meilenstein“ oder „Gespräch“), den Zusammenhang (Vorhaben, Person) und das Datum. **Antippen** öffnet die Entscheidung, das Vorhaben oder die Person, bei der das Protokoll bzw. die Personalakte steht.
5. Mit den Chips **Aufgaben**, **Entscheidungen**, **Vorhaben**, **Gespräche** und **Personalakte** grenzt du auf einzelne Bereiche ein. Keiner gewählt heißt: alle. Die Filter für Status, Rolle und „Vertraulich“ gelten nur für Aufgaben.

Gut zu wissen:

- Je Bereich zeigt die Suche höchstens die **50 neuesten** Treffer. Sind es mehr, steht das im Abschnitt; ein weiteres Wort grenzt ein.
- **Vorhaben** findet nur, wer darin Mitglied ist. Ein Treffer im Namen eines Vorhabens zeigt das Vorhaben selbst, nicht jeden seiner Meilensteine; „Kranich Abnahme“ findet dagegen den Meilenstein „Abnahme“ im Vorhaben Kranich.
- Ausgeschaltete Funktionen (Einstellungen → Funktionen) werden nicht durchsucht und haben keinen Chip.

## Vertrauliches

Die **Personalakte** und **Entscheidungen aus vertraulichen Aufgaben** erscheinen nur, wenn Vertrauliches sichtbar ist, also mit dem **Auge** oben rechts. Ist es zu, zeigt der Abschnitt nur „N weitere nur mit sichtbarem Vertraulichem“. Vertrauliche Aufgaben werden wie bisher bei geschlossenem Auge nur nach Personen durchsucht. Gesprächsprotokolle zeigt die Suche in der App wie die Personenseite.

## Beispiele

- „rechenzentrum“: das Vorhaben „Neues Rechenzentrum“, die Entscheidung „Standort Süd für das Rechenzentrum“ und das 1:1 mit Martina Muster, in dem es besprochen wurde.
- „martina feedback“: Feedback-Einträge in der Personalakte von Martina Muster (mit offenem Auge).
- „audit februar“: der Meilenstein „Internes Audit“ im Februar und die Entscheidung „Audit im Februar statt März“ aus dem Verlauf eines Vorhabens.

## Per API und MCP

- `GET /api/suche?q=<Text>&bereiche=entscheidungen,vorhaben,gespraeche,personalakte` liefert je Bereich `anzahl`, `verdeckt` und bis zu 50 `treffer` (art, id, bei Unterpunkten von Vorhaben `vorhaben_id`, titel, kontext, ausschnitt, datum, link). Aufgaben sucht weiterhin `GET /api/aufgaben`.
- MCP-Werkzeug `alles_suchen` (Recht „lesen“) mit `suche` und optional `bereiche`, Ergebnis als kompaktes JSON, z. B. „Wo kam zuletzt das Rechenzentrum vor?“.
- Ein API-Zugang ohne Recht „vertraulich“ durchsucht Personalakte, Gesprächsprotokolle und Entscheidungen aus vertraulichen Aufgaben gar nicht. `verdeckt` nennt dann die Zahl dieser Einträge, nicht die Treffer, damit sich über die Suche nicht abfragen lässt, was darin steht.

## Datenschutz

Die Inhalte bleiben verschlüsselt gespeichert. Der Server entschlüsselt sie nur für die Suche im Arbeitsspeicher, mit denselben Schlüsseln und Zugriffsregeln wie die jeweilige Funktion; es gibt keinen Suchindex auf der Festplatte. Suchbegriffe werden nicht gespeichert.
