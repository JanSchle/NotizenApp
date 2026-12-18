# Notizbuch-Zeichen

**Verbindlich ist die Kurzschrift der A6-Karte** (in der App unter Hilfe → Kurzschrift-Karte, mit den eigenen Rollen und Personen). Wer seine Seiten danach schreibt, bekommt die treffsichersten Vorschläge. Der Scan liest auch Seiten ohne Karte: Dafür sind unten typische frei gewachsene Gewohnheiten beschrieben, abgeleitet aus echten Notizbuchseiten. Solche Beispielseiten gehören nur lokal nach `data/scan-beispiele/`, nie ins Repository. Alle Beispiele hier sind erfunden.

## 1. Verbindliche Zeichen (Karte)

**Kopfzeile:** `Datum · Termin`, z. B. „12.12. · 1:1 Max“. Ohne Rollenzeichen in der Zeile gilt die Rolle des Termins (Jour fixe → Chef-Rolle, 1:1 → Personal-Rolle). Relative Angaben wie „morgen“ oder „fr“ zählen ab diesem Datum. Ein Querstrich über die Seite beginnt einen neuen Termin.

| Zeichen am Zeilenanfang | Bedeutung |
|---|---|
| ☐ oder – | Aufgabe |
| ☒, ✓ oder durchgestrichen | erledigt, auch nachträglich angekreuzt |
| →Name | delegiert, wie `>Name` |
| `Re Stichwort:` | Nachtrag zu einer bestehenden Aufgabe, kommt in deren Verlauf |
| ? | offene Frage, wird Aufgabe „klären“ |
| ↳ (eingerückt) | Unterpunkt, gehört zur Zeile darüber |
| ohne Zeichen | Notiz, wird keine Aufgabe |

In der Zeile gilt die Kurzschrift der Vorderseite: Rolle als erstes Zeichen, `>Name`, `+Name`, `@Name`, `!`/`!!`, `*`, `#wort`, Termine wie `bis fr`, `15.1.`, `+3`, `kw3`.

**Bis zum nächsten Termin:** `bis jf` (auch `bis 1:1`, `bis termin`, „bis zum nächsten JF“) heißt fällig am nächsten Regeltermin mit der Person der Zeile, z. B. `>Max Bericht bis jf`; `bis weekly` bzw. `bis Teamrunde` am nächsten Termin dieser Runde. Gezählt wird ab dem Tag nach dem Datum (der Termin am selben Tag zählt nicht), ausgefallene und verschobene Wochen werden berücksichtigt. Nur mit „bis“: ein „Weekly vorbereiten“ bleibt ein Titel. Gibt es keinen passenden Regeltermin, bleibt die Fälligkeit leer und die Vorschau bzw. der Scan sagt warum; es wird nicht geraten. Bei `bis termin` zählt auch eine Runde, in der die Person Mitglied ist.

**Nachhaken beim Delegieren:** Ohne Datum gilt die übliche Nachhakfrist der Person (bei der Person einstellbar, 1–60 Werktage), sonst der Standard von 3 Werktagen. Mit `bis jf` ist der nächste Jour fixe der Nachhak-Termin.

## 2. Freie Gewohnheiten (ältere Seiten)

Legende: **sicher** = auf mehreren Seiten eindeutig · **Vermutung** = plausibel.

### Aufbau

- Kasten oben links mit Termin, Person oder Thema, oft mit Schraffur daneben. Datum oben rechts als `TT.MM.JJ` oder `TT.MM.`. *(sicher)*
- Waagrechte Linie trennt Termine oder Abschnitte. *(sicher)*
- Häufig zwei Spalten, rechts kurze Zusatzaufgaben oder Notizen. *(sicher)*
- Fotos zeigen oft einen Streifen der Nachbarseite, der nicht zur Seite gehört. *(sicher)*

### Zeichen

| Zeichen | Bedeutung | Status |
|---|---|---|
| ☐ leeres Kästchen | offene Aufgabe | sicher |
| ☒ Kreuz im Kästchen, auch Schrägstrich oder halbes Kreuz | erledigt | sicher / Schrägstrich Vermutung |
| „–“ Strich | auf älteren Seiten immer Notiz, nie Aufgabe | festgelegt |
| `1.` `2.` `3.` | Gesprächspunkte | sicher |
| ↳ | Unterpunkt zur Zeile darüber, auch mehrstufig | sicher |
| `→ Name` | delegiert, auch Ketten `→ Max → Martina` | sicher |
| `… – Name` am Zeilenende | betrifft die Person (wie `@Name`), nicht delegiert | festgelegt |
| `Stand?`, `?` | nachhaken | sicher |
| `!` | wichtig | sicher |
| `ab 04.08.`, `bis Do 06.08. 12:00` | Start bzw. Fälligkeit | sicher |
| Uhrzeiten, Telefonnummern, Beträge | gehören in die Notiz, keine eigene Aufgabe | sicher |
| rote Schrift | Personal- und Teamthemen | Vermutung |

### Ignorieren

Große Kreuz- oder Schraffur-Kästchen im Kopf, am Rand oder in Ecken, Skizzen, Kritzeleien sowie Text der angeschnittenen Nachbarseite.

### Seitentypen

Aufgabenlisten (Kästchen), Termin- und 1:1-Seiten, Workshop-Notizen (Striche), Gesprächsnotizen (Nummern, Beträge) und Vorfallprotokolle (Uhrzeiten, Korrekturen). Bei den letzten drei schlägt der Scan nur klar formulierte To-dos als Aufgabe vor.

## 3. Festlegungen für ältere Seiten

1. **Ältere Seiten** werden gescannt. Striche „–“ sind dort Notizen.
2. **„– Name“ am Zeilenende** heißt „betrifft“, nicht „delegiert“.
3. **Abgeschriebene Punkte** ordnet der Scan der bestehenden Aufgabe zu und schreibt einen Kommentar mit dem Datum der neuen Seite in deren Verlauf.
