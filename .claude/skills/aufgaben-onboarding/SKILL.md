---
name: aufgaben-onboarding
description: Erste Einrichtung der Aufgaben-App auf einem Mac für Claude Code - API-Zugang, Token im Schlüsselbund, MCP-Server über HTTPS, Skills, Hintergrunddienst für die Sicherung nach dem Tagesabschluss. Nutzen, wenn der Benutzer die Aufgaben-App mit Claude verbinden, das Onboarding machen oder die Einrichtung prüfen will.
---

# Onboarding: Aufgaben-App mit Claude Code auf dem Mac

Ziel am Ende: Claude Code erreicht die Aufgaben über den MCP-Server `aufgaben` (für alle Sitzungen), `/tagesabschluss` funktioniert, und ein Hintergrunddienst legt nach jedem Tagesabschluss in der App eine verschlüsselte Sicherung in `~/Aufgaben-Sicherungen` ab.

Ohne Repository geht es einfacher mit dem Plugin: In der App unter Hilfe → Claude Code einrichten das Paket laden und `/aufgaben:einrichten` aufrufen.

Gehe die Schritte der Reihe nach durch. Prüfe vor jedem Schritt, ob er schon erledigt ist (dann nur bestätigen). Erkläre in einem Satz, was der Schritt bewirkt, bevor du etwas änderst. Schritte, die Konfiguration des Benutzers ändern (3, 4, 5), erst nach seinem Ja ausführen.

## Grundregeln

- **Den Token nie im Chat erfragen, anzeigen oder in Dateien, Befehle oder Umgebungsvariablen schreiben.** Der Benutzer legt ihn selbst in den Schlüsselbund. Fügt er ihn trotzdem in den Chat ein: nicht verwenden, empfehlen, ihn in der App zu widerrufen und einen neuen anzulegen.
- **Verbindung:** immer HTTPS zur Adresse der App. Den Benutzer zu Beginn nach dieser Adresse fragen und als `URL` merken (in den Beispielen `https://aufgaben.example.org`).
- **Quantensicher zuerst:** Die Clients verlangen TLS 1.3 mit `X25519MLKEM768`. Kann der Reverse Proxy des Servers noch kein ML-KEM (Schritt 3 scheitert mit `kein ML-KEM` bzw. `ERR_SSL_TLS_ALERT_HANDSHAKE_FAILURE`), das klar sagen und den Benutzer **fragen**, ob er die Ausnahme „klassisches TLS“ will (KONZEPT.md, Abschnitt 13). Nur bei Ja in allen folgenden Befehlen `AUFGABEN_KLASSISCHES_TLS=1` ergänzen (bei `claude mcp add` als `-e AUFGABEN_KLASSISCHES_TLS=1`). Nie still ausweichen.
- Während des Onboardings nichts einspielen und keine Aufgaben ändern.
- Wo ein Befehl eine Eingabe des Benutzers braucht (Passwort, Token), ihn den Befehl selbst im Terminal ausführen lassen.

## Schritt 0: Voraussetzungen prüfen

Im Repository (Ordner mit `mcp/stdio.ts`), Pfad merken als `REPO`.

```bash
node -v
```

- Node mindestens 24 (TypeScript läuft direkt).

## Schritt 1: API-Zugang in der App anlegen (Benutzer)

Bitte den Benutzer, in der App unter **Einstellungen → API-Zugänge → Neuen API-Zugang anlegen**:

- Name, z. B. „Claude Code Mac“
- Rechte: **Schreiben** und **Sicherung** (Lesen ist immer dabei). **Vertraulich** nur, wenn Claude vertrauliche Aufgaben im Klartext sehen soll; ohne dieses Recht ist auch das Einspielen einer Sicherung nicht möglich (dafür bei Bedarf später einen eigenen Zugang anlegen).
- Gültigkeit nach Wunsch, z. B. 1 Jahr.
- Die App zeigt danach den Token und fertige Befehle zum Kopieren. Für diesen Weg nur den Token mit „Token kopieren“ in die Zwischenablage nehmen, nicht in den Chat.

## Schritt 2: Token in den Schlüsselbund (Benutzer, im Terminal)

```bash
security add-generic-password -U -s aufgaben-mcp -a "$USER" -w
```

Der Befehl fragt nach dem Passwort: dort den Token einfügen. `-U` ersetzt einen alten Eintrag. Prüfen (gibt nur die Länge aus, nicht den Token):

```bash
security find-generic-password -s aufgaben-mcp -w | awk '{print length($0) " Zeichen"}'
```

Erwartet: 48 Zeichen.

## Schritt 3: Verbindung testen und erste Sicherung

```bash
AUFGABEN_URL="$URL" node "$REPO/mcp/sicherung.ts" erstellen
```

Erwartet: `Gesichert: ~/Aufgaben-Sicherungen/aufgaben-…sicherung.json`. Damit sind Verbindung, Token und Recht „sicherung“ geprüft. Fehlerbilder siehe unten.

## Schritt 4: MCP-Server in Claude Code eintragen (für alle Sitzungen)

Erst fragen, dann ausführen. `--scope user` trägt ihn für das ganze Benutzerkonto ein, also für alle Projekte und Sitzungen:

```bash
claude mcp add --transport stdio --scope user aufgaben -e AUFGABEN_URL="$URL" -- node "$REPO/mcp/stdio.ts"
```

Der Name muss **vor** `-e` stehen; `-e`/`--env` nimmt mehrere Werte und würde den Namen sonst mitnehmen („Invalid environment variable format“). Ist schon ein Eintrag `aufgaben` vorhanden, vorher nach Rückfrage `claude mcp remove aufgaben -s user`. Mit `claude mcp get aufgaben` prüfen (erwartet: „Connected“). Danach muss Claude Code neu gestartet werden, damit die Werkzeuge (`mcp__aufgaben__…`) erscheinen. Für **Claude Desktop** stattdessen den Eintrag aus `docs/api.md` (Abschnitt Einrichtung) in `~/Library/Application Support/Claude/claude_desktop_config.json` übernehmen; dort `node` mit vollem Pfad (`which node`).

Der Token bleibt bei diesem Weg im Schlüsselbund. Die Alternative ohne Repository (`claude mcp add --transport http …`, Befehl aus der App) schreibt ihn in die Claude-Konfiguration.

## Schritt 5: Skills überall verfügbar machen und Hintergrunddienst

Die Skills liegen im Repository unter `.claude/skills/` und gelten zunächst nur dort. Damit `/tagesabschluss` und die Sicherung in jedem Projekt funktionieren, nach Rückfrage verlinken:

```bash
mkdir -p ~/.claude/skills && ln -sfn "$REPO/.claude/skills/tagesabschluss" ~/.claude/skills/tagesabschluss && ln -sfn "$REPO/.claude/skills/aufgaben-sicherung" ~/.claude/skills/aufgaben-sicherung
```

Hintergrunddienst einrichten (launchd, prüft alle 30 Minuten, ob in der App der Tagesabschluss gemacht wurde, und holt dann die Sicherung ab):

```bash
AUFGABEN_URL="$URL" node "$REPO/mcp/sicherung.ts" dienst-einrichten
```

Der Dienst übernimmt die gesetzten Variablen, läuft aus einer Kopie unter `~/Library/Application Support/Aufgaben/mcp/` (macOS verwehrt Hintergrunddiensten den Zugriff auf `~/Documents`) und liest den Token aus dem Schlüsselbund. Nach einem Update des Repositorys den Befehl erneut ausführen.

Ist der Dienst schon eingerichtet (`dienst-status` zeigt „geladen“), nur bei geändertem Repository neu einrichten. Hintergrund und Fehlerbilder: `docs/sicherung.md`.

## Schritt 6: Abschlusstest

1. `node "$REPO/mcp/sicherung.ts" dienst-status`: Dienst geladen, kein Fehler im Log.
2. Nach dem Neustart von Claude Code: `tagesueberblick` aufrufen lassen (zeigt die heutigen Aufgaben).
3. `/tagesabschluss` ausführen: neue Datei in `~/Aufgaben-Sicherungen`.
4. Zusammenfassen: was eingerichtet ist, wo die Sicherungen liegen, wie man den Zugang widerruft (App → Einstellungen → API-Zugänge) und den Dienst entfernt (`node mcp/sicherung.ts dienst-entfernen`).

## Fehlerbilder

| Meldung | Ursache und Abhilfe |
|---|---|
| `Kein Token` | Schritt 2 fehlt oder anderer Dienstname (`AUFGABEN_SCHLUESSELBUND`) |
| `API-Token ungültig, abgelaufen oder widerrufen` | neuer Zugang nötig; ein Passwortwechsel widerruft alle Zugänge |
| `fehlt das Recht „sicherung“` | Zugang ohne Recht Sicherung; neuen anlegen, Schritt 2 wiederholen |
| `Zu viele Fehlversuche` | Login-Bremse nach ungültigen Tokens; Wartezeit abwarten |
| `ERR_SSL_TLS_ALERT_HANDSHAKE_FAILURE` / `kein ML-KEM` | der Reverse Proxy kann noch kein ML-KEM; nur nach ausdrücklicher Zustimmung `AUFGABEN_KLASSISCHES_TLS=1` setzen (siehe Grundregeln) |
| Dienst läuft, aber keine Sicherung | Tagesabschluss in der App noch nicht mit „Feierabend“ beendet; Log mit `dienst-status` prüfen |
