# Notizbuch-Scan

Seiten aus dem Notizbuch fotografieren, von Claude lesen lassen, Vorschläge prüfen und übernehmen.

## Ablauf

1. **Fotografieren:** In der App auf das Kamera-Symbol oben tippen, dann „Seite fotografieren oder Fotos wählen“. Mehrere Seiten auf einmal gehen.
   - Das Foto wird vor dem Hochladen auf höchstens 1600 px verkleinert und neu als JPEG codiert. Dabei fallen EXIF-Daten und Standort weg.
   - Auf dem Server liegt es mit deinem Datenschlüssel verschlüsselt (AES-256-GCM).
   - Doppelte Fotos werden erkannt.
2. **Lesen:** Der **Leser** auf deinem Mac oder PC prüft jede Minute, ob neue Scans da sind, und startet nur dann Claude Code.
   - Claude Code nutzt dein eigenes Claude-Abo und arbeitet immer unter deinem Konto, denn das API-Token gehört dir.
   - Erlaubt sind nur die vier Scan-Werkzeuge: `scans_abholen`, `scan_bild`, `vorschlaege_speichern` und `scan_fehler`. Terminal, Dateien und Web sind gesperrt.
   - Der Leser ändert keine Aufgaben, er legt nur Vorschläge ab.
3. **Prüfen:** Die App zeigt „zum Prüfen“ mit einer Zahl am Kamera-Symbol. Links siehst du das Foto, rechts die erkannten Zeilen. Je Zeile wählst du:
   - **Neue Aufgabe:** Titel, Rolle, Betrifft, Delegiert an und Fälligkeit sind änderbar.
   - **Nachtrag:** Der Eintrag „Erneut notiert am … (Seite)“ kommt in den Verlauf einer bestehenden Aufgabe, optional mit neuem Datum.
   - **Erledigt:** Die bestehende Aufgabe wird abgehakt. Ohne Auswahl entsteht eine neue Aufgabe, die gleich erledigt ist.
   - **Ignorieren**

   Notizen sind standardmäßig ausgeblendet. Vorausgewählt sind alle Aufgaben-Zeilen, auch unsicher gelesene (gelb markiert, Unleserliches als `[?]`). „Nur sichere“ wählt die ab 80 %, „Neu lesen lassen“ schickt die Seite noch einmal an den Leser.
4. **Übernehmen:** Ausgewählte Zeilen werden zu Aufgaben mit Quelle `scan`, die Originalzeile steht im Verlauf. Danach ist der Scan abgeschlossen.
   - Das Foto wird mit der Übernahme sofort gelöscht, die Transkription bleibt.

Die Zeichen auf der Seite stehen auf der A6-Karte und in [notizbuch-zeichen.md](notizbuch-zeichen.md), die Regeln für den Leser in `scan/prompt.md`.

## Leser einrichten

Voraussetzung: Claude Code ist installiert und angemeldet. Ein Test: `claude` im Terminal starten. Meldet es „OAuth session expired“, einmal `/login` ausführen.

1. **API-Zugang:** In der App unter Einstellungen → API-Zugänge einen Zugang „Leser“ mit dem Recht **Notizbuch-Scan** anlegen und den Token kopieren. Das Recht erlaubt nur Scans und Lesen. Vertrauliche Aufgaben sieht der Leser nur als ID ohne Titel.
2. **Mac:** `leser.sh` aus der App herunterladen (Konto → Notizbuch-Scan) oder aus dem Repo nehmen (`web/public/leser/leser.sh`). Dann:
   ```bash
   security add-generic-password -U -s aufgaben-scan -a "$USER" -w
   ```
   ```bash
   AUFGABEN_ADRESSE=https://aufgaben.example.org bash ~/Downloads/leser.sh einrichten
   ```
   Der Leser prüft dann jede Minute über launchd. Log: `~/Library/Logs/aufgaben-leser.log`. Entfernen mit `bash leser.sh entfernen`.
3. **Windows:** `leser.ps1` herunterladen, dann in PowerShell:
   ```powershell
   powershell -ExecutionPolicy Bypass -File $HOME\Downloads\leser.ps1 -Einrichten -Adresse https://aufgaben.example.org
   ```
   Der Token liegt mit DPAPI verschlüsselt unter `%APPDATA%\Aufgaben`. Eine geplante Aufgabe prüft jede Minute, ob neue Scans da sind.
4. **Einmal von Hand:** `bash leser.sh` bzw. `.\leser.ps1`.

## Fotos ohne App hochladen (API und MCP)

Fotos lassen sich auch ohne die App einreichen, zum Beispiel vom Rechner aus Claude Code:

- **Im Claude-Code-Plugin:** „Lade ~/Downloads/IMG_1234.HEIC als Notizbuchseite hoch“ nutzt das lokale Werkzeug `scan_datei_hochladen`. Es nimmt JPEG, PNG und WebP, HEIC und große Fotos wandelt der Mac vorher in JPEG mit höchstens 1600 px um. Danach `/aufgaben:scan`.
- **MCP:** `scan_hochladen` mit dem Bild als Base64 (bis 8 MB), `scans_status` zeigt den Stand.
- **REST-API:** `POST /api/scans` mit `{"bild": "<Base64 oder data-URL>"}` und einem API-Token mit dem Recht `schreiben`.

Lesen tut danach wie immer der Leser, prüfen und übernehmen geht in der App.

## Verbindung und Kryptografie

- **Verbindung:** immer HTTPS zur Adresse der App (`…/roboter`), mit API-Token. Kann der Reverse Proxy noch kein ML-KEM, läuft die Verbindung klassisch; das ist eine ausdrücklich gewählte Ausnahme (KONZEPT.md, Abschnitt 13). Sobald der Proxy ML-KEM kann, nutzt der Client es automatisch.
- **Claude Code ↔ Anthropic:** Claude Code bietet `X25519MLKEM768` als ersten Key-Share an.
- Der Token steht nie auf der Kommandozeile. Die MCP-Konfiguration liegt während des Laufs in einer temporären Datei mit Rechten 0600 und wird danach gelöscht.

## Schnittstelle

- MCP-Werkzeuge (Recht `scan`):
  - `scans_abholen`: reserviert bis zu 5 Scans für 30 Minuten und liefert Anleitung, Schema und Kontext.
  - `scan_bild`: liefert das Foto als Bildinhalt.
  - `vorschlaege_speichern`: Der Server prüft das Ergebnis streng, IDs müssen dem Benutzer gehören.
  - `scan_fehler`
- REST:
  - `GET /api/scans/anzahl` (Vorprüfung des Lesers)
  - `POST /api/scans` (Upload)
  - `GET /api/scans`, `GET /api/scans/{id}`, `GET /api/scans/{id}/bild`
  - `POST /api/scans/{id}/abschliessen`, `POST /api/scans/{id}/neu`, `DELETE /api/scans/{id}`
- **Notizen als Aufgaben:** In der Prüfansicht hat jede Notiz den Knopf „Als Aufgabe übernehmen“, über den Notizen steht „Alle Notizen als Aufgaben“. Der Titel ist dann die Zeile ohne Spiegelstrich.
- **Im Tagesabschluss:** Schritt 1 „Notizbuch übertragen“ hat den Foto-Upload, zeigt live, ob die Seite wartet, gelesen wird oder zum Prüfen bereit ist, und öffnet die Prüfansicht direkt dort. Der Leser meldet sich bei jeder Vorprüfung (etwa jede Minute); läuft keiner, sagt die App, wie man ihn startet (`/aufgaben:scan`).
- **Immer eine Aufgabe:** Auch eine schlecht lesbare Zeile wird ein Vorschlag, ohne lesbaren Titel als „Unleserliche Zeile nachlesen“. Kann der Leser die ganze Seite nicht lesen oder scheitert er dreimal, entsteht statt eines Fehlers ein Vorschlag „Notizbuchseite nachlesen (Scan vom …, nicht lesbar)“. So geht keine Seite verloren.
