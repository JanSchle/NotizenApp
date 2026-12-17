# Sicherheitsübersicht (für Admins)

## Wozu

Als Admin willst du ohne Detektivarbeit sehen, ob mit den Konten alles in Ordnung ist: Hat jeder die Zwei-Faktor-Anmeldung, gehen jemandem die Wiederherstellungscodes aus, liegt irgendwo ein alter API-Zugang herum, versucht jemand Passwörter zu raten? Die Übersicht zeigt das je Konto auf einen Blick, und die App schreibt dir eine Mail, wenn etwas Auffälliges passiert.

Inhalte der Benutzer (Aufgaben, Personen, Zielkarten) sind hier nie sichtbar, auch keine Passwörter oder Token.

## So geht's, Schritt für Schritt

1. Öffne **Verwaltung** und bestätige mit dem Code aus der Authenticator-App.
2. Tippe auf den Reiter **Sicherheit**.
3. Oben stehen die **Hinweise**, zum Beispiel:
   - „Lena (lena): seit 90 Tagen keine Anmeldung“: Konto sperren, wenn es nicht mehr gebraucht wird.
   - „Max (max): API-Zugang ‚Laptop alt‘ seit 90 Tagen ungenutzt“: Max kann ihn unter **Konto** widerrufen.
   - „Martina (martina): nur noch 2 Wiederherstellungscodes“: neue Codes gibt es unter **Konto**.
   - „Admin ohne E-Mail-Adresse“: bekommt keine Sicherheits-Mails; Adresse unter **Benutzer** eintragen.
4. Darunter je Konto (auf dem iPhone als Karten):
   - Zwei-Faktor an oder aus und die Zahl der restlichen Wiederherstellungscodes
   - letzte Anmeldung
   - Fehlversuche (falsches Passwort oder falscher Code) in den letzten 24 Stunden und 7 Tagen, dazu Sperren durch Fehlversuche
   - aktive Sitzungen (angemeldete Geräte)
   - API-Zugänge mit Name, Rechten, angelegt, zuletzt genutzt und Ablauf
   - offene Einladung oder offener Passwort-Link
5. Unten schaltest du die **Mails an die Admins** ein oder aus.

## Mails an die Admins

Alle Admins mit hinterlegter E-Mail-Adresse bekommen die Mails, sofern der Mail-Versand unter **Verwaltung → E-Mail** eingerichtet ist. Die App prüft alle 10 Minuten.

- **Sperren und Fehlversuche:** Ein Konto oder eine IP-Adresse wurde wegen Fehlversuchen vorübergehend gesperrt, oder es gab mehr als 10 Fehlversuche in einer Stunde. Je Konto bzw. IP-Adresse höchstens eine Mail pro Stunde.
- **Änderungen an Konten:** Admin-Recht vergeben oder entzogen, Sicherung eingespielt, Konto durch einen Admin gelöscht. Löscht jemand sein Konto selbst, bekommen die Admins immer sofort eine eigene Mail (siehe Datenschutz).
- **Wochenbericht:** montags ab 7 Uhr: Anmeldungen und Fehlversuche der letzten 7 Tage, Sperren und die Hinweise von oben.

Neue API-Zugänge lösen keine Mail aus; sie stehen im Protokoll und in der Übersicht.

## Beispiele

- **Jemand rät Passwörter:** Montagnacht 23 Fehlversuche für „max“ von einer fremden IP-Adresse. Du bekommst „Sicherheit: Sperre nach Fehlversuchen“. Im Reiter **Protokoll** siehst du die Einträge; Max ändert vorsichtshalber sein Passwort.
- **Aufräumen:** Der Wochenbericht nennt „API-Zugang ‚Claude Test‘ seit 90 Tagen ungenutzt“. Du sprichst die Person an, sie widerruft ihn.
- **Zwei Admins:** Lena vergibt Max das Admin-Recht. Du bekommst „Sicherheit: Admin-Recht für ‚max‘ vergeben durch ‚lena‘“ und weißt Bescheid.

## Was protokolliert wird

Neu im Sicherheitsprotokoll: Sperre durch Fehlversuche, Export (CSV, Markdown, JSON) und Datenauskunft. API-Zugänge merken sich die letzte Nutzung, höchstens einmal pro Stunde geschrieben.

## Einstellungen

- **Mails:** im Reiter **Sicherheit** unten, je Art ein Schalter (Standard: alle an).
- **Aufbewahrung des Protokolls:** **Verwaltung → Einstellungen** (Standard 180 Tage). Fehlversuche und Hinweise rechnen nur mit dem, was im Protokoll noch steht.

## Per API und MCP

Nur in der Oberfläche: Die Routen `GET /api/admin/sicherheit` und `PUT /api/admin/sicherheit/alarme` gehen nur aus einer Admin-Sitzung mit frischer Bestätigung, nie mit API-Token und nicht über MCP.
