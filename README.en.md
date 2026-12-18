# Aufgaben

[Deutsch](README.md) · **English**

> **Note:** The app's user interface is in German. In this documentation, labels from the interface (menu items, buttons, sections) stay in German so you can find them in the app; the first time a label appears, its English meaning follows in parentheses.

A task app for managers with packed calendars who delegate a lot and like to take notes by hand. Roles per user (example: Kaufmännisch (Commercial), Personal (HR), Chef (Manager), Security, Privat (Private)), quick entry in shorthand, a **Wartet auf** (Waiting for) list, agendas for one-on-ones and the Jour fixe (a regular one-on-one with your manager), notebook scan, **Tagesabschluss** (end-of-day wrap-up) and **Wochenrückblick** (weekly review). Runs in the browser on the Mac and as a web app on the iPhone. Concept and design decisions: [docs/en/concept.md](docs/en/concept.md).

**Status:** M1 to M1.7 (running in a container, API tokens, MCP server, encrypted backup, user management), M2 (notebook scan), calendar, Kanban, dashboards, assigning tasks to colleagues, and everyday features. In the examples, `https://aufgaben.example.org` stands for the address of your server.

## API and MCP server

Personal API tokens (**Einstellungen → API-Zugänge** (Settings → API access), permissions `lesen` (read), `schreiben` (write), `vertraulich` (confidential), `sicherung` (backup), `scan`) for the REST API under `/api/…` and the MCP server under `/roboter`.

**Setup in Claude Code (everything over HTTPS, applies to all sessions):**
- Fastest: create an API access in the app. The app then shows the ready-made command `claude mcp add --transport http --scope user aufgaben …/roboter --header "Authorization: Bearer …"` for you to copy.
- Guided, with the plugin: **Hilfe → Claude Code einrichten** (Help → Set up Claude Code), then `/aufgaben:einrichten`.
- From this repository: `/aufgaben-onboarding`, or by hand with the token in the Keychain (run in the root directory of the repository):

```bash
security add-generic-password -U -s aufgaben-mcp -a "$USER" -w
```

```bash
claude mcp add --transport stdio --scope user aufgaben -e AUFGABEN_URL=https://aufgaben.example.org -- node "$PWD/mcp/stdio.ts"
```

If your reverse proxy cannot do post-quantum key exchange (ML-KEM) yet, the client only connects with the explicit exception `-e AUFGABEN_KLASSISCHES_TLS=1` (see [docs/en/concept.md](docs/en/concept.md), section 13).

**Backup:** After every **Tagesabschluss** in the app, a background service on the Mac fetches a backup encrypted with the user's data key into `~/Aufgaben-Sicherungen`. Manually in Claude Code with `/tagesabschluss`; restore with `/aufgaben-sicherung` or `node mcp/sicherung.ts`. A backup can only be read via the server (master key). All the details: [docs/en/backup.md](docs/en/backup.md).

The OpenAPI description is available at `/api/openapi.json` and can only be retrieved after signing in. Tools, permissions, backup, skills, variants and how the connection methods compare: [docs/en/api.md](docs/en/api.md).

**Access for people** (opt-in): keys `pers_…` per person, valid only under `/api/extern/…` (own OpenAPI at `/api/extern/openapi.json`, guide at `/api/extern/doku`, both only with the key) and at the MCP endpoint `/roboter/extern`. API tokens and sessions do not work there, person keys nowhere else. Guide for the person: [docs/en/extern.md](docs/en/extern.md).

## In the app

- **Hilfe** (Help; question mark at the top right, `#/hilfe`): this documentation, only after signing in. Only admins see the README and the concept.
- **Claude Code einrichten** (Set up Claude Code; **Hilfe → Claude Code einrichten**): a zip with the plugin `aufgaben` (MCP server, notebook reader, backup, skills, guided setup `/aufgaben:einrichten`), installed for all sessions (`--scope user`). Source: `paket/` plus `mcp/` and the reader; the server builds the zip on every download with its own address in `server.json`.
- **Quick entry with suggestions and several lines:** After `>Ma`, `@Mi`, `+We` the entry field suggests matching people (name, first name, last name, initials, also without accents; groups marked, inactive people left out), after `#au` your existing tags, most used first. `↑`/`↓` to choose, `Tab` or `Enter` to take, `Esc` to close, tap on the iPhone; the app inserts a form that points to exactly that person (name without spaces, otherwise initials, otherwise first name). Pasting several lines (or `Shift`+`Enter`) creates one task per line, at most 50: a preview per line with role, people, due date and priority, remove lines with ×, then **N Aufgaben anlegen** (Create N tasks), with **Rückgängig** (Undo) in the message. List bullets and numbers are dropped, indented lines or `↳` become subtasks. Works wherever the quick entry appears: at the top of the app, in the sheet (iPhone, calendar day), for a person's topics and in the **Tagesabschluss**; the field in conversation mode has its own entry without these two features.
- **Until the next meeting:** `bis jf`, `bis 1:1`, `bis termin` set the due date to the next regular meeting with the task's person (main person, otherwise the delegate), `bis weekly` or `bis <round>` to the next meeting of that round; cancelled and moved weeks count, without a matching meeting the date stays empty and the preview says why („bis Weekly → Mi 23.12.“). Works in the app, with Siri (`/api/schnell`), several lines (`/api/aufgaben/zeilen`), follow-up tasks of decisions and MCP `aufgabe_anlegen`. Help: [docs/en/notebook-symbols.md](docs/en/notebook-symbols.md).
- **Usual follow-up period per person** (edit person, 1–60 working days, empty = 3): applies whenever you delegate without a date (shorthand `>Name`, task, Kanban, multi-select, triage, weekly planning, assignment, REST, MCP) and to the "+N WT" button; central in `shared/nachhakfrist.ts`, via API/MCP as `nachhak_tage`. Help: [docs/en/features/follow-up.md](docs/en/features/follow-up.md).
- **Acceptance** (**Abnahme**, feature, on by default): What employees report as done through their access for tools or an assignment in the app stays marked in yellow in the lists and at the top of Heute under „Zur Abnahme“, until you accept it or hand it back with a note (it is then open again for the colleague in the app). Help: [docs/en/features/acceptance.md](docs/en/features/acceptance.md).
- **Hint on duplicates** (**Hinweis auf Doppeltes**, feature, on by default): when capturing (also per line), in the scan and in `aufgabe_anlegen` (field `aehnlich`) a hint, via MCP also beforehand without creating anything (`doppelte_pruefen`), on similar open, waiting or recently (up to 14 days) completed tasks, with create anyway, open or attach as comment; confidential titles only with the eye open. Help: [docs/en/features/duplicates.md](docs/en/features/duplicates.md).
- **Kurzschrift-Karte** (shorthand card, `#/karte`): an A6 card to print, generated from your own roles and people. If you change roles or people, the card adapts. The static template `docs/kurzschrift-karte.html` (German only) with `scripts/karte-pdf.swift` remains for printing the PDF without the app.
- **Funktionen** (Features; **Einstellungen → Funktionen**): **Sammel-Nachhaken** (batch follow-up), **Gesprächsmodus** (meeting mode) and **Runden** (rounds), **Termine** (regular meetings), **Team-Übersicht** (team overview: delegated work, age, overdue items and a traffic light per person, also in the weekly), **Zielkarten** (goal cards, opt-in), **Chef-Mappe** (briefing folder), recurring tasks, **Wochenplanung** (weekly planning), **Sichten** (triage), **Hinweis auf Doppeltes** (hint on duplicates), **Liegengebliebenes** (stale tasks), **Personalakte** (personnel file), Siri and Shortcuts, notifications on the iPhone. Each feature can be switched on and off per user and has its own help page under [docs/en/features/](docs/en/features/).
- **Access for people** (**Zugänge für Personen**; person detail → Zugang für Tools, off by default): an API key per person, with which their own tools (scripts, their own Claude via MCP) fetch the tasks you keep for them from all roles (delegated to them, involving them, topics for the agenda; never confidential ones) and report back: done, comment, question (puts the task on Today), suggest a new date, add a topic; everything appears in the history as "Name: …". On creation a short guide to hand over (German or English) and ready-made commands. Help: [docs/en/features/person-access.md](docs/en/features/person-access.md).
- **Search across everything** (**Suche**; magnifier at the top right, `#/suche`): tasks (including completed ones), decisions, initiatives with milestones, shared tasks and history, meeting minutes and the personnel file in one field; all words must occur, regardless of case and accents. Hits with a highlighted excerpt, the 50 newest per area, chips narrow it down to areas. Confidential content only with the eye open, otherwise only as a count. Via API `GET /api/suche`, via MCP `alles_suchen`. Help: [docs/en/features/search.md](docs/en/features/search.md).
- **Triage** (**Sichten**, `#/sichten`, hint "N zum Sichten" on Today): decide new and undated tasks one at a time, large card with title, note, people, role and source, buttons today, tomorrow, this week, next week, date, delegate (follow-up after the person's period), Top 3, role, done, discard, keep without date, later; keys on the desktop (h, m, w, n, d, a, t, r, e, v, b, space, ←, z), two columns on the iPhone; undo and a summary at the end. Help: [docs/en/features/triage.md](docs/en/features/triage.md).
- **Commitments per participant** (**Zusagen je Teilnehmer**, meeting mode, after ending): per person or member of the round a ready-to-copy text with exactly their items (newly delegated with due date, noted for next time, decisions, optionally their other open delegated tasks with overdue ones marked), du/Sie greeting from the person, copy per person and "Alle kopieren" (copy all). Via MCP `zusagen_text`. Help: [docs/en/features/meetings.md](docs/en/features/meetings.md).
- **Multi-select** (**Mehrfachauswahl**): in Today, Roles, Waiting for, Search and the person detail tap "Auswählen" (Select), or press and hold a row, tick tasks and use the bar at the bottom to complete, reschedule (today, tomorrow, next Monday, +1 week, +1 month, a date, no date), delegate, set role, priority or Top 3, move into an initiative, discard or, after confirmation, delete them together. All or nothing in one transaction, undo except after delete and initiative, at most 200 at once. Via API `POST /api/aufgaben/sammel`, via MCP `aufgaben_sammel`. Help: [docs/en/features/multi-select.md](docs/en/features/multi-select.md).
- **Menu:** Each user sets the order of the menu items under **Einstellungen → Menü** (settings → menu) with arrows, the same on all devices. The first four visible ones sit in the bottom bar on the iPhone, the rest under „Mehr“ (more); new menu items appear at their default place.
- **Sorting:** All lists are sorted by date, from the nearest to the furthest: overdue first, then today, then later, without a date last; for delegated tasks the follow-up date counts, and on the same date the higher priority comes first. Lists that look back (done items, history, evidence, decisions, protocols) show the newest first. In **Rollen** (roles), **Suche** (search) and "Weitere offene Aufgaben" (further open tasks) on **Heute**, you can switch to priority, person, title, last changed or newly created; **Wartet auf** (waiting for) orders the people by their next follow-up date or alphabetically. The device remembers the choice per list.
- **Several people per task:** In the task detail under **Betrifft Personen** (Concerns people; for topics **Agenda mit** (Agenda with)), add people by searching for their name or initials, remove them, and use the arrow to make one the main person (shown first). A topic appears on the agenda of each of these people. Delegation still goes to exactly one person.
- **Subtasks:** In the detail under **Unteraufgaben** (Subtasks), with progress ("2/5 erledigt" (2/5 done)) and an input field that understands shorthand (without a role, the parent task's role applies). At most three levels. **Einer Aufgabe unterordnen** (Make subtask of a task) places an existing task under another one or moves it. In the lists, parent tasks show their progress, and subtasks discreetly show "↳ parent title". If you complete a task that has open subtasks, you are asked whether the subtasks should be completed too.
- **Dependencies:** In the detail under **Hängt ab von** (Depends on), add prerequisites by search; **Wird gebraucht von** (Needed by) shows the opposite direction. As long as a prerequisite is open or waiting, the task is blocked: a notice at the top of the detail, a lock "blockiert" (blocked) in the lists, sorted to the end in **Heute** (Today) and in the Top 3. After you complete a task, the message names the tasks that have become unblocked as a result. Cycles are ruled out as soon as you select.
- **Notebook scan:** Sub-items (↳) of a task line become subtasks of the new or matched task by default (switch **Unterpunkte als Unteraufgaben anlegen** (Create sub-items as subtasks)). If it is off, they end up in the note or history as before.
- Confidential tasks stay hidden in concealed mode even when they are shown as a parent task or a prerequisite.
- **Kanban** (`#/kanban`): columns by status flow (**Eingang · Diese Woche · Heute · Wartet auf · Erledigt** (Inbox · This week · Today · Waiting for · Done)), role, person or priority; your choice is remembered. Dragging changes exactly the value of the column (e.g. Heute → due today, Wartet auf → asks for the person and the follow-up date). On the iPhone, swipe sideways between columns, drag after a long press, plus **Verschieben nach …** (Move to …) on every card.
- **Kalender** (Calendar, `#/kalender`): month, week (starting Monday, with calendar week number) and an agenda of the next 30 days. Due dates in the role colour, follow-ups with ↻, meeting dates in grey, completed items struck through and hideable. Dragging to another day moves exactly that date; tapping a day captures a task for that day. The **Woche** (Week) view (review, weekly goals) stays unchanged.
- **Dashboards** (`#/dashboards`): several named dashboards, one of which can be made the start page with the star (otherwise the app starts with **Heute**). Widgets: key figure (red above a threshold), bar chart, trend per week, share as a ring, list, mini Kanban, mini calendar. The assistant guides you in three steps (**Was, Wie, Wo** (What, How, Where)) with a live preview and "passt auf N Aufgaben" (matches N tasks). Tapping a number, bar or ring segment shows the tasks behind it. **Anordnen** (Arrange) reorders by dragging (iPhone: press briefly) or with arrows. **Aus Vorlage** (From template) offers **Wochenstart** (Week start), **Team und Führung** (Team and leadership), **Nur Kennzahlen** (Key figures only) and the ones the admin has released. In the **Verwaltung** (Administration) under Einstellungen, the admin chooses which templates new accounts get (default **Wochenstart**) and can release their own dashboards as templates, only the structure without people. Dashboards contain only filters and layout and are stored encrypted per user. Confidential items are counted in numbers and stay hidden in lists as long as the eye is closed. Trends come from the server (`/api/statistik`) and therefore reach beyond the 21 days the app otherwise loads.
- **Assigning tasks to colleagues:** If you switch on **Aufgaben von Kollegen empfangen** (Receive tasks from colleagues) under **Zusammenarbeit** (Collaboration) in your **Konto** (Account), others can find you by your display name. In the person detail, you link a person to this app user by search. If you then delegate a task to them, the detail offers **In Martinas App zuweisen** (Assign in Martina's app), switched on by default. Your colleague sees it in **Heute** under **Neu zugewiesen** (Newly assigned), with a choice of role to accept it, or **Ablehnen …** (Decline …) with a reason; once accepted, it is their own task, encrypted with their key, with the chip "von Max" (from Max). From then on the app keeps both sides in sync: done arrives at the sender, discarding and declining cancel the delegation, history entries appear on both sides as "Name: text", and the sender's title, note and due date arrive at the recipient. The sender sees the chip "in Martinas App" (in Martina's app) and only the number of subtasks ("↳ 2/5 bei Martina" (2/5 with Martina)). Cancelling the delegation, delegating to someone else, discarding or deleting withdraws the assignment. If you want, you get an email for new assignments (Konto), without the title for confidential tasks. New accounts start with receiving and email switched on; you can switch them off at any time in the Konto.

## Requirements

- Node.js ≥ 24 (built-in SQLite, TypeScript runs directly without compiling); the container uses Node 26
- The server has **no** runtime dependencies from npm. npm packages are only needed to build the user interface.

## First start (Mac)

```bash
npm install
npm run build
npm run benutzer -- anlegen max --admin   # create a user, enter the password hidden
npm start               # http://127.0.0.1:4310
```

Create people once, either in the app under **Personen** (People) or via a file that does **not** belong in the repository (`data/` is excluded):

```bash
npm run personen -- max data/personen.json
```

```json
[
  { "name": "Martina", "bereich": "Abteilung", "beziehung": "mitarbeiter" },
  { "name": "Chef", "beziehung": "chef" }
]
```

Relationships (`beziehung`): `mitarbeiter` (employee), `chef` (manager), `kollege` (colleague), `kunde` (customer), `privat` (private), `sonstige` (other). `bereich` is the person's area, e.g. "Abteilung" (department).

## Testing with the iPhone (same Wi-Fi)

```bash
npm run start:wlan      # listens on all network interfaces
```

On the iPhone, open `http://<IP-of-the-Mac>:4310` in Safari (IP: System Settings → Wi-Fi → Details). Use Share → Add to Home Screen to turn it into an app. Notes:

- Without HTTPS, offline mode (service worker) and push notifications do not work. That comes with running on a server.
- The macOS firewall may ask on first start whether Node may accept connections.
- Only use it on a trusted network, not on hotel or guest Wi-Fi.

## Shorthand

| Input | Meaning |
|---|---|
| `K` `P` `C` `S` `X` as the first word | role (the letters of your own roles) |
| `>Name` | delegated to, "waiting for"; follow up in 3 working days or on the given date. Further `>Names` count as people concerned |
| `+Name` | topic for the agenda (one-on-one, Jour fixe), can be used several times: `+Max +Martina` appears on both agendas |
| `@Name` | concerns a person, can be used several times: `@Max @Martina` |
| `!` / `!!` | priority high / very high |
| `bis fr`, `15.1.`, `morgen`, `+3`, `+2w`, `kw3` | due date (by Friday, 15 January, tomorrow, in 3 days, in 2 weeks, calendar week 3) |
| `%w`, `%2w`, `%m`, `%fr` … | recurring (see [docs/en/features/recurring.md](docs/en/features/recurring.md)) |
| `#tag` | tag |
| `*` | Top 3 for today |

Example: `S >Martina IR-Playbook aktualisieren bis kw2 !` (update the IR playbook by calendar week 2) · On the Mac, the `n` key focuses the entry field.

Several people: the order on the task is first the `+` people, then the `@` people, then further `>` people; the first is the main person. The delegated person (first `>`) is not in this list. The app creates unknown names as new people and shows them beforehand in the preview as **Neue Person** (New person). The same shorthand works in the field **Unteraufgabe hinzufügen** (Add subtask) in the task detail.

Suggestions while typing: after `>`, `@`, `+` matching people appear, after `#` your existing tags; `Tab` or `Enter` inserts the highlighted suggestion. Several lines at once (paste or `Shift`+`Enter`) become one task each; a line indented (two spaces or a tab) or starting with `↳` becomes a subtask of the line above:

```
S Workshop vorbereiten bis fr
  Raum buchen
  >Martina Agenda abstimmen
- K Angebot Pentest prüfen !
```

Lines without their own role get the selected role (subtasks get the parent line's role). Via the API: `POST /api/aufgaben/zeilen`.

## Development

```bash
npm run dev             # server with restart on changes + Vite on http://localhost:5173
npm test                # parser, API, token and MCP tests
npm run typecheck
```

## Running on a server

The app runs as a Docker container behind a reverse proxy that terminates TLS (nginx, Caddy, Traefik or the one in a hosting panel). The container only listens on `127.0.0.1:4310`; the proxy forwards the public address there. Details and reasoning: [docs/en/concept.md](docs/en/concept.md), section 11.

**Once on the server** (example path `/opt/aufgaben`, Docker with the Compose plugin):

```bash
sudo mkdir -p /opt/aufgaben/secrets /opt/aufgaben/data
openssl rand -base64 32 | sudo tee /opt/aufgaben/secrets/master_key >/dev/null
sudo chown 1000:1000 /opt/aufgaben/secrets/master_key && sudo chmod 400 /opt/aufgaben/secrets/master_key
echo 'OEFFENTLICHE_ADRESSE=https://aufgaben.example.org' | sudo tee /opt/aufgaben/.env
```

- `.env` next to `docker-compose.yml`: `OEFFENTLICHE_ADRESSE` (public address) is required (links in emails, address in the plugin package), optionally `CONTAINER_NAME` (default `aufgaben`).
- **Reverse proxy:** an example for nginx is in [deploy/nginx.example.conf](deploy/nginx.example.conf). Important: set `X-Forwarded-Proto`, redirect HTTP to HTTPS, TLS 1.3, `X25519MLKEM768` as soon as the proxy supports it. The app sets HSTS itself.
- **Known pitfalls:** If a web application firewall with OWASP CRS sits in front (e.g. ModSecurity), the methods PATCH, PUT and DELETE must be allowed (rule 911100), and for downloading the reader scripts under `/leser/`, rule 920440 (file extension `.sh`) must be switched off there. Uploads of up to 12 MB (page photos, backups) need a suitable `client_max_body_size`.

**Deploying from the Mac:** `scripts/deploy.sh` reads the target from the local file `.deploy.env` in the repository, which is not checked in, or alternatively from environment variables:

```bash
ZIEL=<ssh-host>
BASIS=/opt/aufgaben
```

`ZIEL` (target) is required (e.g. a host from `~/.ssh/config`), `BASIS` (base path) is optional with the default `/opt/aufgaben`.

```bash
scripts/deploy.sh                     # transfer the committed state, build (incl. tests), restart
```

Each version ends up in `$BASIS/releases/<stand>`, and `$BASIS/app` points to the current one. The script aborts if the master key or `OEFFENTLICHE_ADRESSE` is missing, and checks `/healthz` after the start. Rolling back: point the link `app` to an older version and run `docker compose up -d --build`.

**Users** (container name `aufgaben`, otherwise the value of `CONTAINER_NAME`):

```bash
ssh -t <ssh-host> docker exec -it aufgaben node scripts/benutzer.ts anlegen max --admin
```

More commands: `liste` (list), `einladen <name> [--admin]` (invite), `reset-link <name>`, `passwort <name>` (password), `totp-zuruecksetzen <name>` (reset TOTP), `deaktivieren <name>` (deactivate), `aktivieren <name>` (activate). Importing people for a user:

```bash
ssh <ssh-host> docker exec -i aufgaben node scripts/import-persons.ts max - < data/personen.json
```

**Back up the master key:** `/opt/aufgaben/secrets/master_key` does not belong in the same backup as the database, but it is needed to read it. Store it once in a password manager. Without it, the database and backups are unreadable.

## Users and administration

- **New users** only by invitation: **Verwaltung** (Administration; **Einstellungen → Verwaltung**, admins only) → **Einladen** (Invite). The person receives a one-time link, sets their own password and sets up two-factor sign-in via QR code. After that they receive 10 recovery codes.
- **Verwaltung** first asks for a current code from the authenticator app (valid for 15 minutes). There: lock, unlock and delete accounts, reset links, reset two-factor, admin rights, global settings, role template, email (SMTP), security log. Other users' content is not visible there.
- **Email:** SMTP configuration in the **Verwaltung**, preset with an example host; you can enter any other provider. The setting **Schlüsselaustausch** (key exchange) is set to **klassisch erlauben** (allow classic): ML-KEM is offered first, X25519 is allowed as a fallback, because many mail providers cannot do ML-KEM yet. **Nur quantensicher** (Quantum-safe only) can be selected if your SMTP server supports ML-KEM. Emails contain only one-time links and notices, no content.
- **Emergency access** without the web interface, in the container:
  ```bash
  docker exec -it aufgaben node scripts/benutzer.ts liste
  docker exec -it aufgaben node scripts/benutzer.ts reset-link <name>
  docker exec -it aufgaben node scripts/benutzer.ts totp-zuruecksetzen <name>
  ```
- **Notebook scan:** camera icon in the app. The reading is done by Claude Code on your Mac or PC (the reader); setup under **Konto → Notizbuch-Scan** (Account → Notebook scan) or in [docs/en/scan.md](docs/en/scan.md).
- Print the **Kurzschrift-Karte** (A6): `swift scripts/karte-pdf.swift`, output in `druck/`.

## Data and security

- Database: `data/aufgaben.db` (SQLite), daily backup to `data/backups/` (14 days). Different location: `DATA_DIR=/pfad npm start`.
- In addition, an encrypted backup per user on the Mac after every **Tagesabschluss** (`~/Aufgaben-Sicherungen`, 60 kept), restorable only via the server and only for the same user. Details and restore: [docs/en/backup.md](docs/en/backup.md).
- Several users, strictly separated. Password with scrypt, two-factor sign-in via TOTP (mandatory on the server), session cookie `__Host-sid` with `HttpOnly`/`Secure`/`SameSite=Strict`, valid as set in the **Verwaltung** (default 30 days). After 5 failed attempts per user or IP, the lockout time increases.
- Content (titles, notes, history, people, weekly goals) is stored in the database encrypted with AES-256-GCM. Each user has their own data key, wrapped with the master key. Locally the master key is in `data/master.key`; on the server it is stored separately under `/opt/aufgaben/secrets/` (environment variable `MASTER_KEY_FILE`).
- CSRF protection via a custom header and origin check, strict Content Security Policy, no third-party scripts or CDNs.
- API tokens: 256 bits of randomness (prefix `aufg_`), stored only as a SHA-256 hash, shown once, revocable, optionally with an expiry date. Creating one requires a two-factor session. Changing the password revokes all tokens. Invalid tokens count towards the login throttle, and each token is limited to 120 requests per minute. Without the permission `vertraulich`, confidential tasks stay hidden and locked.
- Tasks marked **Vertraulich** (Confidential) are hidden in lists (the eye at the top right toggles this), handy when sharing your screen.
- The iPhone caches the most recently loaded data in browser storage for the offline view. **Abmelden** (Sign out) clears the cache.
- Export: CSV (Excel, with protection against formula injection), Markdown, JSON.
- Cryptography at a glance, with all exceptions (reverse proxy without ML-KEM, SMTP, Web Push): [docs/en/concept.md](docs/en/concept.md), section 13.

## Documentation

- [Concept and design decisions](docs/en/concept.md)
- [REST API and MCP server](docs/en/api.md)
- [Notebook scan](docs/en/scan.md)
- [Backup](docs/en/backup.md)
- [Notebook symbols](docs/en/notebook-symbols.md)
- [Shorthand card](docs/kurzschrift-karte.html) (German only)
- [Plugin package](paket/README.en.md)
- Features:
  - [Follow-up](docs/en/features/follow-up.md)
  - [Meetings and rounds](docs/en/features/meetings.md)
  - [Regular meetings](docs/en/features/regular-meetings.md)
  - [Decisions](docs/en/features/decisions.md)
  - [Team overview](docs/en/features/team.md)
  - [Access for people](docs/en/features/person-access.md)
  - [Goal cards](docs/en/features/goal-cards.md)
  - [Briefing folder](docs/en/features/briefing-folder.md)
  - [Recurring tasks](docs/en/features/recurring.md)
  - [Weekly planning](docs/en/features/weekly-planning.md)
  - [Stale tasks](docs/en/features/stale-tasks.md)
  - [Hint on duplicates](docs/en/features/duplicates.md)
  - [Personnel file](docs/en/features/personnel-file.md)
  - [Privacy and retention periods](docs/en/features/privacy.md)
  - [Siri and Shortcuts](docs/en/features/siri-shortcuts.md)
  - [Push notifications](docs/en/features/push.md)
  - [Kanban](docs/en/features/kanban.md)
  - [Calendar](docs/en/features/calendar.md)
  - [Dashboards](docs/en/features/dashboards.md)
  - [Copilot prompts](docs/en/features/copilot-prompts.md)
