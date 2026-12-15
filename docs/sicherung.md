# Sicherung und Wiederherstellung

Es gibt zwei Arten von Sicherungen. Sie ergänzen sich:

| | Datenbanksicherung auf dem Server | Benutzersicherung auf dem Mac |
|---|---|---|
| Was | ganze Datenbank, alle Benutzer | alle Daten **eines** Benutzers |
| Wo | `data/backups/` auf dem Server (z. B. `/opt/aufgaben/data/backups/`) | `~/Aufgaben-Sicherungen` auf dem Mac |
| Wann | täglich (Server-Wartung), 14 Tage | nach jedem Tagesabschluss in der App, zusätzlich manuell; die neuesten 60 |
| Wofür | Verlust oder Beschädigung der Datenbank | Fehlbedienung, versehentlich Gelöschtes, älteren Stand zurückholen; Kopie außerhalb des Servers |
| Lesbar mit | Hauptschlüssel | Hauptschlüssel **und** Datenbankeintrag des Benutzers, nur über den Server |

Dieses Dokument beschreibt die Benutzersicherung. Die Schnittstelle steht auch in [api.md](api.md) und in der OpenAPI-Beschreibung (`/api/openapi.json`).

## Inhalt und Verschlüsselung

- **Enthalten:** alle Aufgaben (offen, delegiert, erledigt, verworfen, auch vertrauliche), der Verlauf, die Personen und die Einstellungen (Wochenziele, Tagesabschluss, Wochenrückblick).
- **Nicht enthalten:** Benutzerkonto, Passwort, Zwei-Faktor-Geheimnis, API-Zugänge, Sitzungen. Ebenso wenig Verknüpfungen von Personen mit App-Benutzern (Kollegen) und Zuweisungen, weil sie auch andere Konten betreffen. Beim Einspielen werden sie für dieses Konto gelöst: Ausgehende Zuweisungen werden zurückgezogen, angenommene eingehende enden mit einem Hinweis beim Absender, die Aufgaben selbst bleiben. Verknüpfungen lassen sich danach im Personen-Detail neu setzen.
- **Doppelt verschlüsselt:**
  - Die Datensätze liegen in der Datei so wie in der Datenbank, die Inhaltsfelder sind also schon einzeln verschlüsselt.
  - Die Datei ist als Ganzes zusätzlich mit dem Datenschlüssel des Benutzers verschlüsselt: AES-256-GCM, symmetrisch, 256 Bit. Grover halbiert die Sicherheit nur auf 128 Bit, das Verfahren gilt damit als quantensicher.
- **Gebunden an Benutzer und Zeitpunkt:** Benutzer-ID und Erstellungszeitpunkt gehen als zusätzliche authentifizierte Daten (AAD) in die Verschlüsselung ein. Folgen:
  - Eine Sicherung lässt sich nur für denselben Benutzer einspielen.
  - Jede Veränderung an Inhalt oder Zeitpunkt fällt beim Prüfen auf.
  - Eine Sicherung aus einer neueren Version der App (höhere Datenbank-Migration) wird abgelehnt, bis der Server aktualisiert ist.
- **Im Klartext** stehen in der Datei nur Format, Version, Zeitpunkt, Benutzername und die Anzahl der Datensätze.

```json
{ "format": "aufgaben-sicherung", "version": 1, "schema": 3, "erstellt": "2026-12-13T17:42:10.123Z",
  "benutzer": "max", "anzahl": { "aufgaben": 412, "eintraege": 880, "personen": 37, "einstellungen": 64 },
  "daten": "v1:…" }
```

### Grenze: lesbar nur über den Server

Der Datenschlüssel verlässt den Server nie. Er liegt nur verpackt mit dem Hauptschlüssel in der Datenbank. Eine Sicherung lässt sich deshalb nur auf diesem Server lesen und einspielen: mit dem Hauptschlüssel (z. B. `/opt/aufgaben/secrets/master_key`) und dem Datenbankeintrag des Benutzers.

- Sie schützt gegen Fehlbedienung und Datenverlust **in** der App.
- Sie schützt **nicht** gegen den Verlust des Servers samt Hauptschlüssel und Datenbank. Dafür bleiben nötig: die täglichen Datenbanksicherungen auf dem Server und der getrennt aufbewahrte Hauptschlüssel (README, Abschnitt Betrieb).
- Vorteil: Eine Sicherung, die auf dem Mac oder in einer Mac-Sicherung (Time Machine, iCloud) landet, gibt ohne Server und Hauptschlüssel nichts preis.

## Ablage auf dem Mac

- Ordner `~/Aufgaben-Sicherungen` (Rechte `0700`), anderer Ort mit `AUFGABEN_SICHERUNG_DIR`.
- Dateien mit Rechten `0600`, Name `aufgaben-<benutzer>-<JJJJ-MM-TT-hh-mm-ss>[-anlass].sicherung.json`. Anlass ist leer (manuell), `tagesabschluss` oder `vor-einspielen`.
- Es bleiben die neuesten 60 Dateien (`AUFGABEN_SICHERUNG_BEHALTEN`), ältere werden beim nächsten Sichern gelöscht.
- Dateien werden erst unter einem Zwischennamen vollständig geschrieben und dann umbenannt. Eine abgebrochene Übertragung hinterlässt keine halbe Sicherung.
- `.auto-status.json` im Ordner merkt sich, für welchen Tagesabschluss schon gesichert wurde.

## Automatisch nach dem Tagesabschluss

Der Tagesabschluss findet in der App statt, im Browser oder auf dem iPhone. Mit „Feierabend“ vermerkt die App ihn auf dem Server (`tagesabschluss:<datum>`). Ein Hintergrunddienst auf dem Mac holt daraufhin die Sicherung ab:

1. launchd startet alle 30 Minuten und beim Anmelden `sicherung.ts auto` (Dienst `local.aufgaben.sicherung`).
2. Der Dienst liest den Token aus dem Schlüsselbund. Ohne Token endet er sofort, ohne eine Verbindung aufzubauen.
3. Über die eingerichtete Verbindung (HTTPS zur Web-Adresse) fragt er, ob heute oder gestern ein neuer Tagesabschluss vermerkt ist.
4. Wenn ja und dafür noch keine Sicherung abgeholt wurde: genau eine Sicherung holen (`…-tagesabschluss.sicherung.json`). Ein zweiter Tagesabschluss am selben Tag löst eine weitere aus.
5. War der Mac zum Zeitpunkt des Tagesabschlusses aus oder zugeklappt, holt der Dienst die Sicherung beim nächsten Lauf nach (bis zum Folgetag).

Die App zeigt im letzten Schritt des Tagesabschlusses, wann zuletzt eine Sicherung abgeholt wurde und von welchem Zugang.

### Dienst verwalten

Mit dem Claude-Code-Plugin steht die Verbindung schon in der Einrichtung; der Befehl heißt dann `node <Plugin>/mcp/sicherung.ts …` bzw. `/aufgaben:sicherung`. Ohne Plugin, aus dem Repository, die Verbindung einmal je Terminal setzen:

```bash
export AUFGABEN_URL=https://aufgaben.example.org
```

Kann der Reverse Proxy noch kein ML-KEM, kommt nach ausdrücklicher Entscheidung `AUFGABEN_KLASSISCHES_TLS=1` dazu.

```bash
node mcp/sicherung.ts dienst-einrichten
```

```bash
node mcp/sicherung.ts dienst-status
```

```bash
node mcp/sicherung.ts dienst-entfernen
```

- `dienst-einrichten` kopiert `mcp/` nach `~/Library/Application Support/Aufgaben/mcp/` und schreibt `~/Library/LaunchAgents/local.aufgaben.sicherung.plist`. Die Kopie ist nötig, weil macOS Hintergrunddiensten ohne Freigabe den Zugriff auf `~/Documents` verwehrt, wo das Repository oft liegt. **Nach jedem Update des Repositorys erneut ausführen.**
- Übernommen werden die gesetzten Umgebungsvariablen `AUFGABEN_URL`, `AUFGABEN_SCHLUESSELBUND`, `AUFGABEN_KLASSISCHES_TLS`, `AUFGABEN_SICHERUNG_DIR` und `AUFGABEN_SICHERUNG_BEHALTEN`. Der Token wird nie in die plist geschrieben (mit gesetztem `AUFGABEN_TOKEN` verweigert der Befehl die Einrichtung).
- Log: `~/Library/Logs/aufgaben-sicherung.log` (eine Zeile je Sicherung oder Fehler).
- `dienst-entfernen` entfernt Dienst, plist und Kopie. Die Sicherungen bleiben.

Ist der Dienst eingerichtet, bevor ein Token im Schlüsselbund liegt, meldet das Log „Kein Token“, bis das nachgeholt ist (Onboarding, Schritt 1 und 2).

## Manuell sichern

- In Claude Code: `/tagesabschluss`, nutzt das MCP-Werkzeug `sicherung_erstellen`.
- Kommandozeile:

```bash
node mcp/sicherung.ts erstellen
```

```bash
node mcp/sicherung.ts liste
```

- Direkt über die API, z. B. für andere Programme: `GET /api/sicherung` mit einem Token mit Recht `sicherung`. Die Antwort ist die Sicherungsdatei.

## Wiederherstellen

Einspielen **ersetzt alle Daten des Benutzers** (Aufgaben, Verlauf, Personen, Einstellungen) durch den Stand der Sicherung, in einer Transaktion. Alles, was danach erfasst oder geändert wurde, ist weg. Personen- und Aufgaben-IDs werden neu vergeben; Bezüge (Person, delegiert an, Verlauf) bleiben erhalten, Zeitstempel ebenfalls.

1. **Auswählen:** `node mcp/sicherung.ts liste` bzw. Werkzeug `sicherungen_auflisten`.
2. **Prüfen** (ändert nichts): zeigt Zeitpunkt sowie die Anzahl der Datensätze in der Sicherung und aktuell.

   ```bash
   node mcp/sicherung.ts einspielen <datei>
   ```

   Ohne `--ja` bleibt es bei der Prüfung.
3. **Einspielen:**

   ```bash
   node mcp/sicherung.ts einspielen <datei> --ja
   ```

   Der Client sichert vorher automatisch den aktuellen Stand (`…-vor-einspielen.sicherung.json`). Damit lässt sich das Einspielen rückgängig machen: diese Datei wieder einspielen.

In Claude Code: `/aufgaben-sicherung`. Der Skill hält die Reihenfolge Auswählen, Prüfen, ausdrückliches Ja, Einspielen ein.

**Voraussetzungen fürs Einspielen**
- API-Zugang mit den Rechten `sicherung`, `schreiben` **und** `vertraulich`. Das Einspielen überschreibt auch vertrauliche Aufgaben.
- Bestätigung `"ALLES ERSETZEN"` (Kommandozeile: `--ja`, MCP: Parameter `bestaetigung`).
- Größe: bis 12 MB (Grenze im Reverse Proxy, z. B. `client_max_body_size` bei nginx).
- Sicherung desselben Benutzers von diesem Server, mit gleicher oder älterer Datenbank-Migration.

## Rechte und Schutzmaßnahmen

| Aktion | Mit API-Token | In der angemeldeten Oberfläche |
|---|---|---|
| Sicherung herunterladen | Recht `sicherung` | ja |
| Status der letzten Sicherung | Recht `lesen` | ja |
| Prüfen | Recht `sicherung` | ja |
| Einspielen | `sicherung` + `schreiben` + `vertraulich` + Bestätigung | ja, mit Bestätigung |

- Die MCP-Werkzeuge für die Sicherung laufen nur im stdio-Client auf dem Mac und erscheinen nur mit Recht `sicherung`.
- Ein Sprachmodell kann damit nur Dateien aus dem Sicherungsordner ansprechen (nur Dateinamen, keine Pfade). So lassen sich keine beliebigen Dateien des Macs an den Server schicken.
- `sicherung_einspielen` ist als destruktiv gekennzeichnet; Claude fragt vor dem Aufruf nach.
- Fremde, veränderte oder unbekannte Sicherungen lehnt der Server mit 400 ab, ohne etwas zu ändern.

## Fehlerbilder

| Meldung | Ursache und Abhilfe |
|---|---|
| `Kein Token` | Token fehlt im Schlüsselbund: `security add-generic-password -U -s aufgaben-mcp -a "$USER" -w` |
| `fehlt das Recht „sicherung“` | API-Zugang ohne dieses Recht; neuen anlegen und den Schlüsselbund-Eintrag ersetzen |
| `Zum Einspielen fehlt diesem API-Zugang: …` | für die Wiederherstellung einen Zugang mit `schreiben` und `vertraulich` verwenden |
| `Sicherung gehört zu einem anderen Benutzer oder Server oder ist beschädigt` | falsche Datei, anderer Benutzer, Datei verändert oder Hauptschlüssel gewechselt |
| `Die Sicherung stammt aus einer neueren Version der App` | erst den Server aktualisieren |
| `Anfrage zu groß` | Sicherungen über 12 MB lassen sich nicht über die Web-Adresse einspielen; ältere Aufgaben vorher bereinigen oder den Admin fragen |
| Dienst läuft, aber keine neue Sicherung | Tagesabschluss in der App nicht mit „Feierabend“ beendet, oder schon gesichert; `dienst-status` zeigt das Log |
