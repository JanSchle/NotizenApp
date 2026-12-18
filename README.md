# Aufgaben

**Deutsch** · [English](README.en.md)

Aufgaben-App für Führungskräfte mit vielen Terminen, die viel delegieren und Notizen gern von Hand schreiben. Rollen je Benutzer (Beispiel: Kaufmännisch, Personal, Chef, Security, Privat), Schnellerfassung in Kurzschrift, „Wartet auf“-Liste, Agenden für 1:1 und Jour fixe, Notizbuch-Scan, Tagesabschluss und Wochenrückblick. Läuft im Browser auf dem Mac und als Web-App auf dem iPhone. Konzept und Designentscheidungen: [KONZEPT.md](KONZEPT.md).

**Stand:** M1 bis M1.7 (Betrieb im Container, API-Tokens, MCP-Server, verschlüsselte Sicherung, Benutzerverwaltung), M2 (Notizbuch-Scan), Kalender, Kanban, Dashboards, Zuweisungen an Kollegen und Alltagsfunktionen. In den Beispielen steht `https://aufgaben.example.org` für die Adresse deines Servers.

## API und MCP-Server

Persönliche API-Tokens (Einstellungen → API-Zugänge, Rechte `lesen`, `schreiben`, `vertraulich`, `sicherung`, `scan`) für die REST-API unter `/api/…` und den MCP-Server unter `/roboter`.

**Einrichtung in Claude Code (alles über HTTPS, gilt für alle Sitzungen):**
- Am schnellsten: In der App einen API-Zugang anlegen. Die App zeigt danach den fertigen Befehl `claude mcp add --transport http --scope user aufgaben …/roboter --header "Authorization: Bearer …"` zum Kopieren.
- Geführt mit Plugin: Hilfe → Claude Code einrichten, dann `/aufgaben:einrichten`.
- Aus diesem Repository: `/aufgaben-onboarding`, oder von Hand mit Token im Schlüsselbund (im Wurzelverzeichnis des Repositorys ausführen):

```bash
security add-generic-password -U -s aufgaben-mcp -a "$USER" -w
```

```bash
claude mcp add --transport stdio --scope user aufgaben -e AUFGABEN_URL=https://aufgaben.example.org -- node "$PWD/mcp/stdio.ts"
```

Kann dein Reverse Proxy noch keinen Post-Quanten-Schlüsselaustausch (ML-KEM), verbindet sich der Client nur mit der ausdrücklichen Ausnahme `-e AUFGABEN_KLASSISCHES_TLS=1` (siehe [KONZEPT.md](KONZEPT.md), Abschnitt 13).

**Sicherung:** Nach jedem Tagesabschluss in der App holt ein Hintergrunddienst auf dem Mac eine mit dem Datenschlüssel des Benutzers verschlüsselte Sicherung nach `~/Aufgaben-Sicherungen`. Manuell in Claude Code mit `/tagesabschluss`, Wiederherstellen mit `/aufgaben-sicherung` oder `node mcp/sicherung.ts`. Lesbar ist eine Sicherung nur über den Server (Hauptschlüssel). Alles dazu: [docs/sicherung.md](docs/sicherung.md).

Die OpenAPI-Beschreibung liegt unter `/api/openapi.json` und ist nur nach Anmeldung abrufbar. Werkzeuge, Rechte, Sicherung, Skills, Varianten und die Einordnung der Verbindungswege: [docs/api.md](docs/api.md).

**Zugänge für Personen** (Opt-in): Schlüssel `pers_…` je Person, nur gültig unter `/api/extern/…` (eigene OpenAPI unter `/api/extern/openapi.json`, Anleitung unter `/api/extern/doku`, beides nur mit dem Schlüssel) und am MCP-Endpunkt `/roboter/extern`. API-Tokens und Sitzungen gelten dort nicht, Personen-Schlüssel nirgends sonst. Anleitung für die Person: [docs/extern.md](docs/extern.md).

## In der App

- **Hilfe** (Fragezeichen oben rechts, `#/hilfe`): diese Dokumentation, nur nach Anmeldung. README und Konzept sehen nur Admins.
- **Claude Code einrichten** (Hilfe → Claude Code einrichten): Zip mit dem Plugin `aufgaben` (MCP-Server, Notizbuch-Leser, Sicherung, Skills, geführte Einrichtung `/aufgaben:einrichten`), installiert für alle Sitzungen (`--scope user`). Quelle: `paket/` plus `mcp/` und der Leser; der Server baut das Zip bei jedem Download mit seiner Adresse in `server.json`.
- **Schnellerfassung mit Vorschlägen und mehreren Zeilen:** Nach `>Ma`, `@Mi`, `+We` schlägt die Erfassung passende Personen vor (Name, Vorname, Nachname, Kürzel, auch ohne Akzente; Runden markiert, inaktive nicht), nach `#au` die vorhandenen Schlagwörter, die meistgenutzten zuerst. `↑`/`↓` wählen, `Tab` oder `Enter` übernehmen, `Esc` schließt, auf dem iPhone antippen; eingesetzt wird eine Form, die eindeutig auf die Person zeigt (Name ohne Leerzeichen, sonst Kürzel, sonst Vorname). Mehrere Zeilen einfügen (oder `Umschalt`+`Enter`) legt eine Aufgabe je Zeile an, höchstens 50: Vorschau je Zeile mit Rolle, Personen, Datum und Priorität, Zeilen mit × entfernen, dann „N Aufgaben anlegen“, mit „Rückgängig“ in der Meldung. Aufzählungszeichen fallen weg, eingerückte Zeilen oder `↳` werden Unteraufgaben. Gilt überall, wo die Schnellerfassung steht: oben in der App, im Sheet (iPhone, Kalendertag), bei den Themen einer Person und im Tagesabschluss; das Feld im Gesprächsmodus hat eine eigene Erfassung ohne diese beiden Funktionen.
- **Bis zum nächsten Termin:** `bis jf`, `bis 1:1`, `bis termin` setzen die Fälligkeit auf den nächsten Regeltermin mit der Person der Aufgabe (Hauptperson, sonst die delegierte), `bis weekly` bzw. `bis <Runde>` auf den nächsten Termin der Runde; Ausfälle und verschobene Wochen zählen, ohne passenden Termin bleibt das Datum leer und die Vorschau sagt warum („bis Weekly → Mi 23.12.“). Gilt in der App, bei Siri (`/api/schnell`), mehreren Zeilen (`/api/aufgaben/zeilen`), Folgeaufgaben von Entscheidungen und MCP `aufgabe_anlegen`. Hilfe: [docs/notizbuch-zeichen.md](docs/notizbuch-zeichen.md).
- **Übliche Nachhakfrist je Person** (Person bearbeiten, 1–60 Werktage, leer = 3): gilt bei jedem Delegieren ohne Datum (Kurzschrift `>Name`, Aufgabe, Kanban, Mehrfachauswahl, Sichten, Wochenplanung, Zuweisen, REST, MCP) und für den Knopf „+N WT“; zentral in `shared/nachhakfrist.ts`, per API/MCP als `nachhak_tage`. Hilfe: [docs/funktionen/nachhaken.md](docs/funktionen/nachhaken.md).
- **Abnahme** (Funktion, Standard an): Was Mitarbeiter über ihren Zugang für Tools oder eine Zuweisung in der App als erledigt melden, bleibt gelb markiert in den Listen und oben auf Heute unter „Zur Abnahme“, bis du es abnimmst oder mit einem Hinweis zurückgibst (beim Kollegen in der App ist es dann wieder offen). Hilfe: [docs/funktionen/abnahme.md](docs/funktionen/abnahme.md).
- **Hinweis auf Doppeltes** (Funktion, Standard an): beim Erfassen (auch je Zeile), im Scan und bei `aufgabe_anlegen` (Feld `aehnlich`) ein Hinweis, per MCP auch vorab ohne Anlegen (`doppelte_pruefen`), auf ähnliche offene, wartende oder vor bis zu 14 Tagen erledigte Aufgaben, mit Trotzdem anlegen, Öffnen oder Als Kommentar anhängen; vertrauliche Titel nur mit offenem Auge. Hilfe: [docs/funktionen/dubletten.md](docs/funktionen/dubletten.md).
- **Kurzschrift-Karte** (`#/karte`): DIN-A6-Karte zum Ausdrucken, erzeugt aus den eigenen Rollen und Personen. Ändert man Rollen oder Personen, passt sich die Karte an. Die statische Vorlage `docs/kurzschrift-karte.html` mit `scripts/karte-pdf.swift` bleibt für den PDF-Druck ohne App.
- **Funktionen** (Einstellungen → Funktionen): Sammel-Nachhaken, Gesprächsmodus und Runden, Regeltermine (eigener Bereich „Termine“), Entscheidungen (Entscheidungslog mit Prüfdatum), Team-Übersicht (je Person Delegiertes, Liegezeit, Überfälliges und Ampel, auch im Weekly), Zielkarten (standardmäßig aus), Chef-Mappe, wiederkehrende Aufgaben, Wochenplanung, Sichten, Hinweis auf Doppeltes, Liegengebliebenes, Personalakte, Siri und Kurzbefehle, Mitteilungen auf dem iPhone. Jede Funktion lässt sich je Benutzer ein- und ausschalten und hat eine eigene Hilfe-Seite unter [docs/funktionen/](docs/funktionen/).
- **Zugänge für Personen** (Personen-Detail → Zugang für Tools, standardmäßig aus): je Person ein API-Schlüssel, mit dem ihre eigenen Tools (Skripte, eigener Claude per MCP) die Aufgaben abrufen, die du für sie führst, aus allen Rollen (an sie delegiert, betrifft sie, Themen für die Agenda; nie Vertrauliches), und zurückmelden: erledigt, Kommentar, Rückfrage (holt die Aufgabe auf Heute), neues Datum vorschlagen, Thema anlegen; alles im Verlauf als „Name: …“. Beim Anlegen eine Kurzanleitung zum Weitergeben (Deutsch oder Englisch) und fertige Befehle. Hilfe: [docs/funktionen/personenzugang.md](docs/funktionen/personenzugang.md).
- **Suche über alles** (Lupe oben rechts, `#/suche`): Aufgaben (auch erledigte), Entscheidungen, Vorhaben mit Meilensteinen, gemeinsamen Aufgaben und Verlauf, Gesprächsprotokolle und Personalakte in einem Feld; alle Wörter müssen vorkommen, ohne Rücksicht auf Groß-/Kleinschreibung und Akzente. Treffer mit markiertem Ausschnitt, je Bereich die 50 neuesten, Chips grenzen auf Bereiche ein. Vertrauliches nur mit offenem Auge, sonst nur als Anzahl. Per API `GET /api/suche`, per MCP `alles_suchen`. Hilfe: [docs/funktionen/suche.md](docs/funktionen/suche.md).
- **Sichten** (`#/sichten`, Hinweis „N zum Sichten“ auf Heute): neue und undatierte Aufgaben einzeln entscheiden, große Karte mit Titel, Notiz, Personen, Rolle und Herkunft, Knöpfe Heute, Morgen, Diese Woche, Nächste Woche, Datum, Delegieren (Nachhaken nach der Frist der Person), Top 3, Rolle, Erledigt, Verwerfen, Ohne Datum behalten, Später; am Desktop mit Tasten (h, m, w, n, d, a, t, r, e, v, b, Leertaste, ←, z), auf dem iPhone zweispaltig; Rückgängig und Zusammenfassung am Ende. Hilfe: [docs/funktionen/sichten.md](docs/funktionen/sichten.md).
- **Zusagen je Teilnehmer** (Gesprächsmodus, nach dem Beenden): je Person bzw. Mitglied der Runde ein kopierfertiger Text mit genau ihren Punkten (neu Delegiertes mit Termin, Vorgemerktes fürs nächste Mal, Entscheidungen, auf Wunsch übrige offene Delegationen mit Überfälligem), Anrede du/Sie aus der Person, „Kopieren“ je Person und „Alle kopieren“. Per MCP `zusagen_text`. Hilfe: [docs/funktionen/gespraech.md](docs/funktionen/gespraech.md).
- **Mehrfachauswahl:** In Heute, Rollen, Wartet auf, Suche und im Personen-Detail „Auswählen“ tippen (oder eine Zeile lange drücken), Aufgaben ankreuzen und mit der Leiste unten gemeinsam erledigen, verschieben (heute, morgen, nächster Montag, +1 Woche, +1 Monat, Datum, ohne Datum), delegieren, Rolle, Priorität oder Top 3 setzen, ins Vorhaben legen, verwerfen oder nach Rückfrage löschen. Alles oder nichts in einer Transaktion, „Rückgängig“ außer nach Löschen und Vorhaben, höchstens 200 auf einmal. Per API `POST /api/aufgaben/sammel`, per MCP `aufgaben_sammel`. Hilfe: [docs/funktionen/mehrfachauswahl.md](docs/funktionen/mehrfachauswahl.md).
- **Menü:** Die Reihenfolge der Menüpunkte stellt jeder Benutzer unter **Einstellungen → Menü** mit Pfeilen ein, auf allen Geräten gleich. Die ersten vier sichtbaren stehen auf dem iPhone in der unteren Leiste, der Rest unter „Mehr“; neue Menüpunkte erscheinen an ihrem Standardplatz.
- **Sortierung:** Alle Listen sind nach Datum sortiert, vom nächsten zum am weitesten entfernten: Überfälliges zuerst, dann heute, dann später, ohne Datum zuletzt; bei delegierten Aufgaben zählt das Nachhak-Datum, bei gleichem Datum die höhere Priorität zuerst. Rückblickende Listen (Erledigtes, Verlauf, Nachweise, Entscheidungen, Protokolle) zeigen das Neueste zuerst. In Rollen, Suche und „Weitere offene Aufgaben“ auf Heute lässt sich umschalten auf Priorität, Person, Titel, zuletzt geändert oder neu angelegt; „Wartet auf“ ordnet die Personen nach dem nächsten Nachhak-Termin oder alphabetisch. Die Wahl merkt sich das Gerät je Liste.
- **Mehrere Personen je Aufgabe:** Im Aufgaben-Detail unter „Betrifft Personen“ (bei Themen „Agenda mit“) Personen per Suche nach Name oder Kürzel hinzufügen, entfernen und mit dem Pfeil zur Hauptperson machen (steht vorn). Ein Thema steht auf der Agenda jeder dieser Personen. Delegiert wird weiter an genau eine Person.
- **Unteraufgaben:** Im Detail unter „Unteraufgaben“ mit Fortschritt („2/5 erledigt“) und Eingabefeld, das Kurzschrift versteht (ohne Rolle gilt die der Eltern-Aufgabe). Höchstens drei Ebenen. „Einer Aufgabe unterordnen“ ordnet eine bestehende Aufgabe ein oder um. In den Listen zeigen Eltern-Aufgaben ihren Fortschritt, Unteraufgaben dezent „↳ Eltern-Titel“. Wer eine Aufgabe mit offenen Unteraufgaben erledigt, wird gefragt, ob die Unteraufgaben mit erledigt werden.
- **Abhängigkeiten:** Im Detail unter „Hängt ab von“ Voraussetzungen per Suche hinzufügen; „Wird gebraucht von“ zeigt die Gegenrichtung. Solange eine Voraussetzung offen ist oder wartet, ist die Aufgabe blockiert: Hinweis oben im Detail, Schloss „blockiert“ in den Listen, in „Heute“ und bei den Top 3 ans Ende sortiert. Nach dem Erledigen nennt die Meldung die Aufgaben, die dadurch frei geworden sind. Zyklen werden schon beim Auswählen ausgeschlossen.
- **Notizbuch-Scan:** Unterpunkte (↳) einer Aufgaben-Zeile werden standardmäßig Unteraufgaben der neuen bzw. zugeordneten Aufgabe (Schalter „Unterpunkte als Unteraufgaben anlegen“). Ist er aus, landen sie wie bisher in Notiz bzw. Verlauf.
- Vertrauliche Aufgaben bleiben im verdeckten Modus auch dann verdeckt, wenn sie als Eltern-Aufgabe oder Voraussetzung angezeigt werden.
- **Kanban** (`#/kanban`): Spalten nach Status-Fluss (Eingang · Diese Woche · Heute · Wartet auf · Erledigt), Rolle, Person oder Priorität; die Wahl wird gemerkt. Ziehen ändert genau den Wert der Spalte (z. B. Heute → fällig heute, Wartet auf → fragt nach Person und Nachhaken). Auf dem iPhone Spalten seitlich wischen, Ziehen nach langem Drücken, zusätzlich „Verschieben nach …“ an jeder Karte.
- **Kalender** (`#/kalender`): Monat, Woche (ab Montag, mit KW) und Agenda der nächsten 30 Tage. Fälligkeiten in der Rollenfarbe, Nachhaken mit ↻, Termin-Daten grau, Erledigtes durchgestrichen und ausblendbar. Ziehen auf einen anderen Tag verschiebt genau dieses Datum, Tag antippen erfasst eine Aufgabe für diesen Tag. Die Ansicht „Woche“ (Rückblick, Wochenziele) bleibt unverändert.
- **Dashboards** (`#/dashboards`): mehrere benannte Dashboards, eines per Stern als Startseite (sonst startet die App mit „Heute“). Bausteine: Kennzahl (rot ab einer Schwelle), Balken, Verlauf pro Woche, Anteil als Ring, Liste, Mini-Kanban, Mini-Kalender. Der Assistent führt in drei Schritten (Was, Wie, Wo) mit Live-Vorschau und „passt auf N Aufgaben“. Zahl, Balken oder Ringsegment antippen zeigt die Aufgaben dahinter. „Anordnen“ ordnet per Ziehen (iPhone: kurz halten) oder mit Pfeilen. „Aus Vorlage“ bietet „Wochenstart“, „Team und Führung“, „Nur Kennzahlen“ und die vom Admin freigegebenen. Der Admin wählt in der Verwaltung unter Einstellungen, welche Vorlagen neue Konten bekommen (Standard „Wochenstart“), und kann eigene Dashboards als Vorlage freigeben, nur den Aufbau ohne Personen. Dashboards enthalten nur Filter und Layout und liegen verschlüsselt je Benutzer. Vertrauliches zählt in Zahlen mit und bleibt in Listen verdeckt, solange das Auge zu ist. Verläufe kommen vom Server (`/api/statistik`) und reichen damit auch über die 21 Tage hinaus, die die App sonst lädt.
- **Aufgaben an Kollegen zuweisen:** Wer im Konto unter „Zusammenarbeit“ „Aufgaben von Kollegen empfangen“ einschaltet, ist für andere über den Anzeigenamen auffindbar. Im Personen-Detail verknüpft man eine Person per Suche mit diesem App-Benutzer. Delegiert man ihr danach eine Aufgabe, bietet das Detail „In Martinas App zuweisen“ an (standardmäßig an). Beim Kollegen steht sie in „Heute“ unter „Neu zugewiesen“ mit Rollenwahl zum Annehmen oder „Ablehnen …“ mit Grund; angenommen ist es seine eigene, mit seinem Schlüssel verschlüsselte Aufgabe mit dem Chip „von Max“. Danach gleicht die App ab: Erledigt kommt beim Absender an, Verworfen und Ablehnen heben die Delegation auf, Verlaufseinträge erscheinen auf beiden Seiten als „Name: Text“, Titel, Notiz und Fälligkeit des Absenders kommen beim Empfänger an. Der Absender sieht den Chip „in Martinas App“ und nur die Zahl der Unteraufgaben („↳ 2/5 bei Martina“). Delegation aufheben, an jemand anderen delegieren, Verwerfen oder Löschen zieht die Zuweisung zurück. Auf Wunsch kommt eine Mail bei neuen Zuweisungen (Konto), bei vertraulichen Aufgaben ohne Titel. Neue Konten starten mit eingeschaltetem Empfang und eingeschalteter Mail; abschalten geht jederzeit im Konto.

## Voraussetzungen

- Node.js ≥ 24 (eingebautes SQLite, TypeScript läuft direkt ohne Übersetzen); der Container nutzt Node 26
- Der Server hat **keine** Laufzeit-Abhängigkeiten aus npm. npm-Pakete werden nur zum Bauen der Oberfläche gebraucht.

## Erster Start (Mac)

```bash
npm install
npm run build
npm run benutzer -- anlegen max --admin   # Benutzer anlegen, Passwort verdeckt eingeben
npm start               # http://127.0.0.1:4310
```

Personen einmalig anlegen, entweder in der App unter „Personen“ oder per Datei, die **nicht** ins Repository gehört (`data/` ist ausgeschlossen):

```bash
npm run personen -- max data/personen.json
```

```json
[
  { "name": "Martina", "bereich": "Abteilung", "beziehung": "mitarbeiter" },
  { "name": "Chef", "beziehung": "chef" }
]
```

Beziehungen: `mitarbeiter`, `chef`, `kollege`, `kunde`, `privat`, `sonstige`.

## Test mit dem iPhone (gleiches WLAN)

```bash
npm run start:wlan      # lauscht auf allen Netzwerkschnittstellen
```

Auf dem iPhone in Safari `http://<IP-des-Macs>:4310` öffnen (IP: Systemeinstellungen → WLAN → Details). Über „Teilen → Zum Home-Bildschirm“ wird daraus eine App. Hinweise:

- Ohne HTTPS funktionieren Offline-Modus (Service Worker) und Push-Mitteilungen nicht. Das kommt mit dem Betrieb auf einem Server.
- Die macOS-Firewall fragt beim ersten Start ggf., ob Node Verbindungen annehmen darf.
- Nur im vertrauten Netz nutzen, nicht im Hotel- oder Gäste-WLAN.

## Kurzschrift

| Eingabe | Bedeutung |
|---|---|
| `K` `P` `C` `S` `X` als erstes Wort | Rolle (die Buchstaben der eigenen Rollen) |
| `>Name` | delegiert an, „wartet auf“; nachhaken in 3 Werktagen oder am genannten Datum. Weitere `>Namen` zählen als betroffene Personen |
| `+Name` | Gesprächsthema für die Agenda (1:1, Jour fixe), mehrfach möglich: `+Max +Martina` steht bei beiden auf der Agenda |
| `@Name` | betrifft Person, mehrfach möglich: `@Max @Martina` |
| `!` / `!!` | Priorität hoch / sehr hoch |
| `bis fr`, `15.1.`, `morgen`, `+3`, `+2w`, `kw3` | Fälligkeit |
| `%w`, `%2w`, `%m`, `%fr` … | wiederkehrend (siehe [docs/funktionen/wiederholung.md](docs/funktionen/wiederholung.md)) |
| `#tag` | Schlagwort |
| `*` | Top 3 für heute |

Beispiel: `S >Martina IR-Playbook aktualisieren bis kw2 !` · Auf dem Mac fokussiert die Taste `n` die Erfassung.

Mehrere Personen: Die Reihenfolge an der Aufgabe ist erst die `+`-Personen, dann die `@`-Personen, dann weitere `>`-Personen; die erste ist die Hauptperson. Die delegierte Person (erstes `>`) steht nicht in dieser Liste. Unbekannte Namen legt die App als neue Personen an und zeigt sie vorher in der Vorschau als „Neue Person“. Dieselbe Kurzschrift gilt im Feld „Unteraufgabe hinzufügen“ im Aufgaben-Detail.

Vorschläge beim Tippen: Nach `>`, `@`, `+` erscheinen passende Personen, nach `#` die vorhandenen Schlagwörter; `Tab` oder `Enter` setzt den markierten Vorschlag ein. Mehrere Zeilen auf einmal (einfügen oder `Umschalt`+`Enter`) werden je eine Aufgabe, eingerückt (zwei Leerzeichen oder Tab) bzw. mit `↳` eine Unteraufgabe der Zeile darüber:

```
S Workshop vorbereiten bis fr
  Raum buchen
  >Martina Agenda abstimmen
- K Angebot Pentest prüfen !
```

Zeilen ohne eigene Rolle bekommen die gewählte Rolle (Unteraufgaben die der Eltern-Zeile). Über die API: `POST /api/aufgaben/zeilen`.

## Entwicklung

```bash
npm run dev             # Server mit Neustart bei Änderungen + Vite auf http://localhost:5173
npm test                # Parser-, API-, Token- und MCP-Tests
npm run typecheck
```

## Betrieb auf einem Server

Die App läuft als Docker-Container hinter einem Reverse Proxy, der TLS beendet (nginx, Caddy, Traefik oder der eines Hosting-Panels). Der Container lauscht nur auf `127.0.0.1:4310`; der Proxy leitet die öffentliche Adresse dorthin weiter. Einzelheiten und Begründungen: [KONZEPT.md](KONZEPT.md), Abschnitt 11.

**Einmalig auf dem Server** (Beispielpfad `/opt/aufgaben`, Docker mit Compose-Plugin):

```bash
sudo mkdir -p /opt/aufgaben/secrets /opt/aufgaben/data
openssl rand -base64 32 | sudo tee /opt/aufgaben/secrets/master_key >/dev/null
sudo chown 1000:1000 /opt/aufgaben/secrets/master_key && sudo chmod 400 /opt/aufgaben/secrets/master_key
echo 'OEFFENTLICHE_ADRESSE=https://aufgaben.example.org' | sudo tee /opt/aufgaben/.env
```

- `.env` neben `docker-compose.yml`: `OEFFENTLICHE_ADRESSE` ist Pflicht (Links in Mails, Adresse im Plugin-Paket), optional `CONTAINER_NAME` (Standard `aufgaben`).
- **Reverse Proxy:** Beispiel für nginx in [deploy/nginx.example.conf](deploy/nginx.example.conf). Wichtig: `X-Forwarded-Proto` setzen, HTTP auf HTTPS umleiten, TLS 1.3, `X25519MLKEM768`, sobald der Proxy es kann. HSTS setzt die App selbst.
- **Bekannte Stolperfallen:** Ist eine Web Application Firewall mit OWASP CRS vorgeschaltet (z. B. ModSecurity), müssen die Methoden PATCH, PUT und DELETE erlaubt sein (Regel 911100), und für den Download der Leser-Skripte unter `/leser/` muss Regel 920440 (Dateiendung `.sh`) dort abgeschaltet sein. Uploads bis 12 MB (Seitenfotos, Sicherungen) brauchen ein passendes `client_max_body_size`.

**Ausliefern vom Mac:** `scripts/deploy.sh` liest das Ziel aus der lokalen, nicht eingecheckten Datei `.deploy.env` im Repository, alternativ aus Umgebungsvariablen:

```bash
ZIEL=<ssh-host>
BASIS=/opt/aufgaben
```

`ZIEL` ist Pflicht (z. B. ein Host aus `~/.ssh/config`), `BASIS` optional mit dem Standard `/opt/aufgaben`.

```bash
scripts/deploy.sh                     # committeten Stand übertragen, bauen (inkl. Tests), neu starten
```

Jede Version landet in `$BASIS/releases/<stand>`, `$BASIS/app` verweist auf die aktuelle. Das Skript bricht ab, wenn Hauptschlüssel oder `OEFFENTLICHE_ADRESSE` fehlen, und prüft nach dem Start `/healthz`. Zurückrollen: Verweis `app` auf eine ältere Version setzen und `docker compose up -d --build`.

**Benutzer** (Containername `aufgaben`, sonst der Wert von `CONTAINER_NAME`):

```bash
ssh -t <ssh-host> docker exec -it aufgaben node scripts/benutzer.ts anlegen max --admin
```

Weitere Befehle: `liste`, `einladen <name> [--admin]`, `reset-link <name>`, `passwort <name>`, `totp-zuruecksetzen <name>`, `deaktivieren <name>`, `aktivieren <name>`. Personen für einen Benutzer importieren:

```bash
ssh <ssh-host> docker exec -i aufgaben node scripts/import-persons.ts max - < data/personen.json
```

**Hauptschlüssel sichern:** `/opt/aufgaben/secrets/master_key` gehört nicht in dieselbe Sicherung wie die Datenbank, ist aber nötig, um sie zu lesen. Einmalig in einem Passwortmanager ablegen. Ohne ihn sind Datenbank und Sicherungen unlesbar.

## Benutzer und Verwaltung

- **Neue Benutzer** nur per Einladung: Verwaltung (Einstellungen → Verwaltung, nur für Admins) → Einladen. Die Person bekommt einen Einmal-Link, setzt ihr Passwort selbst und richtet die Zwei-Faktor-Anmeldung per QR-Code ein. Danach erhält sie 10 Wiederherstellungscodes.
- **Verwaltung** fragt vorher einen aktuellen Code aus der Authenticator-App ab (gilt 15 Minuten). Dort: Konten sperren, entsperren, löschen, Reset-Links, Zwei-Faktor zurücksetzen, Admin-Recht, globale Einstellungen, Rollen-Vorlage, E-Mail (SMTP), Sicherheitsprotokoll. Inhalte anderer Benutzer sind dort nicht sichtbar.
- **E-Mail:** SMTP-Konfiguration in der Verwaltung, als Beispiel voreingestellt `smtp.ionos.de:465`, jeder andere Anbieter lässt sich eintragen. Die Einstellung „Schlüsselaustausch“ steht auf „klassisch erlauben“: ML-KEM wird zuerst angeboten, X25519 ist als Rückfall erlaubt, weil viele Mail-Anbieter noch kein ML-KEM können. „Nur quantensicher“ ist wählbar, wenn dein SMTP-Server ML-KEM beherrscht. Mails enthalten nur Einmal-Links und Hinweise, keine Inhalte.
- **Notzugang** ohne Weboberfläche, im Container:
  ```bash
  docker exec -it aufgaben node scripts/benutzer.ts liste
  docker exec -it aufgaben node scripts/benutzer.ts reset-link <name>
  docker exec -it aufgaben node scripts/benutzer.ts totp-zuruecksetzen <name>
  ```
- **Notizbuch-Scan:** Kamera-Symbol in der App. Gelesen wird von Claude Code auf deinem Mac oder PC (Leser), Einrichtung unter Konto → Notizbuch-Scan oder in [docs/scan.md](docs/scan.md).
- **Kurzschrift-Karte** (A6) drucken: `swift scripts/karte-pdf.swift`, Ausgabe in `druck/`.

## Daten und Sicherheit

- Datenbank: `data/aufgaben.db` (SQLite), tägliche Sicherung nach `data/backups/` (14 Tage). Anderer Ort: `DATA_DIR=/pfad npm start`.
- Zusätzlich je Benutzer eine verschlüsselte Sicherung auf dem Mac nach jedem Tagesabschluss (`~/Aufgaben-Sicherungen`, 60 behalten), einspielbar nur über den Server und nur für denselben Benutzer. Details und Wiederherstellung: [docs/sicherung.md](docs/sicherung.md).
- Mehrere Benutzer, strikt getrennt. Passwort mit scrypt, Zwei-Faktor-Anmeldung per TOTP (auf dem Server Pflicht), Sitzungs-Cookie `__Host-sid` mit `HttpOnly`/`Secure`/`SameSite=Strict`, gültig nach Einstellung in der Verwaltung (Standard 30 Tage). Nach 5 Fehlversuchen je Benutzer bzw. IP wächst die Sperrzeit.
- Inhalte (Titel, Notizen, Verlauf, Personen, Wochenziele) liegen mit AES-256-GCM verschlüsselt in der Datenbank. Jeder Benutzer hat einen eigenen Datenschlüssel, verpackt mit dem Hauptschlüssel. Lokal liegt der Hauptschlüssel in `data/master.key`, auf dem Server getrennt unter `/opt/aufgaben/secrets/` (Umgebungsvariable `MASTER_KEY_FILE`).
- CSRF-Schutz über eigenen Header und Origin-Prüfung, strikte Content-Security-Policy, keine Fremd-Skripte oder CDNs.
- API-Tokens: 256 Bit Zufall (Präfix `aufg_`), nur als SHA-256-Hash gespeichert, einmalig angezeigt, widerrufbar, optional mit Ablauf. Anlegen nur mit Zwei-Faktor-Sitzung. Ein Passwortwechsel widerruft alle Tokens. Ungültige Tokens zählen für die Login-Bremse, je Token höchstens 120 Anfragen pro Minute. Ohne Recht „vertraulich“ bleiben vertrauliche Aufgaben verdeckt und gesperrt.
- „Vertraulich“ markierte Aufgaben sind in Listen verdeckt (Auge oben rechts schaltet um), praktisch beim Bildschirmteilen.
- Das iPhone puffert die zuletzt geladenen Daten im Browser-Speicher für die Offline-Ansicht. „Abmelden“ löscht den Puffer.
- Export: CSV (Excel, mit Schutz gegen Formel-Injection), Markdown, JSON.
- Kryptografie im Überblick, mit allen Ausnahmen (Reverse Proxy ohne ML-KEM, SMTP, Web Push): [KONZEPT.md](KONZEPT.md), Abschnitt 13.
