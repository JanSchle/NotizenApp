# Multi-select

[Deutsch](../../funktionen/mehrfachauswahl.md) · **English**

## What for

On Monday you plan the week, after the weekly you sort the open items: five tasks move to next week, three go to Martina, two are done. With **Mehrfachauswahl** (multi-select) you mark several tasks and change them with one action instead of opening each one.

## How it works

1. In **Heute** (Today), **Rollen** (Roles), **Wartet auf** (Waiting for), in the **Suche** (search) or in the detail of a **Person**, tap **Auswählen** (Select) at the top. Or press and hold a task in a list: selection then starts with that task.
2. Instead of the done circle, each row now has a checkbox. Tapping selects or deselects a task (in this mode, tapping does not open the detail).
3. A bar appears at the bottom with "N ausgewählt" (N selected), **Alle** (all tasks currently shown in the lists of the view), **Keine** (none) and the actions. On the iPhone it shows **Erledigen** (Complete), **Verschieben** (Reschedule) and **Mehr** (More); on a computer also **Delegieren** (Delegate), **Priorität** (Priority) and **Top 3**.
4. Choose the action. The message afterwards says how many tasks were changed and offers **Rückgängig** (Undo) where possible.
5. **Fertig** (Done), the Escape key or switching to another view ends the selection. It is kept while you scroll.

## The actions

| Action | What happens |
|---|---|
| **Erledigen** (Complete) | All selected open tasks are completed. Recurring tasks create their next occurrence as usual. Open subtasks stay open (like "Nur diese erledigen", complete only this one). |
| **Verschieben** (Reschedule) | New due date: **Heute** (today), **Morgen** (tomorrow), **Nächster Montag** (next Monday), **+ 1 Woche** (+1 week), **+ 1 Monat** (+1 month), **Datum wählen** (pick a date) or **Ohne Datum** (no date). "+1 week" and "+1 month" count from each task's own due date; overdue tasks and tasks without a date count from today, so nothing ends up in the past. |
| **Delegieren** (Delegate) | To one person, with a follow-up date. If you leave the field empty, the same rule as for a single delegation applies: an existing follow-up date stays, otherwise after the person's usual period (default 3 working days). If the person is linked to a colleague in the app, you can **assign the tasks in their app** right away. |
| **Rolle** (Role) | All get the chosen role. |
| **Priorität** (Priority) | normal, hoch (high, !) or sehr hoch (very high, !!). |
| **Top 3** | Set as today's Top 3 or remove from it. The app refuses more than three top tasks per day. |
| **Ins Vorhaben** (Into initiative) | Only with the **Vorhaben** (initiatives) feature switched on: the tasks become shared tasks in the chosen initiative (optionally at a milestone) and disappear from your own lists, like the "Ins Vorhaben" button in the detail. Confidential tasks are not possible; if any are selected, deselect them. |
| **Verwerfen** (Discard) | Like "Verwerfen" in the detail: the tasks stay in the review. |
| **Löschen** (Delete) | Permanently, including history. The app asks first and names the count ("5 Aufgaben endgültig löschen", delete 5 tasks permanently). Subtasks of deleted tasks remain as independent tasks. |

Good to know:

- **All or nothing:** the app changes all selected tasks in one step. If it fails for one of them (for example because it has been deleted in the meantime), nothing changes for the others either, and the message names the task.
- **Undo** is available after completing, discarding, rescheduling, delegating, role, priority and Top 3. It restores the previous values; a next occurrence of a series already created when completing stays, as with a single undo. There is no undo after deleting, "Ins Vorhaben" and assigning in the app.
- Actions that would do nothing for a task skip it, for example completing a task that is already done. The message then says "(N unverändert)" (N unchanged).
- At most **200 tasks** at once.
- **Nachweis beim Abhaken** (evidence when completing tasks) does not ask during multi-select; add evidence in the goal card if needed.
- There is no multi-select in Kanban and in the task detail.

## Example

Monday, weekly planning: in **Rollen → Alle** (Roles → All) you tap **Auswählen**, mark the four tasks for the supplier audit and choose **Delegieren → Martina Muster**, follow up on Friday. Then you mark everything that will not happen this week and choose **Verschieben → Nächster Montag**. Finally **Fertig**.

## Via API and MCP

- `POST /api/aufgaben/sammel` with `{ "ids": [12, 15], "aktion": "verschieben", "werte": { "tage": 7 } }`. Actions: `erledigen`, `verwerfen`, `verschieben` (`faellig` or `tage`/`monate`), `delegieren` (`person_id`, optional `nachhaken`, `zuweisen`), `rolle`, `prio`, `top3` (`an`, optional `tag`), `vorhaben` (`vorhaben_id`, optional `meilenstein_id`), `loeschen`, `zuruecksetzen` (`stand` from `rueckgaengig` of a previous response). The response lists `geaendert` (changed), `uebersprungen` (skipped), `neu` (next occurrences of recurring tasks) and `rueckgaengig` (undo request).
- MCP tool `aufgaben_sammel` (right "schreiben", write) with the same actions except delete, e.g. "Move all tasks for the supplier audit by one week".
- An API access without the right "vertraulich" (confidential) does not change confidential tasks; if one is selected, nothing is changed.
