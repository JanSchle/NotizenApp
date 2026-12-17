# Privacy: my data and retention periods

[Deutsch](../../funktionen/datenschutz.md) · **English**

## Why

The app stores a lot of personal information: tasks with their history, meeting minutes, personnel files, goal cards. So that none of this lingers forever and you always know what is stored, there are three things:

- **Data export** (Datenauskunft): all your data decrypted as a zip file to download.
- **Delete account** (Konto löschen): delete your own account with all its data without having to ask the admin.
- **Retention periods** (Löschfristen): the app deletes old data by itself after fixed periods. 30 days in advance you see what is affected and can postpone individual items.

This feature is always on.

## How it works, step by step

### Download your data

1. Open **Konto** (Account) and scroll to **Meine Daten** (My data).
2. Tap **Datenauskunft herunterladen** (Download data export).
3. Enter your **password** to confirm and tap **Herunterladen** (Download).
4. You get a zip file, e.g. `datenauskunft-martina-2026-12-17.zip`, containing two files:
   - `daten.md`: readable, with account, tasks and their history, people, meeting minutes, personnel file, goal cards (overview), decisions, regular meetings, projects, API access and security log.
   - `daten.json`: everything, complete and machine-readable, including settings, dashboards and the content of goal cards.

The file contains everything in **plain text**, including confidential tasks. Keep it somewhere safe and delete it when you no longer need it. The download is recorded in your sign-in history (Konto → Anmeldeverlauf).

Not included: content of other accounts (not even their copy of a task you assigned to them), secrets such as the password hash, the two-factor secret and API tokens in plain text, and the server backups.

### Delete your account

1. Open **Konto → Meine Daten** and tap **Konto löschen …** (Delete account).
2. Read what will be deleted (see below).
3. Enter your **password**, the current **code from your authenticator app** and, to confirm, your **user name**.
4. Tap **Konto endgültig löschen** (Delete account permanently). You are signed out.

What happens:

- All your tasks with their history, people, meeting minutes, personnel files, goal cards, decisions, regular meetings, dashboards, settings, API access and sessions are deleted immediately.
- **Shared projects** (Vorhaben) pass to another member (the one who has been a member longest); without other members they are deleted. Running assignments with colleagues are ended.
- The **admins get an email** that the account was deleted, with user name and time, without any content.
- Entries in the **security log** (sign-ins etc.) stay until their retention period ends (default 180 days), so the admin can trace misuse.
- **Server backups** are kept for 14 days. Until then your data is still in them, afterwards it is gone there too.

This cannot be undone. Download the data export first if you need it. The last active admin cannot delete themselves; they first make someone else an admin.

### Retention periods

The admin sets the periods for all accounts (Verwaltung → Datenschutz, i.e. Administration → Privacy). The suggestions:

| Data | Period | counted from |
|---|---|---|
| Completed and discarded tasks | 2 years | completion or discarding |
| Meeting minutes | 2 years | the meeting |
| Decisions | never (adjustable) | the date of the decision |
| Goal cards | 3 years | end of the goal period |
| Personnel file of a person | 3 years | setting the person inactive |
| Security log | 180 days | the event |

Your current periods are shown under **Konto → Meine Daten**.

**Advance warning:** 30 days in advance, **Heute** (Today) shows the section **Wird gelöscht** (Will be deleted), grouped by type with count and date. Tapping opens the list (titles of confidential tasks are not shown). If your email reminder is on (Konto → Erinnerungen per E-Mail), you also get an email as soon as new items enter the warning period. The email only contains counts and dates, no titles.

**Postpone:** Next to each item there is **Aufschieben** (Postpone). With a reason (e.g. "warranty still running") the deletion date moves by one year. The postponement is recorded in your sign-in history and, for tasks, also in the task's history. You can postpone more than once.

**Deletion:** Once a day (from 6 a.m.) the app deletes what is due. For tasks: a task with sub-tasks is only deleted when all its sub-tasks are due as well. If a sub-task is still open, the whole task stays. A deleted task takes its history, its people and its dependencies with it. For the personnel file, the entries are deleted; the person stays.

**Inactive person:** When you set a person inactive (Personen → person → Bearbeiten → Als inaktiv markieren), the app tells you right away when their personnel file and goal cards will be deleted. If you reactivate them, the personnel file period starts again the next time they are set inactive.

## Examples

- Martina has left the company. You set her inactive; the app reports "Gelöscht werden: Personalakte am 17.12.2029, Zielkarten am 31.12.2028" (to be deleted: personnel file on …, goal cards on …).
- Today shows "Wird gelöscht · Erledigte und verworfene Aufgaben · 4 · ab 03.01.2027". One of them is a quote to Beispiel GmbH with a warranty still running: **Aufschieben**, reason "warranty until 2028".
- You change employer: first **download the data export**, then **delete the account**.

## Settings

- **Retention periods:** admin only, under Verwaltung → Datenschutz (per type in months, 6 to 240, or "nie löschen", never delete). There the admin also sees how many items are due in the next 30 days in how many accounts, as numbers only. If the admin shortens a period, the next daily run deletes whatever is then due, without the 30-day warning.
- **Warning email:** follows your email reminder setting (Konto → Erinnerungen per E-Mail).

## Via API and MCP

- `GET /api/datenschutz/vorschau`: what will be deleted in the next 30 days (right *lesen*; without the right *vertraulich* no titles of meetings, goal cards, personnel files and decisions).
- `GET /api/personen/{id}/loeschdaten`: deletion dates of a person's personnel file and goal cards.
- `POST /api/datenschutz/aufschieben` with `art`, `id` and `grund`: only from a signed-in session.
- Data export and account deletion are **only available in the app**, never with an API token.

## Privacy and cryptography, honestly

- **Encryption:** The data export is built on the server from the encrypted data (AES-256-GCM) and reaches you over the HTTPS connection. The zip file itself is not encrypted.
- **Transport:** If the reverse proxy cannot do post-quantum key exchange (ML-KEM) yet, this TLS is classical, a known exception (see API and MCP server).
- **Confirmation:** data export only with your password, account deletion with password and two-factor code (TOTP, symmetric). After several failed attempts the app waits before checking again.
- **Postponement reason:** stored encrypted.
- **Backups:** deleted data remains in the daily server backups for up to 14 days. Your own backup (Sicherung und Wiederherstellung) is yours to keep; anything you restore comes back with its old date and becomes due again in the next run.
- **Legal framework:** The periods are suggestions, not legal advice. They should be agreed with the data protection officer and the works council.
