# Backup and restore

[Deutsch](../sicherung.md) · **English**

There are two kinds of backups. They complement each other:

| | Database backup on the server | User backup on the Mac |
|---|---|---|
| What | the whole database, all users | all data of **one** user |
| Where | `data/backups/` on the server (e.g. `/opt/aufgaben/data/backups/`) | `~/Aufgaben-Sicherungen` on the Mac |
| When | daily (server maintenance), 14 days | after every end-of-day wrap-up (**Tagesabschluss**) in the app, plus manually; the newest 60 |
| What for | loss of or damage to the database | operating errors, accidentally deleted items, getting an older state back; a copy outside the server |
| Readable with | master key | master key **and** the user's database entry, only via the server |

This document describes the user backup. The interface is also documented in [api.md](api.md) and in the OpenAPI description (`/api/openapi.json`).

## Contents and encryption

- **Included:** all tasks (open, delegated, done, discarded, including confidential ones), the history, the people and the settings (weekly goals, end-of-day wrap-up, weekly review).
- **Not included:** user account, password, two-factor secret, API access, sessions. Nor links between people and app users (colleagues) and assignments, because they also affect other accounts. When restoring, they are released for this account: outgoing assignments are withdrawn, accepted incoming ones end with a notice at the sender's side, and the tasks themselves remain. You can set the links again afterwards in the person's detail view.
- **Encrypted twice:**
  - The records are stored in the file exactly as in the database, so the content fields are already encrypted individually.
  - The file as a whole is additionally encrypted with the user's data key: AES-256-GCM, symmetric, 256 bits. Grover's algorithm only halves the security to 128 bits, so the method is considered quantum-safe.
- **Bound to user and point in time:** The user ID and the creation time go into the encryption as additional authenticated data (AAD). Consequences:
  - A backup can only be restored for the same user.
  - Any change to content or time is detected when checking.
  - A backup from a newer version of the app (higher database migration) is refused until the server has been updated.
- **In plain text**, the file only contains format, version, time, user name and the number of records.

```json
{ "format": "aufgaben-sicherung", "version": 1, "schema": 3, "erstellt": "2026-12-13T17:42:10.123Z",
  "benutzer": "max", "anzahl": { "aufgaben": 412, "eintraege": 880, "personen": 37, "einstellungen": 64 },
  "daten": "v1:…" }
```

### Limitation: readable only via the server

The data key never leaves the server. It is stored in the database only wrapped with the master key. A backup can therefore only be read and restored on this server: with the master key (e.g. `/opt/aufgaben/secrets/master_key`) and the user's database entry.

- It protects against operating errors and data loss **within** the app.
- It does **not** protect against losing the server together with the master key and the database. For that you still need the daily database backups on the server and the separately stored master key ([README](../../README.en.md), section on running it on a server).
- Advantage: a backup that ends up on the Mac or in a Mac backup (Time Machine, iCloud) reveals nothing without the server and the master key.

## Storage on the Mac

- Folder `~/Aufgaben-Sicherungen` (permissions `0700`), a different location with `AUFGABEN_SICHERUNG_DIR`.
- Files with permissions `0600`, name `aufgaben-<benutzer>-<JJJJ-MM-TT-hh-mm-ss>[-anlass].sicherung.json` (user, date and time `YYYY-MM-DD-hh-mm-ss`, occasion). The occasion is empty (manual), `tagesabschluss` (end of day) or `vor-einspielen` (before restore).
- The newest 60 files are kept (`AUFGABEN_SICHERUNG_BEHALTEN`); older ones are deleted during the next backup.
- Files are first written completely under a temporary name and then renamed. An interrupted transfer leaves no half backup behind.
- `.auto-status.json` in the folder remembers for which end-of-day wrap-up a backup has already been made.

## Automatically after the end-of-day wrap-up

The end-of-day wrap-up happens in the app, in the browser or on the iPhone. With **Feierabend** (Done for the day), the app records it on the server (`tagesabschluss:<datum>`). A background service on the Mac then fetches the backup:

1. launchd starts `sicherung.ts auto` every 30 minutes and at login (service `local.aufgaben.sicherung`).
2. The service reads the token from the Keychain. Without a token it ends immediately, without opening a connection.
3. Over the configured connection (HTTPS to the web address), it asks whether a new end-of-day wrap-up was recorded today or yesterday.
4. If so, and no backup has been fetched for it yet: fetch exactly one backup (`…-tagesabschluss.sicherung.json`). A second end-of-day wrap-up on the same day triggers another one.
5. If the Mac was off or closed at the time of the wrap-up, the service fetches the backup on its next run (until the following day).

In the last step of the end-of-day wrap-up, the app shows when a backup was last fetched and by which access entry.

### Managing the service

With the Claude Code plugin, the connection is already part of the setup; the command is then `node <Plugin>/mcp/sicherung.ts …` or `/aufgaben:sicherung`. Without the plugin, from the repository, set the connection once per terminal:

```bash
export AUFGABEN_URL=https://aufgaben.example.org
```

If the reverse proxy does not support ML-KEM yet, add `AUFGABEN_KLASSISCHES_TLS=1` after an explicit decision.

```bash
node mcp/sicherung.ts dienst-einrichten
```

```bash
node mcp/sicherung.ts dienst-status
```

```bash
node mcp/sicherung.ts dienst-entfernen
```

- `dienst-einrichten` (set up service) copies `mcp/` to `~/Library/Application Support/Aufgaben/mcp/` and writes `~/Library/LaunchAgents/local.aufgaben.sicherung.plist`. The copy is needed because macOS denies background services without approval access to `~/Documents`, where the repository often lives. **Run it again after every update of the repository.**
- The environment variables that are set are taken over: `AUFGABEN_URL`, `AUFGABEN_SCHLUESSELBUND`, `AUFGABEN_KLASSISCHES_TLS`, `AUFGABEN_SICHERUNG_DIR` and `AUFGABEN_SICHERUNG_BEHALTEN`. The token is never written to the plist (with `AUFGABEN_TOKEN` set, the command refuses to set up the service).
- Log: `~/Library/Logs/aufgaben-sicherung.log` (one line per backup or error).
- `dienst-entfernen` (remove service) removes the service, the plist and the copy. The backups remain.

If the service is set up before a token is in the Keychain, the log reports "Kein Token" (no token) until that has been done (onboarding, steps 1 and 2).

## Backing up manually

- In Claude Code: `/tagesabschluss`, which uses the MCP tool `sicherung_erstellen` (create backup).
- Command line:

```bash
node mcp/sicherung.ts erstellen
```

```bash
node mcp/sicherung.ts liste
```

- Directly via the API, e.g. for other programs: `GET /api/sicherung` with a token that has the `sicherung` (backup) permission. The response is the backup file.

## Restoring

Restoring **replaces all of the user's data** (tasks, history, people, settings) with the state of the backup, in one transaction. Everything recorded or changed after that is gone. Person and task IDs are assigned anew; references (person, delegated to, history) are preserved, and so are timestamps.

1. **Select:** `node mcp/sicherung.ts liste` or the tool `sicherungen_auflisten` (list backups).
2. **Check** (changes nothing): shows the time and the number of records in the backup and currently.

   ```bash
   node mcp/sicherung.ts einspielen <datei>
   ```

   Without `--ja` it stays a check.
3. **Restore:**

   ```bash
   node mcp/sicherung.ts einspielen <datei> --ja
   ```

   Beforehand, the client automatically backs up the current state (`…-vor-einspielen.sicherung.json`). This lets you undo the restore: restore that file.

In Claude Code: `/aufgaben-sicherung`. The skill keeps to the order select, check, explicit yes, restore.

**Requirements for restoring**
- API access with the permissions `sicherung`, `schreiben` (write) **and** `vertraulich` (confidential). Restoring also overwrites confidential tasks.
- Confirmation `"ALLES ERSETZEN"` (replace everything) (command line: `--ja`, MCP: parameter `bestaetigung`).
- Size: up to 12 MB (limit in the reverse proxy, e.g. `client_max_body_size` in nginx).
- A backup of the same user from this server, with the same or an older database migration.

## Permissions and safeguards

| Action | With API token | In the signed-in user interface |
|---|---|---|
| Download backup | permission `sicherung` | yes |
| Status of the last backup | permission `lesen` (read) | yes |
| Check | permission `sicherung` | yes |
| Restore | `sicherung` + `schreiben` + `vertraulich` + confirmation | yes, with confirmation |

- The MCP tools for backups only run in the stdio client on the Mac and only appear with the `sicherung` permission.
- A language model can only address files in the backup folder with them (file names only, no paths). This way no arbitrary files from the Mac can be sent to the server.
- `sicherung_einspielen` (restore backup) is marked as destructive; Claude asks before calling it.
- The server refuses foreign, modified or unknown backups with 400, without changing anything.

## Troubleshooting

| Message | Cause and remedy |
|---|---|
| `Kein Token` (no token) | token missing from the Keychain: `security add-generic-password -U -s aufgaben-mcp -a "$USER" -w` |
| `fehlt das Recht „sicherung“` (permission "sicherung" missing) | API access without this permission; create a new one and replace the Keychain entry |
| `Zum Einspielen fehlt diesem API-Zugang: …` (this API access lacks for restoring: …) | use an access entry with `schreiben` and `vertraulich` for the restore |
| `Sicherung gehört zu einem anderen Benutzer oder Server oder ist beschädigt` (backup belongs to another user or server or is damaged) | wrong file, different user, file modified or master key changed |
| `Die Sicherung stammt aus einer neueren Version der App` (the backup comes from a newer version of the app) | update the server first |
| `Anfrage zu groß` (request too large) | backups over 12 MB cannot be restored via the web address; clean up older tasks beforehand or ask the admin |
| Service runs, but no new backup | end-of-day wrap-up in the app not finished with **Feierabend**, or already backed up; `dienst-status` shows the log |
