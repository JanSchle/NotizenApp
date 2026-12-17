# Kalender

## Wozu

Der Kalender zeigt, wann etwas fällig ist und wann du bei jemandem nachhaken willst, verteilt über Tage und Wochen. So erkennst du volle Tage früh und kannst Termine verschieben.

## So geht's

1. Öffne **Kalender** in der Navigation.
2. Wähle oben die Ansicht:
   - **Monat**: der ganze Monat, je Tag die Einträge
   - **Woche**: sieben Spalten von Montag bis Sonntag
   - **Agenda**: eine Liste der nächsten Tage, gut fürs iPhone
3. Was du siehst:
   - **Fälligkeiten** in der Farbe ihrer Rolle
   - **Nachhaken**-Termine bei delegierten Aufgaben
   - **Termine**, aus denen eine Aufgabe stammt („Aus Termin“), in Grau
   - **Regeltermine** wie Weekly, Jour fixe oder 1:1 mit Uhr-Symbol und Uhrzeit, so wie sie in der jeweiligen Woche liegen: verschobene Wochen am neuen Tag, ausgefallene gar nicht, pausierte Termine nie. Antippen öffnet den Gesprächsmodus der Person bzw. Runde. Regeltermine lassen sich im Kalender nicht ziehen; verschieben geht unter **Termine → Woche anpassen**.
   - Überfälliges erscheint am heutigen Tag
4. **Verschieben:** Zieh einen Eintrag auf einen anderen Tag. Die Fälligkeit bzw. das Nachhak-Datum ändert sich.
5. **Neu anlegen:** Tippe auf einen Tag. Die Schnellerfassung öffnet sich mit diesem Datum.
6. **Filtern:** Über die Filterleiste nach Rolle, Person oder nur Fälliges bzw. nur Nachhaken. Regeltermine gehören zur Art **Termin**. Mit einem Personenfilter siehst du die Termine dieser Person und die Runden, in denen sie Mitglied ist.

## Beispiele

- Freitag: In der Wochenansicht siehst du, dass Mittwoch voll ist, und ziehst zwei Aufgaben auf Donnerstag.
- Vor dem Urlaub: In der Monatsansicht alles in der Urlaubswoche auf danach verschieben.

## Einstellungen

Unter **Einstellungen → Funktionen → Kalender** schaltest du den Kalender aus und wieder ein. Ein Mini-Kalender lässt sich auch als Baustein in ein Dashboard legen.

Ein Abo für Outlook gibt es bewusst nicht.

## Per API und MCP

- REST: `GET /api/kalender?von=…&bis=…` (höchstens 92 Tage)
- MCP: Werkzeug `kalender`, z. B. „Was ist nächste Woche fällig?“

## Datenschutz

Vertrauliche Einträge sind verdeckt, solange das Auge oben rechts geschlossen ist.
