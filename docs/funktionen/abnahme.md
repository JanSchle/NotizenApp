# Abnahme

[English](../en/features/acceptance.md) · **Deutsch**

## Wozu

Was du delegierst, ist für dich erst fertig, wenn du das Ergebnis gesehen hast. Meldet ein Mitarbeiter eine Aufgabe als erledigt, hakt die App sie deshalb nicht einfach ab. Die Aufgabe bleibt in deinen Listen stehen, gelb markiert mit „erledigt gemeldet · Name · abnehmen“, bis du sie abnimmst oder zurückgibst.

## Wann eine Aufgabe als erledigt gemeldet ist

- **Zugang für Tools:** Die Person meldet über ihren Schlüssel „erledigt“ (REST `POST /api/extern/aufgaben/{id}/erledigt` oder MCP `erledigt_melden`). Ihr Kommentar steht im Verlauf.
- **Zuweisung in der App:** Ein Kollege, dem du die Aufgabe in seiner App zugewiesen hast, hakt sie ab. Bei dir steht „Erledigt gemeldet von Name – bitte abnehmen“ im Verlauf.

## So geht's

1. Auf **Heute** steht oben der Abschnitt **Zur Abnahme** mit allen gemeldeten Aufgaben. Sie bleiben zusätzlich in ihren üblichen Abschnitten und Listen (Wartet auf, Rollen, Kanban, Suche), dort mit gelbem Rand und gelbem Chip.
2. **Abnehmen:** Tippe auf den Haken der Zeile oder öffne die Aufgabe und tippe **Abnehmen**. Die Aufgabe ist erledigt, im Verlauf steht „Abgenommen (gemeldet von Name)“. Abhängige Aufgaben werden frei, wiederkehrende legen die nächste an, und passt die Aufgabe zu einer Zielkarte, fragt die App nach dem Nachweis, wie beim normalen Abhaken.
3. **Zurückgeben:** Öffne die Aufgabe, tippe **Zurückgeben …** und schreib, was noch fehlt. Die Markierung verschwindet, der Hinweis steht im Verlauf, und das Nachhaken rückt auf die übliche Frist der Person. Liegt die Aufgabe per Zuweisung bei einem Kollegen in der App, ist sie bei ihm wieder offen, mit deinem Hinweis im Verlauf. Eine Person mit Zugang für Tools sieht, dass die Abnahme nicht mehr aussteht, und kann erneut melden.

Hakst du eine gemeldete Aufgabe auf anderem Weg ab, verwirfst sie oder delegierst sie an jemand anderen, endet die Meldung ebenfalls.

## Per API und MCP

- `GET /api/abnahme`: alle Aufgaben, die auf die Abnahme warten. Jede Aufgabe trägt `gemeldet_at` (Zeitpunkt) und `gemeldet_person` (Person).
- `POST /api/aufgaben/{id}/abnehmen` und `POST /api/aufgaben/{id}/zurueckgeben` mit `{"grund": "…"}`; 409, wenn die Aufgabe nicht gemeldet ist.
- MCP: `tagesueberblick` liefert `zur_abnahme`, jede Aufgabe in den Werkzeugen `erledigt_gemeldet` (`am`, `von`). Die Werkzeuge `abnehmen` und `zurueckgeben` (Recht „schreiben“) tun dasselbe wie die Knöpfe.
- Personen sehen über ihren Zugang `wartet_auf_abnahme: true` und `gemeldet_am`, solange du nicht abgenommen hast.

## Ein- und ausschalten

**Einstellungen → Funktionen → Abnahme** (Standard: an). Ausgeschaltet gilt eine Meldung wie früher sofort als erledigt, und die Markierung verschwindet aus der Oberfläche.

## Datenschutz

Gespeichert werden nur Zeitpunkt und Person der Meldung (als Verweis, nichts im Klartext). Der Kommentar steht verschlüsselt im Verlauf wie jeder andere Eintrag.
