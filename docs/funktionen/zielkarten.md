# Zielkarten

## Wozu

Mit einer **Zielkarte** führst du Abteilungsleitungen und weitere Führungskräfte über vereinbarte Jahresziele: vier bis sechs gewichtete Ziele je Person und Jahr, zum Beispiel ein Marketingziel („20 Punkte durch Veröffentlichungen“) und ein Lieferziel („Playbook v2 bis 30.06.“).

- Alles, was am Jahresende zählt, wird schon bei der Vereinbarung festgelegt: Messgröße, Nachweis, Stufen, Gewicht und wer abnimmt.
- Bewertet wird in Stufen statt nur „erfüllt / nicht erfüllt“: 120 / 100 / 50 / 0 %.
- Den Stand siehst du das ganze Jahr über an einer **Ampel**, damit am Jahresende niemand überrascht ist.
- Getrennt wird zwischen **FAKT** (von dir oder aus einem System erfasst) und **KI – Vorschlag, ungeprüft**. Über die Zielerreichung entscheidet immer ein Mensch, die KI bewertet nie.

## Einschalten

Zielkarten sind **standardmäßig aus**, weil sie Personaldaten betreffen. Einschalten unter **Einstellungen → Funktionen → Zielkarten**. Ist das Modul aus, ist es komplett gesperrt: kein Menüpunkt, kein Abschnitt bei den Personen, und auch REST-API und MCP-Werkzeuge antworten mit „Zielkarten sind ausgeschaltet“. Gespeicherte Zielkarten bleiben erhalten.

Zielkarten sind immer vertraulich: Inhalte siehst du nur, wenn das Auge oben rechts offen ist (praktisch beim Bildschirmteilen). Über die API nur mit dem Recht „vertraulich“.

## So geht's

**Zielkarte anlegen (Januar):**

1. Öffne **Zielkarten** in der Navigation und tippe auf **+ Zielkarte**. Oder im Personen-Detail einer Person mit Beziehung „Mitarbeiter“ unter **Zielkarten**.
2. Wähle Person und Jahr, trage Funktion, Abteilung und Führungskraft ein.
3. Hake Ziele aus der **Zielbibliothek** ab oder lege sie danach einzeln an (höchstens 8).

**Ziele vereinbaren:**

1. Je Ziel: Bereich, Ziel, Messgröße und Nachweis („Was zählt?“), Zieltyp, Stichtag, Gewicht und Abnahme durch.
   - **Menge:** zählbar (Punkte, T€, Anzahl, Prozent) mit Zielwert und Einheit. Die Erreichung wird aus dem Ist berechnet.
   - **Stufe:** Termin-, Liefer- oder Qualitätsziel. Beschreibe vorab, was 120 %, 100 % und 50 % bedeuten.
2. Die **Summe der Gewichte** prüft die App sofort. Speichern geht immer, **Vereinbaren** erst bei genau 100 %.
3. **Vereinbaren** setzt den Status auf „vereinbart“ mit Datum und schreibt einen Eintrag „Zielvereinbarung“ in den Verlauf.

**Nachweise sammeln (laufend):**

1. Beim Ziel unter **Nachweis erfassen**: Datum, Art (aus dem Punktekatalog oder „Wert (manuell)“), Titel, Fundstelle (Link oder Ablageort) und Wert. Bei einer Art aus dem Punktekatalog schlägt die App die Punkte vor; der Wert wird beim Anlegen festgeschrieben.
2. **Gleich bestätigen** ist angehakt, wenn du selbst erfasst. Unbestätigte Nachweise stehen ausgegraut mit „zählt nach Bestätigung“ da.
3. **KI-Vorschläge** (zum Beispiel über Claude) sind blau hinterlegt mit „KI – ungeprüft“. Sie zählen erst, wenn du **Bestätigen** tippst. **Ablehnen** braucht einen Grund.
4. Statt Nachweisen kannst du bei einem Mengenziel ein **Ist manuell** eintragen, etwa für Durchschnittswerte („Auslastung 74 %“). Es hat Vorrang vor der Summe der Nachweise.

**Stand und Bewertung:**

- **Menge:** Zielerreichung = Ist ÷ Zielwert, höchstens 120 %. Unterjährig linear: 12 von 20 Punkten sind 60 %.
- **Stufe:** Am Ende wählst du die **bewertete Stufe** (übertroffen 120 %, erfüllt 100 %, teilweise 50 %, nicht erfüllt 0 %). Unterjährig gibst du eine **Einschätzung** grün, gelb oder rot.
- **Ampel** (immer mit Farbe, Symbol und Text):
  - Menge: erreicht → grün; Stichtag vorbei und nicht erreicht → rot; sonst zeitanteilig: Ist ÷ (Zielwert × verstrichener Anteil bis zum Stichtag), ab 0,9 grün, ab 0,6 gelb, darunter rot.
  - Stufe: bewertet ≥ 100 % grün, ≥ 50 % gelb, sonst rot; unbewertet die Einschätzung.
- **Stand per** ist der Stichtag der Betrachtung, standardmäßig heute. Für Rückblicke setzt du ihn auf ein anderes Datum.
- **Summen** im Kopf: Summe der Gewichte, Zielerreichung der bisher bewerteten Ziele (Σ gewichtet ÷ Σ Gewicht der bewerteten), **Gesamtzielerreichung** (offene Ziele zählen 0) und die Ampel-Zählung.

**Verlauf (Gespräche, Maßnahmen, Anpassungen):**

1. Unter **Verlauf** trägst du ein: Datum, Anlass (Zielvereinbarung, Jour fixe, Quartalsreview, Halbjahresgespräch, Zielanpassung, Jahresabschluss), optional das Ziel, Stand, Maßnahme, Wer und Bis.
2. **Maßnahme als Aufgabe anlegen** erzeugt eine vertrauliche Aufgabe zur Person mit Fälligkeit und dem Tag `#ziel2027`.
3. **Zielanpassung:** Änderst du nach der Vereinbarung etwas Vereinbartes (Zielwert, Stichtag, Gewicht, Stufen, Text), fragt die App nach dem Grund. Alter Wert, neuer Wert und Grund stehen automatisch im Verlauf.
4. **Zielwerte im Gespräch anpassen:** Im Formular für einen neuen Eintrag (Jour fixe, Quartalsreview, Halbjahresgespräch) klappst du **Zielwerte anpassen** auf. Dort stehen alle Ziele (oder nur das gewählte) mit Zielwert und Einheit, bei Stufenzielen mit den Stufen 120 %, 100 % und 50 %. Änderungen speichert die App zusammen mit dem Eintrag: Der Eintrag nennt die Änderung („Ziel 3: 500 T€ → 600 T€“), und bei einer vereinbarten Karte entsteht zusätzlich je Ziel eine Zielanpassung mit dem Gespräch als Grund („Jour fixe am 17.12.2026“). Ein vereinbartes Mengenziel braucht weiterhin einen Zielwert.

**Jahresabschluss (Dezember):**

1. Stufen bewerten, Nachweise bestätigen.
2. **Abschließen** schreibt die Gesamtzielerreichung fest, setzt den Status „abgeschlossen“ und legt in der **Personalakte** einen Eintrag „Zielkarte 2027: 87 %“ an (Ziel mit Status erreicht, teilweise oder verfehlt). Danach ist die Karte nur noch lesbar.
3. **Zurücksetzen** geht nur mit Grund und steht im Verlauf.

**Übersicht für dich als Führungskraft:** **Zielkarten** zeigt je Jahr eine Matrix Personen × Ziele mit Ampel, Erreichung bisher und gesamt, unbestätigten Nachweisen und Stichtagen in den nächsten 30 Tagen. Auf dem iPhone als Liste.

**Export:** **Drucken / PDF** öffnet die Druckansicht im Querformat (Kopf, Summen, alle Ziele, Nachweise, Verlauf); „als PDF sichern“ im Druckdialog. **Excel** lädt die Zielkarte als Arbeitsmappe mit den Blättern Zielkarte, Nachweise, Verlauf und Punktekatalog.

## Stammdaten

Bereiche, Punktekatalog und Zielbibliothek gelten für alle Benutzer und werden vom Admin gepflegt (**Verwaltung → Einstellungen → Zielkarten-Stammdaten**).

Die **Zielbibliothek** ist ein Formular: Jedes Ziel klappt auf und zeigt Bereich, Zieltyp, Ziel, Messgröße, bei Mengenzielen **Zielwert und Einheit**, bei Stufenzielen die drei Stufen. Mit den Pfeilen änderst du die Reihenfolge, mit dem Papierkorb entfernst du ein Ziel, mit **+ Ziel** legst du eins an. Die Zielwerte sind Vorschläge für neue Ziele aus der Bibliothek; bestehende Zielkarten ändern sich dadurch nicht. Unter **Als JSON bearbeiten** kannst du die ganze Bibliothek als JSON kopieren oder einfügen und mit **JSON ins Formular übernehmen** laden; gespeichert wird erst mit **Speichern**. Der Betreiber kann sie auch auf dem Server ein- und ausspielen: `node scripts/zielkarten-stammdaten.ts export` bzw. `import -` (JSON von stdin).

## Beispiele

- **Marketing:** „Fachliche Sichtbarkeit durch Veröffentlichungen“, Menge, Zielwert 20 Punkte, Gewicht 15 %. Martina trägt Blogbeitrag (3), Fachartikel (5) und Vorträge ein, du bestätigst.
- **Delivery:** „Playbook v2 bereitstellen“, Stufe, Stichtag 30.06., Gewicht 20 %: 120 % = bis 31.05. mit Schulung, 100 % = bis 30.06. mit allen Abnahmekriterien, 50 % = bis 31.07. oder Kernkapitel.
- **Halbjahresgespräch:** Verlaufseintrag mit Stand und Maßnahme „Prüfungstermin buchen“ als Aufgabe für Max, bis 31.08.

## Per API und MCP

- REST (Auszug; vollständig in `GET /api/openapi.json`):
  - `GET/POST /api/zielkarten`, `GET/PATCH/DELETE /api/zielkarten/{id}`, `POST …/vereinbaren`, `…/abschliessen`, `…/zuruecksetzen`
  - `POST /api/zielkarten/{id}/ziele`, `PATCH/DELETE /api/ziele/{id}`
  - `POST /api/ziele/{id}/nachweise`, `PATCH/DELETE /api/nachweise/{id}`, `POST …/bestaetigen`, `…/ablehnen`
  - `POST /api/zielkarten/{id}/verlauf`, `GET /api/zielkarten/{id}/excel`, `GET/PUT /api/zielkarten-stammdaten`
- MCP: `zielkarten`, `zielkarte`, `zielkarten_uebersicht`, `zielbibliothek` (lesen); `zielkarte_anlegen`, `ziel_aendern`, `nachweis_erfassen`, `nachweis_bestaetigen`, `verlauf_eintragen_ziel` (schreiben).
  - Nachweise und Verlaufseinträge über MCP sind **„KI – Vorschlag, ungeprüft“** und zählen nicht, bis du sie bestätigst. Sagst du Claude ausdrücklich „eigene Erfassung“, wird es FAKT, bleibt aber unbestätigt.
  - Bestätigen über MCP nur, wenn du es im Chat ausdrücklich verlangst.
  - **Nicht über MCP oder API-Token:** Stufen bewerten, Einschätzung setzen, abschließen, zurücksetzen, löschen. Das geht nur in der App.
  - Beispiele: „Wie steht die Zielkarte von Martina?“, „Welche Nachweise warten auf Bestätigung?“, „Trag als Vorschlag ein: Blogbeitrag vom 12.03. für Ziel 1.“

## Datenschutz

- Alle Inhalte (Ziele, Nachweise, Verlauf, Funktion, Abteilung, Ergebnis) sind mit deinem Datenschlüssel verschlüsselt. Im Klartext stehen nur Struktur, Zeitraum, Status, Herkunft und Bestätigungsstand.
- Zugriff hat nur der Eigentümer der Zielkarte. API-Token brauchen das Recht „vertraulich“.
- Zweck ist Zielvereinbarung und Entwicklungsgespräch. Es gibt bewusst keine Auswertung über Zielkarten hinaus, etwa kein Ranking.
- Wird das Modul verbindlich eingesetzt oder an einen Bonus gekoppelt, sind vorher HR und, falls vorhanden, der Betriebsrat einzubinden (§ 87 Abs. 1 Nr. 6 und § 94 BetrVG). KI-Funktionen sind nur Vorschläge; KI-Systeme, die die Leistung von Beschäftigten bewerten, gelten nach dem EU AI Act (Anhang III) als Hochrisiko-Anwendung.
- Zielkarten sind Teil der verschlüsselten Sicherung.
