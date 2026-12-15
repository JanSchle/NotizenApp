# Prompts für Copilot

## Wozu

Viele Aufgaben entstehen in Teams-Besprechungen, Chats und Mails. Mit den Prompts lässt du Microsoft 365 Copilot das Neue zusammenfassen. Claude gleicht es dann mit deinen Aufgaben ab und legt an, was fehlt.

## So geht's

1. Öffne das Sprechblasen-Symbol oben rechts (auf dem iPhone unter **Mehr**) → **Prompts für Copilot**.
2. Wähle eine Vorlage und tippe **Kopieren**. Platzhalter wie `{{TEAM}}`, `{{CHEF}}` und `{{ROLLEN}}` füllt die App dabei mit deinen Rollen und Personen.
3. Füge den Prompt in Copilot ein, z. B. in Teams bei der Besprechung (Zusammenfassung) oder in Copilot Chat.
4. Copilot liefert einen Block, der mit `AUFGABEN-IMPORT v1` beginnt.
5. Gib den Block Claude (Claude Code oder Claude Desktop mit dem Aufgaben-MCP-Server). Claude
   - ordnet die Namen deinen Personen zu,
   - sucht passende offene Aufgaben (aus Bekanntem wird ein Nachtrag statt einer doppelten Aufgabe),
   - zeigt dir den Plan,
   - legt erst nach deinem Ja an, ergänzt oder hakt ab.

## Die Vorlagen

| Vorlage | Wofür |
|---|---|
| Besprechung → Aufgaben | Teams-Besprechung mit Aufzeichnung |
| Jour fixe → Aufgaben und nächste Agenda | 1:1, Teamrunde (z. B. Weekly) oder Jour fixe mit dem Chef |
| Morgens: Neues aus Teams und Outlook | alles seit gestern 17 Uhr, montags seit Freitag |
| E-Mails → Aufgaben | ein Mailverlauf oder die letzten 7 Tage |
| Teams-Chat oder Kanal → Aufgaben | Chats und Kanäle der letzten 14 Tage |
| Kalender: Woche vorbereiten | was nächste Woche Vorbereitung braucht |

Copilot bekommt deine Aufgabenliste nicht. Es liefert nur, was neu ist oder erledigt aussieht. Den Abgleich macht Claude.

## Eigene Prompts

- **Bearbeiten:** Text und Titel ändern.
- **Neu:** eigene Vorlagen anlegen, z. B. für ein Lenkungsgremium.
- **Zurücksetzen:** eine geänderte Vorlage auf den Auslieferungsstand.
- Jeder Benutzer hat seine eigene Liste.

## Einstellungen

Unter **Einstellungen → Funktionen → Prompts für Copilot** schaltest du das Symbol aus. Deine Prompts bleiben gespeichert.

## Per API

`GET/PUT/DELETE /api/prompts`. Prompts sind nur aus einer angemeldeten Sitzung erreichbar, nicht per API-Token.

## Datenschutz

Gespeicherte Prompts sind mit deinem Datenschlüssel verschlüsselt. Was du in Copilot einfügst, verarbeitet Microsoft nach den Regeln deines Unternehmens.
