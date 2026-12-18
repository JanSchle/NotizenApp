# Search across everything

[Deutsch](../../funktionen/suche.md) · **English**

## What for

You remember it was about the "data centre", but not whether that was a task, a decision in the weekly, a milestone in an initiative or a note from a one-on-one. The **Suche** (search) finds it in one place: tasks (including completed and discarded ones), **Entscheidungen** (decisions), **Vorhaben** (initiatives) with milestones, shared tasks and history, **Gesprächsprotokolle** (meeting minutes) and the **Personalakte** (personnel file).

## How it works

1. Tap the **magnifier** at the top right (or open `#/suche`).
2. Enter one or more terms. **All words** must occur, in any field; upper and lower case and accents do not matter ("prufer" finds "Prüfer").
3. At the top you see the tasks as before (**Offen** = open, **Erledigt und verworfen** = completed and discarded) with sorting and filters. Below them, from two characters on, follow the sections **Entscheidungen**, **Vorhaben**, **Gespräche** and **Personalakte**, each with a count.
4. Each row shows the title, a short excerpt around the match (the search words are highlighted in yellow), the kind (e.g. "Meilenstein" = milestone or "Gespräch" = meeting), the context (initiative, person) and the date. **Tapping** opens the decision, the initiative, or the person whose page holds the minutes or the personnel file.
5. The chips **Aufgaben**, **Entscheidungen**, **Vorhaben**, **Gespräche** and **Personalakte** narrow the search to single areas. None selected means all. The filters for status, role and "Vertraulich" (confidential) only apply to tasks.

Good to know:

- Per area the search shows at most the **50 newest** hits. If there are more, the section says so; another word narrows it down.
- **Initiatives** are only found by their members. A match in the name of an initiative shows the initiative itself, not every one of its milestones; "Kranich Abnahme", however, finds the milestone "Abnahme" in the initiative Kranich.
- Features that are switched off (Einstellungen → Funktionen) are not searched and have no chip.

## Confidential content

The **personnel file** and **decisions from confidential tasks** only appear when confidential content is visible, i.e. with the **eye** at the top right. When it is closed, the section only says "N weitere nur mit sichtbarem Vertraulichem" (N more only with confidential content visible). As before, confidential tasks are only searched by person while the eye is closed. Meeting minutes are shown in the app's search just like on the person page.

## Examples

- "rechenzentrum": the initiative "Neues Rechenzentrum", the decision "Standort Süd für das Rechenzentrum" and the one-on-one with Martina Muster in which it was discussed.
- "martina feedback": feedback entries in Martina Muster's personnel file (with the eye open).
- "audit februar": the milestone "Internes Audit" in February and the decision "Audit im Februar statt März" from an initiative's history.

## Via API and MCP

- `GET /api/suche?q=<text>&bereiche=entscheidungen,vorhaben,gespraeche,personalakte` returns per area `anzahl` (count), `verdeckt` (hidden) and up to 50 `treffer` (hits: art, id, `vorhaben_id` for items of an initiative, titel, kontext, ausschnitt, datum, link). Tasks are still searched with `GET /api/aufgaben`.
- MCP tool `alles_suchen` (right "lesen") with `suche` and optionally `bereiche`, result as compact JSON, e.g. "Where did the data centre come up last?".
- An API access without the right "vertraulich" does not search the personnel file, meeting minutes or decisions from confidential tasks at all. `verdeckt` then gives the number of these entries, not the hits, so the search cannot be used to probe what they contain.

## Privacy

The contents stay encrypted at rest. The server decrypts them for the search in memory only, with the same keys and access rules as the feature they belong to; there is no search index on disk. Search terms are not stored.
