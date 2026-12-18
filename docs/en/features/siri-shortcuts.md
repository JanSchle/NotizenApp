# Siri and Shortcuts

[Deutsch](../../funktionen/schnellerfassung.md) · **English**

## Why

A task occurs to you in the car, in the corridor or while reading an email. With a shortcut you say "Hey Siri, Aufgabe notieren" (note a task), speak the text and Siri answers „Notiert: …“ (noted: …). From the share menu you send an email or a selected text directly to the app as a task. You don't have to open the app for this.

The text is read as **shorthand**, just like in the app's quick entry: `>Name` delegates, `+Name` becomes a meeting topic, `!` makes it important, a date becomes the due date.

## How it works, step by step

The instructions are also in the app under **Konto → Siri und Kurzbefehle** (Account → Siri and Shortcuts), with the address to copy.

### 1. Create an API access

1. In the app, **Einstellungen → API-Zugänge → Neuen API-Zugang anlegen** (Settings → API accesses → create new API access).
2. Name, e.g. „Kurzbefehl iPhone“ (iPhone shortcut). Permissions: **Lesen** (read, always included) and **Schreiben** (write). *Vertraulich* (confidential) is not needed.
3. Choose a validity period, e.g. 1 year, and tap **Anlegen** (create).
4. Copy the token. It is shown only this once. Below the token, the address and header for the shortcut are shown for copying.

Two-factor sign-in must be set up for this; without it, no API accesses can be created.

### 2. Create a shortcut (Shortcuts app)

1. Open the **Kurzbefehle** (Shortcuts) app and tap **+** at the top right.
2. Tap **Aktion hinzufügen** (Add Action), search for **„Diktierten Text“** (Dictate Text) and add it. Language: German. If you prefer typing, use **„Nach Eingabe fragen“** (Ask for Input) instead (input type *Text*, question e.g. „Was soll ich notieren?“, "What should I note?").

### 3. "Get Contents of URL"

1. Add the **„Inhalte von URL abrufen“** (Get Contents of URL) action.
2. Tap **URL** and enter the address from the app: `https://aufgaben.example.org/api/schnell` (with your own address).
3. Tap the arrow or **Mehr anzeigen** (Show More):
   - **Methode** (Method): POST
   - **Header** (Headers): two entries
     - key `Authorization`, value `Bearer ` followed by your token (with a space after *Bearer*)
     - key `Accept`, value `text/plain` (then only the response sentence comes back)
   - **Anfragetext** (Request Body): JSON
     - add a field, type *Text*, key `text`, value: the variable **Diktierter Text** (Dictated Text) (or **Eingegebener Text** (Provided Input))
     - optionally a field `rolle` (type *Text*), e.g. `S`, if this shortcut should always write into a particular role

### 4. "Speak result"

1. Add the **„Text sprechen“** (Speak Text) action (in some versions „Ergebnis sprechen“).
2. As text, choose the variable **Inhalte von URL** (Contents of URL). Siri then reads out, for example, „Notiert: Angebot prüfen, fällig am 18.12.“ (noted: review offer, due on 18 Dec). If something goes wrong, the sentence starts with „Nicht notiert: …“ (not noted: …) and gives the reason.

### 5. Name and Siri

1. Tap the name at the top and call the shortcut **„Aufgabe notieren“**.
2. Done. From now on: "Hey Siri, Aufgabe notieren". Siri asks for the text, you speak, Siri confirms.

### 6. Share menu (mail, text)

1. Open the shortcut's details (the **i** icon or the settings at the bottom).
2. Turn on **Im Share-Sheet anzeigen** (Show in Share Sheet) and choose **Text** and **Mail** as input (in some versions „Artikel“ (Articles) or „Rich Text“).
3. In the `text` field, replace the variable „Diktierter Text“ with **Kurzbefehleingabe** (Shortcut Input). For both (Siri and sharing), the easiest is to create two shortcuts: „Aufgabe notieren“ (dictation) and „Als Aufgabe“ (as task, sharing).
4. In Mail: open the email → Share or the arrow → **Als Aufgabe**. The first line (usually the subject) becomes the title, the rest the note. If the first line is very long, the title is shortened and the whole line is also put into the note.

### On the Mac

The Shortcuts app also exists on the Mac (from macOS 12). Shortcuts you create on the iPhone appear there automatically via iCloud. You can trigger them via Siri, the menu bar, a keyboard shortcut of your own (shortcut details → „Tastaturkurzbefehl hinzufügen“ (Add Keyboard Shortcut)) or the share menu, e.g. in Mail.

## Examples

| You say or share | Result |
|---|---|
| „Firewall-Regeln prüfen bis Freitag“ (check firewall rules by Friday) | task due on Friday, in your default role |
| „S Patchstand Webserver prüfen“ (check web server patch level) | role S, because the letter is at the beginning |
| `>Max Angebot Pentest nachfassen` (follow up on pentest offer, typed) | delegated to Max, follow-up after his usual period (default three working days) |
| `+Martina Weiterbildung besprechen` (discuss further training, typed) | meeting topic for the next one-on-one with Martina |
| a shared email „WG: Prüfbericht Rechenzentrum“ (Fwd: data centre audit report) | title „WG: Prüfbericht Rechenzentrum“, email body as the note |

Characters like `>` and `+` are awkward to dictate. For delegations, „Nach Eingabe fragen“ works better. Unknown names after `>`, `+` or `@` are created as new people by the app, just as when entering in the app. A full stop at the end of the dictation is dropped.

## Settings

- **Turn on and off:** **Einstellungen → Funktionen → Siri und Kurzbefehle** (Settings → Features → Siri and Shortcuts). When it is off, the app no longer accepts anything via the shortcut and replies „Nicht notiert: Siri und Kurzbefehle sind ausgeschaltet …“ (not noted: Siri and Shortcuts are turned off …). The instructions under **Konto** disappear.
- **Default role:** under **Konto → Siri und Kurzbefehle → Rolle, wenn du keine nennst** (role if you don't name one). Order: role letter at the start of the text, then the `rolle` field in the shortcut, then the role of the person named (e.g. employee → HR), then the default role, otherwise your first role.
- **Revoke access:** If you lose your iPhone, revoke the access under **Einstellungen → API-Zugänge**. The shortcut then stops working.

## Via API and MCP

`POST /api/schnell` with an API token (permission **schreiben** (write)) or from the signed-in app.

- Body JSON `{"text": "…", "rolle": "S"}` (`rolle` optional), `text/plain` (just the text) or a form with the field `text`.
- Response `201` with `{"ok": true, "id": 123, "titel": "…", "rolle": "S", "antwort": "Notiert: …"}`, plus `neue_personen` for new people.
- With `Accept: text/plain` only the sentence comes back, also for errors („Nicht notiert: …“).
- `403` if the access has no *schreiben* permission or the feature is turned off.

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Accept: text/plain" \
  -d '{"text":"S Backup-Bericht prüfen bis fr"}' https://aufgaben.example.org/api/schnell
```

There is no dedicated MCP tool for this: `aufgabe_anlegen` understands the same shorthand (field `kurzschrift`).

## Privacy and cryptography, honestly

- **The token is inside the shortcut.** Anyone who has the shortcut including the token can create and read tasks in your name (the *lesen* (read) permission is always included), but cannot see confidential tasks if you don't grant *vertraulich*. Don't share the shortcut; if you do, remove the token first.
- **iCloud:** Shortcuts are synced between your devices via iCloud, and so is the token. According to Apple, this is only end-to-end encrypted with "Advanced Data Protection for iCloud" turned on; otherwise Apple technically has access.
- **Siri:** Depending on the device and settings, dictation is processed on the device or by Apple. Don't dictate confidential content if you don't want that.
- **Transport:** The shortcut talks to the app over HTTPS, exactly like the app itself. If the reverse proxy cannot yet do post-quantum key exchange (ML-KEM), this TLS is classical, a known exception. The token itself is a 256-bit random value without a signature; the server stores only its SHA-256 hash.
- **Stored:** Title and note are encrypted with your data key (AES-256-GCM) like all tasks. As the task's origin, the app records „api“.
