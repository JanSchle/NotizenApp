# Personnel file

[Deutsch](../../funktionen/personalakte.md) · **English**

## Why

Over the course of the year, the personnel file collects what you need for the annual review with an employee: goals with their status, feedback (praise and criticism), notes and development (training, development goals). Instead of hunting through emails and memory in December, you write things down as they happen. At the end of the year the app generates a summary from them for you to copy.

The personnel file exists for people with the relationship **Mitarbeiter** (employee). It is always confidential, even without you marking anything.

## How it works, step by step

### Creating entries

1. Open **Personen** (People) and tap the employee, e.g. Martina.
2. Scroll to the **Personalakte** (personnel file) section. As long as the eye icon at the top right is closed, you only see the number of entries („2 Ziele, 3 Feedback“, 2 goals, 3 feedback).
3. Tap the **eye** at the top right (or **Vertrauliches zeigen** (show confidential) in the section). Now the app loads the content.
4. Tap **+ Eintrag** (+ entry).
5. Choose the **Art** (type):
   - **Ziel** (goal): with status *offen* (open), *erreicht* (achieved), *teilweise* (partially) or *verfehlt* (missed). A goal usually refers to the whole year; for that, leave **Jahresziel** (annual goal) ticked and enter the year. Without the tick you specify a day (e.g. a deadline).
   - **Feedback**: what went well or what should improve, with a date.
   - **Entwicklung** (development): further training, course, certificate, development goal.
   - **Notiz** (note): everything else (wishes, constraints, agreements).
6. Enter a short **Titel** (title) and, if needed, a longer **Text**, and tap **Speichern** (save).

### Changing and deleting entries

- **Bearbeiten** (edit) below an entry opens the form, e.g. to change a goal's status from *offen* to *erreicht*.
- **Löschen** (delete) asks once and removes the entry permanently.
- **Alle · Ziele · Feedback · Entwicklung · Notizen** (all · goals · feedback · development · notes) filters the list.

### Summary for the annual review

1. Turn on the eye and tap **Jahresgespräch** (annual review) in the **Personalakte** section.
2. Choose the **Jahr** (year) at the top (the current one and the two before it).
3. The app shows:
   - **Ziele** (goals) with status (and how many were achieved)
   - **Feedback** in chronological order
   - **Entwicklung und Weiterbildung** (development and training)
   - **Notizen** (notes)
   - **im Jahr besprochene Themen** (topics discussed during the year): your meeting topics with the person (`+Name`) that you ticked off as done during the year
   - **delegiert und erledigt** (delegated and done): tasks you had delegated to the person (`>Name`) that were completed during the year
4. **Kopieren** (copy) puts the text on the clipboard, e.g. for preparation in Word or OneNote.

Confidential tasks appear in the summary with their title, because you only see them with the eye open. Via the API you can hide them (see below); then only their number is shown.

## Examples

- After the quarterly one-on-one with Max: **Ziel** „Notfallhandbuch fertigstellen“ (finish emergency manual), annual goal 2026, status *teilweise*, text „Kapitel 1–3 fertig, Kapitel 4 bis Juni“ (chapters 1–3 done, chapter 4 by June).
- A customer praises Martina by email: **Feedback** „Lob vom Kunden für die Workshop-Moderation“ (praise from the customer for moderating the workshop) with the date of the email.
- Max signs up for a course: **Entwicklung** „Schulung Incident Response“ (incident response training).
- Martina would like to work part-time from autumn: **Notiz** „Wunsch nach Teilzeit ab Oktober“ (wants part-time from October).
- In December: **Jahresgespräch** → year 2026 → **Kopieren** and paste it into your review preparation.

## Settings

Under **Einstellungen → Funktionen → Personalakte** (Settings → Features → personnel file) you turn the feature off and on again. When it is off, the section in the person detail disappears; the entries stay stored and are back once you turn it on again.

You change a person's relationship (Mitarbeiter, Chef, Kollege … / employee, manager, colleague …) on the person via the gear icon. New entries are only possible for *Mitarbeiter*. If a person already has entries and the relationship changes, the entries remain visible.

## Via API and MCP

All content only from the signed-in app or with an API access that has the **vertraulich** (confidential) permission. Without this permission the API responds with 403 and the MCP server with an error message; only the count can be retrieved.

| Method and path | Purpose | Permission |
|---|---|---|
| `GET /api/personen/{id}/akte/anzahl` | count per type, no content | read |
| `GET /api/personen/{id}/akte?jahr=2026` | entries (newest first), optionally for one year | read + confidential |
| `POST /api/personen/{id}/akte` | create an entry: `art`, `titel`, optionally `datum` (YYYY-MM-DD or YYYY), `status` (goals only), `text` | write + confidential |
| `PATCH /api/akte/{id}` | change an entry, only the fields given | write + confidential |
| `DELETE /api/akte/{id}` | delete an entry | write + confidential |
| `GET /api/personen/{id}/akte/zusammenfassung?jahr=2026` | summary, field `text` ready to copy; `vertrauliche=0` omits the titles of confidential tasks | read + confidential |

Example:

```bash
curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"art":"feedback","titel":"Gute Moderation im Workshop","datum":"2026-03-12"}' \
  https://aufgaben.example.org/api/personen/12/akte
```

MCP tools (e.g. in Claude):

- `personalakte` (reads): `person` (name, short code or ID), optionally `jahr`, with `zusammenfassung: true` the summary for the annual review. Example: "Summarise Martina's personnel file for 2026."
- `personalakte_eintrag` (writes): create with `person`, `art`, `titel`, optionally `datum`, `status`, `text`; change with `id` and the changed fields; delete with `id` and `loeschen: true`. Example: "Add feedback for Max: handled the audit with confidence."

## Privacy and cryptography, honestly

- **Stored encrypted:** The title and text of every entry are stored in the database encrypted with your personal data key (AES-256-GCM, symmetric, and with a 256-bit key also robust against quantum computers). Only the type, date, status and the person the entry belongs to are stored in plain text.
- **Always confidential:** In the app, content only appears with the eye open; when you close it, the interface discards it again. The app also only loads it once the eye is open. API accesses without the *vertraulich* permission get no content.
- **Not in emails and notifications:** Reminder emails and push notifications never contain anything from the personnel file.
- **Backup:** The entries are part of your data and go into your encrypted backup.
- **What the app cannot protect:** If you copy the summary, it sits in plain text on the clipboard and wherever you paste it. On a shared screen, everyone sees what is displayed with the eye open.
- **Transport:** The connection to the app runs over the server's HTTPS. If the reverse proxy cannot yet do post-quantum key exchange (ML-KEM), this TLS is classical, a known exception (see API and MCP server).
- **Legal framework:** Notes about employees are personal data. Follow your organisation's rules (works agreement, retention periods) and only write what you would also say in the conversation. Employees have a right of access.
