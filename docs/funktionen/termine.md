# Regeltermine

## Wozu

Viele Gespräche kommen jede Woche wieder: das Weekly mit den Führungskräften, der Jour fixe mit dem Chef, die 1:1s. Ein **Regeltermin** hält fest, wann so ein Termin normalerweise ist, zum Beispiel „mittwochs 13:00“. Einzelne Wochen verschiebst du oder lässt sie ausfallen, ohne die Regel zu ändern. Am Tag des Termins steht er auf **Heute**, mit Agenda und Start des Gesprächsmodus.

Regeltermine sind eigene Einträge, getrennt von den Personen. Ein Termin kann mit einer Person oder Runde verbunden sein (dann gibt es Agenda und Gesprächsmodus), er kann aber auch nur einen Titel haben, zum Beispiel „Bereichsrunde“.

## So geht's

**Termin anlegen:**

1. Öffne **Termine** in der Navigation (auf dem iPhone unter **Mehr**).
2. Tippe auf **+ Termin**.
3. Wähle **Mit Person oder Runde**, zum Beispiel die Runde „Weekly“. Ohne Person gibst du einen **Titel** ein.
4. Wähle **Wochentag** und **Uhrzeit**, bei Bedarf **alle 2 Wochen**.
5. **Speichern.** Der Termin steht in der Liste mit seiner Regel und dem nächsten Termin, z. B. „mittwochs 13:00 · Runde · nächster: Mi 16.12., 13:00“.

**Eine Woche anpassen:**

1. Tippe beim Termin auf **Woche anpassen**.
2. Wähle mit ‹ und › die Woche.
3. Ändere **Tag** (innerhalb derselben Woche) und **Uhrzeit** und tippe **Speichern**, oder tippe **Fällt diese Woche aus**.
4. Mit **Wie üblich** nimmst du die Änderung für diese Woche zurück.

Die Regel bleibt dabei unverändert. In der Liste steht dann „(verschoben)“.

**Bearbeiten, pausieren, löschen:** Über den Stift beim Termin änderst du Person, Titel, Tag und Uhrzeit. **Pausieren** nimmt den Termin aus „Heute“ heraus, bis du ihn wieder aktivierst (z. B. in den Ferien). **Löschen** entfernt nur den Termin; Person, Runde und Themen bleiben.

**Auf „Heute“:** Am Tag des Termins steht er unter **Termine heute**, mit Uhrzeit, Anzahl der offenen Themen und den Knöpfen **Agenda** und **Starten** (Gesprächsmodus). Mit dem **×** nimmst du ihn von Hand von der Seite, zum Beispiel wenn er vorbei ist. Er verschwindet nicht von selbst. Über **wieder zeigen** holst du ihn für heute zurück; am nächsten Termintag steht er ohnehin wieder da.

**Im Kalender:** Alle aktiven Regeltermine stehen auch im **Kalender**, mit Uhrzeit und so, wie sie in der jeweiligen Woche liegen (verschoben, ausgefallen). Antippen öffnet den Gesprächsmodus.

## Beispiele

- **Weekly mit den Führungskräften:** Runde „Weekly“ mit Martina und Max, Regeltermin mittwochs 13:00. In der Woche vor Weihnachten auf Dienstag 10:00 verschieben, zwischen den Jahren ausfallen lassen.
- **Jour fixe:** Person „Chef“, donnerstags 9:30, alle 2 Wochen.
- **Bereichsrunde ohne Agenda:** nur Titel „Bereichsrunde“, montags 9:00.

## Einstellungen

Ein- und ausschalten unter **Einstellungen → Funktionen → Regeltermine**. Ausgeschaltet verschwinden der Menüpunkt **Termine** und die Termine auf „Heute“. Die Termine bleiben gespeichert.

## Per API und MCP

- REST:
  - `GET /api/termine`: alle Termine, sortiert nach dem nächsten Vorkommen
  - `POST /api/termine` mit `{titel?, person_id?, regel: {wochentag: 1–7, uhrzeit: "13:00", alle?: 2}}` (Titel oder Person ist Pflicht)
  - `PATCH /api/termine/{id}`: ändern; eine Woche anpassen über `regel.abweichungen` (Schlüssel = Montag der Woche, Wert `{datum?, uhrzeit?, ausfall?}`); `aktiv: false` pausiert; `ausgeblendet_am: "YYYY-MM-DD"` nimmt ihn an diesem Tag von „Heute“, `null` holt ihn zurück
  - `DELETE /api/termine/{id}`
  - `GET /api/daten` liefert die Termine mit (Feld `termine`)
- MCP:
  - `termine` (lesen): Regel, nächstes Vorkommen, Abweichungen, verbundene Person oder Runde
  - `termin_anlegen` (schreibt): z. B. `person: "Weekly", regel: "mi 13:00"`
  - `termin_aendern` (schreibt): `regel` (Abweichungen bleiben), `woche: {woche, datum?, uhrzeit?, ausfall?, zuruecksetzen?}`, `aktiv`, `heute_entfernen`
  - `termin_loeschen` (schreibt)
  - `personen` zeigt bei einer Person bzw. Runde ihre Termine.
  - Beispiel an Claude: „Verschieb das Weekly nächste Woche auf Dienstag 10 Uhr.“

## Datenschutz

Der Titel ist mit deinem Datenschlüssel verschlüsselt. Wochentag, Uhrzeit und Abweichungen stehen unverschlüsselt in der Datenbank, weil sie keine Inhalte tragen und der Server sie für „Heute“ braucht. Regeltermine sind Teil der Sicherung.
