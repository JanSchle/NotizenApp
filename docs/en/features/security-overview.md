# Security overview (for admins)

[Deutsch](../../funktionen/sicherheit.md) · **English**

## Why

As an admin you want to see without detective work whether the accounts are in good shape: does everyone use two-factor sign-in, is someone running out of recovery codes, is an old API access lying around, is someone guessing passwords? The overview shows this per account at a glance, and the app emails you when something unusual happens.

Users' content (tasks, people, goal cards) is never visible here, and neither are passwords or tokens.

## How it works, step by step

1. Open **Verwaltung** (administration) and confirm with the code from the authenticator app.
2. Tap the **Sicherheit** (security) tab.
3. At the top are the **hints**, for example:
   - „Lena (lena): no sign-in for 90 days“: lock the account if it is no longer needed.
   - „Max (max): API access ‚Laptop alt‘ unused for 90 days“: Max can revoke it under **Konto** (account).
   - „Martina (martina): only 2 recovery codes left“: new codes are available under **Konto**.
   - „Admin without email address“: receives no security emails; add an address under **Benutzer** (users).
4. Below that, per account (as cards on the iPhone):
   - two-factor on or off and the number of remaining recovery codes
   - last sign-in
   - failed attempts (wrong password or wrong code) in the last 24 hours and 7 days, plus lockouts caused by failed attempts
   - active sessions (signed-in devices)
   - API accesses with name, rights, created, last used and expiry
   - open invitation or open password link
5. At the bottom you switch the **emails to the admins** on or off.

## Emails to the admins

All admins with an email address receive the emails, provided sending is set up under **Verwaltung → E-Mail**. The app checks every 10 minutes.

- **Lockouts and failed attempts:** an account or IP address was temporarily locked because of failed attempts, or there were more than 10 failed attempts within one hour. At most one email per hour per account or IP address.
- **Account changes:** admin right granted or revoked, backup restored, account deleted by an admin. When users delete their own account, the admins always receive a separate email right away (see data protection).
- **Weekly report:** Mondays from 7 am: sign-ins and failed attempts of the last 7 days, lockouts and the hints from above.

New API accesses do not trigger an email; they appear in the log and in the overview.

## Examples

- **Someone is guessing passwords:** Monday night, 23 failed attempts for „max“ from an unknown IP address. You receive „Sicherheit: Sperre nach Fehlversuchen“ (lockout after failed attempts). The **Protokoll** (log) tab shows the entries; Max changes his password as a precaution.
- **Tidying up:** the weekly report lists „API access ‚Claude Test‘ unused for 90 days“. You talk to the person and they revoke it.
- **Two admins:** Lena grants Max the admin right. You receive „Admin-Recht für ‚max‘ vergeben durch ‚lena‘“ (admin right granted) and are in the loop.

## What is logged

New in the security log: lockout caused by failed attempts, export (CSV, Markdown, JSON) and data access request. API accesses remember when they were last used, written at most once per hour.

## Settings

- **Emails:** at the bottom of the **Sicherheit** tab, one switch per kind (default: all on).
- **Log retention:** **Verwaltung → Einstellungen** (default 180 days). Failed attempts and hints only count what is still in the log.

## Via API and MCP

Interface only: the routes `GET /api/admin/sicherheit` and `PUT /api/admin/sicherheit/alarme` only work from an admin session with a fresh confirmation, never with an API token and not via MCP.
