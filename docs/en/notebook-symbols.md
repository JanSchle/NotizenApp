# Notebook symbols

[Deutsch](../notizbuch-zeichen.md) · **English**

**The shorthand on the A6 card is binding** (in the app under **Hilfe** (Help) → **Kurzschrift-Karte** (Shorthand card), with your own roles and people). If you write your pages accordingly, you get the most accurate suggestions. The scan also reads pages written without the card: for those, typical habits that grew freely are described below, derived from real notebook pages. Such sample pages belong only locally in `data/scan-beispiele/`, never in the repository. All examples here are made up.

## 1. Binding symbols (card)

**Header line:** `Datum · Termin` (date · meeting), e.g. "12.12. · 1:1 Max". If a line has no role symbol, the role of the meeting applies (Jour fixe, the regular one-on-one with the manager → the **Chef** (manager) role; 1:1 → the **Personal** (people management) role). Relative dates such as "morgen" (tomorrow) or "fr" (Friday) count from this date. A horizontal line across the page starts a new meeting.

| Symbol at the start of the line | Meaning |
|---|---|
| ☐ or – | task |
| ☒, ✓ or crossed out | done, also when checked off later |
| →Name | delegated, like `>Name` |
| `Re Stichwort:` (Re keyword:) | addendum to an existing task, goes into its history |
| ? | open question, becomes a task "klären" (clarify) |
| ↳ (indented) | sub-item, belongs to the line above |
| no symbol | note, does not become a task |

Within the line, the shorthand from the front of the card applies: role as the first character, `>Name`, `+Name`, `@Name`, `!`/`!!`, `*`, `#wort`, dates such as `bis fr`, `15.1.`, `+3`, `kw3`.

**Until the next meeting:** `bis jf` (also `bis 1:1`, `bis termin`, "bis zum nächsten JF"; *bis* = until, *JF* = Jour fixe) means due at the next regular meeting with the person of the line, e.g. `>Max Bericht bis jf`; `bis weekly` or `bis Teamrunde` means due at the next meeting of that round. Counting starts the day after the date (a meeting on the same day does not count); cancelled and moved weeks are taken into account. Only with "bis": "Weekly vorbereiten" (prepare the weekly) stays a title. If there is no matching regular meeting, the due date stays empty and the preview or the scan says why; nothing is guessed. With `bis termin` a round the person belongs to also counts.

**Follow-up when delegating:** Without a date, the person's usual follow-up period applies (set on the person, 1–60 working days), otherwise the default of 3 working days. With `bis jf`, the next Jour fixe is the follow-up date.

## 2. Free habits (older pages)

Legend: **certain** = unambiguous on several pages · **assumption** = plausible.

### Layout

- Box at the top left with meeting, person or topic, often with hatching next to it. Date at the top right as `TT.MM.JJ` or `TT.MM.` (DD.MM.YY or DD.MM.). *(certain)*
- A horizontal line separates meetings or sections. *(certain)*
- Often two columns, with short additional tasks or notes on the right. *(certain)*
- Photos often show a strip of the neighbouring page that does not belong to the page. *(certain)*

### Symbols

| Symbol | Meaning | Status |
|---|---|---|
| ☐ empty box | open task | certain |
| ☒ cross in the box, also a slash or half cross | done | certain / slash an assumption |
| "–" dash | on older pages always a note, never a task | decided |
| `1.` `2.` `3.` | discussion points | certain |
| ↳ | sub-item of the line above, also multi-level | certain |
| `→ Name` | delegated, also chains `→ Max → Martina` | certain |
| `… – Name` at the end of the line | concerns the person (like `@Name`), not delegated | decided |
| `Stand?`, `?` | follow-up (`Stand?` = status?) | certain |
| `!` | important | certain |
| `ab 04.08.`, `bis Do 06.08. 12:00` | start or due date (from 04.08., by Thu 06.08. 12:00) | certain |
| times, phone numbers, amounts | belong in the note, not a separate task | certain |
| red writing | personnel and team topics | assumption |

### Ignore

Large crossed or hatched boxes in the header, in the margin or in corners, sketches, doodles and text from the cut-off neighbouring page.

### Page types

Task lists (boxes), meeting and 1:1 pages, workshop notes (dashes), conversation notes (numbers, amounts) and incident logs (times, corrections). For the last three, the scan only suggests clearly worded to-dos as tasks.

## 3. Decisions for older pages

1. **Older pages** are scanned. Dashes "–" are notes there.
2. **"– Name" at the end of the line** means "concerns", not "delegated".
3. **Copied-over items** are matched by the scan to the existing task, and it writes a comment with the date of the new page into that task's history.
