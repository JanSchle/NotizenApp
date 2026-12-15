# Aufgaben-App für Claude Code

Dieses Paket ist ein Plugin für Claude Code. Es bringt den MCP-Server für deine Aufgaben, den Notizbuch-Leser, die Sicherung und eine geführte Einrichtung mit.

## Installieren

1. Zip entpacken, z. B. nach `~/Aufgaben-Claude` (Mac) oder `%USERPROFILE%\Aufgaben-Claude` (Windows). Den Ordner danach nicht löschen.
2. In Claude Code (Terminal oder Desktop-App) eingeben:

   ```bash
   claude plugin marketplace add ~/Aufgaben-Claude --scope user
   ```

   ```bash
   claude plugin install aufgaben@aufgaben-app --scope user
   ```

   `--scope user` installiert Plugin und MCP-Server für **alle** Sitzungen und Projekte. In einer laufenden Sitzung geht es auch mit `/plugin marketplace add ~/Aufgaben-Claude` und `/plugin install aufgaben@aufgaben-app`, dort als Bereich „User“ wählen. In der Desktop-App: + neben dem Eingabefeld → Plugins, Bereich „User“.
3. Claude Code neu starten und `/aufgaben:einrichten` eingeben. Claude führt dich durch den Rest: Verbindung, API-Zugang, Token, Notizbuch-Leser, Sicherung.

Voraussetzung: Node.js ab Version 24. Alles läuft über die Web-Adresse (HTTPS) mit deinem API-Zugang.

## Was drin ist

| Teil | Zweck |
|---|---|
| `/aufgaben:einrichten` | geführte Einrichtung, prüfen, reparieren, entfernen |
| MCP-Server `aufgaben` | Aufgaben, Personen, Agenden und Sicherung als Werkzeuge in Claude |
| `/aufgaben:scan` | Fotos von Notizbuchseiten hochladen (auch HEIC) und sofort lesen lassen |
| `/aufgaben:tagesabschluss` | jetzt verschlüsselt sichern |
| `/aufgaben:sicherung` | Sicherungen auflisten, prüfen, einspielen |
| `werkzeuge/einrichtung.ts` | Helfer, den die Einrichtung benutzt |

## Sicherheit

- Tokens gibst du nie in den Chat ein. Sie liegen im macOS-Schlüsselbund bzw. unter Windows mit DPAPI verschlüsselt.
- Bevorzugt wird ein quantensicherer Verbindungsweg. Wo der Server das nicht kann, fragt die Einrichtung dich ausdrücklich nach der Ausnahme.
- Updates: neues Zip aus der App laden, in denselben Ordner entpacken, dann `/plugin marketplace update aufgaben-app`.
