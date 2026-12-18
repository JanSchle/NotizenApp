# API and MCP server

[Deutsch](../api.md) · **English**

Programs and AI assistants (Claude Code, Claude Desktop) access your tasks with **personal API tokens**, either through the REST API under `/api/…` or through the MCP server under `/roboter`.

## Cryptography and connection paths

All access goes **over the web address via HTTPS** with an API token, in the examples `https://aufgaben.example.org`: REST under `https://aufgaben.example.org/api/…`, MCP under `https://aufgaben.example.org/roboter`. Everything the app can do is also available via API and MCP, including photo import for the notebook scan.

| Path | Key exchange | Classification |
|---|---|---|
| HTTPS via the reverse proxy that supports ML-KEM | TLS 1.3 with `X25519MLKEM768` | quantum-safe (confidentiality) |
| HTTPS via a reverse proxy that does not support ML-KEM yet | classic TLS (X25519) | **Exception**, not quantum-safe against "harvest now, decrypt later"; explicitly confirmed during setup. As soon as the server supports ML-KEM, the clients use it automatically |
| Local `http://127.0.0.1:4310` | no connection over the network | development only |

- Tokens are opaque: 256 random bits with the prefix `aufg_`, stored in the database only as a SHA-256 hash. No JWT, because their signatures (ECDSA/RSA) are not quantum-safe.
- The stdio client (`mcp/stdio.ts`, also in the plugin) enforces TLS 1.3 with `X25519MLKEM768` on its own. Against a reverse proxy without ML-KEM it therefore needs the explicit exception `AUFGABEN_KLASSISCHES_TLS=1`.
- Still not quantum-safe: the server's certificate signature (see [concept.md](concept.md), section 13).

## Managing API access

In the app under **Einstellungen** (Settings) → **API-Zugänge** (API access). Creating and revoking access only works in a signed-in session with completed two-factor sign-in, never with a token.

- **Name**, e.g. "Claude Code Mac"
- **Rechte** (Permissions)
  - `lesen` (read): tasks, people, history, exports, agenda. Always included.
  - `schreiben` (write): create, change, complete, delete, add history entries, create people
  - `vertraulich` (confidential): see and change confidential tasks in plain text
  - `sicherung` (backup): download the encrypted backup; restoring only together with `schreiben` and `vertraulich`
  - `scan` (shown in the app as „Notizbuch-Scan“, notebook scan): for the reader; fetch page photos and store suggestions, otherwise read-only (see [Notebook scan](scan.md))
- **Gültig** (Valid) for 30 days, 90 days, 1 year or unlimited
- The token is shown **exactly once** (button **Kopieren** (Copy)). After that, only the beginning (`aufg_Ab3x…`) is visible.
- The list shows **angelegt** (created), **zuletzt benutzt** (last used) and the expiry. **Widerrufen** (Revoke) takes effect immediately.
- A **password change revokes all API access**; deactivating a user blocks it.
- At most 20 active access entries per user.

### Without the `vertraulich` permission

Confidential tasks appear hidden, as in the user interface: title "Vertraulich" (Confidential), note, date and tags empty, field `"verdeckt": true`. Their history is locked (403). Changing, completing, deleting and adding history entries are refused (403). This also applies to exports, agenda and the text search in the MCP server: hidden content is never decrypted in the first place.

Ids in `personen`, `parent_id` and `haengt_von` stay visible. Wherever other tasks mention a hidden one (parent task, subtasks, prerequisites in `aufgabe_details`, export, agenda), only "Vertraulich" appears there as well. History entries of non-confidential tasks mention a confidential one only as "vertrauliche Aufgabe #12" (confidential task #12), never with its title.

## REST API

Every request with `Authorization: Bearer aufg_…`. With this header the server never evaluates the session cookie. No CSRF header is needed.

| Method | Path | Permission |
|---|---|---|
| GET | `/api/zugang` | lesen (who am I, which permissions) |
| GET | `/api/daten` | lesen (active tasks + 21 days of completed ones, people, dashboards) |
| GET | `/api/aufgaben?status=aktiv\|offen\|wartet\|erledigt\|verworfen\|alle&seit=ISO` | lesen |
| GET | `/api/aufgaben/:id`, `/api/aufgaben/:id/verlauf` | lesen |
| POST | `/api/aufgaben` | schreiben |
| POST | `/api/aufgaben/zeilen` | schreiben (several tasks from shorthand lines, at most 50, subtasks via `ebene` (level), all or nothing) |
| PATCH / DELETE | `/api/aufgaben/:id` | schreiben |
| POST | `/api/aufgaben/:id/verlauf` | schreiben |
| DELETE | `/api/verlauf/:id` | schreiben |
| GET / POST / PATCH | `/api/personen`, `/api/personen/:id` | lesen / schreiben |
| GET / PUT | `/api/einstellungen/:key` (weekly goals, review) | lesen / schreiben |
| GET / PUT | `/api/dashboards` | lesen / schreiben (replace the whole list) |
| GET | `/api/dashboard-vorlagen` | lesen (bundled templates and templates released by the admin) |
| GET | `/api/statistik?wochen=N&filter=<JSON>&nach=rolle\|person\|status\|prio\|tag` | lesen (numbers per week only) |
| GET | `/api/kalender?von=YYYY-MM-DD&bis=YYYY-MM-DD` | lesen (at most 92 days) |
| GET | `/api/export/csv`, `/api/export/markdown`, `/api/export/json`, `/api/agenda/:personId` | lesen |
| GET | `/api/sicherung` | sicherung (encrypted backup file) |
| GET | `/api/sicherung/status` | lesen (last backup fetched) |
| POST | `/api/sicherung/pruefen` | sicherung (changes nothing) |
| POST | `/api/sicherung/einspielen` | sicherung + schreiben + vertraulich, confirmation `"ALLES ERSETZEN"` (replace everything) |
| POST / GET | `/api/scans`, `/api/scans/:id` … | schreiben (upload a photo) or lesen; reader routes need `scan`, see [Notebook scan](scan.md) |
| various | `/api/nachhaken/…`, `/api/gespraeche…`, `/api/personen/:id/akte…`, `/api/schnell`, `/api/push/…` | daily-work features, see the feature pages under [features](features/README.md); push and parts of the personnel file only from a session |

The complete, always current list with permissions is returned by `GET /api/openapi.json`.

Not with a token: sign-in, two-factor, password, management of API access, administration (`/api/admin/…`, including the dashboard templates) (403).

**OpenAPI description:** `GET /api/openapi.json` (OpenAPI 3.1), only when signed in, i.e. with a session including the second factor or with an API token with the `lesen` permission, otherwise 401. Linked in the user interface under Einstellungen → API-Zugänge. Paths, methods, authentication and required permission (`x-recht` or `x-nur-sitzung`) are generated from the registered routes. A test fails if a route is added without a description. The description deliberately does not mention the MCP endpoint.

```bash
curl -s https://aufgaben.example.org/api/openapi.json -H "Authorization: Bearer $AUFGABEN_TOKEN"
```

**Log:** Tasks created via a token get the source `api` (REST) or `mcp`. Changes via a token write an entry to the history, e.g. "Geändert über MCP (Claude Code Mac): Status → erledigt, Notiz" (Changed via MCP (Claude Code Mac): status → done, note). Contents are only named, not repeated.

**Limits:** 120 requests per minute per token (429). Invalid, expired or revoked tokens count towards the same sign-in throttle as wrong passwords: after 5 failed attempts per IP, the waiting time grows (429), also for password sign-in from that IP.

```bash
curl -s https://aufgaben.example.org/api/zugang -H "Authorization: Bearer $AUFGABEN_TOKEN"
```

```bash
curl -s -X POST https://aufgaben.example.org/api/aufgaben -H "Authorization: Bearer $AUFGABEN_TOKEN" -H 'Content-Type: application/json' -d '{"titel":"Firewall-Review","rolle":"S","faellig":"2027-01-15"}'
```

### People, subtasks and dependencies

Every task carries three links (GET, `/api/daten`, JSON export):

| Field | Type | Meaning |
|---|---|---|
| `personen` | `number[]` | all people involved, in order, at most 20. The first one is the main person and is also stored in `person_id`. Topics (`art: "thema"`) appear on the agenda of each of these people. |
| `parent_id` | `number \| null` | subtask of. At most 3 levels, no cycles. |
| `haengt_von` | `number[]` | prerequisites, at most 20. The task is blocked as long as one of them is `offen` (open) or `wartet` (waiting); `erledigt` (done) and `verworfen` (discarded) count as free. |

Delegation still goes to exactly one person (`wartet_auf_id`).

When creating and changing (POST, PATCH):

- `personen` replaces the list completely; `null` or `[]` empties it. `person_id` is set from it.
- If only `person_id` is sent (older clients), only the main person is replaced and the other people remain. `person_id: null` removes the main person and the next one moves up. If both fields are sent, `personen` wins.
- `haengt_von` replaces the list of prerequisites; `null` or `[]` empties it.
- Without its own values, a new subtask takes over `rolle` and `vertraulich` from the parent task; `rolle` is then not required.
- People, parent tasks and prerequisites must belong to your own account. Foreign or unknown ids, cycles and nesting that is too deep result in 400, e.g. "Unbekannte Person 12 in personen" (unknown person 12 in personen), "Übergeordnete Aufgabe nicht gefunden" (parent task not found), "Aufgabe 99 nicht gefunden" (task 99 not found), "Höchstens 3 Ebenen von Unteraufgaben" (at most 3 levels of subtasks), "Zyklus: diese Aufgabe ist selbst Voraussetzung einer ihrer Voraussetzungen" (cycle: this task is itself a prerequisite of one of its prerequisites). For `person_id` and `wartet_auf_id` it stays 404 "Person nicht gefunden" (person not found).
- When a task is completed or discarded, every task that becomes free as a result gets the history entry "Voraussetzung erledigt: „Titel““ (prerequisite done: "title"); for discarded tasks "Voraussetzung erledigt (verworfen): …" (prerequisite done (discarded): …).
- Changes via a token appear in the log with names, e.g. "Geändert über MCP (Claude): Priorität → 1; Personen: Martina, Max; Hängt ab von: „Budget klären““ (Changed via MCP (Claude): priority → 1; people: Martina, Max; depends on: "Clarify budget").

```bash
curl -s -X POST https://aufgaben.example.org/api/aufgaben -H "Authorization: Bearer $AUFGABEN_TOKEN" -H 'Content-Type: application/json' -d '{"titel":"Raum buchen","parent_id":41,"personen":[3,7],"haengt_von":[40]}'
```

Exports: CSV has the columns `Personen` (all names), `Unteraufgabe von` (subtask of) and `Hängt ab von` (depends on) (each as `#Id Title`). Markdown indents subtasks below their parent task, lists all people with `@` and prerequisites as "(nach „Titel“, blockiert)" (after "title", blocked).

### Dashboards, statistics and calendar

A dashboard consists only of filters and layout, never of task contents. It is stored per user, encrypted, as the setting `dashboards` (like the prompts) and is part of the backup. The calculation logic lives in `shared/dashboard.ts` and applies equally to the user interface, REST and MCP.

```json
{"id": "montag", "name": "Montag", "start": true, "bausteine": [
  {"id": "k1", "art": "kennzahl", "titel": "Überfällig", "filter": {"faellig": "ueberfaellig"}, "groesse": "viertel", "optionen": {"schwelle": 1}},
  {"id": "v1", "art": "verlauf", "titel": "Erledigt pro Woche", "filter": {}, "groesse": "halb", "optionen": {"messgroesse": "erledigt", "wochen": 12, "darstellung": "flaeche"}}
]}
```

- **Limits:** at most 20 dashboards with 24 widgets (`bausteine`) each, at most one with `start: true` (start page of the app). Ids: letters, digits, `-` and `_`, up to 40 characters.
- **Types and options:**
  - `kennzahl` (key figure): `schwelle` (red from this count on)
  - `balken` (bar chart): `nach` (`rolle`, `person`, `status`, `prio`, `tag`)
  - `verlauf` (trend): `messgroesse` (`erledigt`, `neu`), `wochen` (8, 12, 26), `darstellung` (`linie`, `flaeche`)
  - `anteil` (share): `vergleich` (`delegiert`, `ueberfaellig`, `blockiert`, `art`) or `nach`
  - `liste` (list): `sortierung` (`faellig`, `prio`, `neu`, `erledigt`), `max` (1–50)
  - `kanban`: `spaltenNach` (`fluss`, `rolle`, `person`, `prio`)
  - `kalender` (calendar): `tage` (7, 14)
  - Missing options get the default; unknown fields are dropped.
- **Filters** (as in Kanban and statistics): `rollen`, `personen` (ids), `status` (default open and waiting), `arten`, `prio`, `tags`, `faellig` (`ueberfaellig`, `heute`, `woche`, `naechste7`, `naechste30`, `ohne`, `mit`), `erledigtTage`, `nurBlockiert`, `nurDelegiert`, `unteraufgaben` (`alle`, `ohne`, `nur`), `suche`. Only relative time ranges, so that a saved filter is correct every day.
- `PUT /api/dashboards` with `{"dashboards": [...]}` replaces the whole list and returns it normalized. Errors result in 400 with a German message, e.g. "Nur ein Dashboard kann die Startseite sein" (only one dashboard can be the start page) or "Baustein „Heute“: Filter: rollen ungültig" (widget "Heute": filter: rollen invalid).
- `GET /api/statistik` calculates over **all** tasks, also beyond the 21 days of `/api/daten`. Response `{"wochen": [{"start": "2026-12-14", "kw": 51, "erledigt": 3, "neu": 5, "gruppen": [...]}], "nach": "rolle"}`, with the current week last. "erledigt" counts by completion date (status done), "neu" by creation date. No titles, only numbers and group names. `wochen` 1–104, default 8.
- `GET /api/kalender` returns `[{"datum", "art": "faellig"|"nachhaken"|"termin", "aufgabe"}]`, sorted by date: due date, follow-up for delegated tasks and the date from **Aus Termin** (From meeting). Completed tasks stay in, discarded ones are missing. At most 92 days, otherwise 400.
- Confidential tasks count in all numbers. Without the `vertraulich` permission, the tasks are hidden in the calendar.

```bash
curl -s "https://aufgaben.example.org/api/statistik?wochen=12&nach=rolle" -H "Authorization: Bearer $AUFGABEN_TOKEN"
curl -s "https://aufgaben.example.org/api/kalender?von=2027-01-01&bis=2027-01-31" -H "Authorization: Bearer $AUFGABEN_TOKEN"
```

**Templates (administration, only in a session with admin rights and fresh confirmation):**

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin/dashboard-vorlagen` | all templates and the selection `neu` for new accounts (default `["wochenstart"]`) |
| PUT | `/api/admin/dashboard-vorlagen` | `{"neu": ["wochenstart", "admin-team"]}` |
| POST | `/api/admin/dashboard-vorlagen` | `{"dashboard": "<own id>"}` releases one of your own dashboards as the template `admin-<Id>`; person ids in filters are removed |
| DELETE | `/api/admin/dashboard-vorlagen/:id` | remove a released template (also from the selection) |

Bundled: `wochenstart` ("Wochenstart", start of the week), `team` ("Team und Führung", team and leadership), `kennzahlen` ("Nur Kennzahlen", key figures only). New accounts receive the selected templates as their own dashboards when invited. The released templates are stored globally, encrypted with the master key (own AAD), not in plain text like the role template.

### Assignments to colleagues in the app

A person can be linked to an app user (a colleague with their own account). If you delegate a task to them and assign it, it lands with the colleague to accept or decline. Once accepted, it is their own task, encrypted with their key. After that the server keeps both sides in sync, identically for the user interface, REST and MCP (`server/zuweisung.ts`).

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/benutzer-verzeichnis?suche=` | lesen | `[{id, anzeigename}]`, only colleagues with **Aufgaben von Kollegen empfangen** (Receive tasks from colleagues), not locked, not yourself. Searches the display name (or the user name if there is no display name), at least 2 characters (otherwise 400), at most 10 hits |
| PATCH | `/api/personen/:id` | schreiben | `{"benutzer_id": 7}` links (404 if not discoverable; 409 if the colleague is already linked to another person), `null` unlinks. People carry `benutzer_id`, `benutzer_name` and `zuweisbar` |
| PATCH | `/api/aufgaben/:id` | schreiben | `{"wartet_auf_id": 3, "zuweisen": true}` delegates and assigns (also when creating via POST). `{"zuweisen": false}` withdraws the assignment; the delegation remains |
| GET | `/api/zuweisungen` | lesen | `{eingehend, angenommen, ausgehend}`: open incoming ones with title, note, due date, `von_name` and `vorschlag: {rolle, person_id}`; accepted ones with `aufgabe_id`; outgoing ones with `status`, `an_name`, `grund`, `unteraufgaben: {erledigt, gesamt}` |
| POST | `/api/zuweisungen/:id/annehmen` | schreiben | `{"rolle": "C"}` (optional, otherwise the suggestion) → the new task of your own |
| POST | `/api/zuweisungen/:id/ablehnen` | schreiben | `{"grund": "…"}` (optional, at most 500 characters) |
| PATCH | `/api/konto` | session only | `{"empfangen": true}` (discoverable), `{"zuweisungMail": true}` (mail for new assignments, requires an email address); both off by default |

- `/api/daten` additionally returns `zuweisungen` (open incoming ones); tasks carry `zuweisung: {id, status, an_name | von_name, grund?, unteraufgaben?}`. Status: `offen`, `angenommen`, `abgelehnt`, `zurueckgezogen`, `erledigt`, `verworfen` (open, accepted, declined, withdrawn, done, discarded).
- **Sync:** If the recipient completes the task, it is completed at the sender's side ("Erledigt von Martina", completed by Martina). If they discard or delete it, the delegation is removed at the sender's side. If they reopen it, it is waiting again at the sender's side. Your own history entries (manual, API, MCP) appear on the other side as "Name: Text" with the source `zuweisung` and are not mirrored back; system entries stay on their side. The sender's title, note and due date reach the recipient ("Max: Fälligkeit geändert", Max: due date changed), before acceptance in the open assignment; the recipient's changes to these fields do not go back. The sender only sees numbers for the recipient's subtasks.
- **Withdrawing:** remove the delegation, delegate to someone else, discard, delete or `zuweisen: false`. If still open, it disappears at the recipient's side; if accepted, it remains their task with the entry "Max hat die Zuweisung zurückgezogen" (Max withdrew the assignment), and syncing ends.
- **Limits:** at most 50 new assignments per sender and hour, at most 200 open ones per recipient, otherwise 429 with a German message. Other users' assignments: 404, no longer open: 409.
- **Confidential:** stays confidential at the recipient's side. Without the `vertraulich` permission, open incoming ones are hidden (`verdeckt: true`) and cannot be accepted or declined (403). Titles of confidential tasks never appear in a mail or in a history entry of a non-confidential task.
- **Mail:** immediately for a new assignment, only with `zuweisungMail`, an email address and configured mail delivery; button **Ansehen und annehmen** (View and accept) pointing to `<OEFFENTLICHE_ADRESSE>/#/heute`. Delivery errors are only logged.
- **Backup:** Links to app users and assignments are not included in the backup. When restoring, they are released for this account (outgoing ones withdrawn, accepted incoming ones ended).

```bash
curl -s -X PATCH https://aufgaben.example.org/api/aufgaben/42 -H "Authorization: Bearer $AUFGABEN_TOKEN" -H 'Content-Type: application/json' -d '{"wartet_auf_id":3,"zuweisen":true}'
```

## MCP server

Streamable HTTP under `/roboter` (POST only, stateless, responses as JSON), authentication only with an API token. The path deliberately differs from the usual default path so that automated scans do not find it right away. That is only obfuscation; the endpoint is protected by the token. JSON-RPC is implemented for `initialize`, `ping`, `tools/list` and `tools/call` without a third-party library (`server/mcp.ts`). The tools use the same data layer as the REST API.

| Tool | Permission | Purpose |
|---|---|---|
| `tagesueberblick` (daily overview) | lesen | Top 3, overdue, due today, follow-up, others; blocked ones with `blockiert_durch`, plus `heute_frei_geworden` |
| `aufgaben_suchen` (search tasks) | lesen | filter by text, role, status, person (one of the people or delegated to), tag, type, due date |
| `alles_suchen` (search everything) | lesen | search across decisions, initiatives (milestones, shared tasks, history), meeting minutes and the personnel file; up to 50 hits per area with an excerpt, confidential content only with the right "vertraulich" (otherwise only the count `verdeckt`). See [Search across everything](features/search.md) |
| `aufgabe_details` (task details) | lesen | one task with people's names, parent task, subtasks, prerequisites, `blockiert_durch`, `wird_gebraucht_von` and the last 20 history entries |
| `doppelte_pruefen` (check for duplicates) | lesen | checks a planned task (shorthand or title) for duplicates and creates nothing (not even people); response `vorschau`, `aehnlich`, `doppelt_wahrscheinlich` |
| `aufgabe_anlegen` (create task) | schreiben | via shorthand (`S >Martina IR-Playbook bis kw2 !`) or fields, also `personen`, `unteraufgabe_von`, `haengt_von` |
| `aufgabe_aendern` (change task) | schreiben | status, due date, people, delegation, parent task, dependencies, note, tags, Top 3 … |
| `aufgabe_erledigen` (complete task) | schreiben | done/discarded, optionally with a result in the history and `mit_unteraufgaben`; reports open subtasks and `jetzt_frei` |
| `aufgaben_sammel` (bulk action) | schreiben | one action for up to 200 tasks, all or nothing: complete, discard, reschedule, delegate, role, priority, Top 3, initiative (no delete). See [Multi-select](features/multi-select.md) |
| `verlauf_eintragen` (add history entry) | schreiben | attach a status update or result to a task |
| `wartet_auf` (waiting for) | lesen | delegated tasks per person, follow-ups due |
| `agenda` | lesen | agenda for a 1:1 or the regular one-on-one with the manager (Jour fixe) as Markdown |
| `wochenrueckblick` (weekly review) | lesen | key figures, lists and weekly goals of one week |
| `personen` (people) | lesen | people with relationship, initials, area, the role they bring, open topics and delegated tasks |
| `person_anlegen` (create person) | schreiben | create a person with relationship, initials and area (duplicates are refused) |
| `person_aendern` (change person) | schreiben | change name, relationship, initials, area or deactivate a person; `benutzer` (display name, unique) links to an app user, `null` unlinks |
| `zuweisungen` (assignments) | lesen | incoming (open, with `rolle_vorschlag`), accepted (with `aufgabe_id`) and outgoing assignments (status, reason, subtasks as a number) |
| `aufgabe_zuweisen` (assign task) | schreiben | `{id, an, nachhaken?}`: delegate to a linked person and assign it in their app |
| `zuweisung_annehmen` (accept assignment) | schreiben | `{id, rolle?}`: take over an open assignment as your own task |
| `zuweisung_ablehnen` (decline assignment) | schreiben | `{id, grund?}`: decline; the delegation is removed at the sender's side |
| `scan_hochladen` (upload scan) | schreiben | put a photo of a notebook page as Base64 into the notebook scan (up to 8 MB) |
| `scans_status` (scan status) | lesen | status of the scans: waiting for the reader, being read, to review, imported |
| `kalender` (calendar) | lesen | entries `{datum, art, aufgabe}` from `von` to `bis` (default today to +6, at most 92 days) |
| `dashboards` | lesen | your own dashboards with widgets (type, title, size, filter, options), `personen_namen` for person ids |
| `dashboard_auswerten` (evaluate dashboard) | lesen | `{dashboard: id or name}`, without it the start dashboard: title and result per widget; lists with titles, hidden items stay hidden |
| `dashboard_anlegen` (create dashboard) | schreiben | `{name, vorlage?, start?}`, empty or from a template (id or name) |
| `baustein_hinzufuegen` (add widget) | schreiben | `{dashboard, art, titel, filter?, groesse?, optionen?}`; people in the filter also by name; returns the result right away |
| `scan_datei_hochladen` (upload scan file) | schreiben | only in the stdio client (plugin): upload image files from this computer; the Mac converts HEIC and large photos |

- `tools/list` only shows tools for which the token has the permission.
- Writing tools carry `readOnlyHint: false` and start with "[schreibt]" (writes), so that the client asks first.
- People can be given as name, initials or ID. `aufgabe_anlegen` and `aufgabe_aendern` create unknown names as new people, like the quick entry does (returned as `neue_personen`).
- Multiple people, subtasks, dependencies:
  - `personen`: list of names, initials or IDs; the first one is the main person. With `aufgabe_aendern` it replaces the list; `null` or `[]` empties it. `person` alone only replaces the main person. `thema_fuer` (create only) puts the person at the front and turns the task into a topic.
  - Shorthand: multiple `@Name` and `+Name` are allowed; further `>Name` after the first one count as involved. Order of people: topic people, then `@`, then further `>`.
  - `unteraufgabe_von`: ID of the parent task; when creating, role and confidentiality come from there unless given. With `aufgabe_aendern`, `null` detaches the subtask.
  - `haengt_von`: list of task IDs; with `aufgabe_aendern` it replaces the list; `null` or `[]` empties it. Cycles and more than 3 levels are refused with a message.
  - Tasks in responses carry `person` (main person), with several people also `personen` (names), `unteraufgabe_von`, `haengt_von` and, as long as something is open, `blockiert_durch` (IDs). Assigned tasks carry `zuweisung: {an, status, grund?, unteraufgaben?}` or `{von}`.
  - `aufgabe_erledigen` without `mit_unteraufgaben` only closes the task itself and reports `warnung` and `offene_unteraufgaben`. With `mit_unteraufgaben: true`, all open subtasks on all levels are closed with the same status (`unteraufgaben_abgeschlossen`); if one of them is confidential and the permission is missing, nothing is changed. `jetzt_frei` lists the tasks that are no longer blocked as a result.

- Dashboards: `dashboard_auswerten` calculates over all tasks (including older completed ones), with the same functions as the user interface. Results: key figure `{anzahl, schwelle, ueber_schwelle}`, bar chart and share `{gesamt, gruppen: [{name, anzahl}]}`, trend `{wochen: [{kw, ab, anzahl}]}`, list `{gesamt, gezeigt, aufgaben}`, mini Kanban `{spalten: [{name, anzahl, aufgaben}]}` (the first 5 per column), mini calendar `{eintraege}`. Confidential tasks are counted; without the `vertraulich` permission they appear in lists as "Vertraulich" with `verdeckt: true`.

```json
{"name": "dashboard_anlegen", "arguments": {"vorlage": "wochenstart", "name": "Montag", "start": true}}
{"name": "baustein_hinzufuegen", "arguments": {"dashboard": "Montag", "art": "kennzahl", "titel": "Martina wartet", "filter": {"personen": ["Martina"], "nurDelegiert": true}, "groesse": "viertel", "optionen": {"schwelle": 3}}}
{"name": "dashboard_auswerten", "arguments": {"dashboard": "Montag"}}
```

```json
{"name": "aufgabe_anlegen", "arguments": {"titel": "Beschluss umsetzen", "rolle": "K", "personen": ["Max", "Martina"], "haengt_von": [41]}}
{"name": "aufgabe_anlegen", "arguments": {"titel": "Zahlen sammeln", "unteraufgabe_von": 41}}
{"name": "aufgabe_aendern", "arguments": {"id": 42, "haengt_von": null}}
{"name": "aufgabe_erledigen", "arguments": {"id": 41, "mit_unteraufgaben": true}}
```
- Dates: `YYYY-MM-DD` or short form (`heute` = today, `fr` = Friday, `15.1.`, `+3`, `kw3` = calendar week 3). "Today" is the server's calendar day (container with `TZ=Europe/Berlin`).
- Shorthand with `bis jf`, `bis weekly` (next regular meeting) in `aufgabe_anlegen`, `/api/schnell` and `/api/aufgaben/zeilen`: without a matching meeting `faellig` stays empty and the response carries `hinweis` or `hinweise`. Delegating without a follow-up date uses the person's period (`nachhak_tage`, default 3 working days). `aufgabe_anlegen` reports similar existing tasks under `aehnlich` (feature „Hinweis auf Doppeltes“, see [duplicates.md](features/duplicates.md)).

Only in the stdio client on the Mac (`mcp/stdio.ts`), because they write files in the home directory, and only with the `sicherung` permission:

| Tool | Purpose |
|---|---|
| `sicherung_erstellen` (create backup) | fetch a backup and store it in `~/Aufgaben-Sicherungen` |
| `sicherungen_auflisten` (list backups) | local backups, newest first |
| `sicherung_pruefen` (check backup) | check a backup with the server, changes nothing |
| `sicherung_einspielen` (restore backup) | replaces all data; automatic backup beforehand, confirmation `"ALLES ERSETZEN"` |

These tools are not available over the direct HTTP transport (the server cannot write to the Mac).

## Access for people (`/api/extern`)

Separate from API tokens: with the feature **Zugänge für Personen** (access for people, off by default) you create a key `pers_…` for a person in the person detail. Their tools use it to fetch your tasks that involve them (from all roles, never confidential ones) and to report back.

- REST only under `/api/extern/…`: `ich`, `aufgaben`, `aufgaben/{id}`, `…/erledigt`, `…/kommentar`, `…/datum`, `themen`.
- MCP endpoint `/roboter/extern` with the tools `meine_aufgaben`, `aufgabe_details`, `anleitung`, `erledigt_melden`, `kommentieren`, `datum_vorschlagen`, `thema_anlegen`.
- Guide `GET /api/extern/doku` (`?sprache=en`) and OpenAPI `GET /api/extern/openapi.json`, both only with the person key; source: [extern.md](extern.md).
- Person keys work nowhere else; API tokens and sessions do not work under `/api/extern`. These routes are therefore not in `/api/openapi.json`; only the management routes `/api/personen/{id}/zugaenge` (session only) are listed there.

What the person sees and what comes back: [features/person-access.md](features/person-access.md).

## Backup and restore

Details in [backup.md](backup.md). In short:

- `GET /api/sicherung` returns all of the user's data as a file, encrypted with their data key (AES-256-GCM, bound to user and point in time). Readable and restorable only via this server.
- A background service on the Mac fetches a backup to `~/Aufgaben-Sicherungen` after every end-of-day wrap-up (**Tagesabschluss**) in the app. Manually: `/tagesabschluss` in Claude Code or `node mcp/sicherung.ts erstellen`.
- Restoring: check, then restore. Replaces all data; beforehand, the client automatically backs up the current state.

## Claude Code: skills in the repository

| Skill | Invocation | Purpose |
|---|---|---|
| `aufgaben-onboarding` | `/aufgaben-onboarding` | guided first-time setup on the Mac: access, Keychain, MCP server, skills, background service, test |
| `tagesabschluss` | `/tagesabschluss` | end-of-day trigger manually: fetch a backup now |
| `aufgaben-sicherung` | `/aufgaben-sicherung` or a question about backups | create, list, check, restore with fixed safety rules |

The skills live under `.claude/skills/` and at first apply in Claude Code only in this repository. The onboarding links `tagesabschluss` and `aufgaben-sicherung` to `~/.claude/skills` so that they are available everywhere.

## Setup

Three ways, all over HTTPS. Each one registers the MCP server with `--scope user`; this makes it apply to all Claude Code sessions and projects. Then restart Claude Code and check with `claude mcp list` or the slash command `/mcp`.

**1. Command from the app (fastest).** In the app, create an access entry under Einstellungen → API-Zugänge. The app then shows the token and ready-made commands to copy, already filled in with the token, depending on the permissions:

```bash
claude mcp add --transport http --scope user aufgaben https://aufgaben.example.org/roboter --header "Authorization: Bearer aufg_…"
```

```bash
curl -s -H "Authorization: Bearer aufg_…" https://aufgaben.example.org/api/personen | head -c 300
```

Claude Code speaks HTTPS itself here. The token then sits in the Claude configuration (`~/.claude.json`) and in the terminal's history.

**2. Plugin with guided setup (recommended for colleagues).** In the app under **Hilfe** (Help) → **Claude Code einrichten** (Set up Claude Code), download the package and go through it with `/aufgaben:einrichten`. It stores the token in the Keychain (Mac) or encrypted for the Windows account, and sets up the MCP server, notebook reader and backup, on Mac and Windows.

**3. From the repository (stdio client, token in the Keychain).** Guided with `/aufgaben-onboarding` in this repository, or by hand:

```bash
security add-generic-password -U -s aufgaben-mcp -a "$USER" -w
```

The command prompts for the token; it does not end up in the shell history. Then, in the root directory of the repository:

```bash
claude mcp add --transport stdio --scope user aufgaben -e AUFGABEN_URL=https://aufgaben.example.org -- node "$PWD/mcp/stdio.ts"
```

If the reverse proxy does not support ML-KEM yet, add `-e AUFGABEN_KLASSISCHES_TLS=1` (before `--`) after an explicit decision.

Permissions for the access entry: e.g. `schreiben` and `sicherung` (`lesen` is always included). `vertraulich` only if the assistant really should see confidential tasks; without this permission no backup can be restored.

**Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json`): Claude Desktop does not know the shell's `PATH`, so give the full path to `node` (`which node`).

```json
{
  "mcpServers": {
    "aufgaben": {
      "command": "/opt/homebrew/bin/node",
      "args": ["/pfad/zum/repository/mcp/stdio.ts"],
      "env": { "AUFGABEN_URL": "https://aufgaben.example.org" }
    }
  }
}
```

Without ML-KEM at the reverse proxy, add `"AUFGABEN_KLASSISCHES_TLS": "1"` to `env` after an explicit decision.

**Local development:** `npm run dev:server`, then `AUFGABEN_URL=http://127.0.0.1:4310`. The client only allows unencrypted HTTP to `127.0.0.1`/`localhost`.

### Environment variables of the stdio client (`mcp/stdio.ts`)

| Variable | Meaning |
|---|---|
| `AUFGABEN_URL` | address of the server, e.g. `https://aufgaben.example.org`, default `http://127.0.0.1:4310` |
| `AUFGABEN_TOKEN` | token directly (otherwise Keychain) |
| `AUFGABEN_SCHLUESSELBUND` | service name in the Keychain, default `aufgaben-mcp` |
| `AUFGABEN_KLASSISCHES_TLS` | `1` allows HTTPS without ML-KEM (exception, warned about at startup) |
| `AUFGABEN_MCP_PFAD` | path of the MCP endpoint, default `/roboter` |
| `AUFGABEN_SICHERUNG_DIR` | where backups are stored, default `~/Aufgaben-Sicherungen` |
| `AUFGABEN_SICHERUNG_BEHALTEN` | number of backups to keep, default 60 |

The client's messages go to stderr (in Claude Code: `claude --debug` or the MCP logs).

## For developers: permissions and new routes

Permissions are a list of named permissions per token (`RECHTE` in `server/tokens.ts`, stored as JSON): `lesen`, `schreiben`, `vertraulich`, `sicherung`, `scan`. MCP tools name their permission in the definition (`recht`), REST routes as the last parameter of `voll(…)`. Existing tokens never receive new permissions automatically: unknown permissions are ignored when reading, never extended.

New features plug in as a module under `server/alltag/` (`AlltagModul` in `server/alltag/basis.ts`): routes with an OpenAPI description, MCP tools and a background job. A route without a description makes the test for undocumented routes fail.
