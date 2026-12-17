# Decisions

[Deutsch](../../funktionen/entscheidungen.md) · **English**

## What for

Decisions are made all the time: in the weekly, in the Jour fixe (regular one-on-one with your manager), in passing. Three months later nobody remembers exactly **who decided what and when**, or **why**. The **Entscheidungslog** (decision log) records each decision with date, people involved and reasoning. With a **Prüfdatum** (review date) it comes back to the table in time: you then confirm it, revoke it or replace it with a new one.

Decisions often lead to tasks. You create these **Folgeaufgaben** (follow-up tasks) directly on the decision; they are normal tasks and point back to the decision in their history.

## How it works

**Record a decision on its own:**

1. Open **Entscheidungen** (decisions) in the navigation (on the iPhone under **Mehr**, more).
2. Tap **+ Entscheidung**.
3. Enter **what** was decided. The **Datum** (date) is set to today.
4. Optional: **Entschieden von** (decided by, e.g. „Max Muster“ or „Weekly“), **Person oder Runde** (person or round), **Beteiligte** (people involved, comma-separated) and the **Begründung** (reasoning).
5. Optional: a **Prüfdatum** (review date), picked directly or quickly with **+3 Monate**, **+6 Monate** or **+1 Jahr** (+3 months, +6 months, +1 year).
6. Optional: **Folgeaufgaben** (follow-up tasks) in the same shorthand as quick capture, e.g. `>Martina Richtlinie anpassen bis kw3`. Without a role in the text, the role selected next to the field applies. **Dazu** (add) collects them; they are created when you save.
7. **Speichern** (save).

**In meeting mode:** Next to „>Name“, „Ich“ (me) and „+Name“ there is a fourth button **Entscheidung** (decision). It opens a field for the text, who decided (your manager in the Jour fixe, the round in a weekly, otherwise you) and a reasoning. **Festhalten** (record) notes it in the meeting. When you finish the meeting, the decisions appear in the minutes under „Entscheidungen“ and go into the decision log, with the person or round and the meeting as source. The participants count as people involved.

**From the briefing folder:** Topics in the group **Entscheiden lassen** (for decision) have a button **Entscheidung festhalten** (record decision). It opens the form, prefilled with the topic and your manager. Saving creates the decision and ticks off the topic.

**Review:** When the review date is reached, the decision appears on **Heute** (Today) under **Entscheidungen prüfen** (review decisions) and in the **Kalender** (calendar) on that day. You have three options:

- **Bestätigen** (confirm): it still applies. You choose the next review date (3 months, 6 months, 1 year) or „Nicht mehr prüfen“ (no further review).
- **Aufheben** (revoke): it no longer applies and stays in the log with status „aufgehoben“.
- **Ersetzen** (replace): you record the new decision. The old one gets the status „ersetzt“ (replaced) and points to the new one.

**Search and filter:** On the page **Entscheidungen**, the search field looks through text, reasoning, people involved and „decided by“. Filters exist for **Status** (gültig = valid, aufgehoben = revoked, ersetzt = replaced), **person or round** (a person also finds the decisions of their rounds), **Zeitraum** (period) and **zu prüfen** (due for review). Tapping a decision opens the details with source, follow-up tasks and the buttons **Bestätigen**, **Bearbeiten** (edit), **Aufheben**, **Ersetzen** and **Löschen** (delete).

**Export:** Below the list, **Markdown** and **CSV** download the decisions shown (with a filter, only the matches). The CSV file uses semicolons and opens directly in Excel.

## Examples

- **Jour fixe:** Max Muster decides to switch the penetration testing provider. In meeting mode tap **Entscheidung**, reasoning „price and availability“. Then add the follow-up task `>Martina Ausschreibung vorbereiten bis +14` (prepare tender within 14 days) on the decision.
- **Weekly:** The round decides that weekend on-call duty stays, review date in 6 months. In June it appears on „Heute“ and is confirmed or replaced.
- **Briefing folder:** The topic „Budget Schulungen 2027“ (training budget 2027) is under „Entscheiden lassen“. After the meeting, **Entscheidung festhalten**: „Budget approved, €20,000“. The topic is then done.

## Settings

Turn on and off under **Einstellungen → Funktionen → Entscheidungen** (Settings → Features → Decisions). When off, the menu item, the section on „Heute“, the calendar entries, the button in meeting mode and the button in the briefing folder disappear. The decisions stay stored; API and MCP remain usable.

## Via API and MCP

- REST:
  - `GET /api/entscheidungen`: all decisions, newest first; filters `status` (gueltig, aufgehoben, ersetzt, alle), `person`, `von`, `bis`, `zu_pruefen=1`, `suche` (search), `aufgabe` (source or follow-up task)
  - `GET /api/entscheidungen/{id}`: one decision with follow-up tasks
  - `POST /api/entscheidungen` with `{text, datum?, entschieden_von?, beteiligte?, begruendung?, person_id?, pruefen_am?, aufgabe_id?, folgeaufgaben?: ["shorthand", …], rolle?}`
  - `PATCH /api/entscheidungen/{id}`: change; confirm with a new `pruefen_am` (or `null`), revoke with `status: "aufgehoben"`
  - `POST /api/entscheidungen/{id}/ersetzen` with the new decision; the old one becomes „ersetzt“
  - `POST /api/entscheidungen/{id}/aufgaben` with `{kurzschrift, rolle?}` (new follow-up task) or `{task_id}` (link an existing task); `DELETE /api/entscheidungen/{id}/aufgaben/{task}` removes the link
  - `DELETE /api/entscheidungen/{id}`: delete (follow-up tasks remain)
  - `POST /api/gespraeche` accepts the list `entscheidungen` in the minutes (`titel` = decision, `notiz` = reasoning, `wer` = decided by).
- MCP:
  - `entscheidungen` (read): search and filter (`suche`, `status`, `person`, `von`, `bis`, `zu_pruefen`) or a single one with `id`
  - `entscheidung_anlegen` (writes): e.g. `text: "Pentest-Dienstleister wird gewechselt", person: "Max", pruefen_am: "30.6."` (date or shorthand such as `+12w`), `folgeaufgaben: ["S >Martina Ausschreibung vorbereiten"]`
  - `entscheidung_aendern` (writes): fields, `status`, `ersetzt_durch`, `pruefen_am` (confirm), `ersetzen: {text, …}` for a new decision, more `folgeaufgaben`
  - `gespraech_protokoll_speichern` accepts `entscheidungen` and adds them to the log.
  - Example for Claude: “What did we decide about working from home last year?” or “Which decisions do I need to review this week?”

## Privacy

Text, reasoning, „decided by“ and people involved are encrypted with your data key (AES-256-GCM). Only date, status, review date and the references to person, meeting and task are stored in plain text, because the server needs them for „Heute“, the calendar and the filters. The search runs over the decrypted content, not in the database. A decision that comes from a confidential task is hidden like that task: in the app while the eye is closed, and for API access without the right „vertraulich“ (confidential), which sees only date and status and cannot make changes. Decisions and their follow-up tasks are part of the backup.
