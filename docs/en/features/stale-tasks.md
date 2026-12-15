# Stale tasks

[Deutsch](../../funktionen/liegengeblieben.md) · **English**

## Why

Some tasks have no date and nobody pushing for them. They sit in the list until nobody notices them any more. Once a week, the app asks about tasks that have not changed for 14 days: do you want to complete them, schedule them, hand them off, discard them or be asked again later? That keeps the list honest.

A **stale** task is an open task (not a meeting topic, nothing delegated) that has not been changed for at least 14 days. Any change counts as activity, including a history entry.

The app does not ask about tasks

- whose due date is in the future (those are planned),
- that are among your Top 3 today,
- for which you chose „Später fragen“ (ask later), until the date that was set.

## How it works, step by step

1. If there are stale tasks, the **Liegengeblieben** (stale) card appears at the bottom of **Heute** (Today), oldest first, with the number of days without activity.
2. Decide for each task:
   - **Erledigt** (done): tick it off (if there are open subtasks, the app asks),
   - **Diese Woche** (this week): due on Friday of this week (at the weekend, on the next Friday),
   - **Delegieren …** (delegate …): opens the task, where you choose the person under „Delegiert an“ (delegated to),
   - **Verwerfen** (discard): stays visible in the review, but no longer in your lists,
   - **Später fragen** (ask later): 30 days of quiet, after which the app asks again.
3. The task disappears from the card as soon as you have decided.
4. **Diese Woche nicht mehr zeigen** (don't show again this week) hides the card until next Monday.
5. The **7 / 14 / 21 / 30 Tage** (days) buttons below the list set the threshold. It applies on all devices, in weekly planning and in the reminder email.

The same list is step 3 of [weekly planning](weekly-planning.md).

## Examples

- **The half-baked idea:** „Konzept Netzsegmentierung“ (network segmentation concept) has been sitting there without a date for six weeks. Honestly: it won't happen this quarter. **Verwerfen**, or **Später fragen** if it becomes a topic again after the budget.
- **Something for Max:** „Awareness-Kampagne planen“ (plan awareness campaign) has been lying around for three weeks. **Delegieren …**, choose Max, follow-up in three working days.
- **Small stuff that bugs you:** „Zertifikat für das Wiki verlängern“ (renew the wiki certificate) takes a quarter of an hour. **Diese Woche** and get it done on Friday.
- **Recurring tasks** without a date (e.g. `%m` without „bis“) can also go stale. Give them a date and they count as planned (see [Recurring tasks](recurring.md)).

## Shorthand

Stale tasks have no shorthand of their own. If you set a date or a recurrence right when entering a task, you won't get the question in the first place:

| Shorthand | Meaning |
|---|---|
| `bis fr`, `15.1.`, `+2w`, `kw3` | due date (in the future: counts as planned) |
| `%t` / `%14t` / `%wt` | daily / every 14 days / every working day |
| `%w` / `%2w` | every week / every 2 weeks |
| `%mo` `%di` `%mi` `%do` `%fr` `%sa` `%so` | every week on this day (Mon–Sun), due on the next one |
| `%m` / `%q` / `%j` | every month / every quarter / every year |
| `>Name` | delegated (does not count as stale) |
| `+Name` | meeting topic (does not count as stale) |

## Settings

- **Turn on and off:** **Einstellungen → Funktionen → Liegengebliebenes** (Settings → Features → stale tasks). When it is off, the card on „Heute“, the step in weekly planning and the line in the reminder email disappear.
- **Threshold:** 7, 14 (default), 21 or 30 days, below the list on „Heute“ or in weekly planning.
- **Reminder email:** If you have the daily reminder turned on, on the planning day (Monday, or Friday if you have set that in weekly planning) it contains a line such as „3 Aufgaben liegen seit über 14 Tagen ohne Bewegung“ (3 tasks without activity for more than 14 days). Titles are not included.

## Via API and MCP

- **MCP tool `liegengeblieben`** (read only): optional `tage` (1–365, default your threshold) and `datum` (reference date). Returns the tasks with `ohne_bewegung_seit_tagen`, oldest first. Confidential tasks are concealed without the „vertraulich“ (confidential) permission, but they are counted.
- **Set quiet:** `aufgabe_aendern` with `ruhe_bis` as a date or short form, e.g. `"ruhe_bis": "+30"` or `"2027-02-01"`; `null` removes the quiet period. Via REST: `PATCH /api/aufgaben/{id}` with `{"ruhe_bis": "2027-02-01"}`.
- The `wochenplanung` tool also contains the list (section `liegengeblieben`).
- `wiederholung` in `aufgabe_anlegen`/`aufgabe_aendern` takes the short form (`"%m"`) or an object, see [Recurring tasks](recurring.md).
- The settings are stored under `/api/einstellungen/alltag:liegen_tage` (7, 14, 21, 30) and `alltag:liegen_gesehen` (the week in which the card was hidden).

Example in Claude: "What has been lying around for more than three weeks?"
