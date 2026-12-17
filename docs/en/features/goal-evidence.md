# Evidence when completing tasks

[Deutsch](../../funktionen/zielnachweis.md) · **English**

## Why

Much of what an employee achieves during the year is already a task in the app: the talk at a customer event, the approved playbook, the training for a new team. When you complete such a task, the app asks whether it is **evidence for a goal** on that person's [goal card](goal-cards.md). One tap and the evidence is on the goal card, instead of you hunting for it in December.

The app only asks if

- a person is attached to the task (main person or additional person, `@Name`, `>Name`, `+Name`),
- that person has an **agreed** (vereinbart) goal card whose period includes today,
- you have not said „Nein“ (no) for this task and it is not evidence yet.

## How it works, step by step

1. Complete the task as usual (in a list, on „Heute“ (Today), in the detail view).
2. If it matches a goal card, a small sheet appears: **„Als Nachweis für Martinas Zielkarte?“** (as evidence for Martina's goal card?) with one button per goal.
3. Pick the goal. The app creates an **unconfirmed piece of evidence**:
   - date: day of completion
   - type: „Erledigte Aufgabe“ (completed task)
   - title: the task title
   - reference: „Aufgabe #123“ (a link back to the task on the goal card)
   - origin: „FAKT – System“
   - value: 1 for quantity goals, 0 for level goals
4. On the goal card the evidence is greyed out with „zählt nach Bestätigung“ (counts after confirmation). Check value and title there and tap **Bestätigen** (confirm). Only then does it count.
5. **Nein** (no) remembers the task: the app never asks for it again. **Später** (later) just closes the sheet; the app asks again the next time the task is completed (for example after reopening it).

Goals are confidential like the whole goal card. With the eye at the top right closed, the sheet only shows „Ziel 1“, „Ziel 2“ and so on; **Titel zeigen** (show titles) reveals them.

## Examples

- **Talk:** „Vortrag beim Partner-Meetup @Martina“ completed. Martina has the goal „20 points through publications“. Tap goal 1; on the goal card, change the type to „Vortrag Kundenevent / Meetup“ (3 points) and confirm.
- **Delivery goal:** „Playbook v2 freigeben @Max“ completed. Max has the level goal „Playbook v2 by 30 June“. The evidence documents the approval; the rating happens at year end on the goal card.
- **Not evidence:** „Approve Max's leave request“ concerns Max but belongs to no goal. **Nein**, and the app no longer asks for this task.

## Shorthand

None of its own. What matters is that the person is attached to the task, for example with `@Martina`, `>Martina` or `+Martina`.

## Settings

- **On and off:** **Einstellungen → Funktionen → Nachweis beim Abhaken** (on by default). Only takes effect when **Zielkarten** (goal cards) are switched on as well.
- When off, the app no longer asks; REST answers 403 for this feature and MCP no longer lists goals.

## Via API and MCP

- `GET /api/zielnachweis/vorschlag?aufgabe=<id>`: possible goals (`karten` with person, goal card and goals with number and title). Empty if the task is not completed, „Nein“ was chosen or it already is evidence.
- `POST /api/zielnachweis` with `{"aufgabe_id": 123, "ziel_id": 45}`: creates the unconfirmed evidence.
- `POST /api/zielnachweis/nein` with `{"aufgabe_id": 123}`: stop asking.
- With an API token only with the right „vertraulich“ (confidential), as for goal cards.
- **MCP:** `aufgabe_erledigen` never creates evidence automatically. If the task matches, the response lists the goals under `moegliche_nachweise` (only with the right „vertraulich“). You can then create the evidence in the app or as a suggestion with `nachweis_erfassen`.

Example in Claude: „Complete ‚Vortrag beim Partner-Meetup‘.“ Claude then reports that the task might match Martina's goal 1.
