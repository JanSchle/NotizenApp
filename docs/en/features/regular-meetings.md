# Regular meetings

[Deutsch](../../funktionen/termine.md) · **English**

## What for

Many meetings come back every week: the weekly with your team leads, the Jour fixe (regular one-on-one with your manager), the one-on-ones. A **Regeltermin** (regular meeting) records when such a meeting normally takes place, for example „mittwochs 13:00“ (Wednesdays at 13:00). You can move or cancel single weeks without changing the rule. On the day of the meeting it appears on **Heute** (Today), with the agenda and a button to start the meeting mode.

Regular meetings are separate entries, independent of people. A meeting can be linked to a person or round (then you get the agenda and the meeting mode), or it can just have a title, for example „Bereichsrunde“ (department round).

## How it works

**Create a meeting:**

1. Open **Termine** (meetings) in the navigation (on the iPhone under **Mehr**, more).
2. Tap **+ Termin**.
3. Choose **Mit Person oder Runde** (with person or round), for example the round „Weekly“. Without a person, enter a **Titel** (title).
4. Choose **Wochentag** (weekday) and **Uhrzeit** (time), optionally **alle 2 Wochen** (every 2 weeks).
5. **Speichern** (save). The meeting appears in the list with its rule and next date, e.g. „mittwochs 13:00 · Runde · nächster: Mi 16.12., 13:00“.

**Adjust a single week:**

1. Tap **Woche anpassen** (adjust week) on the meeting.
2. Pick the week with ‹ and ›.
3. Change **Tag** (day, within the same week) and **Uhrzeit** (time) and tap **Speichern**, or tap **Fällt diese Woche aus** (cancelled this week).
4. **Wie üblich** (as usual) undoes the change for that week.

The rule itself stays unchanged. The list then shows „(verschoben)“ (moved).

**Edit, pause, delete:** The pencil on the meeting lets you change person, title, day and time. **Pausieren** (pause) takes the meeting off „Heute“ until you reactivate it (e.g. during holidays). **Löschen** (delete) removes only the meeting; person, round and topics remain.

**On „Heute“:** On the day of the meeting it appears under **Termine heute** (meetings today), with the time, the number of open topics and the buttons **Agenda** and **Starten** (start the meeting mode). The **×** removes it from the page by hand, for example when it is over. It does not disappear on its own. **wieder zeigen** (show again) brings it back for today; on the next meeting day it is there again anyway.

**In the calendar:** All active regular meetings also appear in the **Kalender** (calendar), with their time and as they fall in that particular week (moved, cancelled). Tapping one opens the conversation mode.

## Examples

- **Weekly with the team leads:** round „Weekly“ with Martina and Max, regular meeting on Wednesdays at 13:00. In the week before Christmas moved to Tuesday 10:00, cancelled between the holidays.
- **Jour fixe:** person „Chef“, Thursdays 9:30, every 2 weeks.
- **Department round without an agenda:** title „Bereichsrunde“ only, Mondays 9:00.

## Settings

Switch it on and off under **Einstellungen → Funktionen → Regeltermine** (Settings → Features → regular meetings). When switched off, the menu item **Termine** and the meetings on „Heute“ disappear. The meetings stay saved.

## Via API and MCP

- REST:
  - `GET /api/termine`: all meetings, sorted by their next occurrence
  - `POST /api/termine` with `{titel?, person_id?, regel: {wochentag: 1–7, uhrzeit: "13:00", alle?: 2}}` (title or person is required)
  - `PATCH /api/termine/{id}`: change; adjust a week via `regel.abweichungen` (key = Monday of the week, value `{datum?, uhrzeit?, ausfall?}`); `aktiv: false` pauses; `ausgeblendet_am: "YYYY-MM-DD"` removes it from „Heute“ on that day, `null` brings it back
  - `DELETE /api/termine/{id}`
  - `GET /api/daten` includes the meetings (field `termine`)
- MCP:
  - `termine` (read): rule, next occurrence, deviations, linked person or round
  - `termin_anlegen` (writes): e.g. `person: "Weekly", regel: "mi 13:00"`
  - `termin_aendern` (writes): `regel` (deviations are kept), `woche: {woche, datum?, uhrzeit?, ausfall?, zuruecksetzen?}`, `aktiv`, `heute_entfernen`
  - `termin_loeschen` (writes)
  - `personen` shows the meetings of a person or round.
  - Example request to Claude: "Move the weekly next week to Tuesday at 10."

## Privacy

The title is encrypted with your data key. Weekday, time and deviations are stored unencrypted in the database because they carry no content and the server needs them for „Heute“. Regular meetings are part of the backup.
