# Access for people

[Deutsch](../../funktionen/personenzugang.md) · **English**

## What for

Your team members and colleagues have their own tools: a Jira script, their own task tool, their Claude. With **Zugänge für Personen** (access for people), a person from your people list gets their own key. Their tools use it to fetch the tasks you keep for them, **from all your roles**, and to report back: done, comment, question, new date, new topic for the next meeting. No more retyping or chasing.

The person does not need an account in the app. (Colleagues with their own account can alternatively be reached via **Zuweisen**, assign.)

## Turning it on

The feature is **off by default**. Turn it on under **Einstellungen → Funktionen → Zugänge für Personen** (Settings → Features). When it is off, the server immediately rejects **all** keys of your people (REST and MCP) and the section in the person detail disappears. The keys stay stored and work again once you turn the feature back on; revoked keys stay revoked.

## How it works

1. Open **Personen** (people) and the person.
2. At the bottom, in the section **Zugang für Tools** (access for tools), choose **Neuen Schlüssel anlegen** (create new key).
3. Give it a name, e.g. "Martina's Jira script". The name appears as the source in the history and belongs to exactly this person.
4. Choose the rights: **Lesen** (read) is always included. **Schreiben** (write) allows reporting back. **Notizen teilen** (share notes) includes your notes on the tasks (default: off).
5. Choose how long it is valid (30 days, 90 days, 1 year, unlimited) and **Anlegen** (create).
6. The key is shown **exactly once**, together with ready-to-copy text: a **short guide** for the person (address, REST path, MCP address, key and links to the docs, in German or English), a curl example, the command for Claude Code and an MCP configuration for other clients. Hand it over through a safe channel.

For each key you then see name, rights, created, last used and expiry, and you can **revoke** it at any time. At most 5 active keys per person, only for individual, active people (not for group meetings).

## What the person sees

All your tasks that involve them, in any role:

- **delegated** to them (Wartet auf, waiting for),
- tasks where they are **listed** as a person,
- **topics** for your agenda.

Per task: title, type, status, due date, for delegated tasks the date by which you expect to hear back (your follow-up date), priority, subtasks (title and status), created/changed and their own comments. Plus your next regular meeting (date and time only, if **Regeltermine**, regular meetings, is on).

**Status from their point of view:** what you delegated to them is "wartet" (waiting) for you; for them it is **offen** (open), because it is their turn. If you are waiting for someone else on a task they are involved in, they see **wartet** (without a name). Done and dropped stay as they are.

**Never visible:** confidential tasks (not even as a count or a subtask), your notes (unless "share notes" is on), roles and areas, other people, follow-up counters, your history and tasks unrelated to them. A key only sees its own person in your account.

## What comes back

With the **write** right. Everything is in the task's history as "Martina Example: …" with the source `extern:<key name>`.

| Action | Effect for you |
|---|---|
| **Report done** | Only for tasks delegated to them and topics. With the feature [Acceptance](acceptance.md) (default) the task stays marked in yellow until you accept it or hand it back. Without acceptance it is completed as if you did it: recurring tasks create the next one, dependent tasks are unblocked, assignments are synchronised. |
| **Comment** | An entry in the history. |
| **Question** | An entry in the history, and the task shows up on **Heute** (Today): if it is waiting (delegated), the follow-up date moves to today; if it is open, it becomes one of today's top 3 as long as there is room. A question never pushes out your own choice; if the top 3 is full, it only appears in the history. Your due date stays. |
| **Suggest a new date** | Does **not** change your due date. Entry "schlägt neues Datum vor: …" (suggests a new date) and the task shows up on Today (as with a question). You decide. |
| **New topic** | A topic with this person for your next agenda. The role follows from the person's relationship, as in the shorthand. |

Limits: comments at most 2000 characters, at most 100 writes per hour and 120 requests per minute per key.

## Docs for the person

The guide for the person (German and English) is only available through the interface with their key: `GET /api/extern/doku` (`?sprache=en`) and the description `GET /api/extern/openapi.json`. Their Claude fetches it with the MCP tool `anleitung`. Without a key both answer 401, even in your signed-in session.

## Security

- Keys are random 256-bit values with their own prefix `pers_`; only their SHA-256 hash is stored. That is sufficient against attacks with quantum computers.
- Strict separation: person keys only work under `/api/extern` and at their own MCP endpoint. Your API tokens and your session do not work there, and person keys work nowhere else.
- Creating and revoking only in the signed-in interface with two-factor sign-in, never with an API token. Both are recorded in the security log.
- A **password change revokes all keys** (like your API tokens).
- A **backup contains no keys**. After restoring a backup all keys are gone and must be issued again, so that an old state cannot bring revoked keys back to life.
- The data export (Meine Daten, my data) lists the keys without hash.
- The connection uses HTTPS; at the reverse proxy this is currently classical TLS without post-quantum key exchange (a deliberate exception by the operator). The server operator can technically see the data.

Back to the [feature overview](README.md).
