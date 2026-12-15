# Calendar

[Deutsch](../../funktionen/kalender.md) · **English**

## Why

The calendar shows when something is due and when you want to follow up with someone, spread across days and weeks. That way you spot full days early and can move dates.

## How it works

1. Open **Kalender** (Calendar) in the navigation.
2. Choose the view at the top:
   - **Monat** (month): the whole month, with the entries for each day
   - **Woche** (week): seven columns from Monday to Sunday
   - **Agenda**: a list of the next few days, good for the iPhone
3. What you see:
   - **due dates** in the colour of their role
   - **follow-up** dates for delegated tasks
   - **meetings** that a task originates from („Aus Termin“, from meeting), in grey
   - overdue items appear on today's date
4. **Move:** Drag an entry to another day. The due date or the follow-up date changes.
5. **Create:** Tap a day. Quick entry opens with that date.
6. **Filter:** Use the filter bar to filter by role, person, or only due dates or only follow-ups.

## Examples

- Friday: In the week view you see that Wednesday is full and drag two tasks to Thursday.
- Before your holiday: In the month view, move everything in your holiday week to afterwards.

## Settings

Under **Einstellungen → Funktionen → Kalender** (Settings → Features → Calendar) you turn the calendar off and on again. A mini calendar can also be placed as a widget on a dashboard.

There is deliberately no subscription for Outlook.

## Via API and MCP

- REST: `GET /api/kalender?von=…&bis=…` (at most 92 days)
- MCP: tool `kalender`, e.g. "What is due next week?"

## Privacy

Confidential entries are concealed as long as the eye icon at the top right is closed.
