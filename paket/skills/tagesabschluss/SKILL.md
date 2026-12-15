---
name: tagesabschluss
description: Sichert alle Aufgaben der Aufgaben-App verschlüsselt auf diesen Rechner, wie nach dem Tagesabschluss in der App. Nutzen bei /aufgaben:tagesabschluss oder wenn der Benutzer Feierabend macht und seine Aufgaben sichern will.
---

# /aufgaben:tagesabschluss

Holt eine verschlüsselte Sicherung aller Aufgaben, Personen, des Verlaufs und der Einstellungen vom Server und legt sie in `~/Aufgaben-Sicherungen` ab. Das Ritual selbst (Notizbuch übertragen, Nachhaken, Top 3) bleibt in der App.

`PLUGIN` = Ordner zwei Ebenen über dieser Datei (Base directory des Skills, davon `../..`).

1. **Über MCP (bevorzugt):** Werkzeug `sicherung_erstellen` des MCP-Servers `aufgaben`, ohne Argumente.
2. **Ohne MCP-Werkzeug:** `node "$PLUGIN/mcp/sicherung.ts" erstellen` (nutzt die Verbindung aus der Einrichtung).
3. Kurz berichten: Datei, Zeitpunkt, Anzahl Aufgaben, Personen, Verlaufseinträge. Fehler wörtlich nennen.

Regeln: nur sichern, nie einspielen. Inhalt der Datei nicht lesen oder weitergeben. Fehlt das Recht „sicherung“ oder die Verbindung, auf `/aufgaben:einrichten` verweisen.
