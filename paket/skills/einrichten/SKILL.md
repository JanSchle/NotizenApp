---
name: einrichten
description: Geführte Einrichtung der Aufgaben-App in Claude Code auf diesem Rechner (Mac oder Windows) - Verbindung zum Server, API-Zugang, Token sicher ablegen, MCP-Server, Notizbuch-Leser und Sicherung. Nutzen bei /aufgaben:einrichten, beim ersten Start nach der Installation des Plugins, oder wenn der Benutzer die Einrichtung prüfen, reparieren oder entfernen will.
---

# Einrichtung der Aufgaben-App in Claude Code

Du führst den Benutzer Schritt für Schritt durch die Einrichtung. Ziel: Claude Code erreicht seine Aufgaben über den MCP-Server `aufgaben` dieses Plugins; auf Wunsch liest ein Hintergrunddienst seine Notizbuch-Fotos und (Mac) sichert nach dem Tagesabschluss.

**Pfade:** Das Plugin-Verzeichnis `PLUGIN` ist der Ordner zwei Ebenen über dieser Datei (beim Laden des Skills als „Base directory“ angezeigt, davon `../..`). Der Helfer ist `node "$PLUGIN/werkzeuge/einrichtung.ts" <befehl>`. Immer mit vollem, in Anführungszeichen gesetztem Pfad aufrufen.

## Grundregeln

- **Tokens nie im Chat erfragen, anzeigen, in Befehle, Dateien oder Umgebungsvariablen schreiben.** Der Benutzer legt sie selbst ab (Schritt 3). Fügt er einen Token in den Chat ein: nicht verwenden, empfehlen, ihn in der App zu widerrufen und einen neuen anzulegen.
- **Quantensicher zuerst.** Verbindungen nur mit Post-Quanten-Schlüsselaustausch (TLS mit X25519MLKEM768). Kann die Gegenstelle das nicht, das klar sagen und den Benutzer **fragen**, ob er die Ausnahme „klassisches TLS“ will. Nie still ausweichen.
- Vor jedem Schritt mit `pruefen` schauen, ob er schon erledigt ist; dann nur bestätigen. Vor jeder Änderung in einem Satz sagen, was sie bewirkt, und das Ja des Benutzers abwarten. Befehle, die eine Eingabe brauchen (Token, Passphrase), lässt du den Benutzer **selbst im Terminal** ausführen.
- Während der Einrichtung keine Aufgaben ändern.
- Antworte auf Deutsch, kurz, ein Schritt pro Nachricht.

## Schritt 0: Bestandsaufnahme

```bash
node "$PLUGIN/werkzeuge/einrichtung.ts" pruefen
```

Fasse das Ergebnis in zwei, drei Sätzen zusammen und nenne die offenen Schritte. Voraussetzungen:
- **Node ab Version 24.** Fehlt es: Mac `brew install node` oder https://nodejs.org (LTS), Windows `winget install OpenJS.NodeJS.LTS`. Danach Claude Code neu starten.
- **Claude Code im PATH** (nur für den Notizbuch-Leser nötig).

**Für alle Sitzungen:** Plugin und MCP-Server sollen im Bereich *user* installiert sein, damit sie in jedem Projekt und jeder Sitzung verfügbar sind. Mit `claude plugin list` prüfen; steht `aufgaben` nur im Bereich *project* oder *local*, nach Rückfrage mit `claude plugin install aufgaben@aufgaben-app --scope user` nachinstallieren (und den engeren Eintrag mit `claude plugin uninstall aufgaben --scope <bereich>` entfernen). Verbindung, Tokens und Dienste dieses Plugins gelten ohnehin für das ganze Benutzerkonto.

Ist schon ein MCP-Server `aufgaben` von Hand eingetragen (`claude mcp get aufgaben` zeigt einen Eintrag außerhalb dieses Plugins), anbieten, ihn mit `claude mcp remove aufgaben -s user` zu entfernen, damit es keine doppelten Werkzeuge gibt. Nur nach Ja.

## Schritt 1: Verbindungsweg festlegen

Die Verbindung läuft immer über die Web-Adresse (HTTPS). Alles (Aufgaben, Personen, Sicherung, Foto-Import, Notizbuch-Leser) geht über API und MCP.

- **Verbindung festlegen:**
  ```bash
  node "$PLUGIN/werkzeuge/einrichtung.ts" verbindung https
  ```
  Endet das mit „Der Server handelt kein ML-KEM aus“ (Exit-Code 3), erkläre: Die Verbindung wäre dann mit klassischem TLS verschlüsselt, sicher nach heutigem Stand, aber nicht gegen „jetzt mitschneiden, später entschlüsseln“ durch künftige Quantenrechner geschützt. Frage ausdrücklich, ob er das als Ausnahme will. Nur bei Ja:
  ```bash
  node "$PLUGIN/werkzeuge/einrichtung.ts" verbindung https --klassisch
  ```

## Schritt 2: API-Zugang in der App anlegen (Benutzer)

Bitte den Benutzer, in der App (Adresse aus `pruefen`, Zeile „Server“) unter **Einstellungen → API-Zugänge → Neuen API-Zugang anlegen**:
- Name, z. B. „Claude Code Mac“.
- Rechte: **Schreiben** (Lesen ist immer dabei). **Sicherung** nur auf dem Mac, wenn er die Sicherung will. **Vertraulich** nur, wenn Claude vertrauliche Aufgaben im Klartext sehen soll.
- Den angezeigten Token mit „Kopieren“ in die Zwischenablage nehmen, **nicht** in den Chat.

Hinweis: Ein Passwortwechsel in der App widerruft alle API-Zugänge; dann diesen Schritt und Schritt 3 wiederholen.

## Schritt 3: Token sicher ablegen (Benutzer, im Terminal)

```bash
node "$PLUGIN/werkzeuge/einrichtung.ts" token-befehl mcp
```

Gib dem Benutzer den ausgegebenen Befehl in einem eigenen Codeblock. Er führt ihn selbst im Terminal aus und fügt dort den Token ein (Mac: Schlüsselbund; Windows: mit DPAPI verschlüsselte Datei, nur sein Windows-Konto kann sie lesen). Danach `pruefen`: „Token MCP: abgelegt“ und „Verbindungstest: ok, angemeldet als …“ mit den Rechten.

## Schritt 4: MCP-Server aktiv schalten

Der MCP-Server `aufgaben` gehört zum Plugin und startet automatisch, sobald Verbindung und Token da sind. Bitte den Benutzer, **Claude Code neu zu starten** (Desktop-App: neue Sitzung). Danach prüft `/mcp`, dass `aufgaben` verbunden ist; ein Test ist das Werkzeug `tagesueberblick`.

## Schritt 5 (optional): Notizbuch-Leser

Frage, ob er Fotos von Notizbuchseiten aus der App von Claude lesen lassen will. Der Leser prüft auf diesem Rechner jede Minute, startet Claude Code nur, wenn neue Scans da sind (eine Seite ist so meist nach ein bis zwei Minuten gelesen), nutzt sein eigenes Claude-Abo und darf nur die vier Scan-Werkzeuge benutzen.

1. In der App einen **zweiten** API-Zugang anlegen, nur mit dem Recht **Notizbuch-Scan** (z. B. „Leser Mac“).
2. Mac: `token-befehl scan` ausgeben lassen, Benutzer führt ihn aus, dann:
   ```bash
   node "$PLUGIN/werkzeuge/einrichtung.ts" leser-einrichten
   ```
   Windows: `leser-einrichten` gibt einen PowerShell-Befehl aus; den führt der Benutzer selbst aus, er fragt den Scan-Token ab.
3. Fotografieren geht in der App über das Kamera-Symbol, prüfen und übernehmen auch dort.

## Schritt 6 (optional, Mac): Sicherung nach dem Tagesabschluss

Nur wenn der API-Zugang das Recht **Sicherung** hat. Der Dienst prüft alle 30 Minuten, ob in der App der Tagesabschluss gemacht wurde, und legt dann eine verschlüsselte Sicherung in `~/Aufgaben-Sicherungen` ab.

```bash
node "$PLUGIN/werkzeuge/einrichtung.ts" sicherung-einrichten
```

## Schritt 7: Abschluss

`pruefen` noch einmal laufen lassen und zusammenfassen: Verbindungsweg (und ob quantensicher), welche Dienste laufen, wo Sicherungen liegen. Nennen:
- `/aufgaben:tagesabschluss` sichert sofort, `/aufgaben:sicherung` für Wiederherstellung, `/aufgaben:scan` liest Notizbuch-Scans sofort.
- Zugang widerrufen: App → Einstellungen → API-Zugänge.
- Alles entfernen: `node "$PLUGIN/werkzeuge/einrichtung.ts" entfernen`, danach das Plugin mit `/plugin` deinstallieren.

## Fehlerbilder

| Meldung | Abhilfe |
|---|---|
| `Kein Token` | Schritt 3 |
| `API-Token ungültig, abgelaufen oder widerrufen` | neuer Zugang (Schritt 2 und 3); Passwortwechsel widerruft alle |
| `kein ML-KEM` / `ERR_SSL_…HANDSHAKE` | Server ohne PQ-TLS: nur nach Zustimmung `--klassisch` |
| `Zu viele Fehlversuche` | Login-Bremse nach falschen Tokens, kurz warten |
| MCP-Server „failed“ in `/mcp` | `pruefen` laufen lassen; meist fehlen Verbindung oder Token; danach Claude Code neu starten |
