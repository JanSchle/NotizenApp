# Personalakte

## Wozu

Die Personalakte sammelt übers Jahr, was du fürs Jahresgespräch mit einem Mitarbeiter brauchst: Ziele mit ihrem Stand, Feedback (Lob und Kritik), Notizen und Entwicklung (Weiterbildungen, Entwicklungsziele). Statt im Dezember alles aus Mails und Erinnerung zusammenzusuchen, notierst du es gleich, wenn es passiert. Am Jahresende erzeugt die App daraus eine Zusammenfassung zum Kopieren.

Die Personalakte gibt es für Personen mit der Beziehung **Mitarbeiter**. Sie ist immer vertraulich, auch ohne dass du etwas markierst.

## So geht's, Schritt für Schritt

### Einträge anlegen

1. Öffne **Personen** und tippe den Mitarbeiter an, z. B. Martina.
2. Scrolle zum Abschnitt **Personalakte**. Solange das Auge oben rechts geschlossen ist, siehst du nur die Anzahl der Einträge („2 Ziele, 3 Feedback“).
3. Tippe auf das **Auge** oben rechts (oder auf **Vertrauliches zeigen** im Abschnitt). Jetzt lädt die App die Inhalte.
4. Tippe auf **+ Eintrag**.
5. Wähle die **Art**:
   - **Ziel**: mit Status *offen*, *erreicht*, *teilweise* oder *verfehlt*. Ein Ziel bezieht sich meist aufs ganze Jahr; lass dafür **Jahresziel** angehakt und trage das Jahr ein. Ohne Haken gibst du einen Tag an (z. B. eine Frist).
   - **Feedback**: was gut lief oder was besser werden soll, mit Datum.
   - **Entwicklung**: Weiterbildung, Schulung, Zertifikat, Entwicklungsziel.
   - **Notiz**: alles andere (Wünsche, Rahmenbedingungen, Absprachen).
6. Gib einen kurzen **Titel** und bei Bedarf einen längeren **Text** ein und tippe **Speichern**.

### Einträge ändern und löschen

- **Bearbeiten** unter einem Eintrag öffnet das Formular, z. B. um bei einem Ziel den Status von *offen* auf *erreicht* zu setzen.
- **Löschen** fragt einmal nach und entfernt den Eintrag endgültig.
- Mit **Alle · Ziele · Feedback · Entwicklung · Notizen** filterst du die Liste.

### Zusammenfassung fürs Jahresgespräch

1. Auge einschalten, im Abschnitt **Personalakte** auf **Jahresgespräch** tippen.
2. Oben das **Jahr** wählen (aktuelles und die beiden davor).
3. Die App zeigt:
   - **Ziele** mit Status (und wie viele erreicht sind)
   - **Feedback** in zeitlicher Reihenfolge
   - **Entwicklung und Weiterbildung**
   - **Notizen**
   - **im Jahr besprochene Themen**: deine Gesprächsthemen mit der Person (`+Name`), die du im Jahr als erledigt abgehakt hast
   - **delegiert und erledigt**: Aufgaben, die du an die Person delegiert hattest (`>Name`) und die im Jahr erledigt wurden
4. **Kopieren** legt den Text in die Zwischenablage, z. B. für die Vorbereitung in Word oder OneNote.

Vertrauliche Aufgaben erscheinen in der Zusammenfassung mit Titel, weil du sie nur bei offenem Auge siehst. Über die API kannst du sie ausblenden (siehe unten); dann steht dort nur ihre Anzahl.

## Beispiele

- Nach dem Quartals-1:1 mit Max: **Ziel** „Notfallhandbuch fertigstellen“, Jahresziel 2026, Status *teilweise*, Text „Kapitel 1–3 fertig, Kapitel 4 bis Juni“.
- Ein Kunde lobt Martina per Mail: **Feedback** „Lob vom Kunden für die Workshop-Moderation“ mit dem Datum der Mail.
- Max meldet sich zur Schulung an: **Entwicklung** „Schulung Incident Response“.
- Martina wünscht sich ab Herbst Teilzeit: **Notiz** „Wunsch nach Teilzeit ab Oktober“.
- Im Dezember: **Jahresgespräch** → Jahr 2026 → **Kopieren** und in die Gesprächsvorbereitung einfügen.

## Einstellungen

Unter **Einstellungen → Funktionen → Personalakte** schaltest du die Funktion aus und wieder ein. Ausgeschaltet verschwindet der Abschnitt im Personen-Detail; die Einträge bleiben gespeichert und sind nach dem Einschalten wieder da.

Die Beziehung einer Person (Mitarbeiter, Chef, Kollege …) änderst du an der Person über das Zahnrad. Neue Einträge gibt es nur bei *Mitarbeiter*. Hat eine Person schon Einträge und ändert sich die Beziehung, bleiben die Einträge sichtbar.

## Per API und MCP

Alle Inhalte nur aus der angemeldeten App oder mit einem API-Zugang mit Recht **vertraulich**. Ohne dieses Recht antwortet die API mit 403 und der MCP-Server mit einer Fehlermeldung; nur die Anzahl ist abrufbar.

| Methode und Pfad | Zweck | Recht |
|---|---|---|
| `GET /api/personen/{id}/akte/anzahl` | Anzahl je Art, keine Inhalte | lesen |
| `GET /api/personen/{id}/akte?jahr=2026` | Einträge (neueste zuerst), optional ein Jahr | lesen + vertraulich |
| `POST /api/personen/{id}/akte` | Eintrag anlegen: `art`, `titel`, optional `datum` (YYYY-MM-DD oder YYYY), `status` (nur Ziele), `text` | schreiben + vertraulich |
| `PATCH /api/akte/{id}` | Eintrag ändern, nur genannte Felder | schreiben + vertraulich |
| `DELETE /api/akte/{id}` | Eintrag löschen | schreiben + vertraulich |
| `GET /api/personen/{id}/akte/zusammenfassung?jahr=2026` | Zusammenfassung, Feld `text` kopierfertig; `vertrauliche=0` lässt Titel vertraulicher Aufgaben weg | lesen + vertraulich |

Beispiel:

```bash
curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"art":"feedback","titel":"Gute Moderation im Workshop","datum":"2026-03-12"}' \
  https://<deine-adresse>/api/personen/12/akte
```

MCP-Werkzeuge (z. B. in Claude):

- `personalakte` (liest): `person` (Name, Kürzel oder ID), optional `jahr`, mit `zusammenfassung: true` die Zusammenfassung fürs Jahresgespräch. Beispiel: „Fass mir die Personalakte von Martina für 2026 zusammen.“
- `personalakte_eintrag` (schreibt): anlegen mit `person`, `art`, `titel`, optional `datum`, `status`, `text`; ändern mit `id` und den geänderten Feldern; löschen mit `id` und `loeschen: true`. Beispiel: „Trag bei Max als Feedback ein: hat das Audit souverän begleitet.“

## Datenschutz und Kryptografie, ehrlich

- **Verschlüsselt gespeichert:** Titel und Text jedes Eintrags liegen mit deinem persönlichen Datenschlüssel verschlüsselt in der Datenbank (AES-256-GCM, symmetrisch, mit 256-Bit-Schlüssel auch gegen Quantenrechner robust). Im Klartext stehen dort nur Art, Datum, Status und zu welcher Person der Eintrag gehört.
- **Immer vertraulich:** In der App erscheinen Inhalte nur bei offenem Auge; beim Schließen verwirft die Oberfläche sie wieder. Die App lädt sie auch erst, wenn das Auge offen ist. API-Zugänge ohne Recht *vertraulich* bekommen keine Inhalte.
- **Nicht in Mails und Mitteilungen:** Erinnerungs-Mails und Push-Mitteilungen enthalten nie etwas aus der Personalakte.
- **Sicherung:** Die Einträge gehören zu deinen Daten und kommen in deine verschlüsselte Sicherung.
- **Was die App nicht schützen kann:** Kopierst du die Zusammenfassung, liegt sie im Klartext in der Zwischenablage und dort, wo du sie einfügst. Auf einem geteilten Bildschirm sieht jeder, was bei offenem Auge angezeigt wird.
- **Transport:** Die Verbindung zur App läuft über das HTTPS des Servers. Kann der Reverse Proxy noch keinen Post-Quanten-Schlüsselaustausch (ML-KEM), ist dieses TLS klassisch, eine bekannte Ausnahme (siehe API und MCP-Server).
- **Rechtlicher Rahmen:** Notizen über Mitarbeiter sind personenbezogene Daten. Halte dich an die Regeln deines Hauses (Betriebsvereinbarung, Löschfristen) und schreibe nur, was du auch im Gespräch sagen würdest. Mitarbeiter haben ein Auskunftsrecht.
