# Kanban

## Wozu

Das Kanban zeigt deine Aufgaben als Karten in Spalten. So siehst du auf einen Blick, was ansteht, was diese Woche dran ist und was bei anderen liegt. Wenn du eine Karte in eine andere Spalte ziehst, ändert sich die Aufgabe entsprechend.

## So geht's

1. Öffne **Kanban** in der Navigation (auf dem iPhone in der unteren Leiste).
2. Wähle oben, wonach die Spalten gebildet werden:
   - **Status-Fluss** (Standard): Eingang · Diese Woche · Heute · Wartet auf · Erledigt
   - **Rolle**: eine Spalte je Rolle
   - **Person**: eine Spalte je Hauptperson
   - **Priorität**: normal, wichtig, dringend
3. Zieh eine Karte in eine andere Spalte. Was sich dabei ändert:

| Ziel | Wirkung |
|---|---|
| Eingang | Fälligkeit wird entfernt |
| Diese Woche | fällig am Freitag dieser Woche; ab Freitag am Sonntag. Am Sonntag geht das nicht mehr: dann „Heute“ nehmen oder das Datum im Detail setzen |
| Heute | fällig heute |
| Wartet auf | die App fragt, an wen du delegierst, und setzt ein Nachhak-Datum |
| Erledigt | Aufgabe erledigt |
| andere Rolle, Person, Priorität | dieser Wert wird geändert |

4. Tippe eine Karte an, um das Detail zu öffnen.

**Auf dem iPhone:** Wische zwischen den Spalten. Zum Ziehen hältst du eine Karte kurz gedrückt. Wenn das Ziehen hakt, nimm den Knopf „⋯“ auf der Karte → **Verschieben nach …**.

Die Spalte **Erledigt** zeigt die letzten 14 Tage.

## Beispiele

- Montagmorgen: Ziehe, was heute dran ist, aus „Diese Woche“ nach „Heute“. Deine Top 3 markierst du dann mit dem Stern.
- Nach dem Jour fixe: Ziehe eine Karte nach „Wartet auf“ und wähle Martina, die App setzt das Nachhaken nach ihrer üblichen Frist (ohne eigene Frist in drei Werktagen).
- Spalten nach **Person**: zeigt vor einem 1:1, was zu wem gehört.

## Einstellungen

Unter **Einstellungen → Funktionen → Kanban** schaltest du das Kanban aus und wieder ein. Ausgeschaltet verschwindet der Menüpunkt; deine Aufgaben bleiben unverändert.

Ein Kanban kannst du auch als Baustein in ein Dashboard legen (siehe Dashboards).

## Per API und MCP

Das Kanban ist eine Ansicht auf deine Aufgaben. Per API und MCP änderst du dieselben Felder direkt, z. B. mit `aufgabe_aendern` (`faellig`, `top3`, `wartet_auf`, `rolle`, `prio`) oder `aufgabe_erledigen`.

## Datenschutz

Vertrauliche Aufgaben erscheinen als verdeckte Karten, solange das Auge oben rechts geschlossen ist.
