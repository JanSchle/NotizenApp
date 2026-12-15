---
name: tagesabschluss
description: Löst den Tagesabschluss-Trigger der Aufgaben-App manuell aus, also die verschlüsselte Sicherung aller Aufgaben ins Benutzerverzeichnis des Macs. Nutzen, wenn der Benutzer /tagesabschluss aufruft oder sagt, dass er Feierabend macht und die Aufgaben sichern will.
---

# /tagesabschluss

Holt eine verschlüsselte Sicherung aller Aufgaben, Personen, des Verlaufs und der Einstellungen vom Aufgaben-Server und legt sie auf diesem Mac ab, genau wie es der Hintergrunddienst nach dem Tagesabschluss in der App tut. Das Ritual selbst (Notizbuch übertragen, Nachhaken, Top 3) bleibt in der App.

## Vorgehen

1. **Über MCP (bevorzugt):** Werkzeug `sicherung_erstellen` des MCP-Servers `aufgaben` aufrufen (in Claude Code `mcp__aufgaben__sicherung_erstellen`). Keine Argumente.
2. **Ohne MCP-Werkzeug** (Server nicht eingerichtet oder das Token hat kein Recht `sicherung`): per Kommandozeile, mit der Kopie aus dem Hintergrunddienst oder aus dem Repository.

   ```bash
   AUFGABEN_URL=https://aufgaben.example.org node "$HOME/Library/Application Support/Aufgaben/mcp/sicherung.ts" erstellen
   ```

   `https://aufgaben.example.org` durch die Adresse der App ersetzen; `AUFGABEN_KLASSISCHES_TLS=1` nur ergänzen, wenn der Benutzer diese Ausnahme gewählt hat. Gibt es die Kopie nicht, im Repository `node mcp/sicherung.ts erstellen` mit denselben Umgebungsvariablen. Fehlt beides, auf das Onboarding verweisen (Skill `aufgaben-onboarding`).
3. Kurz berichten: Dateipfad, Zeitpunkt, Anzahl Aufgaben, Personen und Verlaufseinträge. Bei Fehlern die Meldung wörtlich nennen und die passende Abhilfe aus der Tabelle unten.

## Regeln

- Nur sichern, nie einspielen. Einspielen ersetzt alle Daten und gehört zum Skill `aufgaben-sicherung` mit ausdrücklicher Zustimmung.
- Den Inhalt der Sicherungsdatei nicht lesen oder ausgeben. Er ist verschlüsselt und nur über den Server lesbar.
- Die Datei nirgendwohin kopieren oder hochladen, außer der Benutzer verlangt es ausdrücklich.
- Die Verbindung läuft immer über HTTPS. `AUFGABEN_KLASSISCHES_TLS=1` ist nur nötig, solange der Reverse Proxy des Servers kein ML-KEM kann, und nur zulässig, wenn der Benutzer diese Ausnahme ausdrücklich gewählt hat.

## Häufige Fehler

| Meldung | Abhilfe |
|---|---|
| `Kein Token` | Token im Schlüsselbund ablegen (Onboarding, Schritt 2) |
| `fehlt das Recht „sicherung“` | in der App einen API-Zugang mit Recht „Sicherung“ anlegen und den Schlüsselbund-Eintrag ersetzen |
| `ERR_SSL_TLS_ALERT_HANDSHAKE_FAILURE` / `kein ML-KEM` | Server ohne ML-KEM: nur nach Rückfrage `AUFGABEN_KLASSISCHES_TLS=1` setzen (siehe Regeln) |
| `API-Token ungültig, abgelaufen oder widerrufen` | neuen Zugang anlegen; nach einem Passwortwechsel sind alle Zugänge widerrufen |
| `Zu viele Fehlversuche` | Wartezeit abwarten, dann Token prüfen |
