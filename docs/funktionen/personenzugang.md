# Zugänge für Personen

## Wozu

Deine Mitarbeiter und Kollegen haben eigene Tools: ein Jira-Skript, ein eigenes Aufgabentool, ihren Claude. Mit einem **Zugang für Personen** bekommt eine Person aus deiner Personenliste einen eigenen Schlüssel. Ihre Tools holen damit die Aufgaben ab, die du für sie führst, **aus allen deinen Rollen**, und melden zurück: erledigt, Kommentar, Rückfrage, neues Datum, neues Thema fürs nächste Gespräch. Du musst nichts mehr abtippen oder nachfragen.

Die Person braucht dafür kein Konto in der App. (Kollegen mit eigenem Konto erreichst du alternativ über **Zuweisen**.)

## Einschalten

Die Funktion ist **standardmäßig aus**. Einschalten unter **Einstellungen → Funktionen → Zugänge für Personen**. Ausgeschaltet lehnt der Server **alle** Schlüssel deiner Personen sofort ab (REST und MCP), und der Abschnitt im Personen-Detail verschwindet. Die Schlüssel bleiben gespeichert und gelten wieder, sobald du die Funktion einschaltest; widerrufene bleiben widerrufen.

## So geht's

1. Öffne **Personen** und die Person.
2. Unten im Abschnitt **Zugang für Tools** auf **Neuen Schlüssel anlegen**.
3. Name vergeben, z. B. „Jira-Skript von Martina“. Der Name erscheint als Quelle im Verlauf und gehört zu genau dieser Person.
4. Rechte wählen: **Lesen** ist immer dabei. **Schreiben** erlaubt Zurückmelden. **Notizen teilen** liefert deine Notizen an den Aufgaben mit (Standard: aus).
5. Gültigkeit wählen (30 Tage, 90 Tage, 1 Jahr, unbegrenzt) und **Anlegen**.
6. Der Schlüssel wird **genau einmal** angezeigt, dazu zum Kopieren: eine **Kurzanleitung** für die Person (Adresse, REST-Pfad, MCP-Adresse, Schlüssel und Links zur Doku, auf Deutsch oder Englisch), ein curl-Beispiel, der Befehl für Claude Code und eine MCP-Konfiguration für andere Clients. Gib das der Person auf sicherem Weg (nicht per Mail im Klartext an große Verteiler).

Pro Schlüssel siehst du danach Name, Rechte, angelegt, zuletzt benutzt und Ablauf, und kannst ihn jederzeit **widerrufen**. Höchstens 5 aktive Schlüssel je Person, nur für einzelne, aktive Personen (nicht für Runden).

## Was die Person sieht

Alle deine Aufgaben, an denen sie beteiligt ist, egal in welcher Rolle:

- an sie **delegiert** (Wartet auf),
- Aufgaben, bei denen sie als Person **eingetragen** ist,
- **Themen** für eure Agenda.

Je Aufgabe: Titel, Art, Status, Fälligkeit, bei Delegiertem das Datum, bis zu dem du eine Rückmeldung erwartest (dein Nachhak-Datum), Priorität, Unteraufgaben (Titel und Status), angelegt/geändert und ihre eigenen Kommentare. Dazu euer nächster Regeltermin (nur Datum und Uhrzeit, wenn **Regeltermine** an ist).

**Status aus ihrer Sicht:** Was du an sie delegiert hast, steht bei dir auf „wartet“; bei ihr heißt es **offen**, weil sie dran ist. Wartest du bei einer Aufgabe, an der sie beteiligt ist, auf jemand anderen, sieht sie **wartet** (ohne Namen). Erledigt und verworfen bleiben.

**Nie sichtbar:** vertrauliche Aufgaben (auch nicht als Zahl, auch nicht als Unteraufgabe), deine Notizen (außer mit „Notizen teilen“), Rollen und Bereiche, andere Personen, Nachhak-Zähler, dein Verlauf und Aufgaben ohne Bezug zu ihr. Ein Schlüssel sieht nur seine eigene Person in deinem Konto.

## Was zurückkommt

Mit dem Recht **Schreiben**. Alles steht im Verlauf der Aufgabe als „Martina Beispiel: …“ mit der Quelle `extern:<Name des Schlüssels>`.

| Aktion | Wirkung bei dir |
|---|---|
| **Erledigt melden** | Nur bei an sie delegierten Aufgaben und Themen. Mit der Funktion [Abnahme](abnahme.md) (Standard) bleibt die Aufgabe gelb markiert stehen, bis du sie abnimmst oder zurückgibst. Ohne Abnahme wird sie abgehakt wie von dir: wiederkehrende legen die nächste an, abhängige werden frei, Zuweisungen werden abgeglichen. |
| **Kommentar** | Eintrag im Verlauf. |
| **Rückfrage** | Eintrag im Verlauf, und die Aufgabe kommt auf **Heute**: wartet sie (delegiert), rückt das Nachhak-Datum auf heute; ist sie offen, kommt sie für heute in die Top 3, solange dort noch Platz ist. Deine eigene Auswahl verdrängt eine Rückfrage nie; ist die Top 3 voll, steht sie nur im Verlauf. Deine Fälligkeit bleibt. |
| **Neues Datum vorschlagen** | Ändert deine Fälligkeit **nicht**. Eintrag „schlägt neues Datum vor: …“ und die Aufgabe kommt auf Heute (wie bei der Rückfrage). Du entscheidest. |
| **Neues Thema** | Ein Thema mit dieser Person für eure nächste Agenda. Die Rolle ergibt sich wie in der Kurzschrift aus der Beziehung der Person. |

Grenzen: Kommentare höchstens 2000 Zeichen, höchstens 100 Schreibvorgänge pro Stunde und 120 Anfragen pro Minute je Schlüssel.

## Doku für die Person

Die Anleitung für die Person (Deutsch und Englisch) gibt es nur über die Schnittstelle mit ihrem Schlüssel: `GET /api/extern/doku` (`?sprache=en`) und die Beschreibung `GET /api/extern/openapi.json`. Ihr Claude ruft sie über das MCP-Werkzeug `anleitung` ab. Ohne Schlüssel antworten beide mit 401, auch in deiner angemeldeten Sitzung.

## Sicherheit

- Schlüssel sind zufällige 256-Bit-Werte mit eigenem Präfix `pers_`; gespeichert wird nur ihr SHA-256-Hash. Gegen Angriffe mit Quantencomputern ist das ausreichend.
- Strikte Trennung: Personen-Schlüssel gelten nur unter `/api/extern` und am eigenen MCP-Endpunkt. Deine API-Tokens und deine Sitzung gelten dort nicht, und Personen-Schlüssel gelten nirgends sonst.
- Anlegen und Widerrufen nur in der angemeldeten Oberfläche mit Zwei-Faktor-Anmeldung, nie per API-Token. Beides steht im Sicherheitsprotokoll.
- Ein **Passwortwechsel widerruft alle Schlüssel** (wie deine API-Tokens).
- Eine **Sicherung enthält keine Schlüssel**. Nach dem Einspielen einer Sicherung sind alle Schlüssel weg und müssen neu ausgegeben werden, damit ein alter Stand keine widerrufenen Schlüssel wiederbelebt.
- Die Datenauskunft (Meine Daten) listet die Schlüssel ohne Hash.
- Die Verbindung läuft über HTTPS; am Reverse Proxy ist das zurzeit klassisches TLS ohne Post-Quanten-Schlüsselaustausch (bewusste Ausnahme des Betreibers). Der Betreiber des Servers kann die Daten technisch einsehen.
