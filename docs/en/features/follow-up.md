# Bulk follow-up

[Deutsch](../../funktionen/nachhaken.md) · **English**

## Why

If you delegate a lot, you follow up a lot. Instead of writing a separate message for every task, the app builds **one** ready-made text per person: all items that are waiting for them, with the delegation date and the due date. You copy it into Teams or Outlook, and the app records in one go that you followed up. That way you can also see later how often you have already had to ask.

A text looks like this, for example (the app writes it in German):

```
Hallo Martina,

kurzer Stand-Check zu folgenden Punkten:
• Lagebild SOC (seit 11.12., fällig Fr 18.12.)
• Awareness-Kampagne Q1 (seit 02.12.)

Gib mir bitte kurz Bescheid, wie der Stand ist.

Danke und Gruß
Max
```

In English, roughly: "Hi Martina, a quick status check on the following items: • SOC situation report (since 11 Dec, due Fri 18 Dec) • Awareness campaign Q1 (since 2 Dec). Please let me know briefly where things stand. Thanks and regards, Max"

The sender is your display name (under **Konto** (Account)). If you address someone formally („Sie“), the text becomes formal („Hallo Martina Muster,“ … „Geben Sie mir bitte kurz Bescheid …“). For a round (a group meeting, e.g. a weekly) it starts with „Hallo zusammen,“ (Hello everyone).

## How it works

**For one person:**

1. Open **Personen** (People) and tap the person.
2. At the top is the **Nachhaken** (follow up) button. It only appears if something is waiting for that person.
3. The dialog shows all items waiting for them. Tick what should go into the text.
4. Adjust the text directly in the text field if needed. **Text neu aus den Punkten erzeugen** (regenerate text from the items) discards your changes again.
5. Choose when you want to follow up next. Suggestion: in 3 working days.
6. Tap **Kopieren und als nachgehakt vermerken** (copy and record follow-up). The text is on the clipboard, and for each selected item
   - the new follow-up date is set,
   - the "followed up" counter goes up by one,
   - the history says „Nachgehakt (1. Mal)“ (followed up, 1st time), „Nachgehakt (2. Mal)“ and so on.
7. Paste the text into Teams or Outlook and send it.

**Nur kopieren** (copy only) gives you the text without changing anything on the tasks.

**For everyone at once (the „Heute“ (Today) view):**

1. In the **Heute nachhaken** (follow up today) section there is the **Nachhak-Texte für …** (follow-up texts for …) button.
2. The dialog shows a separate block for each person with the items due today.
3. Work through it person by person: check the text, **Kopieren und als nachgehakt vermerken**, paste into Teams, next person.
4. People you have finished disappear from the list because their follow-up date is now in the future.

**Confidential tasks** never appear in the text on their own. The app then shows a note such as „2 vertrauliche Punkte nicht im Text“ (2 confidential items not in the text). With **Bewusst einschließen** (include deliberately) you add them anyway, for example if the person already knows about them.

## Examples

- **Monday morning:** „Heute“ shows seven follow-up items due for three people. Using **Nachhak-Texte für 3 Personen** you send three messages instead of seven and are done in two minutes.
- **Before the one-on-one:** Four items are waiting for Martina. You send her the text the day before so she brings the status along, and record "followed up" with a date after the one-on-one.
- **Weekly with team leads:** You delegated an item to the round „Weekly Führungskräfte“ (weekly with team leads) (`>Weekly`). The text starts with „Hallo zusammen,“ and is suitable for the round's Teams channel.
- **Formal:** For Max Beispiel, **Person bearbeiten** (edit person) has the form of address set to „Sie“. The text reads „Hallo Max Beispiel, … Geben Sie mir bitte kurz Bescheid …“.
- **The third time:** The history says „Nachgehakt (3. Mal)“. By now at the latest, the item belongs in the next one-on-one or on the agenda.

## Usual follow-up period per person

Some people deliver in two days, others need a week. Under **Personen → Person → Zahnrad → Übliche Nachhakfrist (Werktage)** (People → person → gear icon → usual follow-up period in working days) you set per person after how many working days you usually follow up (1 to 60). Empty means the app default of 3 working days.

The period applies wherever you delegate without your own date: shorthand `>Name`, delegating in the task detail, Kanban („Wartet auf“, waiting for), multi-select, triage, weekly planning, assigning to a colleague in the app, REST and MCP. The quick button on waiting tasks is labelled accordingly, e.g. **+5 WT**, and the suggestion in bulk follow-up also uses the person's period. Public holidays are not taken into account.

Example: Max Muster has 5 working days. `>Max Angebot nachfassen` (follow up on the offer) on a Friday gives a follow-up on the following Friday; `>Martina Muster …` without her own period gives the Wednesday after.

## Shorthand

Delegate as usual with `>Name`, for example `>Martina Lagebild SOC bis fr` (SOC situation report by Friday). With a date, that date is the follow-up date; without one, the person's usual period applies (default 3 working days). `>Max Bericht bis jf` follows up at the next Jour fixe with Max (see [notebook symbols](../notebook-symbols.md)). There is no separate shorthand for following up; that is done with the buttons.

## Settings

- Turn it on and off under **Einstellungen → Funktionen → Sammel-Nachhaken** (Settings → Features → bulk follow-up). When it is off, the buttons on „Heute“ and in the person detail disappear. The **+3 WT** (+3 working days, or the person's period) button on individual tasks stays.
- You set the usual follow-up period per person under **Personen → Person → Zahnrad**.
- You set the form of address (du or Sie) per person under **Personen → Person → Zahnrad** (People → person → gear icon).
- The sender is your display name under **Konto**.

## Via API and MCP

- REST:
  - `GET /api/nachhaken/{personId}/text` returns the text and the items. With `?vertrauliche=1` confidential tasks are included in the text, with `?faellig=1` only follow-ups due today.
  - `POST /api/nachhaken/{personId}` with `{"aufgaben": [IDs], "naechstes": "YYYY-MM-DD"}` records "followed up". Without `aufgaben` it applies to all items waiting for the person, without `naechstes` the person's usual period applies (default +3 working days).
  - The period itself: `nachhak_tage` (1–60 or `null`) in `POST /api/personen` and `PATCH /api/personen/{id}`, returned by `GET /api/personen`. Delegating via `PATCH /api/aufgaben/{id}` with `wartet_auf_id` and without `nachhaken` sets the follow-up date after this period if there is none yet.
- MCP:
  - `nachhaken_text` (read): with `person` for one person, without `person` for everyone with a follow-up due today.
  - `nachgehakt` (writes): records "followed up" and asks you first.
  - `personen` shows `nachhak_tage` per person, `person_anlegen` and `person_aendern` set it (`null` = default). `aufgabe_anlegen`, `aufgabe_aendern` and `aufgabe_zuweisen` use it when delegating without a date.
- Example for Claude: "Write me the follow-up texts for today" and then "Record a follow-up for Martina, next one on Friday."

## Privacy

- The text is generated in your browser or on the server from your tasks. Only the timestamp, the counter and the next date are stored on the task, plus the history entry, which, like all content, is encrypted with your key.
- Confidential tasks only appear in the text if you deliberately include them.
- API tokens without the „vertraulich“ (confidential) permission never get confidential tasks in the text, not even with `vertrauliche=1`. They only see how many there are. When recording, they skip confidential tasks. Anyone who explicitly names a confidential task gets error 403.
- If the task is assigned to a colleague in the app, they see the history entry „Nachgehakt (n. Mal)“ like any other history entry.
