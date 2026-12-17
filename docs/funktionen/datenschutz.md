# Datenschutz: Meine Daten und Löschfristen

## Wozu

Die App speichert viel Persönliches: Aufgaben mit Verlauf, Gesprächsprotokolle, Personalakten, Zielkarten. Damit das nicht ewig liegen bleibt und du jederzeit weißt, was gespeichert ist, gibt es drei Dinge:

- **Datenauskunft:** alle deine Daten entschlüsselt als Zip zum Herunterladen.
- **Konto löschen:** dein Konto mit allen Daten selbst löschen, ohne den Admin fragen zu müssen.
- **Löschfristen:** Alte Daten löscht die App nach festen Fristen von selbst. 30 Tage vorher siehst du, was betroffen ist, und kannst Einzelnes aufschieben.

Die Funktion ist immer eingeschaltet.

## So geht's, Schritt für Schritt

### Datenauskunft herunterladen

1. Öffne **Konto** und scrolle zu **Meine Daten**.
2. Tippe auf **Datenauskunft herunterladen**.
3. Gib zur Bestätigung dein **Passwort** ein und tippe **Herunterladen**.
4. Du bekommst eine Zip-Datei, z. B. `datenauskunft-martina-2026-12-17.zip`, mit zwei Dateien:
   - `daten.md`: zum Lesen, mit Konto, Aufgaben samt Verlauf, Personen, Gesprächsprotokollen, Personalakte, Zielkarten (Überblick), Entscheidungen, Regelterminen, Vorhaben, API-Zugängen und Sicherheitsprotokoll.
   - `daten.json`: alles vollständig und maschinenlesbar, auch Einstellungen, Dashboards und die Inhalte der Zielkarten.

Die Datei enthält alles im **Klartext**, auch vertrauliche Aufgaben. Lege sie nur an einem sicheren Ort ab und lösche sie, wenn du sie nicht mehr brauchst. Der Abruf steht in deinem Anmeldeverlauf (Konto → Anmeldeverlauf).

Nicht enthalten sind Inhalte anderer Konten (auch nicht deren Kopie einer Aufgabe, die du ihnen zugewiesen hast), Geheimnisse wie Passwort-Hash, Zwei-Faktor-Geheimnis und API-Tokens im Klartext sowie die Server-Sicherungen.

### Konto löschen

1. Öffne **Konto → Meine Daten** und tippe **Konto löschen …**.
2. Lies, was gelöscht wird (siehe unten).
3. Gib dein **Passwort**, den aktuellen **Code aus der Authenticator-App** und zur Bestätigung deinen **Benutzernamen** ein.
4. Tippe **Konto endgültig löschen**. Du wirst abgemeldet.

Was dabei passiert:

- Gelöscht werden sofort alle deine Aufgaben mit Verlauf, Personen, Gesprächsprotokolle, Personalakten, Zielkarten, Entscheidungen, Regeltermine, Dashboards, Einstellungen, API-Zugänge und Anmeldungen.
- **Gemeinsame Vorhaben** gehen an ein anderes Mitglied über (das am längsten beteiligte); ohne weitere Mitglieder werden sie gelöscht. Laufende Zuweisungen mit Kollegen werden beendet.
- Die **Admins bekommen eine Mail**, dass das Konto gelöscht wurde, mit Benutzername und Uhrzeit, ohne Inhalte.
- Einträge im **Sicherheitsprotokoll** (Anmeldungen usw.) bleiben bis zum Ablauf ihrer Frist (Standard 180 Tage), damit der Admin Missbrauch nachvollziehen kann.
- Die **Server-Sicherungen** werden 14 Tage aufbewahrt. Bis dahin stecken deine Daten noch darin, danach sind sie auch dort weg.

Das lässt sich nicht rückgängig machen. Lade vorher bei Bedarf die Datenauskunft herunter. Der letzte aktive Admin kann sich nicht selbst löschen; er ernennt zuerst einen anderen Admin.

### Löschfristen

Der Admin stellt die Fristen für alle Konten ein (Verwaltung → Datenschutz). Die Vorschläge:

| Daten | Frist | gezählt ab |
|---|---|---|
| Erledigte und verworfene Aufgaben | 2 Jahre | Erledigung bzw. Verwerfen |
| Gesprächsprotokolle | 2 Jahre | dem Gespräch |
| Entscheidungen | nie (einstellbar) | dem Datum der Entscheidung |
| Zielkarten | 3 Jahre | Ende des Zielzeitraums |
| Personalakte einer Person | 3 Jahre | dem Inaktiv-Setzen der Person |
| Sicherheitsprotokoll | 180 Tage | dem Ereignis |

Deine aktuellen Fristen stehen unter **Konto → Meine Daten**.

**Vorwarnung:** 30 Tage vorher steht auf **Heute** der Abschnitt **Wird gelöscht**, nach Art gruppiert mit Anzahl und Datum. Antippen klappt die Liste auf (Titel vertraulicher Aufgaben erscheinen nicht). Ist deine E-Mail-Erinnerung eingeschaltet (Konto → Erinnerungen per E-Mail), bekommst du zusätzlich eine Mail, sobald neue Einträge in die Vorwarnung kommen. Die Mail nennt nur Anzahl und Datum, keine Titel.

**Aufschieben:** Neben jedem Eintrag steht **Aufschieben**. Mit einem Grund (z. B. „Gewährleistung läuft noch“) verschiebt sich das Löschdatum um ein Jahr. Der Aufschub steht im Anmeldeverlauf, bei Aufgaben zusätzlich im Verlauf der Aufgabe. Du kannst mehrfach aufschieben.

**Löschen:** Einmal am Tag (ab 6 Uhr) löscht die App, was fällig ist. Bei Aufgaben gilt: Eine Aufgabe mit Unteraufgaben wird erst gelöscht, wenn auch alle Unteraufgaben fällig sind. Ist eine Unteraufgabe noch offen, bleibt die ganze Aufgabe stehen. Mit der Aufgabe gehen ihr Verlauf, die Zuordnung zu Personen und Abhängigkeiten weg. Bei der Personalakte werden die Einträge gelöscht, die Person selbst bleibt.

**Inaktive Person:** Setzt du eine Person auf inaktiv (Personen → Person → Bearbeiten → Als inaktiv markieren), nennt die App gleich, wann ihre Personalakte und ihre Zielkarten gelöscht werden. Aktivierst du sie wieder, beginnt die Frist der Personalakte beim nächsten Inaktiv-Setzen neu.

## Beispiele

- Martina hat die Firma verlassen. Du setzt sie inaktiv; die App meldet „Gelöscht werden: Personalakte am 17.12.2029, Zielkarten am 31.12.2028“.
- Auf Heute steht „Wird gelöscht · Erledigte und verworfene Aufgaben · 4 · ab 03.01.2027“. Eine davon ist ein Angebot an die Beispiel GmbH mit laufender Gewährleistung: **Aufschieben**, Grund „Gewährleistung bis 2028“.
- Du wechselst den Arbeitgeber: erst **Datenauskunft herunterladen**, dann **Konto löschen**.

## Einstellungen

- **Löschfristen:** nur der Admin, unter Verwaltung → Datenschutz (je Art in Monaten, 6 bis 240, oder „nie löschen“). Dort steht auch, wie viele Einträge in den nächsten 30 Tagen bei wie vielen Konten fällig sind, nur als Zahl. Kürzt der Admin eine Frist, wird beim nächsten täglichen Lauf gelöscht, was danach fällig ist, ohne 30 Tage Vorwarnung.
- **Mail zur Vorwarnung:** hängt an deiner E-Mail-Erinnerung (Konto → Erinnerungen per E-Mail).

## Per API und MCP

- `GET /api/datenschutz/vorschau`: was in den nächsten 30 Tagen gelöscht wird (Recht *lesen*; ohne Recht *vertraulich* ohne Titel von Gesprächen, Zielkarten, Personalakten und Entscheidungen).
- `GET /api/personen/{id}/loeschdaten`: Löschdaten von Personalakte und Zielkarten einer Person.
- `POST /api/datenschutz/aufschieben` mit `art`, `id` und `grund`: nur aus der angemeldeten Oberfläche.
- Datenauskunft und Konto löschen gibt es **nur in der Oberfläche**, nie mit einem API-Token.

## Datenschutz und Kryptografie, ehrlich

- **Verschlüsselt:** Die Datenauskunft entsteht auf dem Server aus den verschlüsselten Daten (AES-256-GCM) und kommt über die HTTPS-Verbindung zu dir. Die Zip-Datei selbst ist nicht verschlüsselt.
- **Transport:** Kann der Reverse Proxy noch keinen Post-Quanten-Schlüsselaustausch (ML-KEM), ist dieses TLS klassisch, eine bekannte Ausnahme (siehe API und MCP-Server).
- **Bestätigung:** Datenauskunft nur mit Passwort, Konto löschen mit Passwort und Zwei-Faktor-Code (TOTP, symmetrisch). Nach mehreren Fehlversuchen wartet die App mit der nächsten Prüfung.
- **Aufschub-Grund:** verschlüsselt gespeichert.
- **Sicherungen:** Gelöschtes steckt bis zu 14 Tage in den täglichen Server-Sicherungen. Deine eigene Sicherung (Sicherung und Wiederherstellung) bewahrst du selbst auf; was du dort einspielst, kommt mit seinem alten Datum zurück und wird beim nächsten Lauf wieder fällig.
- **Rechtlicher Rahmen:** Die Fristen sind Vorschläge und keine Rechtsberatung. Sie sollten mit dem Datenschutzbeauftragten und dem Betriebsrat abgestimmt werden.
