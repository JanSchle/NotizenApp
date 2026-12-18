# API und MCP-Server

Programme und KI-Assistenten (Claude Code, Claude Desktop) greifen mit **persönlichen API-Tokens** auf die Aufgaben zu, entweder über die REST-API unter `/api/…` oder über den MCP-Server unter `/roboter`.

## Kryptografie und Verbindungswege

Alle Zugriffe laufen **über die Web-Adresse per HTTPS** mit API-Token, in den Beispielen `https://aufgaben.example.org`: REST unter `https://aufgaben.example.org/api/…`, MCP unter `https://aufgaben.example.org/roboter`. Alles, was die App kann, geht auch per API und MCP, einschließlich Foto-Import für den Notizbuch-Scan.

| Weg | Schlüsselaustausch | Einordnung |
|---|---|---|
| HTTPS über den Reverse Proxy, der ML-KEM kann | TLS 1.3 mit `X25519MLKEM768` | quantensicher (Vertraulichkeit) |
| HTTPS über einen Reverse Proxy, der noch kein ML-KEM kann | klassisches TLS (X25519) | **Ausnahme**, nicht quantensicher gegen „jetzt mitschneiden, später entschlüsseln“; wird bei der Einrichtung ausdrücklich bestätigt. Sobald der Server ML-KEM kann, nutzen die Clients es automatisch |
| Lokal `http://127.0.0.1:4310` | keine Verbindung über das Netz | nur Entwicklung |

- Tokens sind opak: 256 Bit Zufall mit Präfix `aufg_`, in der Datenbank nur als SHA-256-Hash. Keine JWT, weil deren Signaturen (ECDSA/RSA) nicht quantensicher sind.
- Der stdio-Client (`mcp/stdio.ts`, auch im Plugin) erzwingt von sich aus TLS 1.3 mit `X25519MLKEM768`. Gegen einen Reverse Proxy ohne ML-KEM braucht er deshalb die ausdrückliche Ausnahme `AUFGABEN_KLASSISCHES_TLS=1`.
- Weiter nicht quantensicher: die Zertifikatssignatur des Servers (siehe KONZEPT.md, Abschnitt 13).

## API-Zugänge verwalten

In der App unter **Einstellungen → API-Zugänge**. Anlegen und Widerrufen geht nur in einer angemeldeten Sitzung mit erledigter Zwei-Faktor-Anmeldung, nie mit einem Token.

- **Name**, z. B. „Claude Code Mac“
- **Rechte**
  - `lesen`: Aufgaben, Personen, Verlauf, Exporte, Agenda. Immer dabei.
  - `schreiben`: anlegen, ändern, erledigen, löschen, Verlauf eintragen, Personen anlegen
  - `vertraulich`: vertrauliche Aufgaben im Klartext sehen und ändern
  - `sicherung`: verschlüsselte Sicherung herunterladen; einspielen nur zusammen mit `schreiben` und `vertraulich`
  - `scan` (in der App „Notizbuch-Scan“): für den Leser; Seitenfotos abholen und Vorschläge ablegen, sonst nur lesen (siehe [Notizbuch-Scan](scan.md))
- **Gültig** 30 Tage, 90 Tage, 1 Jahr oder unbegrenzt
- Der Token wird **genau einmal** angezeigt (Knopf „Kopieren“). Danach ist nur noch der Anfang (`aufg_Ab3x…`) zu sehen.
- Die Liste zeigt „angelegt“, „zuletzt benutzt“ und den Ablauf. „Widerrufen“ wirkt sofort.
- Ein **Passwortwechsel widerruft alle API-Zugänge**, ein deaktivierter Benutzer sperrt sie.
- Höchstens 20 aktive Zugänge je Benutzer.

### Ohne Recht `vertraulich`

Vertrauliche Aufgaben erscheinen wie in der Oberfläche verdeckt: Titel „Vertraulich“, Notiz, Termin und Tags leer, Feld `"verdeckt": true`. Ihr Verlauf ist gesperrt (403). Ändern, Erledigen, Löschen und Verlauf eintragen werden abgelehnt (403). Das gilt auch für Exporte, Agenda und die Textsuche im MCP-Server: verdeckte Inhalte werden gar nicht erst entschlüsselt.

Ids in `personen`, `parent_id` und `haengt_von` bleiben sichtbar. Wo andere Aufgaben eine verdeckte nennen (Eltern-Aufgabe, Unteraufgaben, Voraussetzungen in `aufgabe_details`, Export, Agenda), steht auch dort nur „Vertraulich“. Verlaufseinträge nicht vertraulicher Aufgaben nennen eine vertrauliche nur als „vertrauliche Aufgabe #12“, nie mit Titel.

## REST-API

Jede Anfrage mit `Authorization: Bearer aufg_…`. Mit diesem Header wertet der Server das Sitzungs-Cookie nie aus. Ein CSRF-Header ist nicht nötig.

| Methode | Pfad | Recht |
|---|---|---|
| GET | `/api/zugang` | lesen (wer bin ich, welche Rechte) |
| GET | `/api/daten` | lesen (aktive + 21 Tage Erledigtes, Personen, Dashboards) |
| GET | `/api/aufgaben?status=aktiv\|offen\|wartet\|erledigt\|verworfen\|alle&seit=ISO` | lesen |
| GET | `/api/aufgaben/:id`, `/api/aufgaben/:id/verlauf` | lesen |
| POST | `/api/aufgaben` | schreiben |
| POST | `/api/aufgaben/zeilen` | schreiben (mehrere Aufgaben aus Kurzschrift-Zeilen, höchstens 50, Unteraufgaben über `ebene`, alles oder nichts) |
| PATCH / DELETE | `/api/aufgaben/:id` | schreiben |
| POST | `/api/aufgaben/:id/verlauf` | schreiben |
| DELETE | `/api/verlauf/:id` | schreiben |
| GET / POST / PATCH | `/api/personen`, `/api/personen/:id` | lesen / schreiben |
| GET / PUT | `/api/einstellungen/:key` (Wochenziele, Rückblick) | lesen / schreiben |
| GET / PUT | `/api/dashboards` | lesen / schreiben (ganze Liste ersetzen) |
| GET | `/api/dashboard-vorlagen` | lesen (mitgelieferte und vom Admin freigegebene Vorlagen) |
| GET | `/api/statistik?wochen=N&filter=<JSON>&nach=rolle\|person\|status\|prio\|tag` | lesen (nur Zahlen je Woche) |
| GET | `/api/kalender?von=YYYY-MM-DD&bis=YYYY-MM-DD` | lesen (höchstens 92 Tage) |
| GET | `/api/export/csv`, `/api/export/markdown`, `/api/export/json`, `/api/agenda/:personId` | lesen |
| GET | `/api/sicherung` | sicherung (verschlüsselte Sicherungsdatei) |
| GET | `/api/sicherung/status` | lesen (letzte abgeholte Sicherung) |
| POST | `/api/sicherung/pruefen` | sicherung (ändert nichts) |
| POST | `/api/sicherung/einspielen` | sicherung + schreiben + vertraulich, Bestätigung `"ALLES ERSETZEN"` |
| POST / GET | `/api/scans`, `/api/scans/:id` … | schreiben (Foto hochladen) bzw. lesen; Leser-Routen mit `scan`, siehe [Notizbuch-Scan](scan.md) |
| verschieden | `/api/nachhaken/…`, `/api/gespraeche…`, `/api/personen/:id/akte…`, `/api/schnell`, `/api/push/…` | Alltagsfunktionen, siehe die Hilfe-Seiten unter `docs/funktionen/`; Push und Teile der Personalakte nur aus einer Sitzung |

Die vollständige, immer aktuelle Liste mit Rechten liefert `GET /api/openapi.json`.

Nicht mit Token: Anmeldung, Zwei-Faktor, Passwort, Verwaltung der API-Zugänge, Verwaltung (`/api/admin/…`, auch die Dashboard-Vorlagen) (403).

**OpenAPI-Beschreibung:** `GET /api/openapi.json` (OpenAPI 3.1), nur nach Anmeldung, also mit Sitzung samt zweitem Faktor oder mit API-Token mit Recht `lesen`, sonst 401. In der Oberfläche verlinkt unter Einstellungen → API-Zugänge. Pfade, Methoden, Anmeldung und benötigtes Recht (`x-recht` bzw. `x-nur-sitzung`) werden aus den registrierten Routen erzeugt. Ein Test schlägt fehl, wenn eine Route ohne Beschreibung hinzukommt. Den MCP-Endpunkt nennt die Beschreibung bewusst nicht.

```bash
curl -s https://aufgaben.example.org/api/openapi.json -H "Authorization: Bearer $AUFGABEN_TOKEN"
```

**Protokoll:** Aufgaben, die per Token angelegt werden, bekommen die Quelle `api` (REST) bzw. `mcp`. Änderungen per Token schreiben einen Eintrag in den Verlauf, z. B. „Geändert über MCP (Claude Code Mac): Status → erledigt, Notiz“. Inhalte werden dabei nur benannt, nicht wiederholt.

**Grenzen:** 120 Anfragen pro Minute je Token (429). Ungültige, abgelaufene oder widerrufene Tokens zählen für dieselbe Login-Bremse wie falsche Passwörter: nach 5 Fehlversuchen je IP wächst die Wartezeit (429), auch für die Passwort-Anmeldung von dieser IP.

```bash
curl -s https://aufgaben.example.org/api/zugang -H "Authorization: Bearer $AUFGABEN_TOKEN"
```

```bash
curl -s -X POST https://aufgaben.example.org/api/aufgaben -H "Authorization: Bearer $AUFGABEN_TOKEN" -H 'Content-Type: application/json' -d '{"titel":"Firewall-Review","rolle":"S","faellig":"2027-01-15"}'
```

### Personen, Unteraufgaben und Abhängigkeiten

Jede Aufgabe trägt drei Verknüpfungen (GET, `/api/daten`, Export JSON):

| Feld | Typ | Bedeutung |
|---|---|---|
| `personen` | `number[]` | alle betroffenen Personen in Reihenfolge, höchstens 20. Die erste ist die Hauptperson und steht zusätzlich in `person_id`. Themen (`art: "thema"`) stehen auf der Agenda jeder dieser Personen. |
| `parent_id` | `number \| null` | Unteraufgabe von. Höchstens 3 Ebenen, keine Zyklen. |
| `haengt_von` | `number[]` | Voraussetzungen, höchstens 20. Die Aufgabe ist blockiert, solange eine davon `offen` oder `wartet` ist; `erledigt` und `verworfen` gelten als frei. |

Delegiert wird weiterhin an genau eine Person (`wartet_auf_id`).

Beim Anlegen und Ändern (POST, PATCH):

- `personen` ersetzt die Liste vollständig, `null` oder `[]` leert sie. `person_id` wird daraus gesetzt.
- Kommt nur `person_id` (ältere Clients), wird nur die Hauptperson ersetzt, die übrigen Personen bleiben. `person_id: null` entfernt die Hauptperson, die nächste rückt nach. Kommen beide Felder, gilt `personen`.
- `haengt_von` ersetzt die Liste der Voraussetzungen, `null` oder `[]` leert sie.
- Eine neue Unteraufgabe übernimmt ohne eigene Angabe `rolle` und `vertraulich` der Eltern-Aufgabe; `rolle` ist dann nicht nötig.
- Personen, Eltern-Aufgaben und Voraussetzungen müssen zum eigenen Konto gehören. Fremde oder unbekannte Ids, Zyklen und zu tiefe Verschachtelung ergeben 400, z. B. „Unbekannte Person 12 in personen“, „Übergeordnete Aufgabe nicht gefunden“, „Aufgabe 99 nicht gefunden“, „Höchstens 3 Ebenen von Unteraufgaben“, „Zyklus: diese Aufgabe ist selbst Voraussetzung einer ihrer Voraussetzungen“. Für `person_id` und `wartet_auf_id` bleibt es bei 404 „Person nicht gefunden“.
- Wird eine Aufgabe erledigt oder verworfen, bekommt jede Aufgabe, die dadurch frei wird, den Verlaufseintrag „Voraussetzung erledigt: „Titel““ (bei verworfen „Voraussetzung erledigt (verworfen): …“).
- Änderungen per Token stehen mit Namen im Protokoll, z. B. „Geändert über MCP (Claude): Priorität → 1; Personen: Martina, Max; Hängt ab von: „Budget klären““.

```bash
curl -s -X POST https://aufgaben.example.org/api/aufgaben -H "Authorization: Bearer $AUFGABEN_TOKEN" -H 'Content-Type: application/json' -d '{"titel":"Raum buchen","parent_id":41,"personen":[3,7],"haengt_von":[40]}'
```

Exporte: CSV hat die Spalten `Personen` (alle Namen), `Unteraufgabe von` und `Hängt ab von` (jeweils `#Id Titel`). Markdown rückt Unteraufgaben unter ihrer Eltern-Aufgabe ein, nennt alle Personen mit `@` und Voraussetzungen als „(nach „Titel“, blockiert)“.

### Dashboards, Statistik und Kalender

Ein Dashboard besteht nur aus Filtern und Layout, nie aus Aufgabeninhalten. Es liegt je Benutzer verschlüsselt als Einstellung `dashboards` (wie die Prompts) und ist Teil der Sicherung. Die Rechenlogik steht in `shared/dashboard.ts` und gilt gleich für Oberfläche, REST und MCP.

```json
{"id": "montag", "name": "Montag", "start": true, "bausteine": [
  {"id": "k1", "art": "kennzahl", "titel": "Überfällig", "filter": {"faellig": "ueberfaellig"}, "groesse": "viertel", "optionen": {"schwelle": 1}},
  {"id": "v1", "art": "verlauf", "titel": "Erledigt pro Woche", "filter": {}, "groesse": "halb", "optionen": {"messgroesse": "erledigt", "wochen": 12, "darstellung": "flaeche"}}
]}
```

- **Grenzen:** höchstens 20 Dashboards mit je 24 Bausteinen, höchstens eines mit `start: true` (Startseite der App). Ids: Buchstaben, Ziffern, `-` und `_`, bis 40 Zeichen.
- **Arten und Optionen:**
  - `kennzahl`: `schwelle` (ab dieser Anzahl rot)
  - `balken`: `nach` (`rolle`, `person`, `status`, `prio`, `tag`)
  - `verlauf`: `messgroesse` (`erledigt`, `neu`), `wochen` (8, 12, 26), `darstellung` (`linie`, `flaeche`)
  - `anteil`: `vergleich` (`delegiert`, `ueberfaellig`, `blockiert`, `art`) oder `nach`
  - `liste`: `sortierung` (`faellig`, `prio`, `neu`, `erledigt`), `max` (1–50)
  - `kanban`: `spaltenNach` (`fluss`, `rolle`, `person`, `prio`)
  - `kalender`: `tage` (7, 14)
  - Fehlende Optionen bekommen den Standard, fremde Felder fallen weg.
- **Filter** (wie in Kanban und Statistik): `rollen`, `personen` (Ids), `status` (Standard offen und wartet), `arten`, `prio`, `tags`, `faellig` (`ueberfaellig`, `heute`, `woche`, `naechste7`, `naechste30`, `ohne`, `mit`), `erledigtTage`, `nurBlockiert`, `nurDelegiert`, `unteraufgaben` (`alle`, `ohne`, `nur`), `suche`. Nur relative Zeiträume, damit ein gespeicherter Filter jeden Tag stimmt.
- `PUT /api/dashboards` mit `{"dashboards": [...]}` ersetzt die ganze Liste und liefert sie normalisiert zurück. Fehler ergeben 400 mit deutscher Meldung, z. B. „Nur ein Dashboard kann die Startseite sein“ oder „Baustein „Heute“: Filter: rollen ungültig“.
- `GET /api/statistik` rechnet über **alle** Aufgaben, auch über die 21 Tage von `/api/daten` hinaus. Antwort `{"wochen": [{"start": "2026-12-14", "kw": 51, "erledigt": 3, "neu": 5, "gruppen": [...]}], "nach": "rolle"}`, die laufende Woche zuletzt. „erledigt“ zählt nach dem Erledigt-Datum (Status erledigt), „neu“ nach dem Anlagedatum. Keine Titel, nur Zahlen und Gruppennamen. `wochen` 1–104, Standard 8.
- `GET /api/kalender` liefert `[{"datum", "art": "faellig"|"nachhaken"|"termin", "aufgabe"}]`, nach Datum sortiert: Fälligkeit, Nachhaken bei Delegiertem und Datum aus „Aus Termin“. Erledigtes bleibt drin, Verworfenes fehlt. Höchstens 92 Tage, sonst 400.
- Vertrauliches zählt in allen Zahlen mit. Ohne Recht `vertraulich` sind die Aufgaben im Kalender verdeckt.

```bash
curl -s "https://aufgaben.example.org/api/statistik?wochen=12&nach=rolle" -H "Authorization: Bearer $AUFGABEN_TOKEN"
curl -s "https://aufgaben.example.org/api/kalender?von=2027-01-01&bis=2027-01-31" -H "Authorization: Bearer $AUFGABEN_TOKEN"
```

**Vorlagen (Verwaltung, nur Sitzung mit Admin-Recht und frischer Bestätigung):**

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/admin/dashboard-vorlagen` | alle Vorlagen und die Auswahl `neu` für neue Konten (Standard `["wochenstart"]`) |
| PUT | `/api/admin/dashboard-vorlagen` | `{"neu": ["wochenstart", "admin-team"]}` |
| POST | `/api/admin/dashboard-vorlagen` | `{"dashboard": "<eigene Id>"}` gibt ein eigenes Dashboard als Vorlage `admin-<Id>` frei; Personen-Ids in Filtern werden entfernt |
| DELETE | `/api/admin/dashboard-vorlagen/:id` | freigegebene Vorlage entfernen (auch aus der Auswahl) |

Mitgeliefert: `wochenstart` („Wochenstart“), `team` („Team und Führung“), `kennzahlen` („Nur Kennzahlen“). Neue Konten bekommen die gewählten Vorlagen beim Einladen als eigene Dashboards. Die freigegebenen Vorlagen liegen global verschlüsselt mit dem Hauptschlüssel (eigene AAD), nicht im Klartext wie die Rollen-Vorlage.

### Zuweisungen an Kollegen in der App

Eine Person kann mit einem App-Benutzer (Kollege mit eigenem Konto) verknüpft sein. Delegiert man ihr eine Aufgabe und weist sie zu, liegt sie beim Kollegen zum Annehmen oder Ablehnen. Angenommen ist sie seine eigene Aufgabe, mit seinem Schlüssel verschlüsselt. Danach gleicht der Server beide Seiten ab, für Oberfläche, REST und MCP gleich (`server/zuweisung.ts`).

| Methode | Pfad | Recht | Zweck |
|---|---|---|---|
| GET | `/api/benutzer-verzeichnis?suche=` | lesen | `[{id, anzeigename}]`, nur Kollegen mit „Aufgaben von Kollegen empfangen“, nicht gesperrt, nicht man selbst. Gesucht wird im Anzeigenamen (bzw. Benutzernamen ohne Anzeigenamen), mindestens 2 Zeichen (sonst 400), höchstens 10 Treffer |
| PATCH | `/api/personen/:id` | schreiben | `{"benutzer_id": 7}` verknüpft (404, wenn nicht auffindbar; 409, wenn der Kollege schon mit einer anderen Person verknüpft ist), `null` löst. Personen tragen `benutzer_id`, `benutzer_name` und `zuweisbar` |
| PATCH | `/api/aufgaben/:id` | schreiben | `{"wartet_auf_id": 3, "zuweisen": true}` delegiert und weist zu (auch beim Anlegen per POST). `{"zuweisen": false}` zieht die Zuweisung zurück, die Delegation bleibt |
| GET | `/api/zuweisungen` | lesen | `{eingehend, angenommen, ausgehend}`: offene eingehende mit Titel, Notiz, Fälligkeit, `von_name` und `vorschlag: {rolle, person_id}`; angenommene mit `aufgabe_id`; ausgehende mit `status`, `an_name`, `grund`, `unteraufgaben: {erledigt, gesamt}` |
| POST | `/api/zuweisungen/:id/annehmen` | schreiben | `{"rolle": "C"}` (optional, sonst der Vorschlag) → die neue eigene Aufgabe |
| POST | `/api/zuweisungen/:id/ablehnen` | schreiben | `{"grund": "…"}` (optional, höchstens 500 Zeichen) |
| PATCH | `/api/konto` | nur Sitzung | `{"empfangen": true}` (auffindbar), `{"zuweisungMail": true}` (Mail bei neuen Zuweisungen, braucht eine E-Mail-Adresse); beide standardmäßig aus |

- `/api/daten` liefert zusätzlich `zuweisungen` (offene eingehende), Aufgaben tragen `zuweisung: {id, status, an_name | von_name, grund?, unteraufgaben?}`. Status: `offen`, `angenommen`, `abgelehnt`, `zurueckgezogen`, `erledigt`, `verworfen`.
- **Abgleich:** Erledigt der Empfänger, wird die Aufgabe beim Absender erledigt („Erledigt von Martina“). Verwirft oder löscht er sie, wird beim Absender die Delegation aufgehoben. Öffnet er sie wieder, wartet sie beim Absender wieder. Eigene Verlaufseinträge (manuell, API, MCP) erscheinen auf der anderen Seite als „Name: Text“ mit Quelle `zuweisung` und werden nicht zurückgespiegelt; Systemeinträge bleiben auf ihrer Seite. Titel, Notiz und Fälligkeit des Absenders kommen beim Empfänger an („Max: Fälligkeit geändert“), vor dem Annehmen in der offenen Zuweisung; Änderungen des Empfängers an diesen Feldern gehen nicht zurück. Der Absender sieht von den Unteraufgaben des Empfängers nur Zahlen.
- **Zurückziehen:** Delegation aufheben, an jemand anderen delegieren, Verwerfen, Löschen oder `zuweisen: false`. Offen verschwindet sie beim Empfänger; angenommen bleibt seine Aufgabe mit dem Eintrag „Max hat die Zuweisung zurückgezogen“, der Abgleich endet.
- **Grenzen:** höchstens 50 neue Zuweisungen je Absender und Stunde, höchstens 200 offene je Empfänger, sonst 429 mit deutscher Meldung. Fremde Zuweisungen: 404, nicht mehr offene: 409.
- **Vertraulich:** bleibt beim Empfänger vertraulich. Ohne Recht `vertraulich` sind offene eingehende verdeckt (`verdeckt: true`) und lassen sich nicht annehmen oder ablehnen (403). Titel vertraulicher Aufgaben stehen in keiner Mail und in keinem Verlaufseintrag einer nicht vertraulichen Aufgabe.
- **Mail:** sofort bei neuer Zuweisung, nur mit `zuweisungMail`, E-Mail-Adresse und eingerichtetem Versand; Knopf „Ansehen und annehmen“ auf `<OEFFENTLICHE_ADRESSE>/#/heute`. Fehler beim Versand werden nur protokolliert.
- **Sicherung:** Verknüpfungen mit App-Benutzern und Zuweisungen werden nicht mitgesichert. Beim Einspielen werden sie für dieses Konto gelöst (ausgehende zurückgezogen, angenommene eingehende beendet).

```bash
curl -s -X PATCH https://aufgaben.example.org/api/aufgaben/42 -H "Authorization: Bearer $AUFGABEN_TOKEN" -H 'Content-Type: application/json' -d '{"wartet_auf_id":3,"zuweisen":true}'
```

## MCP-Server

Streamable HTTP unter `/roboter` (nur POST, zustandslos, Antworten als JSON), Anmeldung nur mit API-Token. Der Pfad weicht absichtlich vom üblichen Standardpfad ab, damit automatische Scans ihn nicht sofort finden. Das ist nur Verschleierung, geschützt ist der Endpunkt durch das Token. Implementiert ist JSON-RPC für `initialize`, `ping`, `tools/list` und `tools/call` ohne Fremdbibliothek (`server/mcp.ts`). Die Werkzeuge nutzen dieselbe Datenschicht wie die REST-API.

| Werkzeug | Recht | Zweck |
|---|---|---|
| `tagesueberblick` | lesen | Top 3, Überfälliges, heute Fälliges, Nachhaken, weitere; blockierte mit `blockiert_durch`, dazu `heute_frei_geworden` |
| `aufgaben_suchen` | lesen | Filter nach Text, Rolle, Status, Person (eine der Personen oder delegiert an), Tag, Art, Fälligkeit |
| `alles_suchen` | lesen | Suche über Entscheidungen, Vorhaben (Meilensteine, gemeinsame Aufgaben, Verlauf), Gesprächsprotokolle und Personalakte; je Bereich bis zu 50 Treffer mit Ausschnitt, Vertrauliches nur mit Recht „vertraulich“ (sonst Anzahl `verdeckt`). Siehe [Suche über alles](funktionen/suche.md) |
| `aufgabe_details` | lesen | eine Aufgabe mit Personen-Namen, Eltern-Aufgabe, Unteraufgaben, Voraussetzungen, `blockiert_durch`, `wird_gebraucht_von` und den letzten 20 Verlaufseinträgen |
| `doppelte_pruefen` | lesen | prüft eine geplante Aufgabe (Kurzschrift oder Titel) auf Doppeltes, legt nichts an (auch keine Personen); Antwort `vorschau`, `aehnlich`, `doppelt_wahrscheinlich` |
| `aufgabe_anlegen` | schreiben | per Kurzschrift (`S >Martina IR-Playbook bis kw2 !`) oder Feldern, auch `personen`, `unteraufgabe_von`, `haengt_von` |
| `aufgabe_aendern` | schreiben | Status, Fälligkeit, Personen, Delegation, Eltern-Aufgabe, Abhängigkeiten, Notiz, Tags, Top 3 … |
| `aufgabe_erledigen` | schreiben | erledigt/verworfen, optional mit Ergebnis im Verlauf und `mit_unteraufgaben`; meldet offene Unteraufgaben und `jetzt_frei` |
| `aufgaben_sammel` | schreiben | eine Aktion für bis zu 200 Aufgaben, alles oder nichts: erledigen, verwerfen, verschieben, delegieren, rolle, prio, top3, vorhaben (kein Löschen). Siehe [Mehrfachauswahl](funktionen/mehrfachauswahl.md) |
| `verlauf_eintragen` | schreiben | Stand oder Ergebnis an eine Aufgabe hängen |
| `wartet_auf` | lesen | Delegiertes je Person, fälliges Nachhaken |
| `agenda` | lesen | Agenda für 1:1 oder Jour fixe als Markdown |
| `wochenrueckblick` | lesen | Kennzahlen, Listen und Wochenziele einer Woche |
| `personen` | lesen | Personen mit Beziehung, Kürzel, Bereich, mitgebrachter Rolle, offenen Themen und Delegiertem |
| `person_anlegen` | schreiben | Person mit Beziehung, Kürzel und Bereich anlegen (Doppel werden abgelehnt) |
| `person_aendern` | schreiben | Name, Beziehung, Kürzel, Bereich ändern oder Person deaktivieren; `benutzer` (Anzeigename, eindeutig) verknüpft mit einem App-Benutzer, `null` löst |
| `zuweisungen` | lesen | eingehende (offen, mit `rolle_vorschlag`), angenommene (mit `aufgabe_id`) und ausgehende Zuweisungen (Status, Grund, Unteraufgaben als Zahl) |
| `aufgabe_zuweisen` | schreiben | `{id, an, nachhaken?}`: an eine verknüpfte Person delegieren und in deren App zuweisen |
| `zuweisung_annehmen` | schreiben | `{id, rolle?}`: offene Zuweisung als eigene Aufgabe übernehmen |
| `zuweisung_ablehnen` | schreiben | `{id, grund?}`: ablehnen, beim Absender wird die Delegation aufgehoben |
| `scan_hochladen` | schreiben | Foto einer Notizbuchseite als Base64 in den Notizbuch-Scan legen (bis 8 MB) |
| `scans_status` | lesen | Stand der Scans: wartet auf den Leser, wird gelesen, zum Prüfen, übernommen |
| `kalender` | lesen | Einträge `{datum, art, aufgabe}` von `von` bis `bis` (Standard heute bis +6, höchstens 92 Tage) |
| `dashboards` | lesen | eigene Dashboards mit Bausteinen (Art, Titel, Größe, Filter, Optionen), `personen_namen` zu Personen-Ids |
| `dashboard_auswerten` | lesen | `{dashboard: Id oder Name}`, ohne Angabe das Start-Dashboard: je Baustein Titel und Ergebnis; Listen mit Titeln, Verdecktes bleibt verdeckt |
| `dashboard_anlegen` | schreiben | `{name, vorlage?, start?}`, leer oder aus einer Vorlage (Id oder Name) |
| `baustein_hinzufuegen` | schreiben | `{dashboard, art, titel, filter?, groesse?, optionen?}`; Personen im Filter auch als Name; liefert gleich das Ergebnis |
| `scan_datei_hochladen` | schreiben | nur im stdio-Client (Plugin): Bilddateien von diesem Rechner hochladen, HEIC und große Fotos wandelt der Mac um |

- `tools/list` zeigt nur Werkzeuge, für die das Token das Recht hat.
- Schreibende Werkzeuge tragen `readOnlyHint: false` und beginnen mit „[schreibt]“, damit der Client vorher nachfragt.
- Personen dürfen als Name, Kürzel oder ID angegeben werden. Unbekannte Namen legen `aufgabe_anlegen` und `aufgabe_aendern` wie die Schnellerfassung neu an (Rückgabe `neue_personen`).
- Mehrere Personen, Unteraufgaben, Abhängigkeiten:
  - `personen`: Liste aus Namen, Kürzeln oder IDs, die erste ist die Hauptperson. Bei `aufgabe_aendern` ersetzt sie die Liste, `null` oder `[]` leert sie. `person` allein ersetzt nur die Hauptperson. `thema_fuer` (nur anlegen) reiht die Person vorn ein und macht die Aufgabe zum Thema.
  - Kurzschrift: mehrere `@Name` und `+Name` sind erlaubt, weitere `>Name` nach dem ersten gelten als betroffen. Reihenfolge der Personen: Themen-Personen, dann `@`, dann weitere `>`.
  - `unteraufgabe_von`: ID der Eltern-Aufgabe; beim Anlegen kommen Rolle und Vertraulichkeit ohne eigene Angabe von dort. Bei `aufgabe_aendern` löst `null` die Unteraufgabe heraus.
  - `haengt_von`: Liste von Aufgaben-IDs; bei `aufgabe_aendern` ersetzt sie die Liste, `null` oder `[]` leert sie. Zyklen und mehr als 3 Ebenen werden mit Meldung abgelehnt.
  - Aufgaben in Antworten tragen `person` (Hauptperson), bei mehreren `personen` (Namen), `unteraufgabe_von`, `haengt_von` und, solange etwas offen ist, `blockiert_durch` (IDs). Zugewiesene tragen `zuweisung: {an, status, grund?, unteraufgaben?}` bzw. `{von}`.
  - `aufgabe_erledigen` ohne `mit_unteraufgaben` schließt nur die Aufgabe selbst ab und meldet `warnung` und `offene_unteraufgaben`. Mit `mit_unteraufgaben: true` werden alle offenen Unteraufgaben auf allen Ebenen mit demselben Status abgeschlossen (`unteraufgaben_abgeschlossen`); ist darunter eine vertrauliche und fehlt das Recht, wird nichts geändert. `jetzt_frei` nennt die Aufgaben, die dadurch nicht mehr blockiert sind.

- Dashboards: `dashboard_auswerten` rechnet über alle Aufgaben (auch älteres Erledigtes), mit denselben Funktionen wie die Oberfläche. Ergebnisse: Kennzahl `{anzahl, schwelle, ueber_schwelle}`, Balken und Anteil `{gesamt, gruppen: [{name, anzahl}]}`, Verlauf `{wochen: [{kw, ab, anzahl}]}`, Liste `{gesamt, gezeigt, aufgaben}`, Mini-Kanban `{spalten: [{name, anzahl, aufgaben}]}` (je Spalte die ersten 5), Mini-Kalender `{eintraege}`. Vertrauliche Aufgaben zählen mit; ohne Recht `vertraulich` stehen sie als „Vertraulich“ mit `verdeckt: true` in Listen.

```json
{"name": "dashboard_anlegen", "arguments": {"vorlage": "wochenstart", "name": "Montag", "start": true}}
{"name": "baustein_hinzufuegen", "arguments": {"dashboard": "Montag", "art": "kennzahl", "titel": "Martina wartet", "filter": {"personen": ["Martina"], "nurDelegiert": true}, "groesse": "viertel", "optionen": {"schwelle": 3}}}
{"name": "dashboard_auswerten", "arguments": {"dashboard": "Montag"}}
```

```json
{"name": "aufgabe_anlegen", "arguments": {"titel": "Beschluss umsetzen", "rolle": "K", "personen": ["Max", "Martina"], "haengt_von": [41]}}
{"name": "aufgabe_anlegen", "arguments": {"titel": "Zahlen sammeln", "unteraufgabe_von": 41}}
{"name": "aufgabe_aendern", "arguments": {"id": 42, "haengt_von": null}}
{"name": "aufgabe_erledigen", "arguments": {"id": 41, "mit_unteraufgaben": true}}
```
- Datumsangaben: `YYYY-MM-DD` oder Kurzform (`heute`, `fr`, `15.1.`, `+3`, `kw3`). „Heute“ ist der Kalendertag des Servers (Container mit `TZ=Europe/Berlin`).
- Kurzschrift mit `bis jf`, `bis weekly` (nächster Regeltermin) in `aufgabe_anlegen`, `/api/schnell` und `/api/aufgaben/zeilen`: Ohne passenden Termin bleibt `faellig` leer, die Antwort trägt `hinweis` bzw. `hinweise`. Delegieren ohne Nachhak-Datum nimmt die Frist der Person (`nachhak_tage`, Standard 3 Werktage). `aufgabe_anlegen` meldet ähnliche bestehende Aufgaben unter `aehnlich` (Funktion „Hinweis auf Doppeltes“, siehe [dubletten.md](funktionen/dubletten.md)).

Nur im stdio-Client auf dem Mac (`mcp/stdio.ts`), weil sie Dateien im Benutzerverzeichnis schreiben, und nur mit Recht `sicherung`:

| Werkzeug | Zweck |
|---|---|
| `sicherung_erstellen` | Sicherung holen und in `~/Aufgaben-Sicherungen` ablegen |
| `sicherungen_auflisten` | lokale Sicherungen, neueste zuerst |
| `sicherung_pruefen` | Sicherung mit dem Server prüfen, ändert nichts |
| `sicherung_einspielen` | ersetzt alle Daten; vorher automatische Sicherung, Bestätigung `"ALLES ERSETZEN"` |

Über den direkten HTTP-Transport gibt es diese Werkzeuge nicht (der Server kann nicht auf den Mac schreiben).

## Zugänge für Personen (`/api/extern`)

Getrennt von den API-Tokens: Mit der Funktion **Zugänge für Personen** (standardmäßig aus) legst du im Personen-Detail einen Schlüssel `pers_…` für eine Person an. Ihre Tools holen damit deine Aufgaben ab, an denen sie beteiligt ist (aus allen Rollen, nie vertrauliche), und melden zurück.

- REST nur unter `/api/extern/…`: `ich`, `aufgaben`, `aufgaben/{id}`, `…/erledigt`, `…/kommentar`, `…/datum`, `themen`.
- MCP-Endpunkt `/roboter/extern` mit den Werkzeugen `meine_aufgaben`, `aufgabe_details`, `anleitung`, `erledigt_melden`, `kommentieren`, `datum_vorschlagen`, `thema_anlegen`.
- Anleitung `GET /api/extern/doku` (`?sprache=en`) und OpenAPI `GET /api/extern/openapi.json`, beide nur mit dem Personen-Schlüssel; Quelle: [extern.md](extern.md).
- Personen-Schlüssel gelten nirgends sonst; API-Tokens und Sitzungen gelten unter `/api/extern` nicht. Die Routen stehen deshalb nicht in `/api/openapi.json`; dort stehen nur die Verwaltungsrouten `/api/personen/{id}/zugaenge` (nur Sitzung).

Was die Person sieht und was zurückkommt: [funktionen/personenzugang.md](funktionen/personenzugang.md).

## Sicherung und Wiederherstellung

Ausführlich in [sicherung.md](sicherung.md). Kurz:

- `GET /api/sicherung` liefert alle Daten des Benutzers als Datei, verschlüsselt mit seinem Datenschlüssel (AES-256-GCM, gebunden an Benutzer und Zeitpunkt). Lesbar und einspielbar nur über diesen Server.
- Ein Hintergrunddienst auf dem Mac holt nach jedem Tagesabschluss in der App eine Sicherung nach `~/Aufgaben-Sicherungen`. Manuell: `/tagesabschluss` in Claude Code oder `node mcp/sicherung.ts erstellen`.
- Wiederherstellen: prüfen, dann einspielen. Ersetzt alle Daten; vorher sichert der Client automatisch den aktuellen Stand.

## Claude Code: Skills im Repository

| Skill | Aufruf | Zweck |
|---|---|---|
| `aufgaben-onboarding` | `/aufgaben-onboarding` | geführte Ersteinrichtung auf dem Mac: Zugang, Schlüsselbund, MCP-Server, Skills, Hintergrunddienst, Test |
| `tagesabschluss` | `/tagesabschluss` | Tagesabschluss-Trigger manuell: Sicherung jetzt holen |
| `aufgaben-sicherung` | `/aufgaben-sicherung` oder Frage nach Sicherung | erstellen, auflisten, prüfen, einspielen mit festen Sicherheitsregeln |

Die Skills liegen unter `.claude/skills/` und gelten in Claude Code zunächst nur in diesem Repository. Das Onboarding verlinkt `tagesabschluss` und `aufgaben-sicherung` nach `~/.claude/skills`, damit sie überall verfügbar sind.

## Einrichtung

Drei Wege, alle über HTTPS. Jeder trägt den MCP-Server mit `--scope user` ein; damit gilt er für alle Claude-Code-Sitzungen und Projekte. Danach Claude Code neu starten und mit `claude mcp list` oder dem Slash-Befehl `/mcp` prüfen.

**1. Befehl aus der App (am schnellsten).** In der App unter Einstellungen → API-Zugänge einen Zugang anlegen. Danach zeigt die App den Token und fertige Befehle zum Kopieren, schon mit dem Token ausgefüllt, je nach Rechten:

```bash
claude mcp add --transport http --scope user aufgaben https://aufgaben.example.org/roboter --header "Authorization: Bearer aufg_…"
```

```bash
curl -s -H "Authorization: Bearer aufg_…" https://aufgaben.example.org/api/personen | head -c 300
```

Claude Code spricht dabei selbst HTTPS. Der Token steht danach in der Claude-Konfiguration (`~/.claude.json`) und in der Verlaufsliste des Terminals.

**2. Plugin mit geführter Einrichtung (empfohlen für Kolleginnen und Kollegen).** In der App unter Hilfe → **Claude Code einrichten** das Paket laden und mit `/aufgaben:einrichten` durchgehen. Es legt den Token in den Schlüsselbund (Mac) bzw. verschlüsselt für das Windows-Konto ab, richtet MCP-Server, Notizbuch-Leser und Sicherung ein, auf Mac und Windows.

**3. Aus dem Repository (stdio-Client, Token im Schlüsselbund).** Geführt mit `/aufgaben-onboarding` in diesem Repository, oder von Hand:

```bash
security add-generic-password -U -s aufgaben-mcp -a "$USER" -w
```

Der Befehl fragt nach dem Token; er landet nicht in der Shell-Historie. Dann im Wurzelverzeichnis des Repositorys:

```bash
claude mcp add --transport stdio --scope user aufgaben -e AUFGABEN_URL=https://aufgaben.example.org -- node "$PWD/mcp/stdio.ts"
```

Kann der Reverse Proxy noch kein ML-KEM, kommt nach ausdrücklicher Entscheidung `-e AUFGABEN_KLASSISCHES_TLS=1` dazu (vor `--`).

Rechte für den Zugang: z. B. `schreiben` und `sicherung` (`lesen` ist immer dabei). `vertraulich` nur, wenn der Assistent vertrauliche Aufgaben wirklich sehen soll; ohne dieses Recht lässt sich keine Sicherung einspielen.

**Claude Desktop** (`~/Library/Application Support/Claude/claude_desktop_config.json`): Claude Desktop kennt den `PATH` der Shell nicht, deshalb den vollen Pfad zu `node` angeben (`which node`).

```json
{
  "mcpServers": {
    "aufgaben": {
      "command": "/opt/homebrew/bin/node",
      "args": ["/pfad/zum/repository/mcp/stdio.ts"],
      "env": { "AUFGABEN_URL": "https://aufgaben.example.org" }
    }
  }
}
```

Ohne ML-KEM am Reverse Proxy ergänzt du in `env` nach ausdrücklicher Entscheidung `"AUFGABEN_KLASSISCHES_TLS": "1"`.

**Lokale Entwicklung:** `npm run dev:server`, dann `AUFGABEN_URL=http://127.0.0.1:4310`. Unverschlüsseltes HTTP lässt der Client nur zu `127.0.0.1`/`localhost` zu.

### Umgebungsvariablen des stdio-Clients (`mcp/stdio.ts`)

| Variable | Bedeutung |
|---|---|
| `AUFGABEN_URL` | Adresse des Servers, z. B. `https://aufgaben.example.org`, Standard `http://127.0.0.1:4310` |
| `AUFGABEN_TOKEN` | Token direkt (sonst Schlüsselbund) |
| `AUFGABEN_SCHLUESSELBUND` | Dienstname im Schlüsselbund, Standard `aufgaben-mcp` |
| `AUFGABEN_KLASSISCHES_TLS` | `1` erlaubt HTTPS ohne ML-KEM (Ausnahme, wird beim Start gewarnt) |
| `AUFGABEN_MCP_PFAD` | Pfad des MCP-Endpunkts, Standard `/roboter` |
| `AUFGABEN_SICHERUNG_DIR` | Ablage der Sicherungen, Standard `~/Aufgaben-Sicherungen` |
| `AUFGABEN_SICHERUNG_BEHALTEN` | Anzahl aufzubewahrender Sicherungen, Standard 60 |

Meldungen des Clients stehen auf stderr (in Claude Code: `claude --debug` bzw. die MCP-Logs).

## Für Entwickler: Rechte und neue Routen

Rechte sind eine Liste benannter Rechte je Token (`RECHTE` in `server/tokens.ts`, gespeichert als JSON): `lesen`, `schreiben`, `vertraulich`, `sicherung`, `scan`. MCP-Werkzeuge nennen ihr Recht in der Definition (`recht`), REST-Routen als letzten Parameter von `voll(…)`. Bestehende Tokens erhalten neue Rechte nie automatisch: unbekannte Rechte werden beim Lesen ignoriert, nie erweitert.

Neue Funktionen hängen sich als Modul unter `server/alltag/` ein (`AlltagModul` in `server/alltag/basis.ts`): Routen mit OpenAPI-Beschreibung, MCP-Werkzeuge und ein Hintergrund-Job. Eine Route ohne Beschreibung lässt den Test für undokumentierte Routen fehlschlagen.
