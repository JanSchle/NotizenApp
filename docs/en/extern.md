# Access for your tools

**English** · [Deutsch](../extern.md)

The person you work with (for example your manager) keeps tasks and meeting topics in the Aufgaben app that involve you, and has given you a **key** for them. With it, your own tools (a script, your task tool, your Claude or another MCP client) fetch these tasks and report back what you have done.

This guide is only available through the interface itself, with your key:

```
curl -s -H "Authorization: Bearer pers_…" "https://aufgaben.example.org/api/extern/doku?sprache=en"
```

Without `?sprache=en` you get the German version. The interface description (OpenAPI 3.1) is at `/api/extern/openapi.json`. Field names and values are German; their meaning is explained below.

## What you see

From all areas of the person you work with, the tasks that involve you:

| `bezug` (relation) | Meaning |
|---|---|
| `delegiert` | The task is delegated to you: it is your turn. |
| `thema` | A topic for your next meeting (one-on-one, Jour fixe, group meeting). |
| `beteiligt` | You are listed on the task; someone else does it. |

Per task: `id`, `titel` (title), `art` (`aufgabe` task or `thema` topic), `bezug`, `status`, `faellig` (due), for delegated tasks `erwartet_bis` (expected by), `prio` (0 normal, 1 high, 2 very high), `unteraufgaben` (subtasks: title and status), `erstellt` (created), `geaendert` (changed), `erledigt_am` (completed at) and `kommentare` (comments): what you yourself wrote through this access. The `notiz` (note) only if notes are shared with you.

**Status from your point of view:**

| `status` | Meaning |
|---|---|
| `offen` (open) | Your turn or still open. This includes everything delegated to you (in the other person's app this is "wartet", waiting, because they are waiting for you). |
| `wartet` (waiting) | The other person is waiting for someone else. Who is not shown. |
| `erledigt` | Done. |
| `verworfen` | Dropped. |

For tasks delegated to you, `erwartet_bis` is the date by which the other person expects to hear back (otherwise the due date).

**Not visible:** confidential tasks (not even as a count), notes unless shared, the other person's areas and roles, other people, their own history and tasks that do not involve you.

`GET /api/extern/ich` (me) shows who the key is for, what it may do, how much is open and the next regular meeting with the other person (date and time only).

## Reporting back

Only if your key has the right **schreiben** (write). Everything appears in the task's history as "Your name: …", with the key's name as the source.

| Action | What happens |
|---|---|
| **Report done** | Only for tasks delegated to you and for topics. Optionally with a comment. Usually the other person still checks the result: until they accept it, the task returns `wartet_auf_abnahme: true` and stays open; if they hand it back, the reason is in their history and you can report again. Without acceptance it is ticked off right away (recurring tasks create the next one). |
| **Comment** | An entry in the history. |
| **Question** | A comment with `rueckfrage: true`. The task also shows up on the other person's „Heute“ (Today) screen. |
| **Suggest a new date** | Does **not** change the due date. The suggestion is in the history and the task shows up on „Heute“; the other person decides. |
| **Add a topic** | A new topic for your next meeting. |

Limits: comments at most 2000 characters, titles at most 300, at most 100 writes per hour and 120 requests per minute per key.

## REST

All requests with `Authorization: Bearer pers_…`. Responses are JSON, errors `{"fehler": "…"}`.

| Method and path | Purpose |
|---|---|
| `GET /api/extern/ich` | Who am I, rights, counts, next regular meeting |
| `GET /api/extern/aufgaben?status=offen\|erledigt\|alle&seit=…` | Your tasks (default `offen`); `seit` (since, e.g. `2027-01-15` or `2027-01-15T08:00:00Z`) returns only those changed or added since then |
| `GET /api/extern/aufgaben/{id}` | One task |
| `POST /api/extern/aufgaben/{id}/erledigt` | Report done, optionally `{"kommentar": "…"}` |
| `POST /api/extern/aufgaben/{id}/kommentar` | `{"text": "…", "rueckfrage": false}` |
| `POST /api/extern/aufgaben/{id}/datum` | `{"datum": "2027-01-31", "kommentar": "…"}` |
| `POST /api/extern/themen` | `{"titel": "…", "beschreibung": "…"}` |
| `GET /api/extern/vorhaben` | Initiatives the user added you to |
| `GET /api/extern/vorhaben/{id}` | One initiative with milestones, tasks (`ich_zustaendig`, `wartet_auf_abnahme`), people involved and the latest 20 history entries |
| `POST /api/extern/vorhaben/{id}/aufgaben` | `{"kurzschrift": ">Max Freigabe einholen bis fr !"}` or `{"titel": "…"}`; without `>Name` you are responsible |
| `POST /api/extern/vorhaben/{id}/aufgaben/{aid}/erledigt` | Report your task in the initiative as done, optionally `{"kommentar": "…"}` |
| `POST /api/extern/vorhaben/{id}/kommentar` | `{"text": "…", "aufgabe": 7}` (task optional) |
| `GET /api/extern/doku` | This guide (Markdown) |
| `GET /api/extern/openapi.json` | Interface description |

Examples:

```
curl -s -H "Authorization: Bearer pers_…" "https://aufgaben.example.org/api/extern/aufgaben?status=offen"

curl -s -X POST -H "Authorization: Bearer pers_…" -H "Content-Type: application/json" \
  -d '{"kommentar":"in the Teams folder"}' https://aufgaben.example.org/api/extern/aufgaben/42/erledigt
```

Status codes: 401 key missing, invalid, expired or revoked · 403 right missing or access switched off by the other person · 404 does not exist for you · 409 already done · 429 too many requests.

## MCP (e.g. Claude)

Your MCP server runs at `/roboter/extern` (Streamable HTTP, POST only) with the same key. Claude Code:

```
claude mcp add --transport http aufgaben-extern https://aufgaben.example.org/roboter/extern --header "Authorization: Bearer pers_…"
```

Other clients, as a JSON configuration:

```json
{
  "mcpServers": {
    "aufgaben-extern": {
      "type": "http",
      "url": "https://aufgaben.example.org/roboter/extern",
      "headers": { "Authorization": "Bearer pers_…" }
    }
  }
}
```

Tools: `meine_aufgaben` (my tasks), `aufgabe_details`, `anleitung` (this guide) and, with the write right, `erledigt_melden` (report done), `kommentieren` (comment), `datum_vorschlagen` (suggest a date), `thema_anlegen` (add a topic). For initiatives: `meine_vorhaben` (my initiatives) and, with the write right, `vorhaben_aufgabe_erledigt`, `vorhaben_kommentieren`, `vorhaben_aufgabe_anlegen`.

**Initiatives:** If the other person adds you to a shared initiative, you see it under `meine_vorhaben` or `GET /api/extern/vorhaben`. You add new tasks with the same shorthand as in the app: `>Name` makes someone responsible, `bis fr`, `15.1.` or `kw3` set the due date, `!` and `!!` the priority.

## Security

- The key is a random 256-bit value. It is shown only once when created; the server stores only its SHA-256 hash. That is sufficient against attacks with quantum computers.
- Treat it like a password: do not put it in repositories, tickets or chats. Whoever has it sees your tasks with the other person.
- The connection uses HTTPS. At the reverse proxy this is currently classical TLS without post-quantum key exchange (a deliberate, documented exception by the operator).
- The server operator can technically see the data.
- The other person sees when the key was last used and can revoke it at any time. A password change on their side revokes it too; you then get a new one.
