# Meeting mode and rounds

[Deutsch](../../funktionen/gespraech.md) · **English**

## Why

One-on-ones, the Jour fixe with your manager (the regular one-on-one with your manager) and the weekly with your team leads always follow the same pattern: go through the topics, ask for the status of delegated items, capture new commitments, write minutes afterwards. Meeting mode guides you through exactly that live, on the iPhone too, and writes the minutes for you at the end.

**Runden** (rounds) are meeting groups with several people, for example „Weekly Führungskräfte“ (weekly with team leads) or „Security-Runde“ (security round). A round is a person with members. It collects its own topics (`+Weekly Budget`), and in the meeting you can add the topics of all members.

## How it works

**Create a round:**

1. Open **Personen** (People) and tap **+ Person**.
2. Enter a name, for example „Weekly Führungskräfte“, and choose the relationship that matches the role (for the weekly usually „Mitarbeiter“ (employee)).
3. Turn on **Runde (mehrere Personen)** (round, several people) and tick the members, for example Martina and Max.
4. Save. The round appears in the people list in its own section **Runden**.

Rounds contain only individual people, no other rounds. Someone who is a member of a round cannot become a round themselves.

**Hold a meeting:**

1. Open the person or round under **Personen**.
2. Tap **1:1 starten** (start one-on-one), **Jour fixe starten** (start Jour fixe), **Weekly starten** (start weekly) or **Gespräch starten** (start meeting). If a meeting is already running, the button is called **Gespräch fortsetzen** (continue meeting).
3. At the top you see the name, how long the meeting has been running and how many topics have been covered. The header stays in place when you scroll.
4. **Agenda:** all open topics of this person or round.
   - For a round: the **Themen der Mitglieder einbeziehen** (include members' topics) switch. The topics of Martina, Max and so on then appear below, grouped by member.
   - For your manager (relationship „Chef“ (manager)), the topics are grouped by briefing folder: Entscheiden lassen (for decision), Eskalieren (escalate), Informieren (for information), Weitere Themen (other topics).
5. **For each topic** there is a notes field and three buttons:
   - **Besprochen** (discussed): The topic is completed. If there is something in the notes field, it goes into the topic's history as the outcome.
   - **Vertagen** (postpone): The topic stays on the agenda. A note goes into the history.
   - **Wird Aufgabe** (becomes a task): The topic is completed, and the input field at the bottom is prefilled with `>Name Titel`. Change the name, date or title if needed and save.
   - **Rückgängig** (undo) reverts a button press.
6. **Delegiert an …** (delegated to …): all items waiting for the person or the members, with "since … days", follow-up date and how often you have already followed up. For each item:
   - write the status into the notes field,
   - **Erledigt** (done) if the item is finished,
   - or choose a new follow-up date and tap **Läuft weiter** (still in progress). The status goes into the history.
7. **Neue Aufgaben und Zusagen** (new tasks and commitments): The input field is prefilled with the person (`>Martina `). The buttons above it quickly insert `>Name` for a member, **Ich** (me) for a task of your own or `+Name` for a topic for next time.
8. **Freie Notizen** (free notes) for everything else.
9. Tap **Beenden** (end, at the top) or **Gespräch beenden und Protokoll speichern** (end meeting and save minutes, at the bottom). The minutes are saved and shown as text. **Protokoll kopieren** (copy minutes) lets you paste them into Teams, Outlook or OneNote.

**Reloading is not a problem:** While the meeting is running, the draft (notes, what has been covered) is stored on your device. If you close the app or reload, you continue exactly where you left off. **Gespräch verwerfen** (discard meeting) deletes the draft. Whatever you have already changed on tasks stays changed.

**Earlier minutes:** In the person detail, **Letzte Protokolle** (recent minutes) lists the last five meetings. Tapping one shows the text, with **Kopieren** (copy) and **Löschen** (delete). For a round, **Mitglieder der Runde** (members of the round) appears above it (tapping opens the person); for individual people it says „Mitglied in: …“ (member of: …).

The minutes contain:

- date, time and duration
- participants (person or members of the round, and you)
- discussed, with outcomes
- postponed, including topics that were not covered
- status of delegated tasks
- new tasks and commitments with the people responsible
- notes

### Regular meeting time (e.g. weekly on Wednesdays at 13:00)

1. Open the person or round → gear icon → **Regeltermin** (regular meeting time): weekday and time, optionally „alle 2 Wochen“ (every 2 weeks). This also works for one-on-ones and the Jour fixe.
2. The person detail then shows, for example, „Weekly mittwochs 13:00 · nächster: Mi 16.12., 13:00“ (weekly Wednesdays 13:00 · next: Wed 16 Dec, 13:00).
3. **Woche anpassen** (adjust week): Move a single meeting to another day of the same week or another time, or choose **Fällt diese Woche aus** (cancelled this week). The rule stays; „Wie üblich“ (as usual) undoes the change.
4. On the day of the meeting it appears on **Heute** (Today) under „Termine heute“ (meetings today), with the number of topics and the buttons **Agenda** and **Starten** (start).

## Examples

**Weekly with the team leads (Tuesday, 30 minutes):**

1. During the week you collect topics: `+Weekly Budget 2027 !` or directly for a member `+Martina Urlaubsplanung` (holiday planning).
2. On Tuesday you open the round „Weekly Führungskräfte“ and tap **Weekly starten**.
3. „Themen der Mitglieder einbeziehen“ is on: under „Themen der Runde“ (topics of the round) is the budget, below it each member's items.
4. Budget: note „Vorschlag bis Freitag an Chef“ (proposal to manager by Friday), **Wird Aufgabe**, and in the input field save `>Max Budgetvorschlag an Chef bis fr` (budget proposal to manager by Friday).
5. Under „Delegiert an Martina“ you ask for the status: SOC situation report **Erledigt**, emergency manual „Entwurf fehlt noch“ (draft still missing), new date Thursday, **Läuft weiter**.
6. New commitment from the round: button `>Martina`, then „Schulung planen bis kw3“ (plan training by week 3).
7. **Beenden**, **Protokoll kopieren**, post it in the round's Teams channel.

**One-on-one with Martina:** **1:1 starten**, go through three topics; for the topic „Weiterbildung“ (further training) you note „Zertifizierung im Q2“ (certification in Q2) and tap **Besprochen**. The outcome is then in the topic's history.

**Jour fixe with your manager:** The agenda is sorted by briefing folder. First „Entscheiden lassen“, then „Eskalieren“, finally „Informieren“. Whatever he decides, you write into the notes field and tap **Besprochen**.

**Take over minutes from Teams:** Have Copilot summarise the Teams meeting and tell Claude: "Save this as the minutes for the weekly" (tool `gespraech_protokoll_speichern`).

## Shorthand

- `+Weekly Thema`: topic for the round „Weekly …“ (a round is a person; short code and first name work as usual).
- `+Martina Thema`: topic for Martina. It appears in the weekly under Martina if you include the members' topics.
- `>Martina Aufgabe bis fr`: delegated, appears in the next meeting under „Delegiert an Martina“.
- `>Weekly Aufgabe`: delegated to the whole round.

## Settings

- Turn it on and off under **Einstellungen → Funktionen → Gesprächsmodus und Runden** (Settings → Features → meeting mode and rounds). When it is off, the start button, the round switch in the person form and the sections on members and minutes disappear. Existing rounds remain people and keep their topics.
- Grouping by briefing folder is only available if the **Chef-Mappe** (briefing folder) is turned on as well.

## Via API and MCP

- REST:
  - `GET /api/gespraeche?person={id}&limit=5`: minutes, newest first
  - `GET /api/gespraeche/{id}`: one set of minutes
  - `POST /api/gespraeche` with `{"person_id", "beginn", "ende", "protokoll": {titel, teilnehmer, besprochen, vertagt, stand, neu, notizen}}`
  - `DELETE /api/gespraeche/{id}`
  - Rounds: `POST /api/personen` or `PATCH /api/personen/{id}` with `mitglieder` (list of person IDs) and `anrede` (`du` or `sie`)
  - Regular meeting time: `PATCH /api/personen/{id}` with `termin: {wochentag: 1–7, uhrzeit: "13:00", alle?: 2, abweichungen?: {"<Monday of the week>": {datum?, uhrzeit?, ausfall?}}}`; `null` removes it
- MCP, regular meeting time: `person_aendern` with `termin: "mi 13:00"` and, for a single week, `termin_woche: {woche: "2026-12-23", uhrzeit: "10:00"}` (or `ausfall: true`, `zuruecksetzen: true`); `personen` shows the rule and the next meeting
- MCP:
  - `gespraech_vorbereiten` (read): agenda of a person or round with topics, members' topics, delegated items including follow-up status, the briefing folder for your manager, and the last meeting. Example: "Prepare my weekly."
  - `gespraeche` (read): minutes with ready-to-copy text
  - `gespraech_protokoll_speichern` (writes, e.g. from a Copilot summary). It does not change any tasks. Claude creates those separately with `aufgabe_anlegen` or completes them with `aufgabe_erledigen`.
  - `personen`, `person_anlegen`, `person_aendern` know `mitglieder` (names, short codes or IDs) and `anrede`. Example: "Create a round 'Weekly Führungskräfte' with Martina and Max."

## Privacy

- Minutes can contain HR topics. They are stored encrypted on the server (AES-256-GCM with your personal key). Only the person, start and end are unencrypted.
- During the meeting, the draft is stored only on your device (in browser storage) and is deleted when you end or discard the meeting.
- API tokens without the „vertraulich“ (confidential) permission only see the number and date of minutes, never their content. They cannot retrieve or delete individual minutes (403). They may save minutes if they have write permission.
- Meeting mode shows confidential topics concealed („Vertraulicher Punkt“ (confidential item)) as long as the eye icon at the top is closed. In the minutes they appear with their title, so check the text before you pass it on.
