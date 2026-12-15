---
name: scan
description: Notizbuch-Fotos in die Aufgaben-App bringen und sofort lesen lassen - Bilddateien vom Rechner hochladen (auch HEIC) und den Leser starten. Nutzen bei /aufgaben:scan, wenn der Benutzer Fotos von Notizbuchseiten importieren oder eine hochgeladene Seite jetzt einlesen lassen will.
---

# /aufgaben:scan

Der Leser holt neue Notizbuch-Fotos des Benutzers vom Server, lässt sie von Claude Code lesen und legt Vorschläge ab. Übernommen wird erst, wenn der Benutzer sie in der App prüft (Kamera-Symbol). Unleserliches wird trotzdem als Aufgabe vorgeschlagen.

`PLUGIN` = Ordner zwei Ebenen über dieser Datei.

0. **Fotos als Dateien** (z. B. aus Downloads, AirDrop oder einem Ordner): mit dem MCP-Werkzeug `scan_datei_hochladen` (Server `aufgaben`, Argument `pfade`) hochladen. JPEG, PNG, WebP; HEIC und große Fotos wandelt der Mac um. Den Benutzer vorher die Dateien bestätigen lassen, wenn er sie nicht einzeln genannt hat. Fotos, die schon in der App hochgeladen wurden, brauchen diesen Schritt nicht.
1. Lesen lassen:
   ```bash
   node "$PLUGIN/werkzeuge/einrichtung.ts" leser-jetzt
   ```
   Ausgabe „N Scan verarbeitet, M Zeilen erkannt“ oder nichts, wenn keine neuen Scans da sind.
2. Meldet der Leser ein Problem mit der Claude-Anmeldung („OAuth“, „login“), den Benutzer bitten, denselben Befehl selbst im Terminal auszuführen, nachdem er in Claude Code `/login` gemacht hat.
3. Fehlen Verbindung oder Scan-Token: auf `/aufgaben:einrichten` (Schritt 5) verweisen.
4. Nur das Ergebnis berichten, keine Inhalte der Seiten. Hinweis: Prüfen und Übernehmen in der App, dabei wird das Foto gelöscht.
