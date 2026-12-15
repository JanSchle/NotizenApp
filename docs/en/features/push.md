# Notifications on the iPhone

[Deutsch](../../funktionen/push.md) · **English**

## Why

The app gets in touch by itself, without you opening it:

- **once in the morning**, if something is overdue, due today or needs a follow-up today, e.g. „3 Punkte heute: 1 überfällig, 2 nachhaken“ (3 items today: 1 overdue, 2 follow-ups)
- **promptly** (within about 10 minutes) when a colleague assigns you a task in the app, e.g. „Neue Aufgabe von Max zugewiesen“ (new task assigned by Max)

Tapping the notification opens the app on **Heute** (Today). The notification only contains numbers (and, for assignments, the colleague's name), never the title of a task.

## How it works, step by step

### iPhone and iPad (from iOS or iPadOS 16.4)

Apple only allows notifications for web apps that are on the home screen.

1. Open the app in **Safari** and sign in.
2. Tap **Teilen** (Share, the square with an arrow) → **Zum Home-Bildschirm** (Add to Home Screen) → **Hinzufügen** (Add).
3. From now on, open the app via the icon on the home screen (not via Safari).
4. Tap the gear icon at the top right (**Einstellungen**, Settings) and scroll to **Mitteilungen auf diesem Gerät** (notifications on this device).
5. Tap **Auf diesem Gerät einschalten** (turn on for this device). iOS asks whether the app may send notifications: **Erlauben** (Allow).
6. Tap **Test senden** (send test). After a few seconds, „Test: Mitteilungen kommen an.“ (test: notifications are arriving) appears.
7. Set the time of the **Morgen-Mitteilung** (morning notification) (default 07:30).

### Mac and other devices

Safari (from macOS 13), Chrome, Edge and Firefox can also receive notifications. Steps 4 to 7 as above; the browser asks for permission. You turn on each device separately; the test goes to all devices that are turned on.

### Turning it off

- On this device only: **Einstellungen → Mitteilungen auf diesem Gerät → Ausschalten** (turn off).
- Everywhere: turn off **Einstellungen → Funktionen → Mitteilungen auf dem iPhone** (Settings → Features → notifications on the iPhone).
- Or in iOS: **Settings → Notifications → Aufgaben**.

### If nothing arrives

- „App nicht auf dem Home-Bildschirm“ (app not on the home screen): see steps 2 and 3.
- „Mitteilungen sind verweigert“ (notifications are denied): allow them in iOS under **Settings → Notifications → Aufgaben**, on the Mac under **System Settings → Notifications** or in the browser's website settings.
- Focus or "Do Not Disturb" holds notifications back.
- Turning it off and on again creates the subscription anew. If a push service reports a subscription as invalid, the app deletes it by itself.
- If you are signed out of the app, you only get „Aufgaben: Neues für dich“ (Aufgaben: something new for you) without numbers.

## Examples

- 07:30, two tasks overdue, one due today: „3 Punkte heute: 2 überfällig, 1 heute fällig“ (3 items today: 2 overdue, 1 due today).
- 10:12, Max assigns you a task in the app: „Neue Aufgabe von Max zugewiesen“. You accept or decline it under Heute.
- Nothing pending: no notification in the morning.
- You set the time to 06:45 because you commute early. The notification then arrives between 06:45 and 06:55 (the app checks every 10 minutes). If the server was not reachable at that time, the app catches up for up to three hours later, but not after that.

## Settings

- **Turn on and off:** **Einstellungen → Funktionen → Mitteilungen auf dem iPhone**. When it is off, the server no longer sends anything, and the section in the settings disappears. Your devices' subscriptions stay stored until you turn them off on the device.
- **Time:** **Einstellungen → Mitteilungen auf diesem Gerät → Morgen-Mitteilung um** (morning notification at) (applies to all devices, Berlin time).
- At most ten devices per account; an eleventh replaces the oldest.

## Via API and MCP

Push is tied to a device and the signed-in app. All routes work only from the session, not with an API token:

| Method and path | Purpose |
|---|---|
| `GET /api/push/schluessel` | public VAPID key for `pushManager.subscribe` |
| `GET /api/push/status` | devices turned on and the time |
| `POST /api/push/abo` | save a subscription: `{"endpoint": "…", "geraet": "iPhone"}` |
| `DELETE /api/push/abo` | delete a subscription: `{"endpoint": "…"}` |
| `POST /api/push/test` | test to all of your own devices |
| `GET /api/push/inhalt` | content of the notification (fetched by the service worker) |

The time is the setting `alltag:push_zeit` (`HH:MM`), readable and changeable via `GET`/`PUT /api/einstellungen/alltag:push_zeit`. There is no MCP tool.

## Privacy and cryptography, honestly

Push is a **deliberately accepted exception** to the rule "only quantum-safe methods". Without the manufacturers' push services there are no notifications on the iPhone, and these services do not offer quantum-safe methods today.

- **The route:** The server sends a signal to the manufacturer's push service: Apple (iPhone, iPad, Safari on the Mac), Google (Chrome, Android), Microsoft (Edge on Windows) or Mozilla (Firefox). The service delivers it to your device. So the manufacturer learns that, and when, the app notifies you of something.
- **No content at the manufacturer:** The signal is empty. That is why there is also no content encryption according to RFC 8291 (that would use ECDH on P-256, which is not quantum-safe either). Only your device fetches the numbers over the app's own connection (`GET /api/push/inhalt`, with your sign-in) and displays them. Task titles never leave the server in the process, not even towards your device, let alone to the manufacturer.
- **Authentication with the push service (VAPID):** The server identifies itself with an ES256 signature (ECDSA on P-256, RFC 8292). This is **not quantum-safe**. An attacker with a large quantum computer could compute the key from its public part and, if they also knew your device's secret subscription address, send empty signals themselves; in the worst case you would then get „Aufgaben: Neues für dich“ or your current status over your own connection. They could not get at any content this way. The private key is stored in the database encrypted with the server's master key (AES-256-GCM), like the SMTP password.
- **Connection to the push service:** The server first offers the hybrid post-quantum key exchange `X25519MLKEM768`, with classical methods only as a fallback, because the services would otherwise not be reachable. Which method was negotiated is written to the server log. With Apple it is probably still classical, so **not quantum-safe**; but only the empty signal and the VAPID signature are transmitted there. The push services' certificates are signed classically (RSA or ECDSA).
- **Your connection to the app:** Fetching the numbers runs over the app's HTTPS, like the app itself. If the reverse proxy cannot do ML-KEM yet, this TLS is classical, a known exception.
- **Stored:** Per device, the subscription address (encrypted with your data key), its SHA-256 hash, a device name such as „iPhone“, the time of the last delivery and an error counter. The app does not store the subscription's keys for content encryption, because it does not send any content. The subscriptions are not part of the backup; after a restore you turn notifications on again on each device.
- **On the lock screen** the notification is shown with its numbers. If you don't want that, set the preview for the app in iOS to "When Unlocked".
