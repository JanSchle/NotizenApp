# Siri und Kurzbefehle

## Wozu

Eine Aufgabe fällt dir im Auto, auf dem Flur oder beim Lesen einer Mail ein. Mit einem Kurzbefehl sagst du „Hey Siri, Aufgabe notieren“, sprichst den Text und Siri antwortet „Notiert: …“. Aus dem Teilen-Menü schickst du eine Mail oder einen markierten Text direkt als Aufgabe in die App. Die App öffnen musst du dafür nicht.

Der Text wird wie in der Schnellerfassung der App als **Kurzschrift** gelesen: `>Name` delegiert, `+Name` wird Gesprächsthema, `!` macht es wichtig, ein Datum wird die Fälligkeit.

## So geht's, Schritt für Schritt

Die Anleitung steht auch in der App unter **Konto → Siri und Kurzbefehle**, mit der Adresse zum Kopieren.

### 1. API-Zugang anlegen

1. In der App **Einstellungen → API-Zugänge → Neuen API-Zugang anlegen**.
2. Name, z. B. „Kurzbefehl iPhone“. Rechte: **Lesen** (immer dabei) und **Schreiben**. *Vertraulich* ist nicht nötig.
3. Gültigkeit wählen, z. B. 1 Jahr, und **Anlegen**.
4. Den Token kopieren. Er wird nur dieses eine Mal angezeigt. Unter dem Token stehen Adresse und Header für den Kurzbefehl zum Kopieren.

Dafür muss die Zwei-Faktor-Anmeldung eingerichtet sein; ohne sie lassen sich keine API-Zugänge anlegen.

### 2. Kurzbefehl anlegen (Kurzbefehle-App)

1. Öffne die App **Kurzbefehle** und tippe oben rechts auf **+**.
2. Tippe auf **Aktion hinzufügen**, suche **„Diktierten Text“** und füge sie hinzu. Sprache: Deutsch. Wer lieber tippt, nimmt stattdessen **„Nach Eingabe fragen“** (Eingabetyp *Text*, Frage z. B. „Was soll ich notieren?“).

### 3. „Inhalte von URL abrufen“

1. Füge die Aktion **„Inhalte von URL abrufen“** hinzu.
2. Tippe auf **URL** und trage die Adresse aus der App ein: `https://<deine-adresse>/api/schnell`.
3. Tippe auf den Pfeil bzw. **Mehr anzeigen**:
   - **Methode:** POST
   - **Header:** zwei Einträge
     - Schlüssel `Authorization`, Wert `Bearer ` gefolgt von deinem Token (mit Leerzeichen nach *Bearer*)
     - Schlüssel `Accept`, Wert `text/plain` (dann kommt nur der Antwortsatz zurück)
   - **Anfragetext:** JSON
     - Feld hinzufügen, Typ *Text*, Schlüssel `text`, Wert: die Variable **Diktierter Text** (bzw. **Eingegebener Text**)
     - optional Feld `rolle` (Typ *Text*), z. B. `S`, wenn dieser Kurzbefehl immer in eine bestimmte Rolle schreiben soll

### 4. „Ergebnis sprechen“

1. Füge die Aktion **„Text sprechen“** (in manchen Versionen „Ergebnis sprechen“) hinzu.
2. Als Text die Variable **Inhalte von URL** wählen. Siri liest dann z. B. „Notiert: Angebot prüfen, fällig am 18.12.“ vor. Klappt etwas nicht, beginnt der Satz mit „Nicht notiert: …“ und nennt den Grund.

### 5. Name und Siri

1. Tippe oben auf den Namen und nenne den Kurzbefehl **„Aufgabe notieren“**.
2. Fertig. Ab jetzt: „Hey Siri, Aufgabe notieren“. Siri fragt nach dem Text, du sprichst, Siri bestätigt.

### 6. Teilen-Menü (Mail, Text)

1. Öffne die Details des Kurzbefehls (Symbol **i** bzw. Einstellungen unten).
2. Schalte **Im Share-Sheet anzeigen** ein und wähle als Eingabe **Text** und **Mail** (in manchen Versionen „Artikel“ oder „Rich Text“).
3. Ersetze im Feld `text` die Variable „Diktierter Text“ durch **Kurzbefehleingabe**. Für beides (Siri und Teilen) legst du am einfachsten zwei Kurzbefehle an: „Aufgabe notieren“ (Diktat) und „Als Aufgabe“ (Teilen).
4. In Mail: Mail öffnen → Teilen bzw. Pfeil → **Als Aufgabe**. Die erste Zeile (meist der Betreff) wird der Titel, der Rest die Notiz. Ist die erste Zeile sehr lang, wird der Titel gekürzt und die ganze Zeile steht zusätzlich in der Notiz.

### Auf dem Mac

Die Kurzbefehle-App gibt es auch auf dem Mac (ab macOS 12). Kurzbefehle, die du auf dem iPhone anlegst, erscheinen dort über iCloud von selbst. Auslösen kannst du sie über Siri, die Menüleiste, eine eigene Tastenkombination (Kurzbefehl-Details → Tastaturkurzbefehl hinzufügen) oder das Teilen-Menü, z. B. in Mail.

## Beispiele

| Du sagst oder teilst | Ergebnis |
|---|---|
| „Firewall-Regeln prüfen bis Freitag“ | Aufgabe, fällig am Freitag, in deiner Standard-Rolle |
| „S Patchstand Webserver prüfen“ | Rolle S, weil der Buchstabe am Anfang steht |
| `>Max Angebot Pentest nachfassen` (getippt) | delegiert an Max, Nachhaken nach seiner üblichen Frist (Standard drei Werktage) |
| `+Martina Weiterbildung besprechen` (getippt) | Gesprächsthema fürs nächste 1:1 mit Martina |
| eine geteilte Mail „WG: Prüfbericht Rechenzentrum“ | Titel „WG: Prüfbericht Rechenzentrum“, Mailtext als Notiz |

Per Sprache sind Zeichen wie `>` und `+` umständlich. Für Delegationen eignet sich „Nach Eingabe fragen“ besser. Unbekannte Namen nach `>`, `+` oder `@` legt die App als neue Person an, wie bei der Erfassung in der App. Ein Punkt am Ende des Diktats fällt weg.

## Einstellungen

- **Ein- und ausschalten:** **Einstellungen → Funktionen → Siri und Kurzbefehle**. Ausgeschaltet nimmt die App über den Kurzbefehl nichts mehr an und antwortet „Nicht notiert: Siri und Kurzbefehle sind ausgeschaltet …“. Die Anleitung im Konto verschwindet.
- **Standard-Rolle:** unter **Konto → Siri und Kurzbefehle → Rolle, wenn du keine nennst**. Reihenfolge: Rollenbuchstabe am Anfang des Texts, dann das Feld `rolle` im Kurzbefehl, dann die Rolle der genannten Person (z. B. Mitarbeiter → Personal), dann die Standard-Rolle, sonst deine erste Rolle.
- **Zugang widerrufen:** Geht das iPhone verloren, widerrufe den Zugang unter **Einstellungen → API-Zugänge**. Der Kurzbefehl funktioniert dann nicht mehr.

## Per API und MCP

`POST /api/schnell` mit API-Token (Recht **schreiben**) oder aus der angemeldeten App.

- Body JSON `{"text": "…", "rolle": "S"}` (`rolle` optional), `text/plain` (nur der Text) oder ein Formular mit Feld `text`.
- Antwort `201` mit `{"ok": true, "id": 123, "titel": "…", "rolle": "S", "antwort": "Notiert: …"}`, bei neuen Personen zusätzlich `neue_personen`.
- Mit `Accept: text/plain` kommt nur der Satz, auch bei Fehlern („Nicht notiert: …“).
- `403`, wenn der Zugang kein Recht *schreiben* hat oder die Funktion ausgeschaltet ist.

```bash
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Accept: text/plain" \
  -d '{"text":"S Backup-Bericht prüfen bis fr"}' https://<deine-adresse>/api/schnell
```

Per MCP gibt es dafür kein eigenes Werkzeug: `aufgabe_anlegen` versteht dieselbe Kurzschrift (Feld `kurzschrift`).

## Datenschutz und Kryptografie, ehrlich

- **Der Token steckt im Kurzbefehl.** Wer den Kurzbefehl samt Token hat, kann in deinem Namen Aufgaben anlegen und lesen (Recht *lesen* ist immer dabei), aber keine vertraulichen Aufgaben sehen, wenn du *vertraulich* nicht vergibst. Teile den Kurzbefehl nicht weiter; wenn doch, den Token vorher entfernen.
- **iCloud:** Kurzbefehle werden über iCloud zwischen deinen Geräten abgeglichen, also auch der Token. Nach Apples Angaben ist das nur mit eingeschaltetem „Erweiterten Datenschutz für iCloud“ Ende-zu-Ende-verschlüsselt; sonst hat Apple technisch Zugriff.
- **Siri:** Das Diktat wird je nach Gerät und Einstellung auf dem Gerät oder bei Apple verarbeitet. Sprich keine vertraulichen Inhalte ein, wenn du das nicht willst.
- **Transport:** Der Kurzbefehl spricht die App über HTTPS an, genau wie die App selbst. Kann der Reverse Proxy noch keinen Post-Quanten-Schlüsselaustausch (ML-KEM), ist dieses TLS klassisch, eine bekannte Ausnahme. Der Token selbst ist ein 256-Bit-Zufallswert ohne Signatur; der Server speichert nur seinen SHA-256-Hash.
- **Gespeichert:** Titel und Notiz liegen wie alle Aufgaben mit deinem Datenschlüssel verschlüsselt (AES-256-GCM). Als Herkunft der Aufgabe merkt sich die App „api“.
