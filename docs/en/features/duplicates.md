# Hint on duplicates

[Deutsch](../../funktionen/dubletten.md) · **English**

## Why

The same thing easily ends up on the list twice: once from the notebook, once from the meeting, once typed in passing. When you capture a task, the app compares the new title with your existing tasks and tells you if something similar already exists. You then decide: create it anyway, open the existing one, or attach the new text to the existing one as a comment.

## How it works

**Quick entry (one line):**

1. Type as usual, e.g. `S >Max Angebot Pentest nachfassen` (follow up on the pentest offer).
2. When you pause briefly, a hint appears below the preview such as „Ähnlich: Pentest-Angebot nachfassen (wartet, bei Max Muster, fällig Fr 18. Dez)“ (similar: …, waiting, with Max Muster, due Fri 18 Dec). If there are several, „und 2 weitere“ (and 2 more) follows.
3. Choose:
   - **Trotzdem anlegen** (create anyway): creates the new task. <kbd>Enter</kbd> does the same; the hint does not hold you up.
   - **Zur bestehenden öffnen** (open the existing one): opens the existing task; your text stays in the field.
   - **Als Kommentar anhängen** (attach as comment): creates no new task but writes your text into the history of the existing one. The field is cleared.

**Several lines:** In the per-line preview, a line with a similar task is marked yellow, with the same three choices. **Trotzdem anlegen** hides the hint for that line, **Als Kommentar anhängen** attaches the text to the existing task and removes the line from the list.

**Notebook scan:** When reviewing, a line proposed as a new task shows „Ähnlich: …“ with the button **Als Nachtrag zuordnen** (assign as addendum). It switches the line to "addendum" to the similar task: the text goes into its history and no new task is created.

**Copilot import and Claude (MCP):** `aufgabe_anlegen` returns the field `aehnlich` with the similar tasks (id, title, status, similarity in percent). Claude then asks whether the new task should stay or whether it should rather attach the text to the existing one.

**Checking without creating:** The MCP tool `doppelte_pruefen` compares a planned task (shorthand or title) with your tasks and creates nothing, not even unknown people. During a Copilot import Claude checks every line this way first, shows you the plan with "new" or "already exists" and only creates after your yes.

**What counts as similar:**

- The comparison covers **open** and **waiting** tasks and tasks **completed in the last 14 days** (the hint then says „erledigt vor 3 Tagen“, completed 3 days ago). Discarded tasks do not count.
- Titles are simplified: upper and lower case, accents and punctuation do not matter; filler words such as „der, die, das, und, für, mit“ (the, and, for, with) and shorthand symbols (`@Name`, `>Name`, `#tag`, `!`, dates) are dropped. „Pentest-Angebot nachfassen“ and „Angebot Pentest nachfassen“ are the same.
- Similar means sharing at least 60 % of the words, or one title with at least three words being fully contained in the other. If it is about **the same person**, a little less is enough.
- **Confidential tasks** are compared too. Their title only appears when confidential content is visible (eye open); otherwise the hint says „eine vertrauliche Aufgabe“ (a confidential task).

## Examples

- **Noted twice:** In the weekly you write `S Firewall-Review Kunde X bis fr`. The app reports „Ähnlich: Review der Firewall für Kunde X (offen, fällig Fr 18. Dez)“. You tap **Als Kommentar anhängen**; the thought is now in the history of the existing task.
- **Repetition intended:** „Budget 2027 besprechen“ and „Budget 2026 besprechen“ (discuss budget) share only two of four words, so there is no hint. With the same person (`+Martina`) it appears; press <kbd>Enter</kbd> to create the task anyway.
- **Already done:** You note „Zahnarzt anrufen“ (call the dentist) and see „Ähnlich: Zahnarzt anrufen (gestern erledigt)“ (completed yesterday). Maybe it is already done.

## Settings

Turn it on and off under **Einstellungen → Funktionen → Hinweis auf Doppeltes** (Settings → Features → hint on duplicates; default: on). When it is off, no hints appear anywhere, neither in quick entry nor in the scan, and `aufgabe_anlegen` returns no `aehnlich`.

## Via API and MCP

- MCP `doppelte_pruefen` (permission „lesen“ (read), creates nothing): input `kurzschrift` or `titel`, optionally `personen`. Response: `vorschau` (title, role, kind, due date, priority, delegation, follow-up, people), `aehnlich` (as below), `doppelt_wahrscheinlich`, and `unbekannte_personen` for unknown names. It checks even if the hint is switched off in the app and then says so in `funktion_aus`.
- MCP `aufgabe_anlegen`: response with `aehnlich` (list with `id`, `titel`, `status`, if applicable `faellig` or `erledigt_am`, `aehnlichkeit` in percent, `gleiche_person`) and `aehnlich_hinweis`. The task has already been created at that point; if it should not stay, Claude discards it (`aufgabe_erledigen` with `status: verworfen`) and attaches the text to the existing one with `verlauf_eintragen`.
- An access without the „vertraulich“ (confidential) permission only sees `titel: "eine vertrauliche Aufgabe"` and `verdeckt: true` for confidential matches.

## Privacy

- The comparison runs in your browser or in memory on the server, over your own tasks. Nothing extra is stored.
- Confidential titles only appear if you are allowed to see them anyway.
