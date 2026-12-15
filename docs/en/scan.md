# Notebook scan

[Deutsch](../scan.md) · **English**

Photograph pages from your notebook, have Claude read them, review the suggestions and import them.

## Workflow

1. **Photograph:** In the app, tap the camera icon at the top, then **Seite fotografieren oder Fotos wählen** (Photograph page or choose photos). Several pages at once work too.
   - Before uploading, the photo is scaled down to at most 1600 px and re-encoded as JPEG. This drops EXIF data and location.
   - On the server it is stored encrypted with your data key (AES-256-GCM).
   - Duplicate photos are detected.
2. **Read:** The **reader** on your Mac or PC checks every minute whether there are new scans, and only then starts Claude Code.
   - Claude Code uses your own Claude subscription and always works under your account, because the API token belongs to you.
   - Only the four scan tools are allowed: `scans_abholen` (fetch scans), `scan_bild` (scan image), `vorschlaege_speichern` (save suggestions) and `scan_fehler` (scan error). Terminal, files and web are blocked.
   - The reader does not change any tasks; it only stores suggestions.
3. **Review:** The app shows **zum Prüfen** (to review) with a number on the camera icon. On the left you see the photo, on the right the recognized lines. For each line you choose:
   - **Neue Aufgabe** (New task): title, role, **Betrifft** (Concerns), **Delegiert an** (Delegated to) and due date can be changed.
   - **Nachtrag** (Addendum): the entry "Erneut notiert am … (Seite)" (noted again on … (page)) goes into the history of an existing task, optionally with a new date.
   - **Erledigt** (Done): the existing task is checked off. Without a selection, a new task is created that is already done.
   - **Ignorieren** (Ignore)

   Notes are hidden by default. All task lines are preselected, including uncertain readings (marked yellow, illegible parts as `[?]`). **Nur sichere** (Only certain ones) selects those from 80 %; **Neu lesen lassen** (Read again) sends the page to the reader once more.
4. **Import:** Selected lines become tasks with the source `scan`; the original line is stored in the history. After that the scan is finished.
   - The photo is deleted immediately on import; the transcription remains.

The symbols on the page are listed on the A6 card and in [notebook-symbols.md](notebook-symbols.md), the rules for the reader in `scan/prompt.md`.

## Setting up the reader

Requirement: Claude Code is installed and signed in. A test: start `claude` in the terminal. If it reports "OAuth session expired", run `/login` once.

1. **API access:** In the app under **Einstellungen** (Settings) → **API-Zugänge** (API access), create an access entry "Leser" (reader) with the permission **Notizbuch-Scan** (notebook scan) and copy the token. The permission only allows scans and reading. The reader sees confidential tasks only as an ID without a title.
2. **Mac:** Download `leser.sh` from the app (**Konto** (Account) → **Notizbuch-Scan**) or take it from the repo (`web/public/leser/leser.sh`). Then:
   ```bash
   security add-generic-password -U -s aufgaben-scan -a "$USER" -w
   ```
   ```bash
   AUFGABEN_ADRESSE=https://aufgaben.example.org bash ~/Downloads/leser.sh einrichten
   ```
   The reader then checks every minute via launchd. Log: `~/Library/Logs/aufgaben-leser.log`. Remove it with `bash leser.sh entfernen`.
3. **Windows:** Download `leser.ps1`, then in PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File $HOME\Downloads\leser.ps1 -Einrichten -Adresse https://aufgaben.example.org
   ```
   The token is stored encrypted with DPAPI under `%APPDATA%\Aufgaben`. A scheduled task checks every minute whether there are new scans.
4. **Once by hand:** `bash leser.sh` or `.\leser.ps1`.

## Uploading photos without the app (API and MCP)

You can also submit photos without the app, for example from your computer via Claude Code:

- **In the Claude Code plugin:** "Lade ~/Downloads/IMG_1234.HEIC als Notizbuchseite hoch" (upload ~/Downloads/IMG_1234.HEIC as a notebook page) uses the local tool `scan_datei_hochladen` (upload scan file). It accepts JPEG, PNG and WebP; the Mac first converts HEIC and large photos to JPEG with at most 1600 px. Then `/aufgaben:scan`.
- **MCP:** `scan_hochladen` (upload scan) with the image as Base64 (up to 8 MB); `scans_status` (scan status) shows the progress.
- **REST API:** `POST /api/scans` with `{"bild": "<Base64 or data URL>"}` and an API token with the permission `schreiben` (write).

Reading is then done by the reader as usual; reviewing and importing happen in the app.

## Connection and cryptography

- **Connection:** always HTTPS to the app's address (`…/roboter`), with an API token. If the reverse proxy does not support ML-KEM yet, the connection runs classically; this is an explicitly chosen exception ([concept.md](concept.md), section 13). As soon as the proxy supports ML-KEM, the client uses it automatically.
- **Claude Code ↔ Anthropic:** Claude Code offers `X25519MLKEM768` as the first key share.
- The token never appears on the command line. During the run, the MCP configuration is kept in a temporary file with permissions 0600 and deleted afterwards.

## Interface

- MCP tools (permission `scan`):
  - `scans_abholen`: reserves up to 5 scans for 30 minutes and returns instructions, schema and context.
  - `scan_bild`: returns the photo as image content.
  - `vorschlaege_speichern`: the server checks the result strictly; IDs must belong to the user.
  - `scan_fehler`
- REST:
  - `GET /api/scans/anzahl` (the reader's pre-check)
  - `POST /api/scans` (upload)
  - `GET /api/scans`, `GET /api/scans/{id}`, `GET /api/scans/{id}/bild`
  - `POST /api/scans/{id}/abschliessen`, `POST /api/scans/{id}/neu`, `DELETE /api/scans/{id}`
- **Notes as tasks:** In the review view, every note has the button **Als Aufgabe übernehmen** (Import as task); above the notes is **Alle Notizen als Aufgaben** (All notes as tasks). The title is then the line without the leading dash.
- **In the end-of-day wrap-up (Tagesabschluss):** step 1 **Notizbuch übertragen** (Transfer notebook) has the photo upload, shows live whether the page is waiting, being read or ready for review, and opens the review view right there. The reader checks in with every pre-check (about every minute); if none is running, the app tells you how to start it (`/aufgaben:scan`).
- **Always a task:** Even a poorly legible line becomes a suggestion, without a legible title as "Unleserliche Zeile nachlesen" (check illegible line). If the reader cannot read the whole page or fails three times, instead of an error a suggestion "Notizbuchseite nachlesen (Scan vom …, nicht lesbar)" (check notebook page (scan from …, not legible)) is created. This way no page gets lost.
