# Acceptance (Abnahme)

**English** · [Deutsch](../../funktionen/abnahme.md)

## What it is for

When you delegate something, it is only done for you once you have seen the result. So when an employee reports a task as done, the app does not simply tick it off. The task stays in your lists, marked in yellow with „erledigt gemeldet · Name · abnehmen“ (reported done · name · accept), until you accept it or hand it back.

## When a task counts as reported done

- **Access for tools:** The person reports "done" with their key (REST `POST /api/extern/aufgaben/{id}/erledigt` or MCP `erledigt_melden`). Their comment is in the history.
- **Assignment in the app:** A colleague you assigned the task to in their app ticks it off. Your history says „Erledigt gemeldet von Name – bitte abnehmen“ (reported done by name, please accept).

## How it works

1. On **Heute** (today) the section **Zur Abnahme** (to accept) at the top lists all reported tasks. They also stay in their usual sections and lists (Wartet auf, Rollen, Kanban, Suche), there with a yellow edge and a yellow chip.
2. **Accept:** Tap the tick of the row, or open the task and tap **Abnehmen** (accept). The task is done and the history says „Abgenommen (gemeldet von Name)“ (accepted, reported by name). Dependent tasks become free, recurring ones create the next one, and if the task fits a goal card the app asks about the evidence, just as with a normal tick.
3. **Hand back:** Open the task, tap **Zurückgeben …** (hand back) and write what is still missing. The marking disappears, your note goes into the history, and the follow-up date moves to the person's usual period. If the task is with a colleague in the app by assignment, it is open again for them, with your note in their history. A person with access for tools sees that acceptance is no longer pending and can report again.

If you tick off a reported task another way, discard it or delegate it to someone else, the report ends as well.

## Via API and MCP

- `GET /api/abnahme`: all tasks waiting for acceptance. Each task carries `gemeldet_at` (time) and `gemeldet_person` (person).
- `POST /api/aufgaben/{id}/abnehmen` and `POST /api/aufgaben/{id}/zurueckgeben` with `{"grund": "…"}`; 409 if the task has not been reported.
- MCP: `tagesueberblick` returns `zur_abnahme`, and every task in the tools carries `erledigt_gemeldet` (`am`, `von`). The tools `abnehmen` and `zurueckgeben` (permission "schreiben") do the same as the buttons.
- People see `wartet_auf_abnahme: true` and `gemeldet_am` through their access as long as you have not accepted.

## Turning it on and off

**Einstellungen → Funktionen → Abnahme** (settings → features → acceptance; default: on). When it is off, a report counts as done immediately, as before, and the marking disappears from the interface.

## Privacy

Only the time and the person of the report are stored (as a reference, nothing in plain text). The comment is stored encrypted in the history like every other entry.
