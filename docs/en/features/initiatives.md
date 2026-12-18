# Initiatives

[Deutsch](../../funktionen/vorhaben.md) · **English**

## What for

Some topics run for weeks and involve several people: a recertification, a tender, rolling out a new tool. A **Vorhaben** (initiative) keeps such a topic together: goal, time frame, milestones, shared tasks, decisions and history, with a traffic light that shows at a glance whether it is on track.

You can run an initiative on your own or with colleagues who also use the app. All members see the same thing and may change everything in the initiative.

## How it works

**Create an initiative:**

1. Open **Vorhaben** in the navigation (on the iPhone under **Mehr**, More).
2. Tap **+ Vorhaben**.
3. Enter **Name**, **Ziel** (goal) and, if known, the time frame (**Von**/**Bis**, from/to), e.g. "Rezertifizierung ISO 27001", goal "certificate without findings", until the end of March.
4. **Anlegen** (create). You are the **Verantwortlicher** (owner).

**Members:** In the initiative under **Mitglieder** (members) you search colleagues by display name (at least 2 characters). You can only find colleagues who have switched on „Aufgaben von Kollegen empfangen“ (receive tasks from colleagues) under **Zusammenarbeit** (collaboration) in their account. Those who have also switched on „E-Mail bei neuen Zuweisungen“ (email on new assignments) receive a short email with the name of the initiative and a link.

**People without an account (access for tools):** If one of your people has a valid key (feature [Access for people](person-access.md)), you pick them under **Mitglieder → Person mit Zugang für Tools einbinden** (members → add a person with access for tools). They have no account in the app, but they read the initiative with their key via API or MCP: goal, traffic light, milestones, all tasks (theirs marked), people involved and the latest history entries. With the write right they report their tasks as done, comment in the history and add tasks. Every member can add their own people. Whoever added a person, or the person responsible, can remove them; if that member leaves, their people leave too. All members see the name, stored encrypted with the initiative's key.

**Who may do what:**

| | Member | Owner |
|---|---|---|
| Change goal, time frame, status, traffic light, milestones, tasks and history | yes | yes |
| Add and remove members | no | yes |
| Hand over ownership | no | yes (to a member) |
| Delete the initiative | no | yes |
| Leave | yes | only after handing over |

**Milestones:** Under **Meilensteine** you add intermediate goals with a date, e.g. "Internes Audit" on 15 February. The check mark marks a milestone as reached. Overdue milestones have a red outline.

**Shared tasks:** Under **Aufgaben** (tasks) you find the initiative's tasks, grouped by milestone. In each group, **Neue Aufgabe …** (new task) adds one quickly, with the same shorthand as everywhere in the app: `>Martina Lagebild liefern bis fr !` makes Martina responsible (a member or a person added via access for tools, `@Name` works too), sets the due date and the priority (`!`, `!!`). Dates such as `bis fr`, `15.1.`, `kw3` or `+3` work as usual; a role letter in front is ignored and an unknown name is entered as a free name. A preview under the field shows what was recognised. Tapping a task opens it: title, note, **Zuständig** (responsible: a member, a person added with access for tools „(Tool)“, „anderer Name …“ for someone without the app, e.g. "external consultants", or nobody), due date, priority, status and milestone.

**Acceptance:** When a person added with access for tools reports their task as done, it stays open and is marked in yellow („erledigt gemeldet · Name“), just like [acceptance](acceptance.md) of your own tasks. Any member accepts it with the tick, or with **Abnehmen** (accept) in the detail, or hands it back with **Zurückgeben …** (hand back) and a note; the note goes into the history, which the person reads through their access. If acceptance is switched off for the member who added the person, a report counts as done right away.

Shared tasks live in the initiative, not in your own lists. If you are responsible, they also appear:

- on **Heute** (Today) under „Vorhaben: bald fällig“ (initiatives: due soon) when overdue or due within 7 days, tagged with the initiative; the check mark completes them directly,
- in the **Kalender** (calendar) on the due date, together with the milestones of your active initiatives. Tapping opens the initiative; they cannot be dragged, you reschedule them in the initiative.

**Move one of your own tasks into an initiative:** In the detail view of one of your tasks, tap **Ins Vorhaben** (into initiative) and choose the initiative and, if you like, a milestone. Title, note, due date and priority are copied, and you are responsible. Your own task is deleted; its previous history stays private and is not copied. Confidential tasks cannot be moved, nor can completed tasks or tasks with subtasks.

**Traffic light:** The app sets it automatically:

- **red** if a milestone is overdue or more than a quarter of the open tasks are overdue,
- **yellow** if a milestone is due within the next 14 days and still has open tasks, or if any task is overdue,
- otherwise **green**.

With **Ampel setzen** (set traffic light) you override it by hand, with a reason that is recorded in the history. **automatisch** switches back.

**History (Verlauf):** Notes and **decisions** (text, reasoning, decided by), plus automatic entries for status changes, traffic light changes, reached milestones, completed tasks and member changes. You can delete your own notes and decisions.

**In meeting mode:** If the person of the meeting is linked to an app user (person detail, see assigning tasks to colleagues), the active initiatives you are both members of appear at the top, with traffic light, next milestone and overdue tasks. For a group meeting, the linked members of the group count. In the Jour fixe with your manager (relationship „Chef“) you also see all active initiatives you own.

**Status:** Under **Bearbeiten** (edit) you set an initiative to *pausiert* (paused) or *abgeschlossen* (completed). Completed ones are listed at the bottom. Milestones of paused and completed initiatives are not shown in the calendar.

## Examples

- **Rezertifizierung ISO 27001**, owner Max Muster, member Martina Muster. Milestones "Internes Audit" (15 Feb) and "Zertifizierungsaudit" (20 Mar). Martina moves her own task "collect training records" into the initiative and attaches it to "Internes Audit". Two weeks before the audit three tasks are still open: the traffic light turns yellow.
- **Ausschreibung Netzwerk** (network tender), Max only. The decision "two lots instead of one", with reasoning and "decided by: steering committee", is in the history.

## Leaving, handing over and deleted accounts

- **Leave:** Under **Mitglieder**, tap **Austreten** (leave). You no longer see the initiative. Tasks you were responsible for keep your name as a free-text entry.
- **Hand over:** The owner taps **Übergeben** (hand over) next to a member and stays a member.
- **Account deleted:** If the owner's account is deleted, ownership passes to the longest-standing member. Without other members the initiative is deleted with everything in it.

## Via API and MCP

- REST: `GET /api/vorhaben`, `POST /api/vorhaben`, `GET/PATCH/DELETE /api/vorhaben/{id}`, with members, hand-over, milestones, tasks and history below it, `GET /api/vorhaben/meine-aufgaben`, `GET /api/vorhaben/kalender`, `POST /api/aufgaben/{id}/ins-vorhaben`. Details in the OpenAPI description at `/api/openapi.json`.
- Creating and changing tasks accept the field `kurzschrift` (e.g. `">Martina Lagebild bis fr !"`); fields given explicitly take precedence. Responsible can be a member (`zustaendig_id`), a person added with access for tools (`zustaendig_person_id`) or a free name (`zustaendig_name`).
- People added with access for tools: `GET /api/vorhaben/personen-auswahl` (your own people with a valid key), `POST /api/vorhaben/{id}/personen` with `person_id`, `DELETE /api/vorhaben/{id}/personen/{pid}`. Acceptance: `POST /api/vorhaben/{id}/aufgaben/{aid}/abnehmen` and `…/zurueckgeben` with `grund`.
- The person uses their own access: `GET /api/extern/vorhaben`, `GET /api/extern/vorhaben/{id}`, `POST /api/extern/vorhaben/{id}/aufgaben` (shorthand), `…/aufgaben/{aid}/erledigt`, `…/kommentar`, or the MCP tools `meine_vorhaben`, `vorhaben_aufgabe_erledigt`, `vorhaben_kommentieren`, `vorhaben_aufgabe_anlegen` under `/roboter/extern`. See [Access for your tools](../extern.md).
- MCP tools: `vorhaben` (my initiatives), `vorhaben_details`, `vorhaben_anlegen`, `vorhaben_aufgabe_anlegen` (also with `kurzschrift`), `vorhaben_aufgabe_aendern`, `meilenstein_setzen`. Writing tools need the right "schreiben" (write).
- Via API and MCP, too, everyone only sees initiatives they are a member of.

## Settings

The feature can be switched off under **Einstellungen → Funktionen** (Settings → Features). The menu item, the section on „Heute“, the block in meeting mode, the calendar entries and the „Ins Vorhaben“ button then disappear. Your memberships remain; API and MCP stay usable.

## Privacy

- **Who sees what:** Exactly the members of an initiative see everything in it: name, goal, milestones, tasks (including notes), history and the members' display names. For everyone else the initiative does not exist (not via API or MCP either). Members see nothing else from your account.
- **Encryption:** Each initiative has its own data key, derived from the server's master key and the initiative's number (HKDF-SHA-256, content encrypted with AES-256-GCM). As with your private data, this protects against theft of the database file. It does **not** protect against the operator of the server: whoever has the master key can decrypt initiatives. Only administrative data is stored in plain text: who is a member and who owns it, status, dates and a manually set traffic light colour.
- **Backup:** Your own backup (account → backup) does **not** include initiatives, because they belong to several people. They are included in the server's daily backup.
- **Data access request:** The export under „Meine Daten“ (my data) contains all initiatives you are a member of, with milestones, tasks and history.
- Do not write anything in an initiative that not all members should see; this is why confidential tasks stay in your own lists.

Back to the [feature overview](README.md).
