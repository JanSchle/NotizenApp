# Vorhaben

## Wozu

Manche Themen laufen über Wochen und betreffen mehrere Leute: eine Rezertifizierung, eine Ausschreibung, die Einführung eines neuen Werkzeugs. Ein **Vorhaben** hält so ein Thema zusammen: Ziel, Zeitraum, Meilensteine, gemeinsame Aufgaben, Entscheidungen und Verlauf, mit einer Ampel, die auf einen Blick zeigt, ob es läuft.

Ein Vorhaben kannst du allein führen oder mit Kollegen, die die App ebenfalls nutzen. Alle Mitglieder sehen dasselbe und dürfen alles im Vorhaben ändern.

## So geht's

**Vorhaben anlegen:**

1. Öffne **Vorhaben** in der Navigation (auf dem iPhone unter **Mehr**).
2. Tippe auf **+ Vorhaben**.
3. Gib **Name**, **Ziel** und, wenn bekannt, den **Zeitraum** ein, z. B. „Rezertifizierung ISO 27001“, Ziel „Zertifikat ohne Abweichungen“, bis Ende März.
4. **Anlegen.** Du bist der **Verantwortliche**.

**Mitglieder:** Im Vorhaben unter **Mitglieder** suchst du Kollegen über ihren Anzeigenamen (mindestens 2 Zeichen). Finden kannst du nur Kollegen, die im Konto unter **Zusammenarbeit** „Aufgaben von Kollegen empfangen“ eingeschaltet haben. Wer zusätzlich „E-Mail bei neuen Zuweisungen“ eingeschaltet hat, bekommt eine kurze Mail mit dem Namen des Vorhabens und einem Link.

**Personen ohne Konto (Zugang für Tools):** Hat eine deiner Personen einen gültigen Schlüssel (Funktion [Zugänge für Personen](personenzugang.md)), wählst du sie unter **Mitglieder → Person mit Zugang für Tools einbinden** aus. Sie hat kein Konto in der App, ruft das Vorhaben aber mit ihrem Schlüssel per API oder MCP ab: Ziel, Ampel, Meilensteine, alle Aufgaben (ihre gekennzeichnet), Beteiligte und die letzten Verlaufseinträge. Mit Schreibrecht meldet sie ihre Aufgaben als erledigt, kommentiert im Verlauf und legt Aufgaben an. Jedes Mitglied kann eigene Personen einbinden. Entfernen kann sie, wer sie eingebunden hat, oder der Verantwortliche; tritt das Mitglied aus, scheiden seine Personen mit aus. Ihren Namen sehen alle Mitglieder, gespeichert verschlüsselt mit dem Schlüssel des Vorhabens.

**Wer darf was:**

| | Mitglied | Verantwortlicher |
|---|---|---|
| Ziel, Zeitraum, Status, Ampel, Meilensteine, Aufgaben und Verlauf ändern | ja | ja |
| Mitglieder hinzufügen und entfernen | nein | ja |
| Verantwortung übergeben | nein | ja (an ein Mitglied) |
| Vorhaben löschen | nein | ja |
| Austreten | ja | erst nach dem Übergeben |

**Meilensteine:** Unter **Meilensteine** legst du Zwischenziele mit Datum an, z. B. „Internes Audit“ am 15.2. Mit dem Haken markierst du einen Meilenstein als erreicht. Überfällige Meilensteine sind rot umrandet.

**Gemeinsame Aufgaben:** Unter **Aufgaben** stehen die Aufgaben des Vorhabens, gruppiert nach Meilenstein. In jeder Gruppe legst du mit **Neue Aufgabe …** schnell eine an, mit derselben Kurzschrift wie überall in der App: `>Martina Lagebild liefern bis fr !` macht Martina zuständig (Mitglied oder eingebundene Person, auch `@Name`), setzt die Fälligkeit und die Priorität (`!`, `!!`). Datumsangaben wie `bis fr`, `15.1.`, `kw3` oder `+3` funktionieren wie gewohnt; ein Rollenbuchstabe vorn wird ignoriert, ein unbekannter Name wird als freier Name eingetragen. Unter dem Feld zeigt eine Vorschau, was erkannt wurde. Antippen öffnet eine Aufgabe: Titel, Notiz, **Zuständig** (ein Mitglied, eine eingebundene Person „(Tool)“, „anderer Name …“ für jemanden ohne App, z. B. „Externe Beratung“, oder niemand), Fälligkeit, Priorität, Status und Meilenstein.

**Abnahme:** Meldet eine eingebundene Person ihre Aufgabe als erledigt, bleibt sie offen und gelb markiert („erledigt gemeldet · Name“), wie bei der [Abnahme](abnahme.md) eigener Aufgaben. Jedes Mitglied nimmt sie mit dem Haken oder im Detail mit **Abnehmen** ab oder gibt sie mit **Zurückgeben …** und einem Hinweis zurück; der Hinweis steht im Verlauf, den die Person über ihren Zugang liest. Ist die Abnahme bei dem Mitglied ausgeschaltet, das die Person eingebunden hat, gilt die Meldung sofort als erledigt.

Gemeinsame Aufgaben liegen im Vorhaben, nicht in deinen eigenen Listen. Bist du zuständig, erscheinen sie zusätzlich:

- auf **Heute** unter „Vorhaben: bald fällig“ (überfällig oder in den nächsten 7 Tagen fällig), mit dem Vorhaben als Kennzeichen; der Haken erledigt sie direkt,
- im **Kalender** am Fälligkeitstag, zusammen mit den Meilensteinen deiner aktiven Vorhaben. Antippen öffnet das Vorhaben; verschieben geht dort nicht durch Ziehen, sondern im Vorhaben.

**Eigene Aufgabe ins Vorhaben verschieben:** Im Detail einer eigenen Aufgabe tippst du auf **Ins Vorhaben**, wählst Vorhaben und, falls gewünscht, Meilenstein. Titel, Notiz, Fälligkeit und Priorität werden übernommen, zuständig bist du. Die eigene Aufgabe wird dabei gelöscht, ihr bisheriger Verlauf bleibt privat und wird nicht übernommen. Vertrauliche Aufgaben lassen sich nicht verschieben, ebenso wenig erledigte oder solche mit Unteraufgaben.

**Ampel:** Die App setzt sie automatisch:

- **rot**, wenn ein Meilenstein überfällig ist oder mehr als ein Viertel der offenen Aufgaben überfällig ist,
- **gelb**, wenn ein Meilenstein in den nächsten 14 Tagen fällig ist und noch offene Aufgaben hat, oder wenn irgendeine Aufgabe überfällig ist,
- sonst **grün**.

Mit **Ampel setzen** übersteuerst du sie von Hand, mit einem Grund, der im Verlauf steht („Ampel von Hand auf Rot: Auditor noch nicht bestätigt“). **automatisch** schaltet zurück.

**Verlauf:** Hier stehen Notizen und **Entscheidungen** (Text, Begründung, entschieden von), außerdem automatisch Statuswechsel, Ampel-Änderungen, erreichte Meilensteine, erledigte Aufgaben und Änderungen bei den Mitgliedern. Eigene Notizen und Entscheidungen kannst du wieder löschen.

**Im Gesprächsmodus:** Ist die Person des Gesprächs mit einem App-Benutzer verknüpft (Personen-Detail, siehe Zuweisen an Kollegen), stehen oben die aktiven Vorhaben, in denen ihr beide Mitglied seid, mit Ampel, nächstem Meilenstein und überfälligen Aufgaben. Bei einer Runde zählen die verknüpften Mitglieder der Runde. Im Jour fixe mit dem Chef (Beziehung „Chef“) stehen zusätzlich alle aktiven Vorhaben, für die du verantwortlich bist.

**Status:** Unter **Bearbeiten** setzt du ein Vorhaben auf *pausiert* oder *abgeschlossen*. Abgeschlossene stehen in der Liste unten. Meilensteine pausierter und abgeschlossener Vorhaben stehen nicht im Kalender.

## Beispiele

- **Rezertifizierung ISO 27001**, verantwortlich Max Muster, Mitglied Martina Muster. Meilensteine „Internes Audit“ (15.2.) und „Zertifizierungsaudit“ (20.3.). Martina verschiebt ihre eigene Aufgabe „Schulungsnachweise sammeln“ ins Vorhaben und hängt sie an „Internes Audit“. Zwei Wochen vor dem Audit sind noch drei Aufgaben offen: Die Ampel wird gelb.
- **Ausschreibung Netzwerk**, nur Max. Die Entscheidung „Zwei Lose statt einem“ mit Begründung und „entschieden von: Lenkungskreis“ steht im Verlauf.

## Austritt, Übergabe und gelöschte Konten

- **Austreten:** Unter **Mitglieder** auf **Austreten**. Danach siehst du das Vorhaben nicht mehr. Aufgaben, für die du zuständig warst, behalten deinen Namen als freien Eintrag.
- **Übergeben:** Der Verantwortliche tippt beim Mitglied auf **Übergeben** und bleibt selbst Mitglied.
- **Konto gelöscht:** Wird das Konto des Verantwortlichen gelöscht, geht die Verantwortung an das am längsten beteiligte Mitglied. Ohne weitere Mitglieder wird das Vorhaben mit allem gelöscht.

## Per API und MCP

- REST: `GET /api/vorhaben`, `POST /api/vorhaben`, `GET/PATCH/DELETE /api/vorhaben/{id}`, Mitglieder, Übergabe, Meilensteine, Aufgaben und Verlauf darunter, `GET /api/vorhaben/meine-aufgaben`, `GET /api/vorhaben/kalender`, `POST /api/aufgaben/{id}/ins-vorhaben`. Details in der OpenAPI-Beschreibung unter `/api/openapi.json`.
- Aufgaben anlegen und ändern verstehen das Feld `kurzschrift` (z. B. `">Martina Lagebild bis fr !"`); ausdrücklich angegebene Felder gehen vor. Zuständig sein kann ein Mitglied (`zustaendig_id`), eine eingebundene Person (`zustaendig_person_id`) oder ein freier Name (`zustaendig_name`).
- Eingebundene Personen: `GET /api/vorhaben/personen-auswahl` (eigene Personen mit gültigem Schlüssel), `POST /api/vorhaben/{id}/personen` mit `person_id`, `DELETE /api/vorhaben/{id}/personen/{pid}`. Abnahme: `POST /api/vorhaben/{id}/aufgaben/{aid}/abnehmen` und `…/zurueckgeben` mit `grund`.
- Die Person selbst nutzt ihren Zugang: `GET /api/extern/vorhaben`, `GET /api/extern/vorhaben/{id}`, `POST /api/extern/vorhaben/{id}/aufgaben` (Kurzschrift), `…/aufgaben/{aid}/erledigt`, `…/kommentar`, bzw. die MCP-Werkzeuge `meine_vorhaben`, `vorhaben_aufgabe_erledigt`, `vorhaben_kommentieren`, `vorhaben_aufgabe_anlegen` unter `/roboter/extern`. Siehe [Zugang für deine Tools](../extern.md).
- MCP-Werkzeuge: `vorhaben` (meine Vorhaben), `vorhaben_details`, `vorhaben_anlegen`, `vorhaben_aufgabe_anlegen` (auch mit `kurzschrift`), `vorhaben_aufgabe_aendern`, `meilenstein_setzen`. Schreibende Werkzeuge brauchen das Recht „schreiben“. Beispiel: „Leg im Vorhaben Rezertifizierung eine Aufgabe ‚Richtlinien prüfen‘ für Max bis Freitag an.“
- Auch über API und MCP sieht jeder nur Vorhaben, in denen er Mitglied ist.

## Einstellungen

Die Funktion lässt sich unter **Einstellungen → Funktionen** ausschalten. Dann verschwinden Menüpunkt, Abschnitt auf „Heute“, Block im Gesprächsmodus, Kalender-Einträge und der Knopf „Ins Vorhaben“. Deine Mitgliedschaften bleiben bestehen; API und MCP bleiben nutzbar.

## Datenschutz

- **Wer sieht was:** Alles in einem Vorhaben sehen genau seine Mitglieder: Name, Ziel, Meilensteine, Aufgaben (auch die Notizen), Verlauf, die Anzeigenamen der Mitglieder. Für alle anderen gibt es das Vorhaben nicht (auch nicht über API oder MCP). Aus deinem eigenen Konto sieht ein Mitglied nichts.
- **Verschlüsselung:** Jedes Vorhaben hat einen eigenen Datenschlüssel, abgeleitet aus dem Hauptschlüssel des Servers und der Nummer des Vorhabens (HKDF-SHA-256, Inhalte mit AES-256-GCM). Das schützt, wie bei deinen privaten Daten, gegen den Diebstahl der Datenbankdatei. Es schützt **nicht** gegen den Betreiber des Servers: Wer den Hauptschlüssel hat, kann Vorhaben entschlüsseln. Im Klartext stehen nur Verwaltungsdaten: wer Mitglied und wer verantwortlich ist, Status, Datumsangaben und die von Hand gesetzte Ampelfarbe.
- **Sicherung:** Deine eigene Sicherung (Konto → Sicherung) enthält **keine** Vorhaben, weil sie mehreren gehören. Sie sind in der täglichen Sicherung des Servers enthalten.
- **Datenauskunft:** Die Auskunft unter „Meine Daten“ enthält alle Vorhaben, in denen du Mitglied bist, mit Meilensteinen, Aufgaben und Verlauf.
- Schreibe in Vorhaben nichts, was nicht alle Mitglieder sehen sollen; vertrauliche Aufgaben bleiben deshalb in deinen eigenen Listen.
