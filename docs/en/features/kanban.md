# Kanban

[Deutsch](../../funktionen/kanban.md) · **English**

## Why

The Kanban board shows your tasks as cards in columns. That way you can see at a glance what is pending, what is due this week and what is with other people. When you drag a card into another column, the task changes accordingly.

## How it works

1. Open **Kanban** in the navigation (on the iPhone in the bottom bar).
2. Choose at the top what the columns are based on:
   - **Status-Fluss** (status flow, the default): Eingang (inbox) · Diese Woche (this week) · Heute (today) · Wartet auf (waiting for) · Erledigt (done)
   - **Rolle** (role): one column per role
   - **Person**: one column per main person
   - **Priorität** (priority): normal, wichtig (important), dringend (urgent)
3. Drag a card into another column. What changes:

| Target | Effect |
|---|---|
| Eingang | the due date is removed |
| Diese Woche | due on Friday of this week; from Friday on, due on Sunday. On Sunday itself this is not possible: use „Heute“ or set the date in the detail view |
| Heute | due today |
| Wartet auf | the app asks whom you are delegating to and sets a follow-up date |
| Erledigt | task done |
| other role, person, priority | that value is changed |

4. Tap a card to open the detail.

**On the iPhone:** Swipe between the columns. To drag, press and hold a card briefly. If dragging is sluggish, use the „⋯“ button on the card → **Verschieben nach …** (move to …).

The **Erledigt** column shows the last 14 days.

## Examples

- Monday morning: Drag what is due today from „Diese Woche“ to „Heute“. Then mark your Top 3 with the star.
- After the Jour fixe (your regular one-on-one with your manager): Drag a card to „Wartet auf“ and choose Martina; the app sets the follow-up after her usual period (without one, three working days later).
- Columns by **Person**: before a one-on-one, shows what belongs to whom.

## Settings

Under **Einstellungen → Funktionen → Kanban** (Settings → Features → Kanban) you turn the Kanban board off and on again. When it is off, the menu item disappears; your tasks stay unchanged.

You can also place a Kanban board as a widget on a dashboard (see Dashboards).

## Via API and MCP

The Kanban board is a view of your tasks. Via API and MCP you change the same fields directly, e.g. with `aufgabe_aendern` (`faellig`, `top3`, `wartet_auf`, `rolle`, `prio`) or `aufgabe_erledigen`.

## Privacy

Confidential tasks appear as concealed cards as long as the eye icon at the top right is closed.
