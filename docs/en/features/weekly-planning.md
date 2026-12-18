# Weekly planning

[Deutsch](../../funktionen/wochenplanung.md) · **English**

## Why

If you have lots of meetings and delegate most things, it is easy to lose track during the week: overdue items pile up, delegated work peters out, and the one important thing never gets done. Weekly planning guides you through five steps in about 15 minutes. Afterwards you know what counts this week, whom you need to follow up with and what you will start with tomorrow morning.

## Suggestion: how to plan your week

- **Monday, first quarter of an hour (15 minutes):** weekly planning. Block it firmly in your calendar, ideally before the first meeting.
- **Every evening (5 minutes):** end-of-day review with the Top 3 for tomorrow.
- **Friday (30 minutes):** weekly review in the **Woche** (Week) view: look at what was completed, escalate delegated items older than 14 days or take them into the one-on-one, set the most important thing per role for next week.

If you prefer to plan the next week on Friday, set the planning day to Friday (see below). Weekly planning on Friday then replaces the second part of the review.

## How it works, step by step

Open weekly planning via the **Wochenplanung (15 Min.)** (weekly planning) card on „Heute“ (Today), via the button in the **Woche** view, or directly at `#/wochenplanung`. At the top you see which calendar week you are planning.

1. **Überfälliges** (overdue): For each overdue task, one decision:
   - reschedule: **Morgen** (tomorrow, next working day), **Freitag** (Friday), **Nächste Woche** (next week, Monday) or a date,
   - **Delegieren an …** (delegate to …): choose a person; the task is then waiting for them, follow-up after their usual period (default 3 working days),
   - **Erledigt** (done) or **Verwerfen** (discard).
   A task disappears from the list as soon as it has been decided.
2. **Wartet auf** (waiting for): delegated items per person; people with a follow-up due are at the top. The name leads to the person. **+3 WT** (+3 working days) moves the follow-up three working days ahead and writes „Nachgehakt“ (followed up) into the history.
3. **Liegengebliebenes** (stale tasks, only if the feature is on): tasks without any activity for 14 days. Complete them, schedule them for this week, delegate, discard or ask later. Details under [Stale tasks](stale-tasks.md).
4. **Wochenziele** (weekly goals): per role, the one thing that counts this week. These are the same goals as in the weekly review. Not every role needs a goal every week. With the star you mark at most three as **Schwerpunkt** (focus). The Week view highlights them.
5. **Woche vorbereiten** (prepare the week):
   - **Fällig in KW …** (due in week …): everything due in the planned week. If there are more than twelve items, the app asks what can be postponed or handed off.
   - **Gespräche mit offenen Themen** (meetings with open topics): people and rounds with open meeting topics (one-on-one, Jour fixe, i.e. the regular one-on-one with your manager, weekly), with **Agenda** to go to the person and, if meeting mode is on, **Gespräch** (meeting) to hold it.
   - **Top 3** for the first working day of the week (today if you plan on Mondays; with Friday, the coming Monday). Tap the star, at most three.

**Planung abschließen** (finish planning) saves that the week has been planned and shows a summary: what you decided, your focus goals, how much is due in the week and the Top 3. You can go through the planning again at any time afterwards.

## Examples

- **Monday 8:30, before the first meeting:** Three tasks are overdue. You move the report to Friday, hand the request over to Martina and discard the old idea. For Max a follow-up is due: a quick question via Teams, then „+3 WT“. Focus of the week: finish the situation report. Top 3 for today set, done.
- **Friday 3 pm with planning day Friday:** The app plans the coming week. The Top 3 apply to Monday, the goals to the next calendar week.
- **Before the Jour fixe with your manager:** Step 5 shows that four topics are open for him. Open „Agenda“, think about the order.
- **Scheduling recurring tasks:** If Jour fixe preparation is set as `%do`, it shows up every week under „Fällig in KW …“ (see [Recurring tasks](recurring.md)).

## Shorthand

Weekly planning has no shorthand of its own. For tasks that repeat every week or every month, use the symbols of recurring tasks:

| Shorthand | Meaning |
|---|---|
| `%t` / `%14t` | daily / every 14 days |
| `%wt` | every working day (Mon–Fri) |
| `%w` / `%2w` | every week / every 2 weeks |
| `%mo` `%di` `%mi` `%do` `%fr` `%sa` `%so` | every week on this day (Mon–Sun; without a date: due on the next one) |
| `%m` / `%3m` | every month / every 3 months |
| `%q` | every quarter |
| `%j` | every year |

Useful for planning: `bis fr` (by Friday), `kw3` (Friday of calendar week 3), `+2w` (in two weeks), `*` (Top 3 for today).

## Settings

- **Turn on and off:** **Einstellungen → Funktionen → Wochenplanung** (Settings → Features → weekly planning). When it is off, the card on „Heute“, the button in the Week view and the line in the reminder email disappear.
- **Planning day:** at the top of weekly planning. **Montags: diese Woche** (Mondays: this week, the default) plans the current week, **Freitags: nächste Woche** (Fridays: next week) plans the coming one. At the weekend it is always the coming week.
- **Notice on „Heute“:** on the planning day and the day after, as long as the week has not been planned. **Diese Woche nicht** (not this week) hides it until the next week.
- **Reminder email:** If you have the daily reminder turned on under **Konto** (Account), on the planning day the top says „Heute ist Wochenplanung“ (today is weekly planning) with a link, as long as the planning is missing. If the stale tasks feature is on, it also says how many tasks are lying around.

## Via API and MCP

- **MCP tool `wochenplanung`** (read only, optional `datum`): overdue items, waiting-for by person with follow-ups due, stale tasks, weekly goals per role with focus goals, items due in the planned week, people with open meeting topics, Top 3 of the first day, and whether the planning has already been done. Example in Claude: "Do the weekly planning with me." Claude goes through the items and only changes something after you agree.
- You carry out decisions with the usual tools: `aufgabe_aendern` (`faellig`, `wartet_auf`, `nachhaken`, `top3`, `wiederholung`, `ruhe_bis`), `aufgabe_erledigen`, `wartet_auf`, `agenda`, `wochenrueckblick`.
- `wiederholung` in `aufgabe_anlegen`/`aufgabe_aendern` takes the short form (`"%m"`) or an object (`{"einheit": "woche", "alle": 1, "wochentag": 1}`), see [Recurring tasks](recurring.md).
- The settings are stored under `/api/einstellungen/alltag:planung_tag` (`fr` or empty), `alltag:wochenplanung` (completed plannings per week) and `alltag:wochenziele_top` (focus goals). The goals themselves are stored as before under `wochenziel:<Woche>:<Rolle>`.
