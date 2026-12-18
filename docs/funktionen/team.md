# Team-Übersicht

## Wozu

Wer viel delegiert, verliert schnell den Überblick, was bei wem liegt. Die **Team-Übersicht** zeigt je Person auf einen Blick: wie viel offen delegiert ist, **wie lange** es schon liegt, was **überfällig** ist und wie schnell Delegiertes **zurückkommt**. So siehst du früh, wer überlastet ist, und hast die Zahlen im Weekly gleich dabei.

## So geht's

1. Öffne **Team** in der Navigation (auf dem iPhone unter **Mehr**).
2. Oben stehen die Summen: **offen delegiert**, **überfällig**, **Nachhaken fällig** und wie viele Personen auf **Rot** stehen.
3. Darunter eine Karte je Person, die kritischsten zuerst (rot, gelb, grün, dann die mit den meisten offenen Delegationen). Jede Karte zeigt:
   - die **Ampel** mit dem Grund, z. B. „2 überfällig · älteste seit 35 Tagen“
   - **offen delegiert**, **überfällig** und **Nachhaken fällig**
   - **älteste**: wie lange die älteste offene Delegation schon liegt (der Median steht im Tooltip)
   - **Durchlauf (Median)**: wie viele Tage es in den letzten 90 Tagen typischerweise von der Delegation bis „erledigt“ gedauert hat
   - **erledigt in 30 Tagen**: an die Person delegiert und in den letzten 30 Tagen erledigt
   - **offene Themen** für das nächste Gespräch, falls es welche gibt
   - einen **Balken** der offenen Delegationen nach Liegezeit: bis 7 Tage, 8–14, 15–30 und über 30 Tage (von hell nach rot)
4. **Aufgaben zeigen** klappt die offenen Delegationen der Person auf, nach Datum sortiert (Nachhaken, sonst Fälligkeit; Überfälliges zuerst). Ein Tipp öffnet die Aufgabe.
5. **Agenda** öffnet die Personenseite mit der Agenda. **Nachhaken** öffnet den fertigen Nachhak-Text für alles, was auf die Person wartet (siehe [Sammel-Nachhaken](nachhaken.md)).
6. Oben rechts wählst du **Nur Mitarbeiter** oder **Alle**. „Alle“ zeigt zusätzlich Kollegen, Chef und andere, sobald etwas an sie delegiert ist oder in den letzten 30 Tagen erledigt wurde. Das Gerät merkt sich die Wahl.

**Ampel:**

- **Rot:** mindestens 2 überfällige Delegationen oder die älteste liegt länger als 30 Tage.
- **Gelb:** 1 überfällige, ein fälliges Nachhaken oder die älteste liegt länger als 14 Tage.
- **Grün:** sonst.

**Im Gesprächsmodus:** Führst du ein Gespräch mit einer **Runde** (z. B. dem Weekly), steht über der Agenda eine kleine Tabelle der Mitglieder mit Ampel, offen, überfällig und ältester Delegation. Bei einer einzelnen Person steht dort eine Zeile, z. B. „3 delegiert offen · 1 überfällig · älteste 18 Tage“. Ohne Delegationen erscheint nichts.

**Was zählt:**

- **Offen delegiert** sind Aufgaben im Status „wartet“, die auf die Person warten. **Runden** stehen nicht in der Übersicht, nur ihre Mitglieder.
- **Liegezeit** zählt ab dem Zeitpunkt der Delegation. Delegierst du eine Aufgabe an jemand anderen, beginnt die Zeit neu.
- **Erledigt** zählt eine Aufgabe für die Person, wenn sie beim Erledigen noch an sie delegiert war. Hebst du die Delegation vorher auf, zählt sie nicht mehr für die Person. Verworfene Aufgaben zählen nicht.
- **Vertrauliche** Aufgaben zählen in allen Zahlen mit. Ihr Titel erscheint wie überall nur, wenn vertrauliche Inhalte sichtbar sind.
- Die Zahlen rechnet der Server über alle Aufgaben, auch über älteres Erledigtes. Offline zeigt die Seite dieselben Zahlen aus den geladenen Aufgaben; „erledigt“ und Durchlauf sind dann unvollständig, ein Hinweis sagt das.

## Beispiele

- **Weekly vorbereiten:** Montag früh **Team** öffnen. Max Muster steht auf Rot: „2 überfällig“. **Aufgaben zeigen**, die beiden Punkte ins Weekly mitnehmen oder gleich **Nachhaken**.
- **Überlastung erkennen:** Martina Muster hat 9 offene Delegationen, der Balken ist zur Hälfte gelb und rot, der Durchlauf liegt bei 21 Tagen. Zeit, im 1:1 Prioritäten zu klären oder etwas umzuverteilen.
- **Im Weekly:** Im Gesprächsmodus der Runde „Weekly“ steht oben die Tabelle der Teamleiter. Wer gelb oder rot hat, kommt zuerst dran.

## Einstellungen

Ein- und ausschalten unter **Einstellungen → Funktionen → Team-Übersicht**. Ausgeschaltet verschwinden der Menüpunkt und der Block im Gesprächsmodus. API und MCP bleiben nutzbar.

## Per API und MCP

- REST: `GET /api/team` liefert `{tag, summen, personen}`. Je Person `ampel`, `gruende`, `offen`, `ueberfaellig`, `nachhaken_faellig`, `aelteste_tage`, `median_tage`, `alter` (`bis7`, `bis14`, `bis30`, `ueber30`), `erledigt_30`, `durchlauf_median`, `durchlauf_n`, `themen` und `punkte` (offene Delegationen mit Liegezeit `tage`). Ohne Recht „vertraulich“ heißen vertrauliche Punkte „Vertraulich“ und tragen `verdeckt: true`.
- MCP: `team_uebersicht` (lesen), z. B. „Wer im Team ist gerade überlastet?“. Mit `person` nur diese Person oder die Mitglieder einer Runde (dann mit den offenen Aufgaben), `nur_mitarbeiter: true` lässt alle anderen weg, `mit_aufgaben: true` liefert die Aufgaben auch ohne `person`.
