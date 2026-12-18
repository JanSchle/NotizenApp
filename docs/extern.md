# Zugang für deine Tools

[English](en/extern.md) · **Deutsch**

Dein Gegenüber (z. B. deine Führungskraft) führt in der Aufgaben-App Aufgaben und Gesprächsthemen, an denen du beteiligt bist, und hat dir dafür einen **Schlüssel** gegeben. Damit holen deine eigenen Tools (ein Skript, dein Aufgabentool, dein Claude oder ein anderer MCP-Client) diese Aufgaben ab und melden zurück, was du erledigt hast.

Diese Anleitung gibt es nur über die Schnittstelle selbst, mit deinem Schlüssel:

```
curl -s -H "Authorization: Bearer pers_…" https://aufgaben.example.org/api/extern/doku
```

`?sprache=en` liefert die englische Fassung. Die Beschreibung der Schnittstelle (OpenAPI 3.1) steht unter `/api/extern/openapi.json`.

## Was du siehst

Aus allen Bereichen deines Gegenübers die Aufgaben, an denen du beteiligt bist:

| `bezug` | Bedeutung |
|---|---|
| `delegiert` | Die Aufgabe ist an dich delegiert: du bist dran. |
| `thema` | Ein Thema für euer nächstes Gespräch (1:1, Jour fixe, Runde). |
| `beteiligt` | Du bist an der Aufgabe eingetragen, erledigt wird sie von jemand anderem. |

Je Aufgabe: `id`, `titel`, `art` (`aufgabe` oder `thema`), `bezug`, `status`, `faellig`, bei Delegiertem `erwartet_bis`, `prio` (0 normal, 1 hoch, 2 sehr hoch), `unteraufgaben` (Titel und Status), `erstellt`, `geaendert`, `erledigt_am` und `kommentare`: das, was du selbst über diesen Zugang geschrieben hast. Die `notiz` nur, wenn dein Gegenüber Notizen für dich freigegeben hat.

**Status aus deiner Sicht:**

| `status` | Bedeutung |
|---|---|
| `offen` | Du bist dran oder es ist noch offen. Auch alles, was an dich delegiert ist (in der App deines Gegenübers heißt das „wartet“, weil er auf dich wartet). |
| `wartet` | Dein Gegenüber wartet auf jemand anderen. Auf wen, steht hier nicht. |
| `erledigt` | Erledigt. |
| `verworfen` | Entfällt. |

`erwartet_bis` ist bei an dich delegierten Aufgaben das Datum, bis zu dem dein Gegenüber eine Rückmeldung erwartet (sonst die Fälligkeit).

**Nicht sichtbar:** vertrauliche Aufgaben (auch nicht als Zahl), Notizen ohne Freigabe, Bereiche und Rollen deines Gegenübers, andere Personen, sein eigener Verlauf und Aufgaben, an denen du nicht beteiligt bist.

`GET /api/extern/ich` zeigt dazu, für wen der Schlüssel gilt, was er darf, wie viel offen ist und den nächsten Regeltermin mit deinem Gegenüber (nur Datum und Uhrzeit).

## Zurückmelden

Nur, wenn dein Schlüssel das Recht **schreiben** hat. Alles erscheint im Verlauf der Aufgabe als „Dein Name: …“, mit dem Namen des Schlüssels als Quelle.

| Aktion | Was passiert |
|---|---|
| **Erledigt melden** | Nur bei an dich delegierten Aufgaben und bei Themen. Optional mit Kommentar. Meist prüft dein Gegenüber das Ergebnis noch: Bis zur Abnahme liefert die Aufgabe `wartet_auf_abnahme: true` und bleibt offen; gibt er sie zurück, steht der Grund in seinem Verlauf und du kannst erneut melden. Ohne Abnahme wird sie gleich abgehakt (wiederkehrende legen die nächste an). |
| **Kommentieren** | Ein Eintrag im Verlauf. |
| **Rückfrage** | Kommentar mit `rueckfrage: true`. Die Aufgabe erscheint zusätzlich auf dem Bildschirm „Heute“ deines Gegenübers. |
| **Neues Datum vorschlagen** | Ändert die Fälligkeit **nicht**. Der Vorschlag steht im Verlauf und die Aufgabe erscheint auf „Heute“; dein Gegenüber entscheidet. |
| **Thema anlegen** | Neues Thema für euer nächstes Gespräch. |

Grenzen: Kommentare höchstens 2000 Zeichen, Titel höchstens 300, höchstens 100 Schreibvorgänge pro Stunde und 120 Anfragen pro Minute je Schlüssel.

## REST

Alle Anfragen mit `Authorization: Bearer pers_…`. Antworten sind JSON, Fehler `{"fehler": "…"}`.

| Methode und Pfad | Zweck |
|---|---|
| `GET /api/extern/ich` | Wer bin ich, Rechte, Anzahl, nächster Regeltermin |
| `GET /api/extern/aufgaben?status=offen\|erledigt\|alle&seit=…` | Deine Aufgaben (Standard `offen`); `seit` (z. B. `2027-01-15` oder `2027-01-15T08:00:00Z`) liefert nur seitdem geänderte oder neue |
| `GET /api/extern/aufgaben/{id}` | Eine Aufgabe |
| `POST /api/extern/aufgaben/{id}/erledigt` | Erledigt melden, optional `{"kommentar": "…"}` |
| `POST /api/extern/aufgaben/{id}/kommentar` | `{"text": "…", "rueckfrage": false}` |
| `POST /api/extern/aufgaben/{id}/datum` | `{"datum": "2027-01-31", "kommentar": "…"}` |
| `POST /api/extern/themen` | `{"titel": "…", "beschreibung": "…"}` |
| `GET /api/extern/vorhaben` | Vorhaben, in die dich der Benutzer eingebunden hat |
| `GET /api/extern/vorhaben/{id}` | Ein Vorhaben mit Meilensteinen, Aufgaben (`ich_zustaendig`, `wartet_auf_abnahme`), Beteiligten und den letzten 20 Verlaufseinträgen |
| `POST /api/extern/vorhaben/{id}/aufgaben` | `{"kurzschrift": ">Max Freigabe einholen bis fr !"}` oder `{"titel": "…"}`; ohne `>Name` bist du zuständig |
| `POST /api/extern/vorhaben/{id}/aufgaben/{aid}/erledigt` | Deine Aufgabe im Vorhaben erledigt melden, optional `{"kommentar": "…"}` |
| `POST /api/extern/vorhaben/{id}/kommentar` | `{"text": "…", "aufgabe": 7}` (Aufgabe optional) |
| `GET /api/extern/doku` | Diese Anleitung (Markdown) |
| `GET /api/extern/openapi.json` | Beschreibung der Schnittstelle |

Beispiele:

```
curl -s -H "Authorization: Bearer pers_…" "https://aufgaben.example.org/api/extern/aufgaben?status=offen"

curl -s -X POST -H "Authorization: Bearer pers_…" -H "Content-Type: application/json" \
  -d '{"kommentar":"liegt im Teams-Ordner"}' https://aufgaben.example.org/api/extern/aufgaben/42/erledigt
```

Statuscodes: 401 Schlüssel fehlt, ungültig, abgelaufen oder widerrufen · 403 Recht fehlt oder Zugang beim Gegenüber ausgeschaltet · 404 gibt es für dich nicht · 409 schon erledigt · 429 zu viele Anfragen.

## MCP (z. B. Claude)

Der MCP-Server für dich läuft unter `/roboter/extern` (Streamable HTTP, nur POST) mit demselben Schlüssel. Claude Code:

```
claude mcp add --transport http aufgaben-extern https://aufgaben.example.org/roboter/extern --header "Authorization: Bearer pers_…"
```

Andere Clients, als JSON-Konfiguration:

```json
{
  "mcpServers": {
    "aufgaben-extern": {
      "type": "http",
      "url": "https://aufgaben.example.org/roboter/extern",
      "headers": { "Authorization": "Bearer pers_…" }
    }
  }
}
```

Werkzeuge: `meine_aufgaben`, `aufgabe_details`, `meine_vorhaben`, `anleitung` und mit Recht schreiben `erledigt_melden`, `kommentieren`, `datum_vorschlagen`, `thema_anlegen`, `vorhaben_aufgabe_erledigt`, `vorhaben_kommentieren`, `vorhaben_aufgabe_anlegen`.

**Vorhaben:** Bindet dich dein Gegenüber in ein gemeinsames Vorhaben ein, siehst du es unter `meine_vorhaben` bzw. `GET /api/extern/vorhaben`. Neue Aufgaben legst du mit derselben Kurzschrift an wie in der App: `>Name` macht jemanden zuständig, `bis fr`, `15.1.` oder `kw3` setzen die Fälligkeit, `!` und `!!` die Priorität.

## Sicherheit

- Der Schlüssel ist ein zufälliger 256-Bit-Wert. Er wird nur beim Anlegen einmal angezeigt; auf dem Server liegt nur sein SHA-256-Hash. Gegen Angriffe mit Quantencomputern ist das ausreichend.
- Behandle ihn wie ein Passwort: nicht in Repositories, Tickets oder Chats ablegen. Wer ihn hat, sieht deine Aufgaben bei deinem Gegenüber.
- Die Verbindung läuft über HTTPS. Am Reverse Proxy ist das zurzeit klassisches TLS ohne Post-Quanten-Schlüsselaustausch (eine bewusste, dokumentierte Ausnahme des Betreibers).
- Der Betreiber des Servers kann die Daten technisch einsehen.
- Dein Gegenüber sieht, wann der Schlüssel zuletzt benutzt wurde, und kann ihn jederzeit widerrufen. Ein Passwortwechsel deines Gegenübers widerruft ihn ebenfalls; dann bekommst du einen neuen.
