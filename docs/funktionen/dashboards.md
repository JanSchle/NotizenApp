# Dashboards

## Wozu

Ein Dashboard ist deine eigene Übersicht: Kennzahlen, Diagramme und Listen, die du dir selbst zusammenstellst, z. B. für den Wochenstart oder für dein Team.

## So geht's

1. Öffne **Dashboards** in der Navigation.
2. **Aus einer Vorlage:** „Wochenstart“, „Team und Führung“ oder „Nur Kennzahlen“ übernehmen. Oder „+ Neu“ für ein leeres Dashboard.
3. **Baustein hinzufügen** mit dem Assistenten in drei Schritten:
   1. **Was:** welche Aufgaben, z. B. Rolle Security, nur Delegiertes, fällig diese Woche, Person Martina
   2. **Wie:** die Darstellung
   3. **Wo:** Größe und Position
   Schon beim Einrichten siehst du eine Vorschau mit deinen echten Daten.
4. **Darstellungen:**

| Baustein | Zeigt |
|---|---|
| Kennzahl | eine große Zahl, z. B. Überfällig (rot, wenn größer 0) |
| Balken | Anzahl je Rolle, Person oder Status |
| Verlauf | z. B. erledigt pro Woche |
| Anteil | z. B. Anteil delegiert |
| Liste | die Aufgaben selbst, gefiltert |
| Mini-Kanban | ein kleines Board mit eigenem Filter |
| Mini-Kalender | die nächsten Tage |

5. **Tippen auf eine Zahl oder einen Balken** zeigt die Aufgaben dahinter.
6. **Startseite:** Mit dem Stern wird ein Dashboard zur Startseite der App.
7. **Reihenfolge:** Mit „Nach vorn“ und „Nach hinten“ ordnest du die Reiter.

## Beispiele

- **Montag:** Überfällig, Diese Woche fällig, Wartet auf mit Nachhaken fällig, Liste Top 3.
- **Team:** Balken „Delegiert je Person“, Liste „Nachhaken diese Woche“.
- **Jour fixe Chef:** Liste der Themen mit dem Chef.

## Einstellungen

Unter **Einstellungen → Funktionen → Dashboards** schaltest du Dashboards aus. Dann startet die App wieder mit „Heute“. Die Dashboards bleiben gespeichert.

Der Admin kann Vorlagen für alle Konten freigeben.

## Per API und MCP

- REST: `GET/PUT /api/dashboards`, `GET /api/statistik`
- MCP: `dashboards`, `dashboard_auswerten` („Wie sieht mein Wochenstart aus?“), `dashboard_anlegen`, `baustein_hinzufuegen`

## Datenschutz

Ein Dashboard speichert nur Filter und Darstellung, nie Aufgabeninhalte. Vertrauliche Aufgaben zählen in Zahlen mit, ihre Titel bleiben verdeckt, solange das Auge geschlossen ist.
