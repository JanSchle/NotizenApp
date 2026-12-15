# Dashboards

[Deutsch](../../funktionen/dashboards.md) · **English**

## Why

A dashboard is your own overview: key figures, charts and lists that you put together yourself, e.g. for the start of the week or for your team.

## How it works

1. Open **Dashboards** in the navigation.
2. **From a template:** use „Wochenstart“ (start of the week), „Team und Führung“ (team and leadership) or „Nur Kennzahlen“ (key figures only). Or „+ Neu“ (+ new) for an empty dashboard.
3. **Baustein hinzufügen** (add widget) with the three-step wizard:
   1. **Was** (what): which tasks, e.g. role Security, only delegated items, due this week, person Martina
   2. **Wie** (how): the display
   3. **Wo** (where): size and position
   While setting it up you already see a preview with your real data.
4. **Displays:**

| Widget | Shows |
|---|---|
| Kennzahl (key figure) | one big number, e.g. overdue (red if greater than 0) |
| Balken (bars) | count per role, person or status |
| Verlauf (trend) | e.g. completed per week |
| Anteil (share) | e.g. share delegated |
| Liste (list) | the tasks themselves, filtered |
| Mini-Kanban | a small board with its own filter |
| Mini-Kalender (mini calendar) | the next few days |

5. **Tapping a number or a bar** shows the tasks behind it.
6. **Start page:** The star makes a dashboard the app's start page.
7. **Order:** „Nach vorn“ (move forward) and „Nach hinten“ (move back) arrange the tabs.

## Examples

- **Monday:** overdue, due this week, waiting for with follow-up due, list of the Top 3.
- **Team:** bars „Delegiert je Person“ (delegated per person), list „Nachhaken diese Woche“ (follow-ups this week).
- **Jour fixe with the manager** (your regular one-on-one with your manager): list of topics with the manager.

## Settings

Under **Einstellungen → Funktionen → Dashboards** (Settings → Features → Dashboards) you turn dashboards off. The app then starts with „Heute“ (Today) again. The dashboards stay saved.

The admin can share templates with all accounts.

## Via API and MCP

- REST: `GET/PUT /api/dashboards`, `GET /api/statistik`
- MCP: `dashboards`, `dashboard_auswerten` ("What does my Wochenstart look like?"), `dashboard_anlegen`, `baustein_hinzufuegen`

## Privacy

A dashboard only stores filters and display settings, never task content. Confidential tasks are included in the numbers, but their titles stay concealed as long as the eye icon is closed.
