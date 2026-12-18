# Team overview

[Deutsch](../../funktionen/team.md) · **English**

## What for

If you delegate a lot, you quickly lose track of what is with whom. The **Team-Übersicht** (team overview) shows per person at a glance: how much is delegated and open, **how long** it has been lying there, what is **overdue** and how quickly delegated work **comes back**. You spot overload early and have the figures ready for the weekly.

## How it works

1. Open **Team** in the navigation (on the iPhone under **Mehr**, more).
2. At the top are the totals: **offen delegiert** (delegated and open), **überfällig** (overdue), **Nachhaken fällig** (follow-up due) and how many people are on **Rot** (red).
3. Below is one card per person, the most critical first (red, yellow, green, then those with the most open delegations). Each card shows:
   - the **traffic light** with its reason, e.g. „2 überfällig · älteste seit 35 Tagen“ (2 overdue · oldest for 35 days)
   - **offen delegiert**, **überfällig** and **Nachhaken fällig**
   - **älteste** (oldest): how long the oldest open delegation has been lying there (the median is in the tooltip)
   - **Durchlauf (Median)** (throughput, median): how many days it typically took over the last 90 days from delegation to done
   - **erledigt in 30 Tagen** (done in 30 days): delegated to the person and completed in the last 30 days
   - **offene Themen** (open topics) for the next meeting, if there are any
   - a **bar** of the open delegations by age: up to 7 days, 8–14, 15–30 and over 30 days (from light to red)
4. **Aufgaben zeigen** (show tasks) expands the person's open delegations, sorted by date (follow-up date, otherwise due date; overdue first). Tap one to open the task.
5. **Agenda** opens the person's page with the agenda. **Nachhaken** (follow up) opens the ready-made follow-up text for everything waiting on the person (see [Bulk follow-up](follow-up.md)).
6. At the top right, choose **Nur Mitarbeiter** (employees only) or **Alle** (all). „Alle“ also shows colleagues, your manager and others as soon as something is delegated to them or was completed in the last 30 days. The device remembers the choice.

**Traffic light:**

- **Red:** at least 2 overdue delegations, or the oldest has been lying there for more than 30 days.
- **Yellow:** 1 overdue, a follow-up due, or the oldest has been lying there for more than 14 days.
- **Green:** otherwise.

**In meeting mode:** In a meeting with a **round** (e.g. the weekly), a small table of the members with traffic light, open, overdue and oldest delegation appears above the agenda. For a single person there is one line, e.g. „3 delegiert offen · 1 überfällig · älteste 18 Tage“ (3 delegated open · 1 overdue · oldest 18 days). Without delegations nothing appears.

**What counts:**

- **Delegated and open** are tasks with status „wartet“ (waiting) that wait on the person. **Rounds** are not listed, only their members.
- **Age** counts from the moment of delegation. If you delegate a task to someone else, the clock starts again.
- **Done** counts a task for the person if it was still delegated to them when it was completed. If you remove the delegation first, it no longer counts for the person. Discarded tasks do not count.
- **Confidential** tasks count in all figures. As everywhere, their title only appears when confidential content is visible.
- The server calculates the figures over all tasks, including older completed ones. Offline, the page shows the same figures from the loaded tasks; „done“ and throughput are then incomplete, and a note says so.

## Examples

- **Preparing the weekly:** Open **Team** on Monday morning. Max Muster is red: „2 überfällig“. **Aufgaben zeigen**, take both items to the weekly or **Nachhaken** right away.
- **Spotting overload:** Martina Muster has 9 open delegations, half of the bar is yellow and red, throughput is 21 days. Time to clarify priorities in the one-on-one or to redistribute something.
- **In the weekly:** In meeting mode for the round „Weekly“, the table of team leads is at the top. Whoever is yellow or red goes first.

## Settings

Switch on and off under **Einstellungen → Funktionen → Team-Übersicht** (Settings → Features → Team overview). When off, the menu item and the block in meeting mode disappear. API and MCP remain usable.

## Via API and MCP

- REST: `GET /api/team` returns `{tag, summen, personen}`. Per person `ampel`, `gruende`, `offen`, `ueberfaellig`, `nachhaken_faellig`, `aelteste_tage`, `median_tage`, `alter` (`bis7`, `bis14`, `bis30`, `ueber30`), `erledigt_30`, `durchlauf_median`, `durchlauf_n`, `themen` and `punkte` (open delegations with age `tage`). Without the permission „vertraulich“ (confidential), confidential items are titled „Vertraulich“ and carry `verdeckt: true`.
- MCP: `team_uebersicht` (read), e.g. "Who in the team is overloaded right now?". With `person`, only this person or the members of a round (then with the open tasks); `nur_mitarbeiter: true` leaves out everyone else; `mit_aufgaben: true` returns the tasks without `person` too.
