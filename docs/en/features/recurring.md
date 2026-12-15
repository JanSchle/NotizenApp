# Recurring tasks

[Deutsch](../../funktionen/wiederholung.md) · **English**

## Why

Some tasks come up again and again: the monthly report, preparing for the Jour fixe (your regular one-on-one with your manager), the quarterly budget, the annual staff appraisals. You create them once as recurring. As soon as you complete one, the app creates the next one with the next date. That way you don't have to type anything again or keep anything in your head.

The next task takes over the title, note, role, priority, tags, people and a delegation. A follow-up date is shifted by the same interval. Subtasks and dependencies are not carried over.

## How it works, step by step

**When entering with shorthand**

1. Write the task as usual and append a recurrence symbol, e.g. `K Monatsreport an die GF %m` (monthly report to management).
2. In the preview below the input field you see the chip „↻ jeden Monat“ (every month).
3. Save. In lists the task carries the symbol „↻“. If you hover over it with the mouse, you see the rule.

**In the task detail**

1. Tap the task.
2. Under **Wiederholt sich** (repeats) choose: nie (never), täglich (daily), an Werktagen (on working days), wöchentlich (weekly), alle 2 Wochen (every 2 weeks), monatlich (monthly), jedes Quartal (every quarter), jährlich (yearly) or **eigene …** (custom: every n days, working days, weeks, months, quarters or years).
3. For weekly and every 2 weeks, choose the weekday, e.g. „am Freitag“ (on Friday). If the task has no due date yet, the app sets it to the next matching day.
4. Choose what the next date is calculated from:
   - **ab Fälligkeit** (from due date, the default): The next date follows the due date of this task. If you complete it late, the app keeps counting until the date is in the future. So you never get a pile of overdue copies.
   - **ab Erledigung** (from completion): The next date counts from the day you complete it. Good for "check permissions every 4 weeks", when the interval matters rather than the date.
5. Below it, the rule is shown in words („jede Woche am Freitag“, every week on Friday) along with the preview „Nächste: Fr 25.12.“ (next: Fri 25 Dec).

**Completing**

- Tick off the task as usual (list, detail, Kanban). The message at the bottom shows „Nächste fällig am …“ (next due on …).
- **Rückgängig** (undo) in this message reopens the task and removes the next one that was just created.
- **Verwerfen** (discard) does not create a next one. That ends the series.
- To end the series and still complete the current one: first **Wiederholt sich → nie**, then complete it.

Tasks in a series show „Teil einer Serie“ (part of a series) in the detail and how many have already been completed.

## Examples

| What | Shorthand | Result |
|---|---|---|
| Monthly report to management | `K Monatsreport %m bis 5.1.` | due on the 5th of every month |
| Jour fixe preparation with your manager | `C Jour fixe vorbereiten %do` | every Thursday; without a date, starting next Thursday |
| Review quarterly budget | `K Budget-Forecast prüfen %q bis 31.3.` | 31 Mar, 30 Jun, 30 Sep, 31 Dec |
| Annual staff appraisals | `P Mitarbeitergespräch Max %j bis 15.2.` | every year on 15 Feb |
| Delegated situation report | `S >Martina Lagebild %fr` | every Friday, waiting for Martina, the follow-up moves along |
| Shared functional mailbox | `S Funktionspostfach sichten %wt` | every working day (Mon–Fri) |
| Permissions review every two weeks | `S Admin-Rechte prüfen %2w` | every 14 days from the due date |

End of month: If the date falls on the 31st, the app uses the last day in a shorter month (31 Jan → 28 Feb). After that it stays on the 28th, because it continues counting from the last date. If you always need the last day of the month, set the due date by hand after completing.

The app does not know public holidays. "Working days" means Monday to Friday.

## Shorthand

The symbol is `%` (Shift + 5). It may be preceded by a number: "every n".

| Shorthand | Meaning |
|---|---|
| `%t` | daily |
| `%14t` | every 14 days (any number 1–52) |
| `%wt` | every working day (Mon–Fri) |
| `%w` | every week, on the weekday of the due date |
| `%2w` | every 2 weeks |
| `%mo` `%di` `%mi` `%do` `%fr` `%sa` `%so` | every week on this day (Mon, Tue, Wed, Thu, Fri, Sat, Sun); without a date, due on the next of these days (today included) |
| `%2fr` | every second Friday |
| `%m` | every month |
| `%3m` | every 3 months |
| `%q` | every quarter |
| `%j` | every year |

Long forms work too: `%woche`, `%monatlich`, `%quartal`, `%jahr`, `%täglich`, `%werktags`. A date in the same line (`bis 5.1.`, `fr`, `kw3`) takes precedence over the weekday.

## Settings

Under **Einstellungen → Funktionen → Wiederkehrende Aufgaben** (Settings → Features → recurring tasks) you turn the feature off and on again. When it is off, the field in the detail, the symbol „↻“ and the lines in the shorthand help disappear. Existing series keep running. If you want to end a series, set it to „nie“ in the detail.

## Via API and MCP

**MCP:** `aufgabe_anlegen` and `aufgabe_aendern` have the field `wiederholung`:

- as a short form: `"%m"`, `"%2w"`, `"%fr"`, `"%wt"` (the `%` may be omitted: `"m"`),
- as an object: `{ "einheit": "woche", "alle": 1, "wochentag": 5, "ab": "erledigt" }` with `einheit` = `tag`, `woche`, `monat`, `quartal` or `jahr`, `alle` 1–52, `wochentag` 1 (Monday) to 7 (Sunday, only with `woche`), `werktage: true` (only with `tag`), `ab` = `faellig` (default) or `erledigt`,
- `null` ends the recurrence.

The shorthand in the title of `aufgabe_anlegen` also understands `%m` etc. `aufgabe_erledigen` creates the next one, also with `mit_unteraufgaben` for recurring subtasks. In the responses the rule appears as text, e.g. `"wiederholung": "jede Woche am Freitag"`.

**REST:** `PATCH /api/aufgaben/{id}` with `{"wiederholung": {"einheit": "monat", "alle": 1}}` or `null`. Here only as an object.

Example in Claude: "Create a task 'Monatsreport' in role K, monthly, first on 5 January."

A task that the app should not ask about as being stale gets `ruhe_bis` (see [Stale tasks](stale-tasks.md)).
