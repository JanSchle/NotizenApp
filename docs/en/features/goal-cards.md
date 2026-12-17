# Goal cards

[Deutsch](../../funktionen/zielkarten.md) · **English**

## What for

A **Zielkarte** (goal card) lets you lead department heads and other managers through agreed annual goals: four to six weighted goals per person and year, for example a marketing goal („20 points through publications“) and a delivery goal („playbook v2 by 30 June“).

- Everything that counts at the end of the year is fixed when the goals are agreed: metric, evidence, levels, weight and who signs off.
- Goals are rated in levels instead of just met / not met: 120 / 100 / 50 / 0 %.
- A **traffic light** shows the status throughout the year, so nobody is surprised at year end.
- Entries are clearly separated into **FAKT** (fact, recorded by you or exported from a system) and **KI – Vorschlag, ungeprüft** (AI suggestion, unchecked). A human always decides on goal achievement; the AI never rates.

## Switching it on

Goal cards are **off by default** because they involve personnel data. Switch them on under **Einstellungen → Funktionen → Zielkarten** (Settings → Features → goal cards). When the module is off it is locked completely: no menu item, no section on people, and the REST API and MCP tools answer „Zielkarten sind ausgeschaltet“ (goal cards are switched off). Saved goal cards are kept.

Goal cards are always confidential: you only see their content when the eye at the top right is open (useful when sharing your screen). Via the API only with the „vertraulich“ (confidential) permission.

## How it works

**Create a goal card (January):**

1. Open **Zielkarten** in the navigation and tap **+ Zielkarte**, or use the **Zielkarten** section in the detail view of a person with the relationship „Mitarbeiter“ (employee).
2. Choose person and year, enter role (Funktion), department (Abteilung) and manager (Führungskraft).
3. Tick goals from the **Zielbibliothek** (goal library) or add them one by one afterwards (at most 8).

**Agree on goals:**

1. Per goal: area, goal, metric and evidence („what counts?“), goal type, deadline, weight and who signs off.
   - **Menge** (quantity): countable (points, k€, number, percent) with a target value and unit. Achievement is calculated from the actual value.
   - **Stufe** (level): a deadline, delivery or quality goal. Describe in advance what 120 %, 100 % and 50 % mean.
2. The app checks the **sum of weights** immediately. You can always save, but **Vereinbaren** (agree) only works at exactly 100 %.
3. **Vereinbaren** sets the status to „vereinbart“ (agreed) with the date and writes a „Zielvereinbarung“ (goal agreement) entry into the history.

**Collect evidence (ongoing):**

1. On the goal under **Nachweis erfassen** (record evidence): date, type (from the points catalogue or „Wert (manuell)“, manual value), title, location (link or storage place) and value. For a type from the points catalogue the app suggests the points; the value is fixed when the evidence is created.
2. **Gleich bestätigen** (confirm right away) is ticked when you record evidence yourself. Unconfirmed evidence is greyed out with „zählt nach Bestätigung“ (counts after confirmation).
3. **AI suggestions** (e.g. via Claude) have a blue background with „KI – ungeprüft“. They only count once you tap **Bestätigen** (confirm). **Ablehnen** (reject) requires a reason.
4. Instead of evidence you can enter an **Ist manuell** (manual actual value) for a quantity goal, for example for averages („utilisation 74 %“). It takes precedence over the sum of evidence.

**Status and rating:**

- **Quantity:** achievement = actual ÷ target, at most 120 %. Linear during the year: 12 of 20 points is 60 %.
- **Level:** at the end you choose the **bewertete Stufe** (rated level: exceeded 120 %, met 100 %, partly 50 %, not met 0 %). During the year you give an **Einschätzung** (assessment) green, yellow or red.
- **Traffic light** (always colour, symbol and text):
  - Quantity: reached → green; deadline passed and not reached → red; otherwise pro rata: actual ÷ (target × share of time elapsed until the deadline), from 0.9 green, from 0.6 yellow, below that red.
  - Level: rated ≥ 100 % green, ≥ 50 % yellow, otherwise red; unrated: the assessment.
- **Stand per** (as of) is the reference date, today by default. Set another date for looking back.
- **Totals** in the header: sum of weights, achievement of the goals rated so far (Σ weighted ÷ Σ weight of rated goals), **total achievement** (open goals count 0) and the traffic-light count.

**History (meetings, actions, adjustments):**

1. Under **Verlauf** (history) you record: date, occasion (goal agreement, Jour fixe, quarterly review, mid-year review, goal adjustment, year-end), optionally the goal, status, action, who and by when.
2. **Maßnahme als Aufgabe anlegen** (create action as task) creates a confidential task for the person with a due date and the tag `#ziel2027`.
3. **Goal adjustment:** if you change something agreed after the agreement (target, deadline, weight, levels, text), the app asks for a reason. Old value, new value and reason appear in the history automatically.
4. **Adjusting targets in a meeting:** in the form for a new entry (Jour fixe, quarterly review, mid-year review), open **Zielwerte anpassen** (adjust targets). It lists all goals (or only the selected one) with target and unit, and level goals with their 120 %, 100 % and 50 % levels. The app saves the changes together with the entry: the entry names the change („Ziel 3: 500 T€ → 600 T€“), and on an agreed card each goal also gets a goal adjustment with the meeting as the reason („Jour fixe am 17.12.2026“). An agreed quantity goal still needs a target.

**Year-end (December):**

1. Rate the levels, confirm evidence.
2. **Abschließen** (close) fixes the total achievement, sets the status „abgeschlossen“ (closed) and creates an entry „Zielkarte 2027: 87 %“ in the **personnel file** (a goal with status reached, partly or missed). The card is read-only afterwards.
3. **Zurücksetzen** (reset) only works with a reason and is recorded in the history.

**Overview for you as a manager:** **Zielkarten** shows a matrix of people × goals per year, with traffic lights, achievement so far and in total, unconfirmed evidence and deadlines in the next 30 days. On the iPhone as a list.

**Export:** **Drucken / PDF** (print / PDF) opens the print view in landscape (header, totals, all goals, evidence, history); use „save as PDF“ in the print dialog. **Excel** downloads the goal card as a workbook with the sheets Zielkarte, Nachweise, Verlauf and Punktekatalog.

## Master data

Areas, the points catalogue and the goal library apply to all users and are maintained by the admin (**Verwaltung → Einstellungen → Zielkarten-Stammdaten**, administration → settings → goal card master data).

The **Zielbibliothek** (goal library) is a form: each goal expands to show area, goal type, goal, measure, **target and unit** for quantity goals and the three levels for level goals. The arrows change the order, the bin removes a goal, **+ Ziel** adds one. Targets are suggestions for new goals taken from the library; existing goal cards do not change. Under **Als JSON bearbeiten** (edit as JSON) you can copy or paste the whole library as JSON and load it with **JSON ins Formular übernehmen** (load JSON into the form); nothing is stored until you click **Speichern** (save). The operator can also export and import them on the server: `node scripts/zielkarten-stammdaten.ts export` or `import -` (JSON from stdin).

## Examples

- **Marketing:** „visibility through publications“, quantity, target 20 points, weight 15 %. Martina records a blog post (3), a trade article (5) and talks; you confirm.
- **Delivery:** „provide playbook v2“, level, deadline 30 June, weight 20 %: 120 % = by 31 May with training, 100 % = by 30 June with all acceptance criteria, 50 % = by 31 July or core chapters only.
- **Mid-year review:** history entry with status and the action „book exam date“ as a task for Max, due 31 August.

## Via API and MCP

- REST (excerpt; complete in `GET /api/openapi.json`):
  - `GET/POST /api/zielkarten`, `GET/PATCH/DELETE /api/zielkarten/{id}`, `POST …/vereinbaren`, `…/abschliessen`, `…/zuruecksetzen`
  - `POST /api/zielkarten/{id}/ziele`, `PATCH/DELETE /api/ziele/{id}`
  - `POST /api/ziele/{id}/nachweise`, `PATCH/DELETE /api/nachweise/{id}`, `POST …/bestaetigen`, `…/ablehnen`
  - `POST /api/zielkarten/{id}/verlauf`, `GET /api/zielkarten/{id}/excel`, `GET/PUT /api/zielkarten-stammdaten`
- MCP: `zielkarten`, `zielkarte`, `zielkarten_uebersicht`, `zielbibliothek` (read); `zielkarte_anlegen`, `ziel_aendern`, `nachweis_erfassen`, `nachweis_bestaetigen`, `verlauf_eintragen_ziel` (write).
  - Evidence and history entries via MCP are **„KI – Vorschlag, ungeprüft“** and do not count until you confirm them. If you explicitly tell Claude „eigene Erfassung“ (own entry), it becomes FAKT but stays unconfirmed.
  - Confirming via MCP only when you explicitly ask for it in the chat.
  - **Not via MCP or API tokens:** rating levels, setting the assessment, closing, resetting, deleting. That only works in the app.
  - Examples: "How is Martina's goal card looking?", "Which evidence is waiting for confirmation?", "Add as a suggestion: blog post from 12 March for goal 1."

## Privacy

- All content (goals, evidence, history, role, department, result) is encrypted with your data key. Only structure, period, status, origin and confirmation state are stored in plain text.
- Only the owner of the goal card has access. API tokens need the „vertraulich“ permission.
- The purpose is goal agreement and development talks. There is deliberately no evaluation beyond goal cards, for example no ranking.
- If the module is used bindingly or linked to a bonus, involve HR and, if there is one, the works council beforehand (German Works Constitution Act, § 87 (1) no. 6 and § 94). AI functions are suggestions only; AI systems that evaluate employee performance are high-risk applications under the EU AI Act (Annex III).
- Goal cards are part of the encrypted backup.
