# Triage

[Deutsch](../../funktionen/sichten.md) · **English**

## Why

Tasks come in from everywhere: quick capture, the notebook scan, Claude or Copilot, colleagues. Many have no date and therefore sit in „Weitere offene Aufgaben“ (other open tasks) without anyone ever deciding when they get done. **Sichten** (triage) shows you these tasks one at a time, and you decide with a single tap: today, this week, delegate, done or drop it. Ten tasks take about two minutes.

## What comes up for triage

- **Your own open tasks without a date** (status „offen“, no meeting topics, nothing delegated).
- **Everything created since your last triage**, even if it already has a date. These tasks are marked **neu** (new) on the card.

Not included:

- blocked tasks (a prerequisite is still open),
- subtasks of a task that is still open (you triage them with their parent),
- tasks that are already in today's Top 3,
- tasks you deliberately kept **ohne Datum** (without a date). They only come back once you change something about them.

On „Heute“ (Today) a small hint „5 zum Sichten“ (5 to triage) with the button **Jetzt sichten** (triage now) appears as soon as there is something to triage. You also find **Sichten** in the menu and directly at `#/sichten`.

## How it works

1. Open **Sichten**. At the top you see where you are, for example „3 von 12“ (3 of 12).
2. The card shows title, note, people, role, and when and how the task was created (by hand, notebook scan, via Claude/Copilot, from a colleague). **Details öffnen** (open details) shows the whole task.
3. Decide with one of the buttons. The next card follows immediately.

| Button | Key | What happens |
|---|---|---|
| **Heute** (today) | h | due today |
| **Morgen** (tomorrow) | m | due tomorrow |
| **Diese Woche** (this week) | w | due on Friday; from Friday on, due on Sunday (as in Kanban). Not available on Sunday |
| **Nächste Woche** (next week) | n | due on Monday of next week |
| **Datum …** (date) | d | your own date, from the calendar or as shorthand such as `fr`, `15.1.`, `+3`, `kw3` |
| **Delegieren an …** (delegate to) | a | search for and pick a person; the task then waits for them. Follow-up after the person's usual period, otherwise after 3 working days |
| **Top 3 heute** (Top 3 today) | t | marks the task as one of today's Top 3 (at most three) |
| **Rolle …** (role) | r | changes the role; the card stays so you can pick the date afterwards |
| **Erledigt** (done) | e | completes the task as usual (open subtasks are asked about, recurring tasks create the next one) |
| **Verwerfen** (discard) | v | discards the task |
| **Ohne Datum behalten** (keep without date) | b | stays without a date and does not come back for triage until you change it. For new tasks that already have a date the button reads **So behalten** (keep as is) |
| **Später** (later) | space or → | skip without changing anything |

More keys: **←** goes back one card, **z** undoes the last decision. On the Mac the keys are shown on the buttons; on the iPhone they are hidden and the buttons sit in two columns below the card, easy to reach with your thumb.

**Undo:** At the bottom, **Rückgängig** (undo) reverts the last decision, several times in a row if needed. Completing and discarding also show the usual message with **Rückgängig**.

**At the end** you see a summary, for example „4 für heute, 3 delegiert, 2 verworfen, 1 übersprungen“ (4 for today, 3 delegated, 2 discarded, 1 skipped). **Übersprungene noch einmal** (skipped ones again) starts a new round with what is still open. **Beenden** (finish) jumps straight to the summary.

Only when you reach the summary does the app remember the time. Next time, only tasks created after that count as new.

## Examples

- Monday morning, 9 tasks from Friday's notebook scan: „Angebot Max Muster prüfen“ → **h**, „Schulungsplan“ → **a**, pick Martina Muster, „Idee Wiki-Struktur“ → **b**, „Rückruf Lieferant“ → **e** because it is already done.
- In the evening on the train with the iPhone: tap the hint „6 zum Sichten“ on Today and go through them with your thumb.

## Settings

- Turn it on or off under **Einstellungen → Funktionen → Sichten** (Settings → Features → Triage). When off, the menu item, the page and the hint on Today disappear. Your tasks stay unchanged.
- The usual follow-up period per person (in working days) is set on the person. Without one, 3 working days apply.

## Via API and MCP

Triage is an interface on top of existing functions; there are no routes of its own. What the buttons do works the same with `PATCH /api/aufgaben/{id}` (`faellig`, `fokus`, `rolle`, `wartet_auf_id` with `status: "wartet"` and `nachhaken`, `status: "erledigt"`/`"verworfen"`) or via MCP with `aufgabe_aendern` and `aufgabe_erledigen`.

Two user settings are stored: `alltag:sichten_zuletzt` (time of the last completed triage) and `alltag:sichten_behalten` (tasks deliberately kept without a date, only ids and change stamp), readable via `GET /api/einstellungen/{key}`.

## Privacy

- Confidential tasks appear on the card only as „Vertrauliche Aufgabe“ (confidential task) without a note while the eye at the top is closed.
- The two settings contain no content, only a time and task ids.
