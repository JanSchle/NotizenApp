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

**Who may do what:**

| | Member | Owner |
|---|---|---|
| Change goal, time frame, status, traffic light, milestones, tasks and history | yes | yes |
| Add and remove members | no | yes |
| Hand over ownership | no | yes (to a member) |
| Delete the initiative | no | yes |
| Leave | yes | only after handing over |

**Milestones:** Under **Meilensteine** you add intermediate goals with a date, e.g. "Internes Audit" on 15 February. The check mark marks a milestone as reached. Overdue milestones have a red outline.

**Shared tasks:** Under **Aufgaben** (tasks) you find the initiative's tasks, grouped by milestone. In each group, **Neue Aufgabe …** (new task) adds one quickly. Tapping a task opens it: title, note, **Zuständig** (responsible: a member, „anderer Name …“ for someone without the app, e.g. "external consultants", or nobody), due date, priority, status and milestone.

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
- MCP tools: `vorhaben` (my initiatives), `vorhaben_details`, `vorhaben_anlegen`, `vorhaben_aufgabe_anlegen`, `vorhaben_aufgabe_aendern`, `meilenstein_setzen`. Writing tools need the right "schreiben" (write).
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
