# Sammel-Nachhaken

## Wozu

Wer viel delegiert, hakt viel nach. Statt für jede Aufgabe einzeln eine Nachricht zu schreiben, baut dir die App **einen** fertigen Text je Person: alle Punkte, die auf sie warten, mit Datum der Delegation und Fälligkeit. Du kopierst ihn in Teams oder Outlook, und die App vermerkt in einem Rutsch, dass du nachgehakt hast. So siehst du später auch, wie oft du schon nachfragen musstest.

Ein Text sieht zum Beispiel so aus:

```
Hallo Martina,

kurzer Stand-Check zu folgenden Punkten:
• Lagebild SOC (seit 11.12., fällig Fr 18.12.)
• Awareness-Kampagne Q1 (seit 02.12.)

Gib mir bitte kurz Bescheid, wie der Stand ist.

Danke und Gruß
Max
```

Als Absender steht dein Anzeigename (unter **Konto**). Siezt du jemanden, wird der Text förmlich („Hallo Martina Muster,“ … „Geben Sie mir bitte kurz Bescheid …“). Bei einer Runde (z. B. einem Weekly) beginnt er mit „Hallo zusammen,“.

## So geht's

**Für eine Person:**

1. Öffne **Personen** und tippe auf die Person.
2. Oben steht der Knopf **Nachhaken**. Er erscheint nur, wenn etwas auf die Person wartet.
3. Im Fenster siehst du alle Punkte, die auf sie warten. Hake ab, was in den Text soll.
4. Passe den Text bei Bedarf direkt im Textfeld an. Mit **Text neu aus den Punkten erzeugen** verwirfst du deine Änderungen wieder.
5. Wähle, wann du wieder nachhaken willst. Vorschlag: in 3 Werktagen.
6. Tippe auf **Kopieren und als nachgehakt vermerken**. Der Text liegt in der Zwischenablage, und bei jedem gewählten Punkt
   - steht das neue Nachhak-Datum,
   - zählt der Zähler „nachgehakt“ eins hoch,
   - steht im Verlauf „Nachgehakt (1. Mal)“, „Nachgehakt (2. Mal)“ usw.
7. Füge den Text in Teams oder Outlook ein und schick ihn ab.

Mit **Nur kopieren** bekommst du den Text, ohne dass sich etwas an den Aufgaben ändert.

**Für alle auf einmal (Ansicht „Heute“):**

1. Im Abschnitt **Heute nachhaken** steht der Knopf **Nachhak-Texte für …**.
2. Das Fenster zeigt für jede Person einen eigenen Block mit den heute fälligen Punkten.
3. Arbeite Person für Person ab: Text prüfen, **Kopieren und als nachgehakt vermerken**, in Teams einfügen, nächste Person.
4. Erledigte Personen verschwinden aus der Liste, weil ihr Nachhak-Datum jetzt in der Zukunft liegt.

**Vertrauliche Aufgaben** stehen nie von selbst im Text. Die App zeigt dann einen Hinweis wie „2 vertrauliche Punkte nicht im Text“. Mit **Bewusst einschließen** nimmst du sie trotzdem auf, etwa wenn die Person selbst Bescheid weiß.

## Beispiele

- **Montagmorgen:** Auf „Heute“ stehen sieben fällige Nachhak-Punkte bei drei Personen. Über **Nachhak-Texte für 3 Personen** schickst du drei Nachrichten statt sieben und bist in zwei Minuten durch.
- **Vor dem 1:1:** Bei Martina warten vier Punkte. Du schickst ihr am Vortag den Text, damit sie den Stand mitbringt, und vermerkst „nachgehakt“ mit Datum nach dem 1:1.
- **Weekly mit Führungskräften:** Du hast einen Punkt an die Runde „Weekly Führungskräfte“ delegiert (`>Weekly`). Der Text beginnt mit „Hallo zusammen,“ und eignet sich für den Teams-Kanal der Runde.
- **Förmlich:** Bei Max Beispiel steht unter **Person bearbeiten** die Anrede „Sie“. Sein Text lautet „Hallo Max Beispiel, … Geben Sie mir bitte kurz Bescheid …“.
- **Zum dritten Mal:** Im Verlauf steht „Nachgehakt (3. Mal)“. Spätestens jetzt gehört der Punkt ins nächste 1:1 oder auf die Agenda.

## Kurzschrift

Delegieren wie gewohnt mit `>Name`, zum Beispiel `>Martina Lagebild SOC bis fr`. Das Nachhak-Datum steht dann auf 3 Werktagen. Eine eigene Kurzschrift fürs Nachhaken gibt es nicht, das läuft über die Knöpfe.

## Einstellungen

- Ein- und ausschalten unter **Einstellungen → Funktionen → Sammel-Nachhaken**. Ausgeschaltet verschwinden die Knöpfe auf „Heute“ und im Personen-Detail. Der Knopf **+3 WT** an einzelnen Aufgaben bleibt.
- Die Anrede (du oder Sie) stellst du je Person unter **Personen → Person → Zahnrad** ein.
- Der Absender ist dein Anzeigename unter **Konto**.

## Per API und MCP

- REST:
  - `GET /api/nachhaken/{personId}/text` liefert Text und Punkte. Mit `?vertrauliche=1` stehen vertrauliche Aufgaben im Text, mit `?faellig=1` nur heute fälliges Nachhaken.
  - `POST /api/nachhaken/{personId}` mit `{"aufgaben": [IDs], "naechstes": "YYYY-MM-DD"}` vermerkt „nachgehakt“. Ohne `aufgaben` gilt es für alle Punkte, die auf die Person warten, ohne `naechstes` für +3 Werktage.
- MCP:
  - `nachhaken_text` (lesen): mit `person` für eine Person, ohne `person` für alle mit heute fälligem Nachhaken.
  - `nachgehakt` (schreibt): vermerkt „nachgehakt“ und fragt vorher bei dir nach.
- Beispiel für Claude: „Schreib mir die Nachhak-Texte für heute“ und danach „Vermerk bei Martina nachgehakt, wieder am Freitag.“

## Datenschutz

- Der Text entsteht in deinem Browser bzw. auf dem Server aus deinen Aufgaben. Gespeichert werden nur der Zeitpunkt, der Zähler und das nächste Datum an der Aufgabe sowie der Verlaufseintrag, und der ist wie alle Inhalte mit deinem Schlüssel verschlüsselt.
- Vertrauliche Aufgaben stehen nur im Text, wenn du sie bewusst einschließt.
- API-Tokens ohne Recht „vertraulich“ bekommen vertrauliche Aufgaben nie in den Text, auch nicht mit `vertrauliche=1`. Sie sehen nur deren Anzahl. Beim Vermerken überspringen sie vertrauliche Aufgaben. Wer eine vertrauliche Aufgabe ausdrücklich nennt, bekommt den Fehler 403.
- Ist die Aufgabe einem Kollegen in der App zugewiesen, sieht er den Verlaufseintrag „Nachgehakt (n. Mal)“ wie jeden anderen Verlaufseintrag.
