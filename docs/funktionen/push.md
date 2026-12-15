# Mitteilungen auf dem iPhone

## Wozu

Die App meldet sich von selbst, ohne dass du sie öffnest:

- **morgens einmal**, wenn etwas überfällig, heute fällig oder heute nachzuhaken ist, z. B. „3 Punkte heute: 1 überfällig, 2 nachhaken“
- **zeitnah** (innerhalb von etwa 10 Minuten), wenn dir ein Kollege in der App eine Aufgabe zuweist, z. B. „Neue Aufgabe von Max zugewiesen“

Ein Tipp auf die Mitteilung öffnet die App auf **Heute**. Die Mitteilung nennt nur Zahlen (und bei Zuweisungen den Namen des Kollegen), nie den Titel einer Aufgabe.

## So geht's, Schritt für Schritt

### iPhone und iPad (ab iOS bzw. iPadOS 16.4)

Apple erlaubt Mitteilungen nur für Web-Apps, die auf dem Home-Bildschirm liegen.

1. Öffne die App in **Safari** und melde dich an.
2. Tippe auf **Teilen** (Quadrat mit Pfeil) → **Zum Home-Bildschirm** → **Hinzufügen**.
3. Öffne die App ab jetzt über das Symbol auf dem Home-Bildschirm (nicht über Safari).
4. Tippe oben rechts auf das Zahnrad (**Einstellungen**) und scrolle zu **Mitteilungen auf diesem Gerät**.
5. Tippe auf **Auf diesem Gerät einschalten**. iOS fragt, ob die App Mitteilungen senden darf: **Erlauben**.
6. Tippe auf **Test senden**. Nach wenigen Sekunden kommt „Test: Mitteilungen kommen an.“
7. Stelle die Uhrzeit der **Morgen-Mitteilung** ein (Standard 07:30).

### Mac und andere Geräte

Safari (ab macOS 13), Chrome, Edge und Firefox können ebenfalls Mitteilungen empfangen. Schritte 4 bis 7 wie oben; die Erlaubnis fragt der Browser ab. Jedes Gerät schaltest du einzeln ein; der Test geht an alle eingeschalteten Geräte.

### Ausschalten

- Nur auf diesem Gerät: **Einstellungen → Mitteilungen auf diesem Gerät → Ausschalten**.
- Überall: **Einstellungen → Funktionen → Mitteilungen auf dem iPhone** ausschalten.
- Oder in iOS: **Einstellungen → Mitteilungen → Aufgaben**.

### Wenn nichts ankommt

- „App nicht auf dem Home-Bildschirm“: siehe Schritt 2 und 3.
- „Mitteilungen sind verweigert“: in iOS unter **Einstellungen → Mitteilungen → Aufgaben** erlauben, auf dem Mac unter **Systemeinstellungen → Mitteilungen** bzw. in den Website-Einstellungen des Browsers.
- Fokus oder „Nicht stören“ hält Mitteilungen zurück.
- Aus- und wieder einschalten legt das Abo neu an. Meldet ein Push-Dienst ein Abo als ungültig, löscht die App es von selbst.
- Bist du in der App abgemeldet, kommt nur „Aufgaben: Neues für dich“ ohne Zahlen.

## Beispiele

- 07:30, zwei Aufgaben überfällig, eine heute fällig: „3 Punkte heute: 2 überfällig, 1 heute fällig“.
- 10:12, Max weist dir in der App eine Aufgabe zu: „Neue Aufgabe von Max zugewiesen“. Du nimmst sie unter Heute an oder lehnst sie ab.
- Nichts steht an: morgens kommt keine Mitteilung.
- Du stellst die Zeit auf 06:45, weil du früh pendelst. Die Mitteilung kommt dann zwischen 06:45 und 06:55 (die App prüft alle 10 Minuten). War der Server um diese Zeit nicht erreichbar, holt die App sie bis zu drei Stunden später nach, danach nicht mehr.

## Einstellungen

- **Ein- und ausschalten:** **Einstellungen → Funktionen → Mitteilungen auf dem iPhone**. Ausgeschaltet verschickt der Server nichts mehr, und der Abschnitt in den Einstellungen verschwindet. Die Abos deiner Geräte bleiben gespeichert, bis du sie auf dem Gerät ausschaltest.
- **Uhrzeit:** **Einstellungen → Mitteilungen auf diesem Gerät → Morgen-Mitteilung um** (gilt für alle Geräte, Berliner Zeit).
- Höchstens zehn Geräte je Konto; ein elftes ersetzt das älteste.

## Per API und MCP

Push ist an ein Gerät und die angemeldete App gebunden. Alle Routen gehen nur aus der Sitzung, nicht mit API-Token:

| Methode und Pfad | Zweck |
|---|---|
| `GET /api/push/schluessel` | öffentlicher VAPID-Schlüssel für `pushManager.subscribe` |
| `GET /api/push/status` | eingeschaltete Geräte und Uhrzeit |
| `POST /api/push/abo` | Abo speichern: `{"endpoint": "…", "geraet": "iPhone"}` |
| `DELETE /api/push/abo` | Abo löschen: `{"endpoint": "…"}` |
| `POST /api/push/test` | Test an alle eigenen Geräte |
| `GET /api/push/inhalt` | Inhalt der Mitteilung (holt der Service Worker) |

Die Uhrzeit ist die Einstellung `alltag:push_zeit` (`HH:MM`), lesbar und änderbar über `GET`/`PUT /api/einstellungen/alltag:push_zeit`. Ein MCP-Werkzeug gibt es nicht.

## Datenschutz und Kryptografie, ehrlich

Push ist eine **bewusst akzeptierte Ausnahme** von der Regel „nur quantensichere Verfahren“. Ohne die Push-Dienste der Hersteller gibt es keine Mitteilungen auf dem iPhone, und diese Dienste bieten heute keine quantensicheren Verfahren an.

- **Der Weg:** Der Server schickt ein Signal an den Push-Dienst des Herstellers: Apple (iPhone, iPad, Safari auf dem Mac), Google (Chrome, Android), Microsoft (Edge unter Windows) oder Mozilla (Firefox). Der Dienst stellt es deinem Gerät zu. Der Hersteller erfährt also, dass und wann die App dir etwas meldet.
- **Kein Inhalt beim Hersteller:** Das Signal ist leer. Es gibt deshalb auch keine Inhaltsverschlüsselung nach RFC 8291 (die würde ECDH auf P-256 nutzen, ebenfalls nicht quantensicher). Erst dein Gerät holt die Zahlen über die eigene Verbindung der App (`GET /api/push/inhalt`, mit deiner Anmeldung) und zeigt sie an. Titel von Aufgaben verlassen den Server dabei nie, auch nicht in Richtung deines Geräts, und schon gar nicht beim Hersteller.
- **Anmeldung beim Push-Dienst (VAPID):** Der Server weist sich mit einer ES256-Signatur aus (ECDSA auf P-256, RFC 8292). Das ist **nicht quantensicher**. Ein Angreifer mit einem großen Quantenrechner könnte den Schlüssel aus dem öffentlichen Teil berechnen und, wenn er zusätzlich die geheime Abo-Adresse deines Geräts kennt, selbst leere Signale schicken; dann käme schlimmstenfalls „Aufgaben: Neues für dich“ bzw. dein aktueller Stand über deine eigene Verbindung. An Inhalte käme er so nicht. Der private Schlüssel liegt mit dem Hauptschlüssel des Servers verschlüsselt (AES-256-GCM) in der Datenbank, wie das SMTP-Passwort.
- **Verbindung zum Push-Dienst:** Der Server bietet zuerst den hybriden Post-Quanten-Schlüsselaustausch `X25519MLKEM768` an, klassische Verfahren nur als Rückfall, weil die Dienste sonst nicht erreichbar wären. Welches Verfahren ausgehandelt wurde, steht im Server-Protokoll. Bei Apple ist es vermutlich noch klassisch, also **nicht quantensicher**; übertragen wird dort aber nur das leere Signal und die VAPID-Signatur. Die Zertifikate der Push-Dienste sind klassisch signiert (RSA bzw. ECDSA).
- **Deine Verbindung zur App:** Das Abholen der Zahlen läuft über das HTTPS der App, wie die App selbst. Kann der Reverse Proxy noch kein ML-KEM, ist dieses TLS klassisch, eine bekannte Ausnahme.
- **Gespeichert:** Je Gerät die Adresse des Abos (verschlüsselt mit deinem Datenschlüssel), ihr SHA-256-Hash, ein Gerätename wie „iPhone“, Zeitpunkt der letzten Zustellung und ein Fehlerzähler. Die Schlüssel des Abos für Inhaltsverschlüsselung speichert die App nicht, weil sie keinen Inhalt sendet. Die Abos gehören nicht in die Sicherung; nach einer Wiederherstellung schaltest du Mitteilungen auf jedem Gerät neu ein.
- **Auf dem Sperrbildschirm** steht die Mitteilung mit ihren Zahlen. Wer das nicht möchte, stellt in iOS die Vorschau für die App auf „Wenn entsperrt“.
