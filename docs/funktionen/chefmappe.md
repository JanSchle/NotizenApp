# Chef-Mappe

## Wozu

Im Jour fixe ist die Zeit knapp. Die Chef-Mappe sortiert deine Themen für den Chef danach, was du von ihm brauchst:

- **Entscheiden lassen:** Er muss etwas freigeben oder entscheiden. Ist entschieden, hält **Entscheidung festhalten** das Ergebnis im [Entscheidungslog](entscheidungen.md) fest und hakt das Thema ab.
- **Eskalieren:** Etwas hängt, und du brauchst seine Unterstützung.
- **Informieren:** Er soll Bescheid wissen, es gibt nichts zu tun.

Damit kommen die Entscheidungen zuerst dran, und Informationen fallen notfalls hinten runter oder gehen per Mail.

## So geht's

1. Sammle Themen für den Chef wie gewohnt, z. B. `+Chef Budget 2027 freigeben`.
2. Öffne das Thema (antippen). Unter **Chef-Mappe** wählst du **Entscheiden lassen**, **Eskalieren** oder **Informieren**. Das Feld gibt es nur bei Themen, nicht bei Aufgaben.
3. Unter **Personen → Chef** steht der Abschnitt **Chef-Mappe** mit den Themen nach Kategorie.
4. **Mappe kopieren** legt sie als Text in die Zwischenablage, z. B. für die Einladung zum Jour fixe (Beispiel unten).
5. **Agenda kopieren** (oben im Personen-Detail) gruppiert die Themen ebenfalls nach Kategorie. Themen ohne Kategorie stehen dort unter „Weitere Themen“.
6. Im **Gesprächsmodus** (Jour fixe starten) ist die Agenda beim Chef genauso gruppiert.

So sieht die kopierte Mappe aus:

```
Mappe für Chef, Stand 15.12.2026

Entscheiden lassen:
• Budget 2027 freigeben (bis Fr 18.12.)

Eskalieren:
• Dienstleister liefert Pentest-Bericht nicht

Informieren:
• Audit ISO 27001 bestanden
```

Der Abschnitt erscheint bei jeder Person mit der Beziehung „Chef“ und bei allen Personen, bei denen mindestens ein Thema eine Kategorie hat. So kannst du die Mappe auch für eine andere Führungskraft oder einen Kunden nutzen.

## Beispiele

- **Jour fixe:** Drei Punkte zum Entscheiden, einer zum Eskalieren, vier zum Informieren. Du schickst die Mappe am Vorabend, damit er sich vorbereiten kann, und gehst morgens die Entscheidungen zuerst durch.
- **Aus dem Weekly mit den Führungskräften:** Max meldet, dass ein Dienstleister nicht liefert. Du legst `+Chef Dienstleister liefert nicht` an und setzt die Kategorie auf **Eskalieren**.
- **Nur informieren:** Ist die Zeit um, kopierst du den Teil „Informieren“ aus der Mappe in eine kurze Mail.

## Kurzschrift

Die Kategorie setzt du im Thema, nicht in der Kurzschrift. Themen für den Chef legst du mit `+Chef Thema` an (oder mit seinem Kürzel).

## Einstellungen

Ein- und ausschalten unter **Einstellungen → Funktionen → Chef-Mappe**. Ausgeschaltet verschwinden das Feld im Thema, der Abschnitt im Personen-Detail und die Gruppierung im Gesprächsmodus. Die gespeicherten Kategorien bleiben erhalten.

## Per API und MCP

- REST: `PATCH /api/aufgaben/{id}` mit `{"mappe": "entscheiden" | "eskalieren" | "informieren" | null}`. `GET /api/agenda/{personId}` liefert die Agenda als Markdown, nach Kategorie gruppiert.
- MCP:
  - `chef_mappe` (lesen): Themen nach Kategorie mit kopierfertigem Text. Ohne `person` nimmt es die Person mit der Beziehung „Chef“. Beispiel: „Was habe ich für den Chef zum Entscheiden?“
  - `aufgabe_anlegen` und `aufgabe_aendern` mit `mappe` setzen die Kategorie.
  - `gespraech_vorbereiten` liefert beim Chef die Mappe mit.

## Datenschutz

- Die Kategorie ist nur ein Merkmal am Thema (unverschlüsselt, ohne Inhalt). Titel und Notizen bleiben wie immer verschlüsselt.
- Vertrauliche Themen stehen in der Mappe. Beim Kopieren weist die App darauf hin („enthält ein vertrauliches Thema“).
- API-Tokens ohne Recht „vertraulich“ sehen vertrauliche Themen in der Mappe nur als „Vertraulich“, ohne Titel und Notiz.
