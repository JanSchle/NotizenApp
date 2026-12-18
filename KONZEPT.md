# Konzept: Aufgaben-App für Führungskräfte

Stand: 15.12.2026 · Status: **M1 bis M1.7, M2 (Notizbuch-Scan), Kalender, Kanban und Dashboards, Zuweisungen an Kollegen und Alltagsfunktionen gebaut**

---

## 1. Ziel

Eine Web-App für Führungskräfte mit vielen Terminen, die viel delegieren und Notizen gern von Hand schreiben. Alle Aufgaben aus mehreren Rollen landen an einer Stelle. Die App läuft auf dem Mac im Browser und auf dem iPhone als installierbare Web-App (PWA). Was im Papier-Notizbuch steht, kommt per Foto in die App: Die App liest die Handschrift, erkennt einzelne Einträge und schlägt für jeden vor, ob er eine **neue Aufgabe** ist, eine **bestehende ergänzt** oder eine **erledigt meldet**. Du bestätigst mit einem Tipp.

Leitgedanke: **Das Notizbuch bleibt das schnellste Eingabegerät.** Die App ist das System, in dem nichts verloren geht.

## 2. Rollen

Jede Aufgabe gehört genau einer Rolle. Die Rolle steuert Farbe, Filter und typische Zusatzfelder. Die Rollen sind je Benutzer einstellbar (Abschnitt 15). Als Beispiel und Voreinstellung dienen fünf Rollen einer Führungskraft:

| Kürzel | Rolle | Typische Aufgaben | Besondere Felder |
|---|---|---|---|
| **K** | Kaufmännisch | Budget, Forecast, Angebote, Auslastung, Verträge, Rechnungen | Betrag, Kostenstelle/Projekt, Kunde |
| **P** | Personal | 1:1-Gespräche, Ziele, Entwicklung, Urlaub, Einstellungen, Beurteilungen | **Mitarbeiter** (Person), vertraulich-Markierung |
| **C** | Chef | Aufträge der eigenen Führungskraft, Zuarbeit, Berichte, Jour-fixe-Themen | Auftraggeber, „für nächsten Jour fixe“ |
| **S** | Security | Reviews, Architekturberatung, Vorfälle, Audits, Richtlinien, Schwachstellen | Bezug (System/Projekt/Kunde), Kritikalität |
| **X** | Privat | Privates, das mit in den Tag gehört | – |

## 3. Kernfunktionen (Meilenstein 1)

**Aufgaben**
- Titel, Notiz, Rolle, Status (offen · wartet auf · erledigt · verworfen), Priorität, Fälligkeit, Personen, Tags
- **„Wartet auf“ / delegiert**: an wen, seit wann, wann nachhaken. Für eine Führungskraft oft die wichtigste Liste.
- Verlauf je Aufgabe: Ergänzungen mit Datum (auch aus Notizbuch-Scans)
- Schnellerfassung in einer Zeile mit Kurzschrift, z. B.
  `P @Max Zielgespräch vorbereiten !! bis 15.1.` → Rolle P, Person Max, Priorität sehr hoch, Fälligkeit 15.01.

**Ansichten**
- **Heute / Fokus**: Überfälliges, heute Fälliges, hohe Priorität
- **Nach Rolle**: eine Spalte oder ein Reiter je Rolle
- **Wartet auf**: alles Delegierte, sortiert nach Nachhaken-Datum
- **Personen**: alles zu einer Person, z. B. als Agenda fürs nächste 1:1 oder den Jour fixe beim Chef
- **Wochenrückblick**: erledigt, neu, liegen geblieben
- Suche und Filter

**Plattform**
- Mac: Browser, Tastatur-Kürzel
- iPhone: zum Home-Bildschirm hinzufügen, Vollbild, für Daumen bedient
- Anmeldung, jeder sieht nur seine eigenen Daten

## 4. Notizbuch-Scan (Meilenstein 2)

Ablauf auf dem iPhone:

1. **Fotografieren**: eine oder mehrere Notizbuchseiten
2. **Texterkennung**: Handschrift → Text (siehe Varianten unten)
3. **Zerlegen**: Text in einzelne Einträge aufteilen, Rolle, Person, Datum und Priorität erkennen
4. **Zuordnen**: jeden Eintrag mit den offenen Aufgaben abgleichen
5. **Prüfen**: Liste mit Vorschlägen, je Eintrag *Neu · Ergänzt Aufgabe X · Erledigt X · Ignorieren*, alles änderbar
6. **Übernehmen**: Die Transkription bleibt im Verlauf der Aufgaben, damit du später nachsehen kannst

Bereits gescannte Seiten erkennt die App wieder, damit nichts doppelt entsteht.

### Varianten der Texterkennung

| Variante | Wie | Qualität bei Handschrift | Wohin gehen Daten |
|---|---|---|---|
| **A: Apple auf dem Gerät + KI nur für Text** | iOS-Kurzbefehl nutzt die eingebaute Texterkennung (Live Text) und schickt den Text an die App. Zuordnung per KI nur auf Textbasis, optional mit Pseudonymisierung der Namen | gut bei ordentlicher Schrift, schwächer bei Kürzeln, Pfeilen, Durchgestrichenem | Foto bleibt auf dem iPhone, nur Text geht an die KI |
| **B: KI-Bildverständnis (Claude)** | Foto geht an Claude, das liest, zerlegt und zuordnet in einem Schritt | sehr gut, versteht auch Pfeile, Häkchen, Durchgestrichenes, Randnotizen | Foto und Aufgabenliste gehen an Claude |
| **C: rein lokal** | Apple-Texterkennung + Regeln | wie A, Zuordnung nur über Stichworte | nichts verlässt deine Geräte |

Gewählt ist Variante B (Abschnitt 10, Umsetzung in Abschnitt 14). Die Zuordnung wird umso besser, je mehr Struktur im Notizbuch steckt. Ein Vorschlag für eine leichte Kurzschrift steht in Abschnitt 7.

## 5. Technik

- **Eine Codebasis, TypeScript**: Backend mit Node.js und SQLite (eine Datei, einfach zu sichern), Frontend als PWA mit React
- **Speicherung**: auf dem Server, Inhalte verschlüsselt, tägliche Sicherung
- **Sicherheit** von Anfang an:
  - öffentlich erreichbar nur über HTTPS, möglichst mit **quantensicherem Schlüsselaustausch** (Abschnitt 13), Login Pflicht, Bremse gegen Passwort-Raten, zweiter Faktor per TOTP
  - Daten verschlüsselt in der Datenbank (Abschnitt 11)
  - sichere Session-Cookies, CSP, keine Fremd-Skripte/CDNs
  - Personalaufgaben als „vertraulich“ markierbar, in Listen nur abgekürzt sichtbar
  - Export (JSON/CSV/Markdown) jederzeit, kein Lock-in
- **Git**: Daten, Fotos, Schlüssel und Angaben zum eigenen Server werden **nie** eingecheckt (`.gitignore`: `data/`, `.env`, `.deploy.env`, `deploy/lokal/`).

### Wo läuft die App?

Zum Ausprobieren lokal auf dem Mac (iPhone im selben WLAN). Dauerhaft als Docker-Container auf einem eigenen Server hinter einem beliebigen Reverse Proxy mit TLS (Abschnitt 11).

## 6. Datenmodell (vereinfacht)

```
Aufgabe       id, titel, notiz, rolle(A–Z, je Benutzer), status, prioritaet, faellig_am,
              wartet_auf_person, nachhaken_am, vertraulich, erstellt, erledigt_am, quelle(manuell|scan|api|mcp),
              personen[] (erste = Hauptperson), parent_id, haengt_von[]   ← seit Migration 6
Person        id, name, kuerzel, beziehung(Mitarbeiter|Chef|Kollege|Kunde|Privat|Sonstige)
Eintrag       id, aufgabe_id, datum, text, scan_id        ← Verlauf/Ergänzungen
Scan          id, foto, seitendatum, erkannter_text, status
ScanVorschlag id, scan_id, text, aktion(neu|ergaenzen|erledigt|ignorieren), aufgabe_id, bestaetigt
Tag           id, name   (n:m zu Aufgabe)
```

## 7. Notizbuch-Kurzschrift (optional)

Die gedruckte Fassung ist die A6-Karte `docs/kurzschrift-karte.html`. PDF für den Druck mit `swift scripts/karte-pdf.swift`, Ausgabe in `druck/`, nicht im Repo, weil die Namen deines Teams eingesetzt werden. In der App gibt es die Karte unter `#/karte`, erzeugt aus den eigenen Rollen und Personen. Vorderseite: Kurzschrift, die die App versteht. Rückseite: Zeichen für den Scan (Abschnitt 14).

Nur ein Angebot. Die App funktioniert auch ohne, mit Kurzschrift wird sie aber deutlich treffsicherer.

| Zeichen | Bedeutung |
|---|---|
| `☐` oder `–` am Zeilenanfang | neue Aufgabe |
| `✓` / durchgestrichen | erledigt |
| `→ Name` | delegiert / wartet auf Name |
| Rollenbuchstabe (z. B. `K` `P` `C` `S`) am Zeilenanfang | Rolle |
| `@Name` | Person |
| `!` / `!!` | Priorität |
| Datum oben auf der Seite | Seitendatum, Erkennung von Doppel-Scans |

## 8. Meilensteine

| # | Inhalt | Ergebnis |
|---|---|---|
| **M1** | Grundgerüst: Aufgaben, fünf Rollen, Ansichten, Schnellerfassung, Login, PWA, lokaler Testbetrieb | Test im Alltag |
| **M1.5** | Betrieb auf einem Server: Docker-Container hinter Reverse Proxy mit TLS, verschlüsselte Datenbank, mehrere Benutzer, PQ-TLS wo möglich (Abschnitte 11, 13) | erst nach erfolgreichem Test |
| **M1.6** | API für externe Anbindungen und MCP-Server (Abschnitt 12) | Aufgaben aus Claude, Skripten und anderen Werkzeugen |
| **M1.7** | Benutzerverwaltung: Einladungen, Admin-Bereich, Sicherheitsprotokoll, eigene Rollen je Benutzer (Abschnitt 15) | andere nutzen das Werkzeug für sich |
| **M2** | Notizbuch-Scan: Foto, Texterkennung, Zerlegen, Prüfansicht, Übernahme. Erkennung in Abschnitt 14 | Notizbuch → App |
| **M3** | Kalender, Kanban, Dashboards (Abschnitt 17); Zuordnung zu bestehenden Aufgaben, Erledigt-Erkennung, Doppel-Scan-Schutz | weniger Nacharbeit |
| **M4** | Komfort: Erinnerungen, wiederkehrende Aufgaben, 1:1- und Jour-fixe-Agenda, Wochenrückblick, Export (Abschnitt 19) | rundes Werkzeug |

Jeder Meilenstein endet mit einem Stand, der im Alltag ausprobiert wird, bevor der nächste beginnt.

## 9. Annahmen zur Arbeitsweise

Die Zielgruppe arbeitet typischerweise so. Daraus folgen die Designentscheidungen:

| Annahme | Umsetzung |
|---|---|
| Jede Aufgabe hat genau eine Hauptrolle | Rolle ist Pflichtfeld, Querbezüge über Tags |
| Überschaubare Mengen, etwa 20 offene Aufgaben und 5–10 neue pro Tag | Listen bleiben kurz; Fokus auf schnelles Erfassen und Abschließen. Unteraufgaben gibt es, aber keine Projekthierarchie (Abschnitt 16) |
| Privates gehört mit in den Tag | eigene Rolle **Privat** (Kürzel `X`) |
| Eher freie Arbeitsweise, der Tag ist voller Termine, Aufgaben entstehen in Terminen | Jede Aufgabe kann einen **Termin-Kontext** haben (Meeting + Datum). Vorschlag für einen Tagesrhythmus siehe unten |
| **Ein großer Teil der Aufgaben ist delegiert** | „Wartet auf“ ist eine zentrale Ansicht; Delegieren mit einem Zeichen (`>Name`), Nachhaken-Datum automatisch +3 Werktage |
| Keine feste Wochenplanung | Ansicht **Woche** mit geführtem Wochenrückblick, später die Wochenplanung (Abschnitt 19) |
| Das Notizbuch wird abends übertragen | **Tagesabschluss** als geführter Ablauf |
| Mehrere direkte Mitarbeiter mit regelmäßigen 1:1 | Personen mit Bereich; je Person eine **Agenda** aus Themen und delegierten Aufgaben. Namen liegen nur in der Datenbank, nie im Repository |
| Regelmäßiger Jour fixe mit dem Chef | Person „Chef“ mit Agenda; Themen der Rolle C landen dort |
| Erledigtes wird im Notizbuch abgehakt oder durchgestrichen | Scan schlägt „erledigt“ vor |
| Im Umfeld sind Office-Werkzeuge üblich, ein Export reicht | Export CSV (Excel, `;`-getrennt, UTF-8), Markdown, JSON |
| Erinnerungen sollen aufs iPhone kommen | Web Push über die PWA (braucht HTTPS) und E-Mail-Erinnerungen |

Wer dienstliche Aufgaben und Personalthemen in der App speichert und per Claude auswerten lässt, prüft vorher die Regeln der eigenen Organisation.

## 10. Designentscheidungen

| Thema | Entscheidung | Folgen für den Bau |
|---|---|---|
| Betrieb | Test lokal, dann dauerhaft auf einem Server (Abschnitt 11) | Die **Offline-Warteschlange** bleibt: Erfassungen ohne Netz (Funkloch, Flugmodus) werden auf dem iPhone vorgemerkt und automatisch übertragen; die zuletzt geladene Liste bleibt lesbar. |
| Texterkennung | **Claude liest das Foto** (Variante B) | Kein API-Key im Repository oder auf dem iPhone. Mit dem Foto gehen nur die offenen Aufgaben (Titel, Rolle, Person) zur Zuordnung mit, keine Verläufe. Vertrauliche Aufgaben gehen nur ohne Titel mit. Das iPhone lädt nur hoch. |
| Notizbuch | **Gemischt**: Meeting-Seiten, fortlaufende Listen, eigene Zeichen | Die Erkennung muss Aufgaben aus Gesprächsnotizen herausziehen *und* reine Listen verstehen. Meeting-Überschrift und Datum werden als Kontext an die Aufgabe gehängt. |
| Oberfläche | Deutsch, hell und dunkel umschaltbar | Farben zentral als CSS-Variablen, Farbstil Navy/Petrol mit gelbem Akzent |

### Vorschlag: Rhythmus für einen Tag voller Termine

**Nach jedem Termin (30 Sekunden):** Im Notizbuch die Aufgaben mit `☐` markieren, Delegiertes mit `→ Name`. Nichts in die App tippen.

**Tagesabschluss abends (10 Minuten), geführt in der App:**
1. Notizbuchseiten des Tages fotografieren, Vorschläge prüfen
2. Eingang leeren: jede neue Aufgabe hat Rolle, ggf. Person und Fälligkeit
3. „Wartet auf“ mit Nachhaken heute: kurz nachhaken (Chat/Mail) oder Datum schieben
4. **Top 3 für morgen** markieren (max. 3, sonst ist es keine Priorität)

**Wochenrückblick Freitag (30 Minuten), geführt in der App:**
1. Was wurde erledigt? (Liste, gutes Gefühl)
2. Überfälliges: erledigen, neu terminieren, delegieren oder streichen
3. „Wartet auf“ älter als 14 Tage: eskalieren oder ins nächste 1:1
4. Agenden prüfen: Jour fixe mit dem Chef, 1:1 mit den direkten Mitarbeitern
5. Je Rolle die eine wichtigste Sache für nächste Woche festlegen

## 11. Betrieb auf einem Server (M1.5)

Die App läuft als Docker-Container hinter einem Reverse Proxy, der TLS beendet. Welcher Proxy, ist offen: nginx, Caddy, Traefik oder der eines Hosting-Panels (etwa Plesk) funktionieren gleich. Beispielpfad auf dem Server ist `/opt/aufgaben`, Beispieladresse `https://aufgaben.example.org`.

| Thema | Umsetzung |
|---|---|
| Laufzeit | Docker-Container (node:26-alpine, Docker Compose), nur an `127.0.0.1:4310` gebunden, nicht-root, Dateisystem schreibgeschützt, keine Capabilities, 256 MB. Name `aufgaben`, änderbar über `CONTAINER_NAME` |
| Reverse Proxy | leitet an `127.0.0.1:4310` weiter und setzt `Host`, `X-Forwarded-For` und `X-Forwarded-Proto`. HTTP → HTTPS per 301. HSTS setzt die App selbst, sobald eine Anfrage per HTTPS ankommt. Beispiel-Konfiguration für nginx: `deploy/nginx.example.conf` |
| Zertifikat | z. B. Let's Encrypt mit automatischer Verlängerung. TLS nur 1.3, Schlüsselaustausch `X25519MLKEM768`, sobald der Proxy es kann (Abschnitt 13) |
| Konfiguration | `.env` neben `docker-compose.yml`: `OEFFENTLICHE_ADRESSE=https://aufgaben.example.org` (Pflicht, für Links in Mails und das Plugin-Paket), optional `CONTAINER_NAME` |
| Ablage | `/opt/aufgaben/data` (Datenbank + tägliche Sicherungen, Inhalte verschlüsselt), `/opt/aufgaben/secrets/master_key` (Hauptschlüssel, 32 Byte Base64, nur Leserecht für den Container-Benutzer) |
| Verschlüsselung | Inhaltsfelder (Titel, Notiz, Verlauf, Termin, Personennamen, Fotos) mit AES-256-GCM verschlüsselt in der Datenbank. Schlüssel je Benutzer, selbst verschlüsselt mit dem Hauptschlüssel, der getrennt von Daten und Datenbanksicherung liegt. Struktur-Felder (Status, Datum, Rolle) bleiben unverschlüsselt, damit Listen und Filter schnell bleiben |
| Mehrere Benutzer | `user_id` an allen Tabellen, strikte Trennung in jeder Abfrage, Benutzerverwaltung (Abschnitt 15), Rollen je Benutzer |
| Anmeldung | Passwort (scrypt) + zweiter Faktor **TOTP** (HMAC-basiert, damit quantensicher). Passkeys bewusst nicht, weil sie auf ECDSA beruhen (Abschnitt 13). Bremse gegen Raten je Benutzer und IP, optional zusätzlich fail2ban |
| Sicherung | tägliche Sicherung der (verschlüsselten) Datenbank in `data/backups/` (14 Tage), dazu die Sicherung des Servers nach eigenem Konzept. Hauptschlüssel getrennt aufbewahren |
| Auslieferung | `scripts/deploy.sh` (siehe unten) |
| Benutzer | `docker exec -it aufgaben node scripts/benutzer.ts …` |

### Auslieferung mit `scripts/deploy.sh`

- **Ziel:** aus der lokalen, nicht eingecheckten Datei `.deploy.env` im Repository mit `ZIEL=<ssh-host>` und optional `BASIS=/opt/aufgaben`, alternativ aus gleichnamigen Umgebungsvariablen (die haben Vorrang).
- **Ablauf:** Nur ein committeter Stand wird übertragen. `git archive` geht per SSH nach `$BASIS/releases/<stand>`, der Verweis `$BASIS/app` zeigt auf die aktuelle Version, `docker-compose.yml` wird nach `$BASIS` kopiert. Das Skript bricht ab, wenn `secrets/master_key` oder `OEFFENTLICHE_ADRESSE` in `$BASIS/.env` fehlt. Danach Build mit Tests im Container, Neustart und Prüfung über `/healthz`.
- **Zurückrollen:** Verweis `app` auf eine ältere Version setzen und `docker compose up -d --build`.

### Bekannte Stolperfallen

- Ist eine Web Application Firewall mit OWASP CRS vorgeschaltet (z. B. ModSecurity), müssen die Methoden PATCH, PUT und DELETE erlaubt sein (Regel 911100). Für den Download der Leser-Skripte unter `/leser/` sperrt Regel 920440 die Endung `.sh`; sie lässt sich nur für diesen Pfad abschalten.
- Uploads bis 12 MB (Seitenfotos, Sicherungen) brauchen ein passendes `client_max_body_size` bzw. die entsprechende Grenze des Proxys.
- Ohne `X-Forwarded-Proto: https` erkennt die App HTTPS nicht.
- Teilen sich mehrere Websites eine IP-Adresse und Port 443, entscheidet der gemeinsame Proxy über den Schlüsselaustausch.

**Ausnahme von der Quanten-Vorgabe:** Kann der Reverse Proxy noch kein ML-KEM (z. B. nginx gegen OpenSSL vor 3.5 gebaut), läuft HTTPS klassisch (TLS 1.3, X25519). Die eigenen Clients (MCP-stdio, Sicherung, Plugin) verbinden sich dann nur mit der ausdrücklichen Ausnahme `AUFGABEN_KLASSISCHES_TLS=1`. Auswege: Proxy mit OpenSSL ab 3.5, oder eine eigene IP-Adresse bzw. ein eigener Port mit PQ-TLS. Inhalte in der Datenbank (AES-256-GCM), Anmeldung (scrypt + TOTP) und SSH mit PQ-Schlüsselaustausch bleiben quantensicher.

## 12. API und MCP-Server (M1.6)

**API**
- Die REST-API (`/api/...`) ist die offizielle Schnittstelle (OpenAPI-Beschreibung unter `/api/openapi.json`).
- Externe Programme melden sich mit **persönlichen API-Tokens** an statt mit dem Sitzungs-Cookie: 256 Bit Zufall, in der Datenbank nur als SHA-256-Hash, je Token Name, Ablaufdatum und Rechte (`lesen`, `schreiben`, `vertraulich`, `sicherung`, `scan`), jederzeit widerrufbar, letzte Nutzung sichtbar. Verwaltet werden sie in den Einstellungen.
- Aufruf als `Authorization: Bearer <token>`, nur über TLS, möglichst mit PQ-Schlüsselaustausch. Opake Tokens statt JWT, weil JWT-Signaturen (ECDSA/RSA) nicht quantensicher sind.
- Je Token begrenzte Anfragerate, Protokoll der schreibenden Zugriffe im Verlauf der Aufgabe (Quelle „api“ oder „mcp“).

**MCP-Server**
- Eigenes Paket im Repo (`mcp/`), das die API nutzt, also keine zweite Geschäftslogik.
- Zwei Betriebsarten:
  - **lokal (stdio)** für Claude Desktop und Claude Code auf dem Mac; Token aus dem macOS-Schlüsselbund
  - **entfernt (Streamable HTTP)** unter `https://aufgaben.example.org/roboter` (bewusst nicht der übliche Pfad), Anmeldung mit API-Token
- Werkzeuge (Auswahl, vollständige Liste in `docs/api.md`):

| Werkzeug | Zweck |
|---|---|
| `tagesueberblick` | Top 3, Überfälliges, heute Fälliges, Nachhaken |
| `aufgaben_suchen` | Filter nach Rolle, Status, Person, Tag, Text |
| `aufgabe_anlegen` | per Kurzschrift oder strukturierten Feldern |
| `aufgabe_aendern` / `aufgabe_erledigen` | Status, Fälligkeit, Delegation, Notiz |
| `verlauf_eintragen` | Stand oder Ergebnis an eine Aufgabe hängen |
| `wartet_auf` | Delegiertes je Person, fälliges Nachhaken |
| `agenda` | Agenda für 1:1 oder Jour fixe als Text |
| `wochenrueckblick` | Kennzahlen und Listen der Woche |
| `personen`, `person_anlegen`, `person_aendern` | Personen mit Beziehung, Kürzel und Bereich pflegen |

- Vertrauliche Aufgaben liefert der MCP-Server nur mit einem Token, das das Recht `vertraulich` hat, sonst verdeckt (Titel „Vertraulich“).
- Schreibende Werkzeuge sind als solche gekennzeichnet, damit der MCP-Client vorher nachfragt.

**Sicherung und Wiederherstellung** (Details in `docs/sicherung.md`)
- API und MCP liefern je Benutzer eine Sicherung aller Daten, verschlüsselt mit seinem Datenschlüssel (AES-256-GCM, gebunden an Benutzer und Zeitpunkt), abgelegt im Benutzerverzeichnis des Aufrufers (`~/Aufgaben-Sicherungen` auf dem Mac). Einspielen ersetzt alle Daten und braucht die Rechte `sicherung`, `schreiben` und `vertraulich` sowie eine Bestätigung.
- Auslöser ist der Tagesabschluss: Ein Hintergrunddienst auf dem Mac (launchd) holt nach jedem „Feierabend“ in der App eine Sicherung ab. Manuell in Claude Code mit `/tagesabschluss`.
- Grenze: Lesbar nur über den Server mit Hauptschlüssel; ersetzt nicht die Datenbanksicherung auf dem Server und die getrennte Aufbewahrung des Hauptschlüssels.
- Claude Code: Skills im Repo für das Onboarding (`/aufgaben-onboarding`), die Sicherung (`/aufgaben-sicherung`) und den Tagesabschluss-Trigger (`/tagesabschluss`).

## 13. Kryptografie: quantensicher, wo es geht

Grundsatz: Für Authentifizierung und Kommunikation nur quantensichere Verfahren. Wo eine Gegenstelle das noch nicht kann, ist die Ausnahme ausdrücklich gewählt und dokumentiert, nie ein stiller Rückfall.

| Bereich | Umsetzung | Ausnahme |
|---|---|---|
| Browser/iPhone ↔ Server | TLS 1.3 mit `X25519MLKEM768`, eingestellt am Reverse Proxy | wenn der Reverse Proxy noch kein ML-KEM kann: klassisch (X25519), Clients nur mit `AUFGABEN_KLASSISCHES_TLS=1` (Abschnitt 11) |
| Claude Code ↔ Anthropic (Leser, M2) | Claude Code bietet `X25519MLKEM768` als ersten Key-Share an, api.anthropic.com unterstützt es | Claude Code bietet zusätzlich X25519 an; abschalten lässt sich das dort nicht |
| Server → Claude-API (Leser B, geplant) | Node-TLS mit `ecdhCurve: 'X25519MLKEM768'`, `minVersion: 'TLSv1.3'`, ohne klassischen Rückfall | – |
| SSH (Deployment, Git) | `KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512@openssh.com` in `~/.ssh/config` erzwingen | – |
| Anmeldung | Passwort mit scrypt, TOTP (HMAC-SHA-1/256), Sitzungs- und API-Tokens mit 256 Bit Zufall, gespeichert als SHA-256-Hash. Alles symmetrisch bzw. hashbasiert, Grover halbiert die Sicherheit nur auf 128 Bit | – |
| Daten in der Datenbank | AES-256-GCM, Datenschlüssel je Benutzer, verpackt mit Hauptschlüssel | – |
| Sicherung auf dem Mac | Datei als Ganzes AES-256-GCM mit dem Datenschlüssel des Benutzers (Inhaltsfelder zusätzlich einzeln), Abholung über HTTPS | wie Browser ↔ Server |
| Server → SMTP (E-Mail) | ML-KEM wird zuerst angeboten. Einstellung „Schlüsselaustausch“ in der Verwaltung: „klassisch erlauben“ (Voreinstellung, X25519 als Rückfall) oder „nur quantensicher“ | wenn der SMTP-Server kein ML-KEM kann, z. B. bei vielen Mail-Anbietern. Mails enthalten deshalb nur Einmal-Links und Hinweise, keine Inhalte |
| Web Push | VAPID-Signatur (ES256) über die Push-Dienste von Apple, Google, Microsoft und Mozilla; ausgehendes TLS bietet ML-KEM zuerst an | nicht quantensicher, deshalb ohne Inhalt (Abschnitt 19) |

**Ehrliche Grenzen**
- **Zertifikats-Signaturen:** Zertifizierungsstellen und Browser kennen noch keine Post-Quanten-Signaturen (ML-DSA). Die Echtheit des Servers wird weiter mit ECDSA/RSA bestätigt. Die *Vertraulichkeit* der Verbindung ist durch ML-KEM geschützt, auch gegen „jetzt mitschneiden, später entschlüsseln“. Ein Angreifer mit Quantencomputer könnte künftig aber ein Zertifikat fälschen (aktiver Angriff in Echtzeit). Umstellen, sobald PQ-Zertifikate verfügbar sind.
- **SSH-Benutzerschlüssel** (Git-Hosting, Server) sind Ed25519, weil OpenSSH noch keine PQ-Signaturschlüssel hat. Gleiche Einordnung wie oben.
- **Passkeys/WebAuthn** werden deshalb vorerst nicht eingesetzt.
- Die eigenen Clients fallen nie still auf klassisches TLS zurück; ohne ML-KEM verbinden sie sich nur mit der ausdrücklichen Ausnahme.

## 14. Erkennung der Notizbuch-Fotos (M2)

Ausgangslage: Viele Nutzer haben Claude Code mit einem Abo, aber keinen API-Key.

### Grundidee: Der Server nimmt an, ein austauschbarer „Leser“ erkennt

Der Server erkennt selbst nichts. Er nimmt Fotos an, speichert sie verschlüsselt in einem **Scan-Eingang** und nimmt danach Vorschläge entgegen. Das Erkennen übernimmt ein Leser. Beide Leser nutzen denselben Prompt, dasselbe JSON-Schema und dieselbe Prüfansicht:

| | **Leser A: Claude Code auf dem eigenen Rechner** (umgesetzt) | **Leser B: Claude-API auf dem Server** (später) |
|---|---|---|
| Voraussetzung | eigenes Claude-Abo, kein API-Key | Konto in der Claude Console, API-Key als Docker-Secret |
| Wann erkannt | sobald der Rechner läuft (Prüfung jede Minute) | sofort, Vorschläge nach etwa 30 s |
| Kosten | im Abo enthalten, zählt zum Nutzungskontingent | Opus 5.5: etwa 0,05–0,10 $ pro Seite, bei 60 Seiten im Monat etwa 3–6 $ |
| Mehrere Benutzer | ja, jeder mit eigenem Leser und eigenem Abo | ja, zentral |
| Weg der Daten | iPhone → Server → Rechner des Benutzers → Anthropic | iPhone → Server → Anthropic |

Ein eigenes Modell auf dem Server scheidet für typische kleine Server (wenige CPU-Kerne, wenige GB RAM, keine GPU) aus. Apples Texterkennung (Live Text) gibt es nur auf dem Gerät und sie ist bei Pfeilen, Kästchen und Durchgestrichenem schwach.

### Ablauf

1. **Foto (iPhone, PWA):** „Seite scannen“ öffnet die Kamera. Die App verkleinert auf 1600 px an der langen Kante und codiert neu als JPEG. Dabei fallen EXIF-Daten und Standort weg. Mehrere Seiten pro Vorgang sind möglich. Ohne Netz kommt das Foto in die Offline-Warteschlange.
2. **Annahme (Server):** `POST /api/scans`. Das Bild wird mit deinem Datenschlüssel per AES-256-GCM verschlüsselt gespeichert, mit einem HMAC des Bildes gegen Doppel-Scans und Status `neu`. Der Reverse Proxy muss Anfragen bis 12 MB annehmen, eine vorgeschaltete WAF Bild-Uploads durchlassen (Abschnitt 11).
3. **Erkennen (Leser):** Der Leser holt die Scans mit Status `neu` und dazu den Kontext:
   - offene Aufgaben: ID, Titel, Rolle, Person, Fälligkeit, Status
   - Personen mit Beziehung
   - die Kurzschrift-Regeln (Karte, Abschnitt 7)
   - das Scan-Datum als Basis für „morgen“, „fr“ usw.

   Vertrauliche Aufgaben gehen nur als ID, Person und Rolle in den Kontext, ohne Titel. Das Foto selbst kann trotzdem Vertrauliches zeigen.
4. **Ergebnis:** JSON nach festem Schema (`scan/schema.json`), je Seite:
   - `kopf`: Datum, Termin, Standardrolle, Person
   - `zeilen[]`, je Zeile:
     - `roh`: wörtliche Transkription
     - `art`: neu, erledigt, nachtrag, delegiert, frage oder notiz
     - `aufgabe_id`: bei Bezug zu einer bestehenden Aufgabe
     - `felder`: Titel, Rolle, Person, Fälligkeit, Priorität, Tags
     - `sicherheit`: 0 bis 1
     - `hinweis`: eine Zeile Begründung, etwa „unleserlich“
5. **Prüfung (Server):** Er prüft das Schema, ob alle IDs dir gehören und ob die Daten plausibel sind. Danach steht der Scan auf `vorschlag`, und die App zeigt „2 Seiten zum Prüfen“ an.
6. **Prüfansicht (iPhone oder Mac):** Oben das Foto, darunter die erkannten Zeilen mit Vorschlag. Je Zeile: übernehmen, ändern oder ignorieren. „Nur sichere“ wählt die Zeilen ab Sicherheit 0,8. **Erst hier ändert sich etwas an deinen Aufgaben.** Neue Aufgaben bekommen die Quelle `scan` und die Originalzeile im Verlauf.
7. **Aufräumen:** Das Foto wird mit der Übernahme sofort gelöscht. Die Transkription bleibt im Verlauf der Aufgabe.

### Leser A im Detail: Claude Code mit eigenem Abo

- **Auslöser:** Ein Hintergrundjob auf dem Rechner (launchd auf dem Mac, geplante Aufgabe unter Windows) fragt jede Minute über HTTPS, ob neue Scans da sind. Das kostet nichts, denn Claude läuft nur, wenn es etwas zu tun gibt. Schläft der Rechner, holt er es beim Aufwachen nach.
- **Aufruf:** `claude -p` mit festem Prompt aus `scan/prompt.md` im Repo und dem MCP-Server aus M1.6. Erlaubt sind nur die vier Scan-Werkzeuge `scans_abholen`, `scan_bild` (liefert das Foto als Bild), `vorschlaege_speichern` und `scan_fehler`. Bash, Dateizugriff und Web sind gesperrt. Claude kann also nichts anderes tun, als zu lesen und Vorschläge abzulegen.
- **Token:** ein eigenes API-Token nur mit dem Recht `scan`. Der Leser kann keine Aufgaben ändern, nur Vorschläge ablegen.
- **Verbindung Rechner ↔ Server:** HTTPS mit API-Token (Abschnitt 13).
- **Verbindung Claude Code ↔ Anthropic:** Claude Code bietet `X25519MLKEM768` als ersten Key-Share an, und api.anthropic.com unterstützt das. Ausgehandelt wird also ML-KEM.
- **Daten:** Foto und Abgleichsliste laufen über das Claude-Konto des Benutzers. Bei einem Team- oder Enterprise-Plan einer Organisation gelten kommerzielle Bedingungen ohne Training mit den Daten. Bei einem privaten Pro- oder Max-Plan hängt das von der Einstellung „Claude verbessern“ ab, sie sollte dann aus sein.
- **Grenzen:** liest nur, wenn der Rechner des Benutzers läuft.

### Leser B im Detail: Server ruft die Claude-API

- Direkt nach dem Upload ruft der Server `claude-opus-5-5` auf, mit dem Bild als `image`, dem Kontext und strukturierter Ausgabe (`output_config.format` mit dem JSON-Schema von oben).
  - Der feste Teil von Prompt und Regeln liegt im Prompt-Cache.
  - Die Fallback-Option für abgelehnte Anfragen ist an.
- TLS zur API: Node im Container mit `ecdhCurve: 'X25519MLKEM768'`, ohne klassischen Rückfall.
- Der API-Key liegt als Docker-Secret neben `master_key` und steht nicht in Umgebungsvariablen oder im Repo.
- Das offizielle SDK `@anthropic-ai/sdk` wäre die erste Laufzeitabhängigkeit des Servers.
- Daten: Bei der API trainiert Anthropic nicht mit den Daten. Aufbewahrung nach den API-Bedingungen, Zero Data Retention gibt es nur auf Antrag.

### Reihenfolge beim Bau

1. Scan-Eingang und Prüfansicht, mit Testvorschlägen statt echter Erkennung
2. Leser A mit Prompt und Schema, Test mit echten Seiten
3. Prompt nachschärfen, bis die Zeichen der Karte sicher erkannt werden
4. Leser B, sobald ein API-Key da ist oder ein zentraler Leser gebraucht wird. Leser A bleibt als Alternative.

## 15. Benutzerverwaltung (M1.7)

Ziel: Mehrere Personen nutzen das Werkzeug für sich, ein Admin verwaltet Konten und Einstellungen.

### Grundsätze

- **Nur auf Einladung.** Es gibt keine Selbstregistrierung. Der Admin legt ein Konto an und bekommt einen Einladungslink, den er selbst weitergibt (Chat, E-Mail) oder per Mail verschicken lässt.
- **Der Admin kennt keine fremden Passwörter.** Einladung und Passwort-Reset laufen über Einmal-Links. Die Person setzt ihr Passwort selbst und richtet danach die Zwei-Faktor-Anmeldung ein.
- **Der Admin sieht keine Inhalte anderer.** Die Verwaltung zeigt nur Kontodaten und Sicherheitsereignisse, keine Aufgaben, Personen, Notizen oder Rollen anderer Benutzer. Ehrliche Grenze: Wer den Server und den Hauptschlüssel hat (der Betreiber), könnte technisch alles entschlüsseln. Das gilt für jede selbst betriebene Anwendung und gehört in die Information an die Nutzer.
- **Admin-Aktionen brauchen eine frische Bestätigung.** Vor der Verwaltung fragt die App einen aktuellen Code aus der Authenticator-App ab. Die Bestätigung gilt 15 Minuten.

### Funktionen für den Admin

| Funktion | Details |
|---|---|
| Einladen | Benutzername, Anzeigename, optional Admin. Ergibt einen Einmal-Link (256 Bit, Standard 72 h gültig). Gespeichert wird nur der Hash. Das Token steht im Fragment (`#/einladung/…`), damit es nicht in Server-Logs landet |
| Liste | Status (eingeladen, aktiv, gesperrt), Admin, Zwei-Faktor, verbleibende Wiederherstellungscodes, letzte Anmeldung, aktive Sitzungen |
| Sperren und entsperren | Sperren beendet sofort alle Sitzungen |
| Passwort zurücksetzen | erzeugt einen Reset-Link, das alte Passwort gilt bis zur Einlösung weiter |
| Zwei-Faktor zurücksetzen | bei verlorenem Handy. Beendet alle Sitzungen und löscht die Wiederherstellungscodes, die Person richtet bei der nächsten Anmeldung neu ein |
| Sitzungen beenden | meldet die Person auf allen Geräten ab |
| Admin-Recht | geben oder entziehen. Der letzte aktive Admin lässt sich nicht entfernen oder sperren, das eigene Konto nicht sperren |
| Löschen | nur gesperrte Konten, Bestätigung durch Eingabe des Benutzernamens. Löscht alle Inhalte unwiderruflich. In den täglichen Sicherungen ist das Konto nach 14 Tagen verschwunden |
| Einstellungen | Gültigkeit von Einladungen, Sitzungsdauer, Mindestlänge für Passwörter, Aufbewahrung des Sicherheitsprotokolls, Rollen-Vorlage für neue Konten |
| Sicherheitsprotokoll | Anmeldungen (erfolgreich und fehlgeschlagen), Zwei-Faktor-Fehler, Passwortwechsel, eingelöste Links, Wiederherstellungscodes, API-Tokens, alle Admin-Aktionen. Mit Zeit, IP und Gerät, ohne Inhalte. Wird nach der eingestellten Frist (Standard 180 Tage) gelöscht |

### Funktionen für jeden Benutzer

- **Eigene Rollen:** bis zu 8, je mit Buchstabe, Name, Kurzname und Farbe, Reihenfolge änderbar. Optional legt eine Beziehung die Rolle fest, die eine Person mitbringt (Chef → C). Neue Konten starten mit der Vorlage aus den Admin-Einstellungen, bestehende Rollen bleiben unverändert. Wird ein Buchstabe umbenannt oder eine Rolle gelöscht, zieht die App die Aufgaben mit um.
- **Konto:** Anzeigename, Passwort ändern, Zwei-Faktor auf ein neues Gerät umziehen (mit Code vom alten Gerät).
- **Wiederherstellungscodes:** 10 Einmal-Codes mit je 80 Bit, gespeichert nur als Hash. Ersetzen den Authenticator-Code, wenn das Handy fehlt. Lassen sich neu erzeugen.
- **Geräte:** aktive Sitzungen mit Gerät, IP und letzter Nutzung, einzeln oder alle anderen beenden.
- **Anmeldeverlauf:** die eigenen Sicherheitsereignisse.

### Technik

- Migration 3: Konto-Felder (Anzeigename, letzte Anmeldung, Passwortwechsel, ausstehender Zwei-Faktor-Wechsel) sowie Tabellen für Einmal-Links, Wiederherstellungscodes und das Sicherheitsprotokoll. Dazu Sitzungen mit IP, letzter Nutzung und Admin-Bestätigung. Die Rollen-Prüfung der Aufgaben-Tabelle wird von fünf festen Buchstaben auf A–Z gelockert.
- Globale Einstellungen liegen in `settings` unter `user_id = 0`, die Rollen je Benutzer unter dem Schlüssel `rollen`.
- Die Sitzungsdauer ist einstellbar, Standard 30 Tage. Bestehende Sitzungen behalten ihren Ablauf.
- Notzugang ohne Weboberfläche: `scripts/benutzer.ts` im Container (`docker exec -it aufgaben node scripts/benutzer.ts …`).
- **QR-Code** für die Einrichtung der Authenticator-App: eigener Encoder ohne Abhängigkeit (`shared/qr.ts`), geprüft gegen die QR-Erkennung von macOS.
- **E-Mail (SMTP):** eigener kleiner SMTP-Client (`server/mail.ts`), Konfiguration in der Verwaltung, Passwort mit dem Hauptschlüssel verschlüsselt. Versand von Einladungen, Reset-Links und Sicherheitshinweisen (Passwort geändert, Zwei-Faktor umgezogen oder zurückgesetzt, Wiederherstellungscode benutzt, Konto gesperrt). E-Mail-Adressen der Benutzer sind mit dem Hauptschlüssel verschlüsselt. Voreingestellt ist als Beispiel `smtp.ionos.de:465`, jeder andere Anbieter lässt sich eintragen. Viele Mail-Anbieter beherrschen noch kein ML-KEM. Deshalb gibt es die Einstellung „Schlüsselaustausch“: Voreinstellung ist „klassisch erlauben“ (ML-KEM wird zuerst angeboten, X25519 als Rückfall), „nur quantensicher“ ist wählbar. Ab dem Postfach des Empfängers ist E-Mail ohnehin nicht Ende-zu-Ende geschützt. Deshalb enthalten Mails nur Einmal-Links und Hinweise, keine Inhalte.
- **E-Mail-Erinnerungen:** Jeder Benutzer schaltet sie selbst ein oder aus (Konto → Erinnerungen per E-Mail). Täglich ab 7 Uhr Berliner Zeit kommt eine Mail mit Top 3, Überfälligem, heute Fälligem und heute Nachzuhakendem, nur wenn es etwas gibt und höchstens einmal am Tag. Titel vertraulicher Aufgaben werden nie versendet.
- **Passwortwechsel widerruft alle API-Tokens.** Das gilt auch beim Reset-Link. Hinweise dazu stehen in der Konto-Seite, bei API-Zugängen, auf der Reset-Seite und in der Verwaltung beim Erzeugen eines Reset-Links.
- **Zusammenspiel mit M1.6:** API-Tokens gesperrter Benutzer werden abgelehnt. Anlegen und Widerrufen von Tokens kommt ins Sicherheitsprotokoll.

### Umsetzung M2

- **Leser je Benutzer** auf dem eigenen Mac oder PC: Claude Code mit eigenem Abo, angemeldet über ein API-Token mit dem Recht `scan`. Kein Leser auf dem Server, kein API-Key nötig. Skripte: `web/public/leser/leser.sh` (macOS/Linux, launchd) und `leser.ps1` (Windows, geplante Aufgabe), auch aus der App herunterladbar. Details in `docs/scan.md`.
- Server: Tabelle `scans` (Migration 5). Foto, Ergebnis und Hinweis sind verschlüsselt. Doppel-Erkennung per HMAC mit dem Benutzerschlüssel. Reservierung für 30 Minuten, nach 3 Versuchen ein Ersatz-Vorschlag „Notizbuchseite nachlesen“. Immer eine Aufgabe: Unlesbares wird nie verworfen, sondern als unsichere Aufgabe vorgeschlagen und vorausgewählt. Fotos werden mit dem Abschluss sofort gelöscht.
- MCP: `scans_abholen` liefert Anleitung (`scan/prompt.md`), Schema (`scan/schema.json`) und Kontext in einem Aufruf. Der Leser braucht also nur die vier Scan-Werkzeuge.
- App: Kamera-Symbol mit Zähler, Upload mit Verkleinerung auf 1600 px, Prüfansicht mit Foto und Aktion je Zeile (neu, Nachtrag, erledigt, ignorieren). Übernahme mit Quelle `scan` und Originalzeile im Verlauf.
- Geprüft: Ende-zu-Ende mit nachgespieltem Leser über MCP-HTTP und Übernahme im Browser, dazu ein echter Lauf mit Claude Code an einer erfundenen Seite (alle Zeilen und Zuordnungen richtig; die Datumsregel für Jahr und `kwNN` wurde daraufhin im Prompt präzisiert).

## 16. Mehrere Personen, Unteraufgaben und Abhängigkeiten

- **Mehrere Personen je Aufgabe:** `personen` sind alle Betroffenen in Reihenfolge (höchstens 20), die erste ist die Hauptperson und bleibt zusätzlich als `person_id` erhalten. Themen stehen auf der Agenda jeder ihrer Personen. Delegiert wird weiter an genau eine Person (`wartet_auf_id`). Ältere Clients, die nur `person_id` schicken, ersetzen nur die Hauptperson, die übrigen bleiben. Kurzschrift: mehrere `@Name` und `+Name`, weitere `>Name` gelten als betroffen.
- **Unteraufgaben:** `parent_id`, höchstens 3 Ebenen, keine Zyklen. Eine neue Unteraufgabe übernimmt ohne eigene Angabe Rolle und Vertraulichkeit der Eltern-Aufgabe. Wird die Eltern-Aufgabe gelöscht, werden die Unteraufgaben zu eigenständigen Aufgaben. Abschließen geht einzeln; per MCP auf Wunsch samt allen offenen Unteraufgaben.
- **Abhängigkeiten:** `haengt_von` (höchstens 20). Eine Aufgabe ist blockiert, solange eine Voraussetzung offen ist oder wartet; erledigt und verworfen gelten als frei. Wird eine Aufgabe dadurch frei, bekommt sie den Verlaufseintrag „Voraussetzung erledigt“. Der Tagesüberblick per MCP kennzeichnet blockierte Aufgaben und nennt die heute frei gewordenen, die Morgen-Mail markiert sie mit „wartet auf Voraussetzung“.
- **Daten:** Migration 6 mit den Tabellen `task_personen` und `task_abhaengigkeiten` (nur Ids, nichts Verschlüsseltes) und der Spalte `tasks.parent_id`. Personen, Eltern und Voraussetzungen müssen zum eigenen Konto gehören. Die Sicherung enthält die Verknüpfungen, ältere Sicherungen ohne sie lassen sich weiter einspielen (`person_id` wird dann die einzige Person).
- **Vertraulich:** Ids bleiben auch für Zugänge ohne Recht „vertraulich“ sichtbar, Titel nicht. Verlaufseinträge nicht vertraulicher Aufgaben nennen eine vertrauliche nur als „vertrauliche Aufgabe #Id“.
- **Notizbuch-Scan:** Die Übernahme der erkannten Zeilen geschieht in der Oberfläche (`web/src/Scan.tsx`). Unterpunkte (↳) einer Zeile werden dort als Unteraufgaben angelegt; ein Schalter in der Prüfansicht (standardmäßig an) schaltet das ab.

## 17. Kalender, Kanban und Dashboards (M3)

Designentscheidungen: Kanban mit umschaltbaren Spalten, Kalender mit Monat, Woche und Agenda, im Dashboard-Assistenten alle Arten von Bausteinen, mehrere Dashboards, eines davon als Startseite. Kein Kalender-Abo aus Outlook oder Exchange, weil das nur mit klassischem TLS abrufbar wäre. Am Datenmodell der Aufgaben ändert sich nichts, es gibt keinen neuen Status.

### 17.1 Kanban (`#/kanban`)

- **Spalten nach** (Schalter oben, die Wahl wird gemerkt):
  - **Status-Fluss** (Start): Eingang · Diese Woche · Heute · Wartet auf · Erledigt.
    - Heute = fällig heute oder überfällig, oder Top 3 von heute.
    - Diese Woche = fällig von morgen bis Sonntag.
    - Eingang = alle übrigen offenen.
    - Wartet auf = delegiert.
    - Erledigt = die letzten 14 Tage.
  - **Rolle:** eine Spalte je eigener Rolle, in der eingestellten Reihenfolge.
  - **Person:** eine Spalte je Hauptperson mit offenen Aufgaben, dazu „Ohne Person“.
  - **Priorität:** normal · hoch · sehr hoch.
- **Ziehen ändert genau den Wert der Spalte:**
  - Heute → fällig heute.
  - Diese Woche → fällig Freitag.
  - Eingang → Fälligkeit entfernen.
  - Wartet auf → fragt, an wen und wann nachhaken.
  - Erledigt → erledigen, bei offenen Unteraufgaben mit der bekannten Rückfrage.
  - Aus „Wartet auf“ zurück → Delegation aufheben, mit Rückfrage.
  - Rolle bzw. Priorität → wird gesetzt.
  - Person → setzt die Hauptperson, die übrigen Personen bleiben.
- **Karte:** Titel, Rolle, Fälligkeit, Personen, Fortschritt der Unteraufgaben (↳ 1/3), Schloss bei blockiert. Antippen öffnet das Detail.
- **Filter oben:** Rolle, Person, Tag, Unteraufgaben ein/aus, Suchfeld.
- **iPhone:** Spalten seitlich wischen, jede Spalte fast volle Breite, Ziehen per langem Drücken. Jede Karte hat zusätzlich „Verschieben nach …“, für Touch, Tastatur und Bedienung ohne Ziehen.

### 17.2 Kalender (`#/kalender`)

- **Ansichten:** Monat, Woche, Agenda, umschaltbar.
  - Agenda: Liste der nächsten 30 Tage, oben „Überfällig“.
  - Die Woche beginnt am Montag, die Kalenderwoche wird angezeigt.
- **Einträge:**
  - Fälligkeit, in der Farbe der Rolle.
  - Nachhaken bei Delegiertem, mit ↻.
  - Datum aus „Aus Termin“, grau.
  - Erledigtes durchgestrichen und ausblendbar.
  - Mehr als drei Einträge an einem Tag: „+2 weitere“.
- **Filter:** Rolle, Person, Art des Eintrags (fällig, nachhaken, Termin), Erledigtes zeigen.
- **Ziehen auf einen anderen Tag** verschiebt genau dieses Datum.
- **Tag antippen:** Schnellerfassung mit diesem Tag als Fälligkeit.
- **iPhone:** Monat kompakt mit Punkten, darunter die Liste des gewählten Tags. Die Woche als Liste je Tag.
- Die bestehende Ansicht „Woche“ (Rückblick und Wochenziele) bleibt unverändert.

### 17.3 Dashboards und Assistent (`#/dashboards`)

- **Mehrere benannte Dashboards je Benutzer.** Eines kann mit dem Stern die Startseite werden, sonst startet die App wie bisher mit „Heute“. Die Reihenfolge der Reiter ist änderbar und gilt für alle Geräte.
- **Vorlagen:** Der Admin stellt Vorlagen bereit, nur Aufbau, ohne Daten. Mitgeliefert werden „Wochenstart“, „Team und Führung“ und „Nur Kennzahlen“. Neue Konten bekommen „Wochenstart“.
- **Assistent in drei Schritten,** mit Live-Vorschau aus den echten Daten:
  1. **Was:** Rollen, Personen, Status, Art (Aufgabe/Thema), Priorität, Tags, Zeitraum (fällig bis … bzw. erledigt in den letzten N Tagen), nur blockierte, nur delegierte, Unteraufgaben ein/aus. Dazu der Hinweis „passt auf 12 Aufgaben“.
  2. **Wie:**
     - Kennzahl: Anzahl, optional rot ab einer Schwelle.
     - Balken: gruppiert nach Rolle, Person, Status, Priorität oder Tag.
     - Verlauf: erledigt bzw. neu pro Woche, 8, 12 oder 26 Wochen.
     - Anteil: Ring, z. B. delegiert gegen selbst erledigt.
     - Liste: sortiert nach Fälligkeit oder Priorität, höchstens N Einträge.
     - Mini-Kanban: Spalten wie im Kanban.
     - Mini-Kalender: die nächsten 7 oder 14 Tage.
  3. **Wo:** Dashboard wählen oder neu anlegen, Titel, Größe (Viertel, halb, voll). Danach lassen sich die Bausteine per Ziehen ordnen, der Stift öffnet den Assistenten erneut.
- **Zahl oder Balken antippen** zeigt die zugehörigen Aufgaben (Drill-down).
- **Raster:** 4 Spalten am Mac, 2 am Tablet. Am iPhone stehen Viertel-Bausteine (meist Kennzahlen) zu zweit nebeneinander, alles andere in voller Breite.
- **Speicherung:** Ein Dashboard besteht nur aus Filtern und Layout, nie aus Aufgabeninhalten. Es liegt je Benutzer als verschlüsselte Einstellung `dashboards`, wie die Prompts. Grenzen: höchstens 20 Dashboards mit je 24 Bausteinen.
- **Berechnung:**
  - Kennzahlen, Balken und Listen rechnet der Browser aus den geladenen Daten.
  - Für Verläufe und älteres Erledigtes gibt es den Endpunkt `GET /api/statistik`. Er liefert nur Zahlen je Woche und Gruppe, keine Titel, denn `/api/daten` lädt Erledigtes nur 21 Tage.
- **Vertrauliches** zählt in Zahlen mit. In Listen bleibt es verdeckt, solange das Auge zu ist.

### 17.4 API und MCP

- **REST:** `GET` und `PUT /api/dashboards`, `GET /api/statistik`, `GET /api/kalender?von=…&bis=…`. Die Rechte richten sich wie bisher nach der Methode (lesen/schreiben).
- **MCP:**
  - `kalender`: Einträge in einem Zeitraum, Recht lesen.
  - `dashboards`: Liste, Recht lesen.
  - `dashboard_auswerten`: rechnet ein Dashboard aus, z. B. „Wie sieht mein Montag-Dashboard aus?“, Recht lesen.
  - `dashboard_anlegen` und `baustein_hinzufuegen`: Recht schreiben.
- Verschieben im Kanban braucht kein eigenes Werkzeug, das ist `aufgabe_aendern`.

### 17.5 Navigation und Umsetzung

- **Mac:** In der Seitenleiste stehen „Kanban“, „Kalender“ und „Dashboards“.
- **iPhone:** Die untere Leiste hat nur fünf Plätze: Heute · Kanban · Kalender · Dashboards · Mehr. Unter „Mehr“ liegen Wartet auf, Rollen, Personen und Woche.
- **Reihenfolge beim Bau:**
  1. Zuerst ein gemeinsames Filtermodul `shared/filter.ts`, das Kanban, Dashboards, Statistik und MCP gleich auswerten.
  2. Danach parallel Kanban (M3a), Kalender (M3b) sowie Dashboards mit Assistent, API und MCP (M3c).
- Keine neuen Laufzeit-Abhängigkeiten: Diagramme als eigenes SVG, Ziehen mit Pointer Events.

## 18. Aufgaben an Kollegen zuweisen

Kollegen, die die App selbst nutzen, bekommen delegierte Aufgaben auf Wunsch direkt in ihre App. Jeder behält sein eigenes, mit seinem Schlüssel verschlüsseltes System.

### 18.1 Regeln

1. **Auffindbar nur mit Zustimmung.** Im Konto unter „Zusammenarbeit“ gibt es den Schalter „Aufgaben von Kollegen empfangen“. Nur wer ihn eingeschaltet hat, ist über seinen Anzeigenamen (bzw. Benutzernamen, wenn der Anzeigename leer ist) suchbar. Gesperrte Konten sind nie auffindbar, man findet sich nicht selbst.
2. **Verknüpfung:** Jeder kann eine seiner Personen mit einem auffindbaren App-Benutzer verknüpfen, im Personen-Detail per Suche nach dem Anzeigenamen (mindestens 2 Zeichen, höchstens 10 Treffer). Je Kollege höchstens eine Person.
3. **Zuweisen:** Delegiert man eine Aufgabe an eine verknüpfte Person, gibt es die Option „In <Name>s App zuweisen“, standardmäßig an. Die eigene Aufgabe wird normal delegiert (Status „wartet“, Nachhaken). Beim Empfänger entsteht eine Zuweisung zum Annehmen oder Ablehnen. Nach dem Annehmen ist es seine eigene Aufgabe mit dem Hinweis „von <Absender>“.
4. **Annehmen und Ablehnen:** Offene Zuweisungen stehen oben in „Heute“ unter „Neu zugewiesen“. Beim Annehmen wählt der Empfänger eine seiner Rollen. Vorbelegt ist die Rolle aus der Beziehung der Person, die er mit dem Absender verknüpft hat, sonst seine erste Rolle; diese Person wird Hauptperson. Beim Ablehnen (Grund optional) wird beim Absender die Delegation aufgehoben, mit dem Verlaufseintrag „Abgelehnt von <Name>: <Grund>“.
5. **Abgleich:**
   - **Status zurück:** Erledigt der Empfänger, wird die Aufgabe beim Absender erledigt („Erledigt von <Name>“). Verwirft er sie, wird beim Absender die Delegation aufgehoben („Verworfen von <Name>“). Öffnet er sie wieder, wartet sie beim Absender wieder.
   - **Verlauf beidseitig:** Eigene Einträge (manuell, API, MCP) erscheinen auf der anderen Seite als „<Name>: <Text>“ mit der Quelle `zuweisung`. Gespiegelte Einträge werden nicht zurückgespiegelt, Systemeinträge nicht gespiegelt.
   - **Änderungen vom Absender:** Titel, Notiz und Fälligkeit kommen beim Empfänger an („<Name>: Fälligkeit geändert“), vor dem Annehmen in der offenen Zuweisung. Änderungen des Empfängers an diesen Feldern gehen nicht zurück.
   - **Unteraufgaben:** Der Absender sieht nur den Fortschritt der Unteraufgaben, die der Empfänger angelegt hat („↳ 2/5 bei Martina“), keine Titel.
6. **Zurückziehen:** Hebt der Absender die Delegation auf, delegiert an jemand anderen, verwirft oder löscht er seine Aufgabe, wird die Zuweisung zurückgezogen. Offen verschwindet sie beim Empfänger. Angenommen bleibt seine Aufgabe mit dem Eintrag „<Name> hat die Zuweisung zurückgezogen“, die Verknüpfung endet. Zusätzlich lässt sich im Aufgaben-Detail nur die Zuweisung zurückziehen, die Delegation bleibt.
7. **Mail an den Empfänger** bei neuer Zuweisung, sofort als HTML-Mail, nur mit Einwilligung („E-Mail bei neuen Zuweisungen“ im Konto), hinterlegter Adresse und eingerichtetem Versand. Knopf „Ansehen und annehmen“ auf `#/heute`. Bei vertraulichen Aufgaben ohne Titel. Der Versand blockiert das Zuweisen nicht, Fehler werden nur protokolliert.
8. **Vertraulich:** Eine vertrauliche Aufgabe bleibt beim Empfänger vertraulich. Für API-Tokens ohne Recht „vertraulich“ gelten auf beiden Seiten die bestehenden Regeln zum Verdecken. Titel vertraulicher Aufgaben stehen in keiner Mail und in keinem Verlaufseintrag einer nicht vertraulichen Aufgabe; hebt der Empfänger die Vertraulichkeit auf, kommen Einträge des Absenders nur noch als Hinweis an.

**Voreinstellung für neue Konten:** Wer über die Verwaltung eingeladen oder per Kommandozeile angelegt wird, startet mit eingeschalteter Erinnerung per E-Mail, „Aufgaben von Kollegen empfangen“ und E-Mail bei neuen Zuweisungen. Auffindbar ist ein Konto trotzdem erst, wenn die Person ihr Passwort gesetzt hat. Abschalten geht jederzeit im Konto.

### 18.2 Was Kollegen voneinander sehen

- **Vor dem Zuweisen:** nur den Anzeigenamen, und nur von Kollegen mit Einwilligung.
- **Empfänger:** Titel, Notiz und Fälligkeit der zugewiesenen Aufgabe, ihren Anzeigenamen bzw. den Namen seiner verknüpften Person, die gespiegelten Verlaufseinträge.
- **Absender:** Status (angenommen, abgelehnt mit Grund, erledigt, verworfen), gespiegelte Verlaufseinträge, die Zahl der Unteraufgaben des Empfängers.
- Sonst nichts aus dem anderen Konto: keine weiteren Aufgaben, Personen, Rollen oder Notizen.

### 18.3 Technik

- **Migration 7:** `users.empfangen` und `users.zuweisung_mail` (0/1, im Klartext, weil das Verzeichnis ohne Benutzerschlüssel sucht), `persons.benutzer_id` (ON DELETE SET NULL) und die Tabelle `zuweisungen` (`von_user`, `von_task`, `von_person`, `an_user`, `an_task`, `status`, `vertraulich`, `inhalt`, `grund`, Zeitstempel). `inhalt` (Titel, Notiz, Fälligkeit, Absendername bis zur Annahme) ist mit dem Schlüssel des **Empfängers** verschlüsselt, `grund` mit dem des **Absenders**. Nach der Annahme wird `inhalt` gelöscht.
- **Abgleich zentral in `server/zuweisung.ts`,** aufgerufen aus `repo.ts` (Ändern, Löschen, Verlauf) in derselben Transaktion. Damit greift er für Oberfläche, REST und MCP gleich. Das Konto des Kollegen öffnet der Server mit dem Hauptschlüssel (`kontext`). Schleifenschutz: Der Abgleich einer Zuweisung löst sie selbst nicht erneut aus; verkettete Zuweisungen (A → B → C) werden bis zu einer festen Tiefe weitergereicht.
- **Grenzen:** höchstens 200 offene Zuweisungen je Empfänger, höchstens 50 neue je Absender und Stunde (429).
- **REST:** `GET /api/benutzer-verzeichnis`, `GET /api/zuweisungen`, `POST /api/zuweisungen/:id/annehmen` und `…/ablehnen`, Verknüpfen über `PATCH /api/personen/:id` mit `benutzer_id`, Zuweisen über `PATCH /api/aufgaben/:id` mit `zuweisen: true` (zurückziehen: `false`), Schalter über `PATCH /api/konto` (nur Sitzung). Details in `docs/api.md`.
- **MCP:** `zuweisungen`, `aufgabe_zuweisen`, `zuweisung_annehmen`, `zuweisung_ablehnen`; `person_aendern` versteht `benutzer` (Anzeigename).
- **Sicherung:** Verknüpfungen mit App-Benutzern und Zuweisungen werden nicht mitgesichert. Beim Einspielen werden sie für dieses Konto gelöst: ausgehende zurückgezogen, angenommene eingehende beendet (Hinweis beim Absender). Offene eingehende bleiben.
- **Grenzen der Umsetzung:** Wird ein Konto gelöscht, verschwinden seine Zuweisungen ohne Hinweis an die andere Seite; deren Aufgaben bleiben, wie sie sind.

## 19. Alltagsfunktionen

Neun Verbesserungen für den täglichen Ablauf, alle in den Einstellungen je Benutzer ein- und ausschaltbar (Einstellung `funktionen_aus`, ersetzt `menue_aus`) und je mit eigener Hilfe-Seite unter `docs/funktionen/`. Technisch hängen sie als Module unter `server/alltag/` ein (Routen, OpenAPI-Beschreibung, MCP-Werkzeuge, Hintergrund-Job alle 10 Minuten).

| Funktion | Kern | Daten |
|---|---|---|
| Sammel-Nachhaken | fertiger Text je Person für Chat oder Mail, „als nachgehakt vermerken“ rückt das Nachhak-Datum weiter | `tasks.nachgehakt_at`, `nachgehakt_n`, Anrede je Person |
| Gesprächsmodus und Runden | 1:1, Jour fixe und Runden (z. B. Weekly mit den Führungskräften) live führen, Protokoll zum Kopieren; auf breiten Fenstern Agenda links, Erfassung und Notizen rechts | Runde = Person mit `mitglieder`; Tabelle `gespraeche` (Protokoll verschlüsselt) |
| Regeltermine | eigener Bereich „Termine“ (z. B. Weekly mittwochs 13:00), optional mit Person oder Runde; je Woche verschiebbar oder ausfallend; auf „Heute“ mit Agenda, Start und Entfernen von Hand | Tabelle `termine` (Titel verschlüsselt, Regel und Abweichungen als JSON, `ausgeblendet_am`); Migration 10 übernimmt die frühere Spalte `persons.termin` (Migration 9) |
| Chef-Mappe | Themen nach Entscheiden lassen, Eskalieren, Informieren | `tasks.mappe` |
| Wiederkehrende Aufgaben | beim Erledigen legt der Server die nächste an; Kurzschrift `%w`, `%2w`, `%m`, `%q`, `%j`, `%t`, `%wt`, `%14t`, `%fr` (% statt ~, weil ~ auf deutschen Mac-Tastaturen schwer zu tippen ist) | `tasks.wiederholung` (Regel als JSON), `serie_id` |
| Wochenplanung | geführte 15 Minuten in fünf Schritten, Planungstag Montag oder Freitag | Einstellungen `alltag:*` |
| Liegengebliebenes | offene Aufgaben ohne Bewegung seit 14 Tagen (einstellbar), einmal pro Woche vorgeschlagen | `tasks.ruhe_bis` |
| Personalakte | Ziele, Feedback, Notizen, Entwicklung je Mitarbeiter, Zusammenfassung fürs Jahresgespräch; nur mit sichtbarem Vertraulichem bzw. Token mit Recht „vertraulich“ | Tabelle `personalakte` (verschlüsselt) |
| Siri und Kurzbefehle | `POST /api/schnell` mit Kurzschrift oder Freitext, Anleitung für den iOS-Kurzbefehl | – |
| Mitteilungen auf dem iPhone | Web Push ohne Inhalt; die App holt die Zahlen über ihre eigene Verbindung | Tabelle `push_abos` (Endpunkt verschlüsselt) |

**Kryptografie:** Web Push braucht eine VAPID-Signatur (ES256) und läuft über die Push-Dienste von Apple, Google, Microsoft oder Mozilla. Beides ist nicht quantensicher. Deshalb trägt die Mitteilung keinen Inhalt (keine ECDH-Verschlüsselung nötig); ausgehende TLS-Verbindungen bieten ML-KEM zuerst an. Diese Ausnahme gilt nur für Push und ist in der Hilfe offen beschrieben.

## 20. Zielkarten (Ausbaustufe 1)

Gewichtete Jahresziele je Mitarbeiter (4–8 Ziele) mit Nachweisen, zeitanteiliger Ampel, Verlauf und Bewertung in Stufen (120 / 100 / 50 / 0 %). Fachliche Referenz war eine Excel-Vorlage mit Rechenregeln und 16 Testfällen; `shared/zielkarten.ts` setzt die Regeln um, `tests/zielkarten-rechnung.test.ts` prüft sie gegen die Referenzwerte.

- **Opt-in:** Die Funktion ist standardmäßig aus (`FunktionInfo.optIn`, Einstellung `funktionen_an`). Ausgeschaltet sperrt der Server auch REST und MCP.
- **Vertraulich:** Inhalte nur mit Augen-Schalter bzw. Recht „vertraulich“; alles Inhaltliche verschlüsselt (Tabellen `zielkarten`, `ziele`, `ziel_nachweise`, `ziel_verlauf`, Migration 11).
- **FAKT oder KI:** Jeder Nachweis und Verlaufseintrag trägt seine Herkunft. Über MCP entstehen nur unbestätigte Vorschläge; Stufen bewerten, Einschätzung, Abschluss und Zurücksetzen gehen nur in der Oberfläche.
- **Zielanpassung:** Änderungen nach der Vereinbarung brauchen einen Grund und stehen mit altem und neuem Wert im Verlauf.
- **Abschluss:** schreibt die Gesamtzielerreichung fest und legt einen Eintrag in der Personalakte an.
- **Stammdaten** (Bereiche, Punktekatalog, Zielbibliothek) global, Pflege durch Admins; neutrale Startwerte in `STANDARD_STAMMDATEN`.
- **Export:** Druckansicht (PDF über den Druckdialog) und Excel (SpreadsheetML ohne Fremdbibliothek).
- **Später (Ausbaustufe 2/3):** Selbstbedienung für Mitarbeitende, Erinnerungen, Dashboard-Bausteine, Zielstand in der Gesprächsagenda, Import aus Excel, KI-Unterstützung nur als Vorschlag.

## 21. Entscheidungen, Vorhaben, Zielbezug, Datenschutz und Sicherheitsübersicht (Entwurf)

Entscheidungen vom 17.12.2026. Jede Funktion bekommt eine Hilfe-Seite (Deutsch und Englisch), REST und MCP; Entscheidungen, Vorhaben und der Nachweis-Vorschlag sind in den Einstellungen je Benutzer ein- und ausschaltbar. Neue Kurzschrift-Zeichen gibt es nicht: Entscheidung und Vorhaben werden über Knöpfe gesetzt. Schon umgesetzt: Regeltermine erscheinen im Kalender.

### 21.1 Entscheidungslog

Wofür: nachvollziehen, wer wann was entschieden hat (Chef, Runde, du), mit Begründung, und rechtzeitig wieder prüfen.

- **Felder:** Entscheidung (Text), Datum, Quelle (Gespräch bzw. Termin, sonst „frei“), entschieden von, Beteiligte, Begründung, Prüfdatum (optional), Status *gültig / aufgehoben / ersetzt* mit Verweis auf die neuere Entscheidung, Folgeaufgaben. Inhalt verschlüsselt.
- **Erfassen:**
  - im Gesprächsmodus als vierter Knopf neben „>Name“, „Ich“ und „+Name“; das Protokoll bekommt den Abschnitt „Entscheidungen“
  - bei einem Thema der Chef-Mappe „Entscheiden lassen“: **Entscheidung festhalten** legt sie an und schließt das Thema
  - frei über die neue Seite **Entscheidungen**
- **Folgeaufgaben:** aus der Entscheidung heraus anlegen (Kurzschrift wie in der Schnellerfassung); sie verweisen zurück.
- **Prüfdatum:** Am Tag erscheint die Entscheidung auf „Heute“ unter „Entscheidungen prüfen“ und im Kalender; *bestätigen* (neues Prüfdatum oder keins), *aufheben* oder *ersetzen*.
- **Seite Entscheidungen:** Suche, Filter (Status, Person/Runde, Zeitraum, zu prüfen), Export als Markdown und CSV.
- **Daten:** Tabelle `entscheidungen`, Verknüpfung `entscheidung_aufgaben`; mit Vorhaben siehe 21.2.
- **MCP:** `entscheidungen` (suchen), `entscheidung_anlegen`, `entscheidung_aendern`.

### 21.2 Vorhaben (gemeinsam mit Kollegen)

Wofür: größere Themen (z. B. eine Rezertifizierung oder eine Ausschreibung) über mehrere Wochen und Personen steuern.

- **Inhalt:** Name, Ziel, Zeitraum, Verantwortlicher, Ampel (automatisch aus Meilensteinen und Überfälligem, von Hand übersteuerbar mit Kommentar), Meilensteine mit Datum, Aufgaben, Entscheidungen des Vorhabens, Verlauf.
- **Mitglieder:** andere App-Benutzer, die Zusammenarbeit eingeschaltet haben. **Alle Mitglieder dürfen alles im Vorhaben ändern**; Löschen und Mitglieder verwalten bleiben beim Verantwortlichen, der die Verantwortung übergeben kann.
- **Gemeinsame Aufgaben:** liegen im Vorhaben, nicht in den privaten Listen. Wer bei einer Aufgabe zuständig ist (ein Mitglied, sonst ein frei eingetragener Name), sieht sie zusätzlich auf „Heute“, im Kanban und im Kalender, mit dem Vorhaben als Kennzeichen. Eine private Aufgabe lässt sich **ins Vorhaben verschieben** (dann sehen sie alle Mitglieder); vertrauliche Aufgaben nicht.
- **Anzeige:** neue Seite **Vorhaben** (Liste mit Ampel und nächstem Meilenstein, Detail mit Meilensteinen und Aufgaben); Stand des Vorhabens als Block im Gesprächsmodus (Weekly, Jour fixe) und in der Chef-Mappe; Dashboard-Baustein „Vorhaben“.
- **Verschlüsselung:** Jedes Vorhaben bekommt einen eigenen Datenschlüssel (abgeleitet aus dem Hauptschlüssel und der Vorhaben-Id, AES-256-GCM). Der Server gibt Inhalte nur an Mitglieder heraus. Das schützt wie bei den privaten Daten gegen einen Diebstahl der Datenbank, nicht gegen den Betreiber des Servers; das steht so in der Hilfe.
- **Austritt und Kontolöschung:** Ein Mitglied kann austreten. Wird das Konto des Verantwortlichen gelöscht, geht die Verantwortung an das am längsten beteiligte Mitglied; ohne Mitglieder wird das Vorhaben gelöscht.
- **Daten:** Tabellen `vorhaben`, `vorhaben_mitglieder`, `vorhaben_meilensteine`, `vorhaben_aufgaben`, `vorhaben_verlauf`.
- **MCP:** `vorhaben`, `vorhaben_details`, `vorhaben_anlegen`, `vorhaben_aufgabe_anlegen`, `vorhaben_aufgabe_aendern`, `meilenstein_setzen`.

### 21.3 Aufgaben als Nachweis für Zielkarten

- Hakst du eine Aufgabe ab, an der ein Mitarbeiter mit einer **vereinbarten Zielkarte** für das laufende Jahr hängt, fragt die App: „Als Nachweis für Ziel N?“ (Knöpfe je Ziel, *anderes*, *nein*). Nur mit eingeschalteten Zielkarten.
- Ein Tipp legt einen **unbestätigten Nachweis** mit Herkunft „System“ an (Datum, Titel der Aufgabe, Verweis auf die Aufgabe). Bestätigt wird wie bisher in der Zielkarte.
- *nein* merkt sich die Aufgabe, damit nicht erneut gefragt wird. Über MCP abgehakte Aufgaben erzeugen nichts; die Antwort nennt nur die möglichen Ziele.
- **Daten:** `ziel_nachweise.aufgabe_id` (neue Spalte).

### 21.4 Datenschutz zur Selbstbedienung und Löschfristen

- **Meine Daten (Konto):** Datenauskunft als Zip mit JSON und lesbarem Markdown, entschlüsselt, nach erneuter Passwort-Bestätigung; im Sicherheitsprotokoll vermerkt. **Konto löschen** selbst, mit Passwort und Zwei-Faktor-Code; die Admins bekommen eine Mail.
- **Löschfristen** stellt der Admin in der Verwaltung ein (Vorschläge):

  | Daten | Frist |
  |---|---|
  | erledigte und verworfene Aufgaben | 2 Jahre nach Erledigung |
  | Gesprächsprotokolle | 2 Jahre |
  | Entscheidungen | keine (einstellbar) |
  | Zielkarten | 3 Jahre nach Ende des Zieljahres |
  | Personalakte einer Person | 3 Jahre nach Inaktiv-Setzen der Person |
  | Sicherheitsprotokoll | wie bisher 180 Tage |

- **Vorwarnung:** 30 Tage vorher steht auf „Heute“ eine Liste „Wird gelöscht“, mit Mail, wenn die Erinnerung eingeschaltet ist. Einzelnes lässt sich mit Grund um ein Jahr verlängern (im Verlauf vermerkt). Danach löscht ein täglicher Job.
- **Inaktive Person:** Beim Inaktiv-Setzen nennt die App das Löschdatum für Personalakte und Zielkarten.
- **Sicherungen:** Die täglichen Server-Sicherungen werden 14 Tage aufbewahrt; Gelöschtes ist danach auch dort weg. Das steht in der Hilfe.
- Die Fristen sind Vorschläge und keine Rechtsberatung; sie sollten mit Datenschutz und Betriebsrat abgestimmt werden.

### 21.5 Sicherheitsübersicht für Admins

- **Neuer Reiter „Sicherheit“ in der Verwaltung:** je Konto Zwei-Faktor und Rest-Codes, letzte Anmeldung, Fehlversuche (24 Stunden, 7 Tage), aktive Sitzungen, API-Zugänge mit *zuletzt genutzt*, offene Einladungen. Hinweise oben: Konten ohne Anmeldung seit 90 Tagen, API-Zugänge ungenutzt seit 90 Tagen, nur noch wenige Rest-Codes.
- **Mails an die Admins:**
  - Konto wegen Fehlversuchen gesperrt oder mehr als 10 Fehlversuche in einer Stunde (höchstens eine Mail pro Stunde)
  - Admin-Recht vergeben oder entzogen, Sicherung eingespielt, Konto gelöscht
  - Wochenbericht montags um 7 Uhr: Anmeldungen, Fehlversuche, die Hinweise von oben
- **Neu protokolliert:** Sperre durch Fehlversuche, Export und Datenauskunft. API-Zugänge merken sich die letzte Nutzung (höchstens einmal pro Stunde geschrieben).

### 21.6 Quantensicheres TLS am Reverse Proxy

Geprüft am 17.12.2026: Der Reverse Proxy des Servers ist gegen OpenSSL 3.0 gebaut und kann kein ML-KEM; ein Upgrade auf Ubuntu 24.04 ändert das nicht, erst Ubuntu 26.04 (OpenSSL 3.5). Der App-Container selbst (Node 26, OpenSSL 3.5) könnte es. Entscheidung: **Die Ausnahme bleibt**, HTTPS am Reverse Proxy läuft weiter mit X25519. Erneut prüfen, wenn der Server ohnehin erneuert wird; mögliche Wege sind ein neues Betriebssystem oder eine eigene IP-Adresse mit einem PQ-fähigen Proxy nur für die App. Zertifikats-Signaturen bleiben in jedem Fall klassisch, bis es ML-DSA-Zertifikate gibt.

### 21.7 Reihenfolge

Die Teile sind weitgehend unabhängig und können parallel gebaut werden: Entscheidungslog, Nachweis-Vorschlag, Datenschutz und Sicherheitsübersicht je für sich; Vorhaben ist der größte Teil. Migrationen werden vorab verteilt (12 Entscheidungen, 13 Nachweis-Spalte und Löschfristen, 14 Sicherheit, 15 Vorhaben). Entscheidungen eines Vorhabens kommen nach beiden Teilen dazu.

## 22. Offene Punkte

- [ ] Vorhaben: gemeinsame Aufgaben auch im Kanban und Block in der Chef-Mappe; Personenfilter im Kalender für Vorhaben-Einträge
- [ ] Entscheidungen auch in `/api/kalender` und im MCP-Werkzeug `kalender`
- [ ] Sperren nach Fehlversuchen auch bei ungültigen API-Tokens protokollieren
- [ ] Zuweisungen an Kollegen mit zwei echten Konten auf iPhone und Mac durchspielen; Mail-Versand an einem echten Postfach prüfen
- [ ] Kanban und Kalender: Ziehen per langem Drücken auf einem echten iPhone prüfen
- [ ] Dashboards: Ältere erledigte Aufgaben aus dem Drill-down lassen sich noch nicht im Detail öffnen
- [ ] Leser B (Claude-API auf dem Server) für einen zentralen Leser ohne eigenen Rechner
- [ ] Post-Quanten-Signaturen (ML-DSA/SLH-DSA) für Zertifikate und SSH-Schlüssel einsetzen, sobald verfügbar; danach Passkeys neu bewerten
- [ ] Suche über alles: Gesprächsprotokolle auch bei geschlossenem Auge ausblenden (heute nur Personalakte und vertrauliche Aufgaben)
- [ ] Zugänge für Personen: Rückmeldungen (erledigt gemeldet, Rückfrage) zusätzlich per Mail an den Benutzer
- [ ] Gesprächsmodus: Namensvorschläge und mehrzeilige Erfassung wie in der Schnellerfassung
- [ ] Mehrfachauswahl: Nachweis-Frage beim gemeinsamen Erledigen; Auswahl auch im Kanban
- [ ] Zusagen je Teilnehmer: Mail-Knopf, sobald Personen eine Mail-Adresse haben
- [ ] Hinweis auf Doppeltes per MCP: Prüfen ohne Anlegen (heute erst nach dem Anlegen gemeldet)
- [ ] Nachhakfrist: Feiertage beim Zählen der Werktage überspringen; Frist in der Personen-Ansicht anzeigen
