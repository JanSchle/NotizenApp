# Concept: task app for managers

[Deutsch](../../KONZEPT.md) · **English**

As of: 15 December 2026 · Status: **M1 to M1.7, M2 (notebook scan), calendar, Kanban and dashboards, assigning tasks to colleagues and everyday features built**

> The app's user interface is in German. Labels from the interface stay in German so you can find them in the app; the first time a label appears, its English meaning follows in parentheses.

---

## 1. Goal

A web app for managers with packed calendars who delegate a lot and like to take notes by hand. All tasks from several roles end up in one place. The app runs in the browser on the Mac and as an installable web app (PWA) on the iPhone. Whatever is in the paper notebook gets into the app by photo: the app reads the handwriting, recognises individual entries and suggests for each whether it is a **new task**, **adds to an existing one** or **reports one as done**. You confirm with a tap.

Guiding principle: **The notebook remains the fastest input device.** The app is the system in which nothing gets lost.

## 2. Roles

Every task belongs to exactly one role. The role controls colour, filters and typical additional fields. Roles can be configured per user (section 15). Five roles of a manager serve as the example and default:

| Letter | Role | Typical tasks | Special fields |
|---|---|---|---|
| **K** | Kaufmännisch (Commercial) | budget, forecast, offers, utilisation, contracts, invoices | amount, cost centre/project, customer |
| **P** | Personal (HR) | one-on-ones, goals, development, leave, hiring, appraisals | **employee** (person), confidential marker |
| **C** | Chef (Manager) | assignments from your own manager, supporting work, reports, topics for the Jour fixe (a regular one-on-one with your manager) | requester, "for the next Jour fixe" |
| **S** | Security | reviews, architecture consulting, incidents, audits, policies, vulnerabilities | reference (system/project/customer), criticality |
| **X** | Privat (Private) | private matters that belong in the day too | – |

## 3. Core features (milestone 1)

**Tasks**
- Title, note, role, status (open · waiting for · done · discarded; in the app: offen · wartet auf · erledigt · verworfen), priority, due date, people, tags
- **Wartet auf** (Waiting for) / delegated: to whom, since when, when to follow up. For a manager, often the most important list.
- History per task: additions with date (also from notebook scans)
- Quick entry in a single line with shorthand, e.g.
  `P @Max Zielgespräch vorbereiten !! bis 15.1.` (prepare goal-setting meeting) → role P, person Max, priority very high, due 15 January.

**Views**
- **Heute** (Today) / focus: overdue, due today, high priority
- **By role**: one column or tab per role
- **Wartet auf**: everything delegated, sorted by follow-up date
- **Personen** (People): everything about one person, e.g. as the agenda for the next one-on-one or the Jour fixe with your manager
- **Wochenrückblick** (Weekly review): done, new, left lying
- Search and filters

**Platform**
- Mac: browser, keyboard shortcuts
- iPhone: add to Home Screen, full screen, operable with your thumb
- Sign-in; everyone sees only their own data

## 4. Notebook scan (milestone 2)

Flow on the iPhone:

1. **Photograph**: one or more notebook pages
2. **Text recognition**: handwriting → text (see variants below)
3. **Split**: divide the text into individual entries, recognise role, person, date and priority
4. **Match**: compare each entry with the open tasks
5. **Review**: list of suggestions, per entry *Neu* (New) · *Ergänzt Aufgabe X* (Adds to task X) · *Erledigt X* (Done X) · *Ignorieren* (Ignore), everything can be changed
6. **Apply**: the transcription stays in the tasks' history so you can look it up later

The app recognises pages that have already been scanned, so nothing is created twice.

### Text recognition variants

| Variant | How | Quality with handwriting | Where the data goes |
|---|---|---|---|
| **A: Apple on the device + AI for text only** | An iOS shortcut uses the built-in text recognition (Live Text) and sends the text to the app. Matching by AI on a text basis only, optionally with pseudonymised names | good with tidy handwriting, weaker with abbreviations, arrows, crossed-out items | photo stays on the iPhone, only text goes to the AI |
| **B: AI image understanding (Claude)** | Photo goes to Claude, which reads, splits and matches in one step | very good, also understands arrows, ticks, crossed-out items, margin notes | photo and task list go to Claude |
| **C: purely local** | Apple text recognition + rules | like A, matching only by keywords | nothing leaves your devices |

Variant B was chosen (section 10, implementation in section 14). The more structure the notebook has, the better the matching. A proposal for a light shorthand is in section 7.

## 5. Technology

- **One codebase, TypeScript**: backend with Node.js and SQLite (one file, easy to back up), frontend as a PWA with React
- **Storage**: on the server, content encrypted, daily backup
- **Security** from the start:
  - publicly reachable only over HTTPS, preferably with **quantum-safe key exchange** (section 13), sign-in required, throttling against password guessing, second factor via TOTP
  - data encrypted in the database (section 11)
  - secure session cookies, CSP, no third-party scripts/CDNs
  - HR tasks can be marked as confidential and are only shown abbreviated in lists
  - export (JSON/CSV/Markdown) at any time, no lock-in
- **Git**: data, photos, keys and details about your own server are **never** checked in (`.gitignore`: `data/`, `.env`, `.deploy.env`, `deploy/lokal/`).

### Where does the app run?

For trying it out, locally on the Mac (iPhone on the same Wi-Fi). Permanently as a Docker container on your own server behind any reverse proxy with TLS (section 11).

## 6. Data model (simplified)

Entity names as in the code: Aufgabe = task, Person = person, Eintrag = history entry, Scan = scan, ScanVorschlag = scan suggestion, Tag = tag.

```
Aufgabe       id, titel, notiz, rolle(A–Z, je Benutzer), status, prioritaet, faellig_am,
              wartet_auf_person, nachhaken_am, vertraulich, erstellt, erledigt_am, quelle(manuell|scan|api|mcp),
              personen[] (erste = Hauptperson), parent_id, haengt_von[]   ← seit Migration 6
Person        id, name, kuerzel, beziehung(Mitarbeiter|Chef|Kollege|Kunde|Privat|Sonstige)
Eintrag       id, aufgabe_id, datum, text, scan_id        ← Verlauf/Ergänzungen
Scan          id, foto, seitendatum, erkannter_text, status
ScanVorschlag id, scan_id, text, aktion(neu|ergaenzen|erledigt|ignorieren), aufgabe_id, bestaetigt
Tag           id, name   (n:m zu Aufgabe)
```

## 7. Notebook shorthand (optional)

The printed version is the A6 card `docs/kurzschrift-karte.html` (German only). PDF for printing with `swift scripts/karte-pdf.swift`, output in `druck/`, not in the repo, because the names of your team are filled in. In the app, the card is available under `#/karte`, generated from your own roles and people. Front: shorthand that the app understands. Back: symbols for the scan (section 14; see also [notebook symbols](notebook-symbols.md)).

Only an offer. The app also works without it, but with shorthand it becomes considerably more accurate.

| Symbol | Meaning |
|---|---|
| `☐` or `–` at the start of a line | new task |
| `✓` / crossed out | done |
| `→ Name` | delegated / waiting for Name |
| Role letter (e.g. `K` `P` `C` `S`) at the start of a line | role |
| `@Name` | person |
| `!` / `!!` | priority |
| Date at the top of the page | page date, detection of duplicate scans |

## 8. Milestones

| # | Content | Result |
|---|---|---|
| **M1** | Foundation: tasks, five roles, views, quick entry, sign-in, PWA, local test operation | test in everyday use |
| **M1.5** | Running on a server: Docker container behind a reverse proxy with TLS, encrypted database, several users, PQ TLS where possible (sections 11, 13) | only after a successful test |
| **M1.6** | API for external integrations and MCP server (section 12) | tasks from Claude, scripts and other tools |
| **M1.7** | User management: invitations, admin area, security log, own roles per user (section 15) | others use the tool for themselves |
| **M2** | Notebook scan: photo, text recognition, splitting, review view, applying. Recognition in section 14 | notebook → app |
| **M3** | Calendar, Kanban, dashboards (section 17); matching to existing tasks, detection of completed items, protection against duplicate scans | less rework |
| **M4** | Convenience: reminders, recurring tasks, one-on-one and Jour fixe agenda, weekly review, export (section 19) | a well-rounded tool |

Each milestone ends with a state that is tried out in everyday use before the next one begins.

## 9. Assumptions about the way of working

The target group typically works like this. The design decisions follow from that:

| Assumption | Implementation |
|---|---|
| Every task has exactly one main role | role is a required field, cross-references via tags |
| Manageable volumes, about 20 open tasks and 5–10 new ones per day | lists stay short; focus on fast capture and completion. There are subtasks, but no project hierarchy (section 16) |
| Private matters belong in the day too | separate role **Privat** (Private, letter `X`) |
| A rather free way of working; the day is full of meetings, tasks arise in meetings | every task can have a **meeting context** (meeting + date). For a proposed daily rhythm, see below |
| **A large share of tasks is delegated** | **Wartet auf** is a central view; delegate with one character (`>Name`), follow-up date automatically +3 working days |
| No fixed weekly planning | **Woche** (Week) view with a guided weekly review, later the weekly planning (section 19) |
| The notebook is transferred in the evening | **Tagesabschluss** (end-of-day wrap-up) as a guided flow |
| Several direct reports with regular one-on-ones | people with an area; per person an **agenda** of topics and delegated tasks. Names are only stored in the database, never in the repository |
| Regular Jour fixe with the manager | person "Chef" (manager) with an agenda; topics of role C end up there |
| Completed items are ticked off or crossed out in the notebook | the scan suggests "done" |
| Office tools are common in the environment, an export is enough | export CSV (Excel, `;`-separated, UTF-8), Markdown, JSON |
| Reminders should reach the iPhone | Web Push via the PWA (requires HTTPS) and email reminders |

If you store work tasks and HR topics in the app and have them evaluated by Claude, check your own organisation's rules first.

## 10. Design decisions

| Topic | Decision | Consequences for the build |
|---|---|---|
| Operation | test locally, then permanently on a server (section 11) | The **offline queue** stays: entries made without a network (dead spot, flight mode) are queued on the iPhone and transferred automatically; the most recently loaded list stays readable. |
| Text recognition | **Claude reads the photo** (variant B) | No API key in the repository or on the iPhone. Only the open tasks (title, role, person) go along with the photo for matching, no histories. Confidential tasks only go along without a title. The iPhone only uploads. |
| Notebook | **Mixed**: meeting pages, running lists, own symbols | Recognition must extract tasks from meeting notes *and* understand plain lists. Meeting heading and date are attached to the task as context. |
| User interface | German, light and dark switchable | colours centrally as CSS variables, navy/petrol colour scheme with a yellow accent |

### Proposal: rhythm for a day full of meetings

**After each meeting (30 seconds):** In the notebook, mark the tasks with `☐` and delegated items with `→ Name`. Type nothing into the app.

**Tagesabschluss in the evening (10 minutes), guided in the app:**
1. Photograph the day's notebook pages, review the suggestions
2. Empty the inbox: every new task has a role and, if applicable, a person and a due date
3. **Wartet auf** with follow-up today: follow up briefly (chat/email) or move the date
4. Mark the **Top 3 for tomorrow** (max. 3, otherwise it is not a priority)

**Wochenrückblick on Friday (30 minutes), guided in the app:**
1. What was done? (list, good feeling)
2. Overdue items: complete, reschedule, delegate or drop
3. **Wartet auf** older than 14 days: escalate or take into the next one-on-one
4. Check agendas: Jour fixe with the manager, one-on-ones with direct reports
5. For each role, set the one most important thing for next week

## 11. Running on a server (M1.5)

The app runs as a Docker container behind a reverse proxy that terminates TLS. Which proxy is open: nginx, Caddy, Traefik or the one in a hosting panel (such as Plesk) all work the same way. The example path on the server is `/opt/aufgaben`, the example address `https://aufgaben.example.org`.

| Topic | Implementation |
|---|---|
| Runtime | Docker container (node:26-alpine, Docker Compose), bound only to `127.0.0.1:4310`, non-root, read-only file system, no capabilities, 256 MB. Name `aufgaben`, can be changed via `CONTAINER_NAME` |
| Reverse proxy | forwards to `127.0.0.1:4310` and sets `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`. HTTP → HTTPS via 301. The app sets HSTS itself as soon as a request arrives via HTTPS. Example configuration for nginx: `deploy/nginx.example.conf` |
| Certificate | e.g. Let's Encrypt with automatic renewal. TLS 1.3 only, key exchange `X25519MLKEM768` as soon as the proxy supports it (section 13) |
| Configuration | `.env` next to `docker-compose.yml`: `OEFFENTLICHE_ADRESSE=https://aufgaben.example.org` (required, for links in emails and the plugin package), optionally `CONTAINER_NAME` |
| Storage | `/opt/aufgaben/data` (database + daily backups, content encrypted), `/opt/aufgaben/secrets/master_key` (master key, 32 bytes Base64, read permission only for the container user) |
| Encryption | Content fields (title, note, history, meeting, people's names, photos) encrypted with AES-256-GCM in the database. One key per user, itself encrypted with the master key, which is kept separately from the data and the database backup. Structural fields (status, date, role) stay unencrypted so that lists and filters stay fast |
| Several users | `user_id` on all tables, strict separation in every query, user management (section 15), roles per user |
| Sign-in | password (scrypt) + second factor **TOTP** (HMAC-based, therefore quantum-safe). Deliberately no passkeys, because they are based on ECDSA (section 13). Throttling against guessing per user and IP, optionally fail2ban in addition |
| Backup | daily backup of the (encrypted) database in `data/backups/` (14 days), plus the server's backup according to your own concept. Keep the master key separately |
| Deployment | `scripts/deploy.sh` (see below) |
| Users | `docker exec -it aufgaben node scripts/benutzer.ts …` |

### Deployment with `scripts/deploy.sh`

- **Target:** from the local file `.deploy.env` in the repository, which is not checked in, with `ZIEL=<ssh-host>` and optionally `BASIS=/opt/aufgaben`, or alternatively from environment variables of the same name (these take precedence).
- **Flow:** Only a committed state is transferred. `git archive` goes via SSH to `$BASIS/releases/<stand>`, the link `$BASIS/app` points to the current version, `docker-compose.yml` is copied to `$BASIS`. The script aborts if `secrets/master_key` or `OEFFENTLICHE_ADRESSE` in `$BASIS/.env` is missing. Then build with tests in the container, restart and check via `/healthz`.
- **Rolling back:** point the link `app` to an older version and run `docker compose up -d --build`.

### Known pitfalls

- If a web application firewall with OWASP CRS sits in front (e.g. ModSecurity), the methods PATCH, PUT and DELETE must be allowed (rule 911100). For downloading the reader scripts under `/leser/`, rule 920440 blocks the extension `.sh`; it can be switched off for this path only.
- Uploads of up to 12 MB (page photos, backups) need a suitable `client_max_body_size` or the corresponding limit of the proxy.
- Without `X-Forwarded-Proto: https`, the app does not recognise HTTPS.
- If several websites share an IP address and port 443, the shared proxy decides on the key exchange.

**Exception to the quantum requirement:** If the reverse proxy cannot do ML-KEM yet (e.g. nginx built against OpenSSL before 3.5), HTTPS runs classically (TLS 1.3, X25519). The app's own clients (MCP stdio, backup, plugin) then only connect with the explicit exception `AUFGABEN_KLASSISCHES_TLS=1`. Ways out: a proxy with OpenSSL 3.5 or later, or a separate IP address or port with PQ TLS. Content in the database (AES-256-GCM), sign-in (scrypt + TOTP) and SSH with PQ key exchange remain quantum-safe.

## 12. API and MCP server (M1.6)

**API**
- The REST API (`/api/...`) is the official interface (OpenAPI description at `/api/openapi.json`).
- External programs authenticate with **personal API tokens** instead of the session cookie: 256 bits of randomness, stored in the database only as a SHA-256 hash, with name, expiry date and permissions per token (`lesen` (read), `schreiben` (write), `vertraulich` (confidential), `sicherung` (backup), `scan`), revocable at any time, last use visible. They are managed in the **Einstellungen** (Settings).
- Called as `Authorization: Bearer <token>`, only over TLS, preferably with PQ key exchange. Opaque tokens instead of JWT, because JWT signatures (ECDSA/RSA) are not quantum-safe.
- Rate limit per token; write access is logged in the task's history (source "api" or "mcp").

**MCP server**
- A separate package in the repo (`mcp/`) that uses the API, so there is no second business logic.
- Two modes:
  - **local (stdio)** for Claude Desktop and Claude Code on the Mac; token from the macOS Keychain
  - **remote (Streamable HTTP)** at `https://aufgaben.example.org/roboter` (deliberately not the usual path), sign-in with an API token
- Tools (a selection, full list in [api.md](api.md)):

| Tool | Purpose |
|---|---|
| `tagesueberblick` | Top 3, overdue, due today, follow-ups |
| `aufgaben_suchen` | filter by role, status, person, tag, text |
| `aufgabe_anlegen` | via shorthand or structured fields |
| `aufgabe_aendern` / `aufgabe_erledigen` | status, due date, delegation, note |
| `verlauf_eintragen` | attach a status update or result to a task |
| `wartet_auf` | delegated items per person, follow-ups due |
| `agenda` | agenda for a one-on-one or Jour fixe as text |
| `wochenrueckblick` | key figures and lists for the week |
| `personen`, `person_anlegen`, `person_aendern` | maintain people with relationship, initials and area |

- The MCP server only returns confidential tasks with a token that has the permission `vertraulich`; otherwise they are hidden (title "Vertraulich").
- Write tools are marked as such so that the MCP client asks first.

**Backup and restore** (details in [backup.md](backup.md))
- API and MCP deliver a backup of all data per user, encrypted with their data key (AES-256-GCM, bound to the user and the point in time), stored in the caller's home directory (`~/Aufgaben-Sicherungen` on the Mac). Restoring replaces all data and requires the permissions `sicherung`, `schreiben` and `vertraulich` as well as a confirmation.
- The trigger is the **Tagesabschluss**: a background service on the Mac (launchd) fetches a backup after every **Feierabend** (end of day) in the app. Manually in Claude Code with `/tagesabschluss`.
- Limitation: readable only via the server with the master key; does not replace the database backup on the server or keeping the master key separately.
- Claude Code: skills in the repo for onboarding (`/aufgaben-onboarding`), backup (`/aufgaben-sicherung`) and the end-of-day trigger (`/tagesabschluss`).

## 13. Cryptography: quantum-safe wherever possible

Principle: only quantum-safe methods for authentication and communication. Where a counterpart cannot do this yet, the exception is explicitly chosen and documented, never a silent fallback.

| Area | Implementation | Exception |
|---|---|---|
| Browser/iPhone ↔ server | TLS 1.3 with `X25519MLKEM768`, configured at the reverse proxy | if the reverse proxy cannot do ML-KEM yet: classic (X25519), clients only with `AUFGABEN_KLASSISCHES_TLS=1` (section 11) |
| Claude Code ↔ Anthropic (reader, M2) | Claude Code offers `X25519MLKEM768` as the first key share, api.anthropic.com supports it | Claude Code additionally offers X25519; this cannot be switched off there |
| Server → Claude API (reader B, planned) | Node TLS with `ecdhCurve: 'X25519MLKEM768'`, `minVersion: 'TLSv1.3'`, without classic fallback | – |
| SSH (deployment, Git) | enforce `KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512@openssh.com` in `~/.ssh/config` | – |
| Sign-in | password with scrypt, TOTP (HMAC-SHA-1/256), session and API tokens with 256 bits of randomness, stored as a SHA-256 hash. All symmetric or hash-based; Grover only halves the security to 128 bits | – |
| Data in the database | AES-256-GCM, data key per user, wrapped with the master key | – |
| Backup on the Mac | the whole file AES-256-GCM with the user's data key (content fields additionally encrypted individually), fetched over HTTPS | as for browser ↔ server |
| Server → SMTP (email) | ML-KEM is offered first. Setting **Schlüsselaustausch** (key exchange) in the **Verwaltung** (Administration): **klassisch erlauben** (allow classic; default, X25519 as fallback) or **nur quantensicher** (quantum-safe only) | if the SMTP server cannot do ML-KEM, e.g. with many mail providers. Emails therefore contain only one-time links and notices, no content |
| Web Push | VAPID signature (ES256) via the push services of Apple, Google, Microsoft and Mozilla; outgoing TLS offers ML-KEM first | not quantum-safe, therefore without content (section 19) |

**Honest limitations**
- **Certificate signatures:** Certificate authorities and browsers do not support post-quantum signatures (ML-DSA) yet. The server's authenticity is still confirmed with ECDSA/RSA. The *confidentiality* of the connection is protected by ML-KEM, including against "harvest now, decrypt later". In the future, however, an attacker with a quantum computer could forge a certificate (active attack in real time). Switch as soon as PQ certificates are available.
- **SSH user keys** (Git hosting, servers) are Ed25519, because OpenSSH does not have PQ signature keys yet. Same assessment as above.
- **Passkeys/WebAuthn** are therefore not used for the time being.
- The app's own clients never fall back to classic TLS silently; without ML-KEM they only connect with the explicit exception.

## 14. Recognising notebook photos (M2)

Starting point: many users have Claude Code with a subscription, but no API key.

### Basic idea: the server accepts, an exchangeable "reader" recognises

The server recognises nothing itself. It accepts photos, stores them encrypted in a **scan inbox** and then accepts suggestions. A reader does the recognition. Both readers use the same prompt, the same JSON schema and the same review view (see also [scan.md](scan.md)):

| | **Reader A: Claude Code on your own computer** (implemented) | **Reader B: Claude API on the server** (later) |
|---|---|---|
| Prerequisite | your own Claude subscription, no API key | account in the Claude Console, API key as a Docker secret |
| When recognised | as soon as the computer is running (checks every minute) | immediately, suggestions after about 30 s |
| Cost | included in the subscription, counts towards the usage quota | Opus 5.5: about $0.05–0.10 per page, about $3–6 for 60 pages a month |
| Several users | yes, each with their own reader and subscription | yes, centrally |
| Data path | iPhone → server → user's computer → Anthropic | iPhone → server → Anthropic |

A model of its own on the server is ruled out for typical small servers (few CPU cores, a few GB of RAM, no GPU). Apple's text recognition (Live Text) is only available on the device and is weak with arrows, boxes and crossed-out items.

### Flow

1. **Photo (iPhone, PWA):** **Seite scannen** (Scan page) opens the camera. The app scales down to 1600 px on the long edge and re-encodes as JPEG. This drops EXIF data and location. Several pages per run are possible. Without a network, the photo goes into the offline queue.
2. **Acceptance (server):** `POST /api/scans`. The image is stored encrypted with your data key using AES-256-GCM, with an HMAC of the image against duplicate scans and status `neu` (new). The reverse proxy must accept requests up to 12 MB, and a web application firewall in front must let image uploads through (section 11).
3. **Recognition (reader):** The reader fetches the scans with status `neu` together with the context:
   - open tasks: ID, title, role, person, due date, status
   - people with relationship
   - the shorthand rules (card, section 7)
   - the scan date as the basis for "morgen" (tomorrow), "fr" (Friday) etc.

   Confidential tasks only go into the context as ID, person and role, without a title. The photo itself may still show confidential content.
4. **Result:** JSON according to a fixed schema (`scan/schema.json`), per page:
   - `kopf` (header): date, meeting, default role, person
   - `zeilen[]` (lines), per line:
     - `roh` (raw): verbatim transcription
     - `art` (kind): `neu` (new), `erledigt` (done), `nachtrag` (addendum), `delegiert` (delegated), `frage` (question) or `notiz` (note)
     - `aufgabe_id`: if it refers to an existing task
     - `felder` (fields): title, role, person, due date, priority, tags
     - `sicherheit` (confidence): 0 to 1
     - `hinweis` (hint): a one-line reason, such as "unleserlich" (illegible)
5. **Check (server):** It checks the schema, whether all IDs belong to you and whether the data is plausible. After that the scan is set to `vorschlag` (suggestion), and the app shows "2 Seiten zum Prüfen" (2 pages to review).
6. **Review view (iPhone or Mac):** The photo at the top, below it the recognised lines with a suggestion. Per line: apply, change or ignore. **Nur sichere** (Only confident ones) selects the lines with a confidence of 0.8 or higher. **Only at this point does anything change in your tasks.** New tasks get the source `scan` and the original line in the history.
7. **Clean-up:** The photo is deleted immediately when applied. The transcription stays in the task's history.

### Reader A in detail: Claude Code with your own subscription

- **Trigger:** A background job on the computer (launchd on the Mac, scheduled task on Windows) asks every minute over HTTPS whether there are new scans. This costs nothing, because Claude only runs when there is something to do. If the computer is asleep, it catches up when it wakes.
- **Invocation:** `claude -p` with a fixed prompt from `scan/prompt.md` in the repo and the MCP server from M1.6. Only the four scan tools `scans_abholen`, `scan_bild` (returns the photo as an image), `vorschlaege_speichern` and `scan_fehler` are allowed. Bash, file access and web are blocked. Claude can therefore do nothing but read and store suggestions.
- **Token:** a separate API token with only the permission `scan`. The reader cannot change tasks, only store suggestions.
- **Connection computer ↔ server:** HTTPS with an API token (section 13).
- **Connection Claude Code ↔ Anthropic:** Claude Code offers `X25519MLKEM768` as the first key share, and api.anthropic.com supports it. ML-KEM is therefore negotiated.
- **Data:** Photo and matching list go through the user's Claude account. With an organisation's Team or Enterprise plan, commercial terms apply without training on the data. With a private Pro or Max plan, this depends on the setting "Help improve Claude", which should then be off.
- **Limitations:** only reads while the user's computer is running.

### Reader B in detail: the server calls the Claude API

- Directly after the upload, the server calls `claude-opus-5-5`, with the image as `image`, the context and structured output (`output_config.format` with the JSON schema from above).
  - The fixed part of the prompt and rules is in the prompt cache.
  - The fallback option for refused requests is on.
- TLS to the API: Node in the container with `ecdhCurve: 'X25519MLKEM768'`, without classic fallback.
- The API key is stored as a Docker secret next to `master_key` and is not in environment variables or the repo.
- The official SDK `@anthropic-ai/sdk` would be the server's first runtime dependency.
- Data: with the API, Anthropic does not train on the data. Retention according to the API terms; Zero Data Retention is only available on request.

### Build order

1. Scan inbox and review view, with test suggestions instead of real recognition
2. Reader A with prompt and schema, test with real pages
3. Refine the prompt until the card's symbols are recognised reliably
4. Reader B as soon as an API key is available or a central reader is needed. Reader A remains as an alternative.

## 15. User management (M1.7)

Goal: several people use the tool for themselves, an admin manages accounts and settings.

### Principles

- **By invitation only.** There is no self-registration. The admin creates an account and gets an invitation link, which they pass on themselves (chat, email) or have sent by email.
- **The admin knows no one else's passwords.** Invitation and password reset work via one-time links. The person sets their own password and then sets up two-factor sign-in.
- **The admin does not see other people's content.** The **Verwaltung** shows only account data and security events, no tasks, people, notes or roles of other users. Honest limitation: whoever has the server and the master key (the operator) could technically decrypt everything. This applies to every self-hosted application and belongs in the information given to users.
- **Admin actions require a fresh confirmation.** Before the **Verwaltung**, the app asks for a current code from the authenticator app. The confirmation is valid for 15 minutes.

### Functions for the admin

| Function | Details |
|---|---|
| Invite | username, display name, optionally admin. Produces a one-time link (256 bits, valid for 72 h by default). Only the hash is stored. The token is in the fragment (`#/einladung/…`) so that it does not end up in server logs |
| List | status (invited, active, locked), admin, two-factor, remaining recovery codes, last sign-in, active sessions |
| Lock and unlock | locking ends all sessions immediately |
| Reset password | creates a reset link; the old password remains valid until it is redeemed |
| Reset two-factor | for a lost phone. Ends all sessions and deletes the recovery codes; the person sets it up again at the next sign-in |
| End sessions | signs the person out on all devices |
| Admin rights | grant or revoke. The last active admin cannot be removed or locked, and you cannot lock your own account |
| Delete | locked accounts only, confirmed by typing the username. Deletes all content irrevocably. The account disappears from the daily backups after 14 days |
| Settings | validity of invitations, session duration, minimum password length, retention of the security log, role template for new accounts |
| Security log | sign-ins (successful and failed), two-factor errors, password changes, redeemed links, recovery codes, API tokens, all admin actions. With time, IP and device, without content. Deleted after the configured period (default 180 days) |

### Functions for every user

- **Own roles:** up to 8, each with letter, name, short name and colour, order changeable. Optionally, a relationship determines the role a person brings with them (Chef → C). New accounts start with the template from the admin settings; existing roles stay unchanged. If a letter is renamed or a role is deleted, the app moves the tasks along with it.
- **Konto** (Account): display name, change password, move two-factor to a new device (with a code from the old device).
- **Recovery codes:** 10 one-time codes with 80 bits each, stored only as a hash. They replace the authenticator code when the phone is missing. They can be regenerated.
- **Devices:** active sessions with device, IP and last use; end them individually or end all others.
- **Sign-in history:** your own security events.

### Technology

- Migration 3: account fields (display name, last sign-in, password change, pending two-factor move) as well as tables for one-time links, recovery codes and the security log. Plus sessions with IP, last use and admin confirmation. The role check of the task table is relaxed from five fixed letters to A–Z.
- Global settings are stored in `settings` under `user_id = 0`, roles per user under the key `rollen`.
- The session duration is configurable, default 30 days. Existing sessions keep their expiry.
- Emergency access without the web interface: `scripts/benutzer.ts` in the container (`docker exec -it aufgaben node scripts/benutzer.ts …`).
- **QR code** for setting up the authenticator app: own encoder without a dependency (`shared/qr.ts`), tested against the QR recognition of macOS.
- **Email (SMTP):** own small SMTP client (`server/mail.ts`), configuration in the **Verwaltung**, password encrypted with the master key. Sends invitations, reset links and security notices (password changed, two-factor moved or reset, recovery code used, account locked). Users' email addresses are encrypted with the master key. An example host is preset; you can enter any other provider. Many mail providers do not support ML-KEM yet. That is why there is the setting **Schlüsselaustausch**: the default is **klassisch erlauben** (ML-KEM is offered first, X25519 as fallback), **nur quantensicher** can be selected. From the recipient's mailbox onwards, email is not end-to-end protected anyway. That is why emails contain only one-time links and notices, no content.
- **Email reminders:** every user switches them on or off themselves (**Konto → Erinnerungen per E-Mail** (Account → Email reminders)). Every day from 7 a.m. Berlin time, an email arrives with the Top 3, overdue items, items due today and follow-ups due today, only if there is something and at most once a day. Titles of confidential tasks are never sent.
- **Changing the password revokes all API tokens.** This also applies with a reset link. Notices about this are on the account page, under API access, on the reset page and in the **Verwaltung** when creating a reset link.
- **Interaction with M1.6:** API tokens of locked users are rejected. Creating and revoking tokens goes into the security log.

### Implementation of M2

- **Reader per user** on your own Mac or PC: Claude Code with your own subscription, signed in via an API token with the permission `scan`. No reader on the server, no API key needed. Scripts: `web/public/leser/leser.sh` (macOS/Linux, launchd) and `leser.ps1` (Windows, scheduled task), also downloadable from the app. Details in [scan.md](scan.md).
- Server: table `scans` (migration 5). Photo, result and hint are encrypted. Duplicate detection via HMAC with the user key. Reservation for 30 minutes, after 3 attempts a substitute suggestion "Notizbuchseite nachlesen" (re-read notebook page). Always a task: illegible content is never discarded, but suggested as an uncertain task and preselected. Photos are deleted immediately on completion.
- MCP: `scans_abholen` returns instructions (`scan/prompt.md`), schema (`scan/schema.json`) and context in one call. The reader therefore only needs the four scan tools.
- App: camera icon with counter, upload with scaling down to 1600 px, review view with photo and action per line (new, addendum, done, ignore). Applying with source `scan` and the original line in the history.
- Tested: end-to-end with a simulated reader via MCP HTTP and applying in the browser, plus a real run with Claude Code on an invented page (all lines and matches correct; the date rule for year and `kwNN` was then made more precise in the prompt).

## 16. Several people, subtasks and dependencies

- **Several people per task:** `personen` are all people concerned, in order (at most 20); the first is the main person and is also kept as `person_id`. Topics appear on the agenda of each of their people. Delegation still goes to exactly one person (`wartet_auf_id`). Older clients that only send `person_id` only replace the main person; the others stay. Shorthand: several `@Name` and `+Name`, further `>Name` count as concerned.
- **Subtasks:** `parent_id`, at most 3 levels, no cycles. Without its own values, a new subtask takes over the role and confidentiality of the parent task. If the parent task is deleted, the subtasks become independent tasks. Completing works individually; via MCP, optionally together with all open subtasks.
- **Dependencies:** `haengt_von` (at most 20). A task is blocked as long as a prerequisite is open or waiting; done and discarded count as free. If a task becomes free as a result, it gets the history entry "Voraussetzung erledigt" (prerequisite done). The daily overview via MCP marks blocked tasks and names the ones that became free today; the morning email marks them with "wartet auf Voraussetzung" (waiting for prerequisite).
- **Data:** migration 6 with the tables `task_personen` and `task_abhaengigkeiten` (only IDs, nothing encrypted) and the column `tasks.parent_id`. People, parents and prerequisites must belong to your own account. The backup contains the links; older backups without them can still be restored (`person_id` then becomes the only person).
- **Confidential:** IDs stay visible even for access without the permission `vertraulich`, titles do not. History entries of non-confidential tasks refer to a confidential one only as "vertrauliche Aufgabe #Id" (confidential task #Id).
- **Notebook scan:** Applying the recognised lines happens in the user interface (`web/src/Scan.tsx`). Sub-items (↳) of a line are created there as subtasks; a switch in the review view (on by default) turns this off.

## 17. Calendar, Kanban and dashboards (M3)

Design decisions: Kanban with switchable columns, calendar with month, week and agenda, all kinds of widgets in the dashboard assistant, several dashboards, one of them as the start page. No calendar subscription from Outlook or Exchange, because that could only be fetched with classic TLS. Nothing changes in the task data model; there is no new status.

### 17.1 Kanban (`#/kanban`)

- **Columns by** (switch at the top, your choice is remembered):
  - **Status flow** (start): **Eingang · Diese Woche · Heute · Wartet auf · Erledigt** (Inbox · This week · Today · Waiting for · Done).
    - Heute = due today or overdue, or today's Top 3.
    - Diese Woche = due from tomorrow to Sunday.
    - Eingang = all other open tasks.
    - Wartet auf = delegated.
    - Erledigt = the last 14 days.
  - **Role:** one column per own role, in the configured order.
  - **Person:** one column per main person with open tasks, plus **Ohne Person** (No person).
  - **Priority:** normal · hoch · sehr hoch (normal · high · very high).
- **Dragging changes exactly the value of the column:**
  - Heute → due today.
  - Diese Woche → due Friday.
  - Eingang → remove the due date.
  - Wartet auf → asks to whom and when to follow up.
  - Erledigt → complete, with the familiar prompt if there are open subtasks.
  - Back out of Wartet auf → cancel the delegation, with a prompt.
  - Role or priority → is set.
  - Person → sets the main person; the other people stay.
- **Card:** title, role, due date, people, subtask progress (↳ 1/3), lock if blocked. Tapping opens the detail.
- **Filters at the top:** role, person, tag, subtasks on/off, search field.
- **iPhone:** swipe sideways between columns, each column almost full width, drag after a long press. Each card additionally has **Verschieben nach …** (Move to …), for touch, keyboard and use without dragging.

### 17.2 Calendar (`#/kalender`)

- **Views:** month, week, agenda, switchable.
  - Agenda: list of the next 30 days, with **Überfällig** (Overdue) at the top.
  - The week starts on Monday; the calendar week number is shown.
- **Entries:**
  - Due date, in the role's colour.
  - Follow-up for delegated items, with ↻.
  - Date from **Aus Termin** (From meeting), grey.
  - Completed items struck through and hideable.
  - More than three entries on a day: "+2 weitere" (+2 more).
- **Filters:** role, person, kind of entry (due, follow-up, meeting), show completed items.
- **Dragging to another day** moves exactly that date.
- **Tapping a day:** quick entry with that day as the due date.
- **iPhone:** month compact with dots, below it the list for the selected day. The week as a list per day.
- The existing **Woche** view (review and weekly goals) stays unchanged.

### 17.3 Dashboards and assistant (`#/dashboards`)

- **Several named dashboards per user.** One can become the start page with the star; otherwise the app starts with **Heute** as before. The order of the tabs can be changed and applies to all devices.
- **Templates:** The admin provides templates, structure only, without data. Included are **Wochenstart** (Week start), **Team und Führung** (Team and leadership) and **Nur Kennzahlen** (Key figures only). New accounts get **Wochenstart**.
- **Assistant in three steps,** with a live preview from your real data:
  1. **Was** (What): roles, people, status, kind (task/topic), priority, tags, time range (due by … or completed in the last N days), only blocked, only delegated, subtasks on/off. Plus the notice "passt auf 12 Aufgaben" (matches 12 tasks).
  2. **Wie** (How):
     - Key figure: count, optionally red above a threshold.
     - Bars: grouped by role, person, status, priority or tag.
     - Trend: completed or new per week, 8, 12 or 26 weeks.
     - Share: ring, e.g. delegated versus done yourself.
     - List: sorted by due date or priority, at most N entries.
     - Mini Kanban: columns as in the Kanban.
     - Mini calendar: the next 7 or 14 days.
  3. **Wo** (Where): choose a dashboard or create a new one, title, size (quarter, half, full). After that the widgets can be arranged by dragging; the pencil opens the assistant again.
- **Tapping a number or bar** shows the corresponding tasks (drill-down).
- **Grid:** 4 columns on the Mac, 2 on the tablet. On the iPhone, quarter widgets (usually key figures) sit two side by side, everything else at full width.
- **Storage:** A dashboard consists only of filters and layout, never of task content. It is stored per user as the encrypted setting `dashboards`, like the prompts. Limits: at most 20 dashboards with 24 widgets each.
- **Calculation:**
  - The browser calculates key figures, bars and lists from the loaded data.
  - For trends and older completed items there is the endpoint `GET /api/statistik`. It returns only numbers per week and group, no titles, because `/api/daten` only loads completed items for 21 days.
- **Confidential items** are counted in numbers. In lists they stay hidden as long as the eye is closed.

### 17.4 API and MCP

- **REST:** `GET` and `PUT /api/dashboards`, `GET /api/statistik`, `GET /api/kalender?von=…&bis=…`. Permissions depend on the method as before (read/write).
- **MCP:**
  - `kalender`: entries in a time range, permission read.
  - `dashboards`: list, permission read.
  - `dashboard_auswerten`: calculates a dashboard, e.g. "What does my Monday dashboard look like?", permission read.
  - `dashboard_anlegen` and `baustein_hinzufuegen`: permission write.
- Moving in the Kanban does not need its own tool; that is `aufgabe_aendern`.

### 17.5 Navigation and implementation

- **Mac:** The sidebar contains **Kanban**, **Kalender** (Calendar) and **Dashboards**.
- **iPhone:** The bottom bar has only five slots: **Heute · Kanban · Kalender · Dashboards · Mehr** (Today · Kanban · Calendar · Dashboards · More). Under **Mehr** are **Wartet auf**, **Rollen** (Roles), **Personen** and **Woche**.
- **Build order:**
  1. First a shared filter module `shared/filter.ts`, which Kanban, dashboards, statistics and MCP evaluate in the same way.
  2. Then in parallel Kanban (M3a), calendar (M3b) and dashboards with assistant, API and MCP (M3c).
- No new runtime dependencies: charts as custom SVG, dragging with Pointer Events.

## 18. Assigning tasks to colleagues

Colleagues who use the app themselves can, if they wish, receive delegated tasks directly in their app. Everyone keeps their own system, encrypted with their own key.

### 18.1 Rules

1. **Findable only with consent.** In the **Konto** under **Zusammenarbeit** (Collaboration) there is the switch **Aufgaben von Kollegen empfangen** (Receive tasks from colleagues). Only those who have switched it on can be found by their display name (or username if the display name is empty). Locked accounts are never findable, and you do not find yourself.
2. **Linking:** Anyone can link one of their people to a findable app user, in the person detail by searching for the display name (at least 2 characters, at most 10 results). At most one person per colleague.
3. **Assigning:** If you delegate a task to a linked person, there is the option **In <Name>s App zuweisen** (Assign in <Name>'s app), on by default. Your own task is delegated normally (status "wartet" (waiting), follow-up). At the recipient, an assignment is created to accept or decline. After accepting, it is their own task with the note "von <Absender>" (from <sender>).
4. **Accepting and declining:** Open assignments are shown at the top of **Heute** under **Neu zugewiesen** (Newly assigned). When accepting, the recipient chooses one of their roles. Prefilled is the role from the relationship of the person they have linked to the sender, otherwise their first role; this person becomes the main person. When declining (reason optional), the delegation is cancelled at the sender, with the history entry "Abgelehnt von <Name>: <Grund>" (Declined by <name>: <reason>).
5. **Syncing:**
   - **Status back:** If the recipient completes it, the task is completed at the sender ("Erledigt von <Name>" (Done by <name>)). If they discard it, the delegation is cancelled at the sender ("Verworfen von <Name>" (Discarded by <name>)). If they reopen it, it is waiting again at the sender.
   - **History on both sides:** Your own entries (manual, API, MCP) appear on the other side as "<Name>: <Text>" with the source `zuweisung`. Mirrored entries are not mirrored back, system entries are not mirrored.
   - **Changes by the sender:** Title, note and due date arrive at the recipient ("<Name>: Fälligkeit geändert" (<name>: due date changed)), before acceptance in the open assignment. The recipient's changes to these fields do not go back.
   - **Subtasks:** The sender only sees the progress of the subtasks the recipient has created ("↳ 2/5 bei Martina" (2/5 with Martina)), no titles.
6. **Withdrawing:** If the sender cancels the delegation, delegates to someone else, discards or deletes their task, the assignment is withdrawn. If it is still open, it disappears at the recipient. If accepted, their task remains with the entry "<Name> hat die Zuweisung zurückgezogen" (<name> has withdrawn the assignment), and the link ends. In addition, you can withdraw only the assignment in the task detail; the delegation stays.
7. **Email to the recipient** for a new assignment, immediately as an HTML email, only with consent (**E-Mail bei neuen Zuweisungen** (Email on new assignments) in the **Konto**), a stored address and configured sending. Button **Ansehen und annehmen** (View and accept) on `#/heute`. Without the title for confidential tasks. Sending does not block assigning; errors are only logged.
8. **Confidential:** A confidential task stays confidential at the recipient. For API tokens without the permission `vertraulich`, the existing hiding rules apply on both sides. Titles of confidential tasks appear in no email and in no history entry of a non-confidential task; if the recipient removes the confidentiality, the sender's entries only arrive as a notice.

**Default for new accounts:** Anyone invited via the **Verwaltung** or created on the command line starts with email reminders, **Aufgaben von Kollegen empfangen** and email on new assignments switched on. Even so, an account only becomes findable once the person has set their password. You can switch these off at any time in the **Konto**.

### 18.2 What colleagues see of each other

- **Before assigning:** only the display name, and only of colleagues who have consented.
- **Recipient:** title, note and due date of the assigned task, the sender's display name or the name of the linked person, the mirrored history entries.
- **Sender:** status (accepted, declined with reason, done, discarded), mirrored history entries, the number of the recipient's subtasks.
- Nothing else from the other account: no further tasks, people, roles or notes.

### 18.3 Technology

- **Migration 7:** `users.empfangen` and `users.zuweisung_mail` (0/1, in plain text, because the directory searches without a user key), `persons.benutzer_id` (ON DELETE SET NULL) and the table `zuweisungen` (`von_user`, `von_task`, `von_person`, `an_user`, `an_task`, `status`, `vertraulich`, `inhalt`, `grund`, timestamps). `inhalt` (title, note, due date, sender name until acceptance) is encrypted with the **recipient's** key, `grund` with the **sender's**. After acceptance, `inhalt` is deleted.
- **Syncing centrally in `server/zuweisung.ts`,** called from `repo.ts` (change, delete, history) in the same transaction. It therefore applies equally to the user interface, REST and MCP. The server opens the colleague's account with the master key (`kontext`). Loop protection: syncing an assignment does not trigger it again; chained assignments (A → B → C) are passed on up to a fixed depth.
- **Limits:** at most 200 open assignments per recipient, at most 50 new ones per sender and hour (429).
- **REST:** `GET /api/benutzer-verzeichnis`, `GET /api/zuweisungen`, `POST /api/zuweisungen/:id/annehmen` and `…/ablehnen`, linking via `PATCH /api/personen/:id` with `benutzer_id`, assigning via `PATCH /api/aufgaben/:id` with `zuweisen: true` (withdraw: `false`), switches via `PATCH /api/konto` (session only). Details in [api.md](api.md).
- **MCP:** `zuweisungen`, `aufgabe_zuweisen`, `zuweisung_annehmen`, `zuweisung_ablehnen`; `person_aendern` understands `benutzer` (display name).
- **Backup:** Links to app users and assignments are not included in the backup. When restoring, they are resolved for this account: outgoing ones are withdrawn, accepted incoming ones are ended (notice to the sender). Open incoming ones remain.
- **Limitations of the implementation:** If an account is deleted, its assignments disappear without notice to the other side; their tasks stay as they are.

## 19. Everyday features

Nine improvements for the daily routine, each of which can be switched on and off per user in the **Einstellungen** (setting `funktionen_aus`, replaces `menue_aus`), each with its own help page under [features/](features/). Technically, they plug in as modules under `server/alltag/` (routes, OpenAPI description, MCP tools, background job every 10 minutes).

| Feature | Core | Data |
|---|---|---|
| [Sammel-Nachhaken](features/follow-up.md) (batch follow-up) | ready-made text per person for chat or email; "als nachgehakt vermerken" (mark as followed up) moves the follow-up date forward | `tasks.nachgehakt_at`, `nachgehakt_n`, form of address per person |
| [Gesprächsmodus und Runden](features/meetings.md) (meeting mode and rounds) | run one-on-ones, the Jour fixe and rounds (e.g. a weekly with the managers) live, minutes to copy; in wide windows the agenda on the left, capture and notes on the right | round = person with `mitglieder`; table `gespraeche` (minutes encrypted) |
| [Regeltermine](features/regular-meetings.md) (regular meetings) | own area „Termine“ (e.g. weekly on Wednesdays at 13:00), optionally linked to a person or round; movable or cancellable per week; on „Heute“ with agenda, start and manual removal | table `termine` (title encrypted, rule and exceptions as JSON, `ausgeblendet_am`); migration 10 takes over the former column `persons.termin` (migration 9) |
| [Chef-Mappe](features/briefing-folder.md) (briefing folder) | topics grouped by: get a decision, escalate, inform | `tasks.mappe` |
| [Recurring tasks](features/recurring.md) | when you complete one, the server creates the next; shorthand `%w`, `%2w`, `%m`, `%q`, `%j`, `%t`, `%wt`, `%14t`, `%fr` (% instead of ~, because ~ is hard to type on German Mac keyboards) | `tasks.wiederholung` (rule as JSON), `serie_id` |
| [Wochenplanung](features/weekly-planning.md) (weekly planning) | a guided 15 minutes in five steps, planning day Monday or Friday | settings `alltag:*` |
| [Liegengebliebenes](features/stale-tasks.md) (stale tasks) | open tasks without activity for 14 days (configurable), suggested once a week | `tasks.ruhe_bis` |
| [Personalakte](features/personnel-file.md) (personnel file) | goals, feedback, notes, development per employee, summary for the annual review; only with confidential items visible or a token with the permission `vertraulich` | table `personalakte` (encrypted) |
| [Siri and Shortcuts](features/siri-shortcuts.md) | `POST /api/schnell` with shorthand or free text, instructions for the iOS shortcut | – |
| [Notifications on the iPhone](features/push.md) | Web Push without content; the app fetches the numbers over its own connection | table `push_abos` (endpoint encrypted) |

**Cryptography:** Web Push requires a VAPID signature (ES256) and runs via the push services of Apple, Google, Microsoft or Mozilla. Neither is quantum-safe. That is why the notification carries no content (no ECDH encryption needed); outgoing TLS connections offer ML-KEM first. This exception applies only to push and is described openly in the help.

## 20. Goal cards (stage 1)

Weighted annual goals per employee (4–8 goals) with evidence, a pro-rata traffic light, history and rating in levels (120 / 100 / 50 / 0 %). The functional reference was an Excel template with calculation rules and 16 test cases; `shared/zielkarten.ts` implements the rules, `tests/zielkarten-rechnung.test.ts` checks them against the reference values. See [Goal cards](features/goal-cards.md).

- **Opt-in:** the feature is off by default (`FunktionInfo.optIn`, setting `funktionen_an`). When switched off, the server also locks REST and MCP.
- **Confidential:** content only with the eye toggle or the „vertraulich“ permission; all content encrypted (tables `zielkarten`, `ziele`, `ziel_nachweise`, `ziel_verlauf`, migration 11).
- **FACT or AI:** every piece of evidence and every history entry carries its origin. Via MCP only unconfirmed suggestions are created; rating levels, the assessment, closing and resetting only work in the interface.
- **Goal adjustment:** changes after the agreement need a reason and are recorded with old and new value in the history.
- **Closing:** fixes the total achievement and creates an entry in the personnel file.
- **Master data** (areas, points catalogue, goal library) global, maintained by admins; neutral starting values in `STANDARD_STAMMDATEN`.
- **Export:** print view (PDF via the print dialog) and Excel (SpreadsheetML without third-party libraries).
- **Later (stages 2/3):** self-service for employees, reminders, dashboard widgets, goal status in the meeting agenda, import from Excel, AI support only as suggestions.

## 21. Decisions, initiatives, goal evidence, privacy and security overview

Decisions of 17.12.2026. Every feature gets a help page (German and English), REST and MCP; decisions, initiatives and the evidence suggestion can be switched on and off per user in the settings. There are no new shorthand characters: decision and initiative are set with buttons. Already done: regular meetings appear in the calendar.

### 21.1 Decision log

What for: keeping track of who decided what and when (your boss, a round, you), with the reasoning, and reviewing it in time.

- **Fields:** decision (text), date, source (conversation or meeting, otherwise "free"), decided by, participants, reasoning, review date (optional), status *valid / revoked / superseded* with a link to the newer decision, follow-up tasks. Content encrypted.
- **Recording:**
  - in conversation mode as a fourth button next to "&gt;Name", "Ich" (me) and "+Name"; the protocol gets a "Decisions" section
  - on a boss-folder topic "Entscheiden lassen" (to be decided): **Entscheidung festhalten** (record decision) creates it and closes the topic
  - freely on the new **Entscheidungen** (decisions) page
- **Follow-up tasks:** created from the decision (shorthand as in quick entry); they link back.
- **Review date:** on that day the decision appears on "Heute" (today) under "Entscheidungen prüfen" (review decisions) and in the calendar; *confirm* (new review date or none), *revoke* or *supersede*.
- **Decisions page:** search, filters (status, person/round, period, due for review), export as Markdown and CSV.
- **Data:** table `entscheidungen`, link table `entscheidung_aufgaben`; decisions inside an initiative live in the initiative's history (21.2).
- **MCP:** `entscheidungen` (search), `entscheidung_anlegen`, `entscheidung_aendern`.

### 21.2 Initiatives (shared with colleagues)

What for: steering larger topics (for example a re-certification or a tender) over several weeks and people.

- **Content:** name, goal, period, owner, traffic light (automatic from milestones and overdue items, manually overridable with a comment), milestones with dates, tasks, decisions of the initiative, history.
- **Members:** other app users who have collaboration switched on. **All members may change everything in the initiative**; deleting it and managing members stay with the owner, who can hand over ownership.
- **Shared tasks:** live in the initiative, not in the private lists. Whoever is responsible for a task (a member, otherwise a free-text name) also sees it on "Heute", in Kanban and in the calendar, marked with the initiative. A private task can be **moved into the initiative** (then all members see it); confidential tasks cannot.
- **Display:** new **Vorhaben** (initiatives) page (list with traffic light and next milestone, detail with milestones and tasks); status of the initiative as a block in conversation mode (weekly, jour fixe) and in the boss folder; dashboard widget "Vorhaben".
- **Encryption:** every initiative gets its own data key (derived from the master key and the initiative id, AES-256-GCM). The server only hands out content to members. As with private data, this protects against theft of the database, not against the server operator; the help says so.
- **Leaving and account deletion:** a member can leave. If the owner's account is deleted, ownership passes to the longest-standing member; without members the initiative is deleted.
- **Data:** tables `vorhaben`, `vorhaben_mitglieder`, `vorhaben_meilensteine`, `vorhaben_aufgaben`, `vorhaben_verlauf`.
- **MCP:** `vorhaben`, `vorhaben_details`, `vorhaben_anlegen`, `vorhaben_aufgabe_anlegen`, `vorhaben_aufgabe_aendern`, `meilenstein_setzen`.

### 21.3 Tasks as evidence for goal cards

- When you check off a task linked to an employee with an **agreed goal card** for the current year, the app asks: "Als Nachweis für Ziel N?" (as evidence for goal N?) with buttons per goal, *other*, *no*. Only with goal cards switched on.
- One tap creates an **unconfirmed piece of evidence** with origin "system" (date, task title, link to the task). Confirmation happens in the goal card as before.
- *No* remembers the task so it doesn't ask again. Tasks completed via MCP create nothing; the response only names the possible goals.
- **Data:** `ziel_nachweise.aufgabe_id` (new column).

### 21.4 Privacy self-service and retention periods

- **My data (account):** data export as a zip with JSON and readable Markdown, decrypted, after re-entering the password; recorded in the security log. **Delete account** yourself, with password and two-factor code; admins get a mail.
- **Retention periods** are set by the admin in the admin area (suggestions):

  | Data | Period |
  |---|---|
  | completed and discarded tasks | 2 years after completion |
  | conversation protocols | 2 years |
  | decisions | none (adjustable) |
  | goal cards | 3 years after the end of the goal year |
  | personnel file of a person | 3 years after the person was set inactive |
  | security log | 180 days as before |

- **Advance warning:** 30 days before, "Heute" shows a list "Wird gelöscht" (will be deleted), with a mail if reminders are switched on. Single items can be postponed by one year with a reason (recorded in the history). After that a daily job deletes them.
- **Inactive person:** when a person is set inactive, the app shows the deletion date for the personnel file and goal cards.
- **Backups:** the daily server backups are kept for 14 days; deleted data is gone from them after that. The help says so.
- The periods are suggestions, not legal advice; they should be agreed with the data protection officer and the works council.

### 21.5 Security overview for admins

- **New "Sicherheit" (security) tab in the admin area:** per account two-factor and remaining codes, last login, failed attempts (24 hours, 7 days), active sessions, API tokens with *last used*, open invitations. Hints on top: accounts without login for 90 days, API tokens unused for 90 days, only a few recovery codes left.
- **Mails to admins:**
  - account locked after failed attempts or more than 10 failed attempts in one hour (at most one mail per hour)
  - admin right granted or revoked, backup restored, account deleted
  - weekly report on Mondays at 7:00: logins, failed attempts, the hints above
- **Newly logged:** lockout after failed attempts, export and data export. API tokens remember their last use (written at most once an hour).

### 21.6 Post-quantum TLS at the reverse proxy

Checked on 17.12.2026: the server's reverse proxy is built against OpenSSL 3.0 and cannot do ML-KEM; upgrading to Ubuntu 24.04 does not change that, only Ubuntu 26.04 (OpenSSL 3.5) does. The app container itself (Node 26, OpenSSL 3.5) could. Decision: **the exception stays**, HTTPS at the reverse proxy keeps using X25519. Check again when the server is renewed anyway; possible routes are a new operating system or a separate IP address with a PQ-capable proxy just for the app. Certificate signatures stay classical in any case until ML-DSA certificates exist.

### 21.7 Order

The parts are largely independent and are built in parallel: decision log, evidence suggestion, privacy and security overview each on their own; initiatives are the largest part. Migrations are assigned up front (12 decisions, 13 evidence column and retention, 14 security, 15 initiatives).

## 22. Open items

- [ ] Initiatives: shared tasks also in Kanban and a block in the boss folder; person filter in the calendar for initiative entries
- [ ] Decisions also in `/api/kalender` and the MCP tool `kalender`
- [ ] Log lockouts after failed attempts with invalid API tokens too
- [ ] Run through assignments to colleagues with two real accounts on iPhone and Mac; check email sending to a real mailbox
- [ ] Kanban and calendar: check dragging after a long press on a real iPhone
- [ ] Dashboards: older completed tasks from the drill-down cannot be opened in the detail yet
- [ ] Reader B (Claude API on the server) for a central reader without your own computer
- [ ] Use post-quantum signatures (ML-DSA/SLH-DSA) for certificates and SSH keys as soon as available; then re-evaluate passkeys
