// Datenbank: SQLite über das in Node eingebaute Modul node:sqlite (keine Fremdabhängigkeit).

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONEN: string[] = [
  // 1: Grundschema
  `
  CREATE TABLE persons (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kuerzel TEXT NOT NULL DEFAULT '',
    bereich TEXT NOT NULL DEFAULT '',
    beziehung TEXT NOT NULL DEFAULT 'sonstige'
      CHECK (beziehung IN ('mitarbeiter','chef','kollege','kunde','privat','sonstige')),
    aktiv INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    titel TEXT NOT NULL,
    notiz TEXT NOT NULL DEFAULT '',
    rolle TEXT NOT NULL CHECK (rolle IN ('K','P','C','S','X')),
    art TEXT NOT NULL DEFAULT 'aufgabe' CHECK (art IN ('aufgabe','thema')),
    status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','wartet','erledigt','verworfen')),
    prio INTEGER NOT NULL DEFAULT 0 CHECK (prio BETWEEN 0 AND 2),
    faellig TEXT,
    person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    wartet_auf_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    nachhaken TEXT,
    delegiert_at TEXT,
    termin TEXT NOT NULL DEFAULT '',
    termin_datum TEXT,
    vertraulich INTEGER NOT NULL DEFAULT 0,
    fokus TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    quelle TEXT NOT NULL DEFAULT 'manuell',
    client_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    erledigt_at TEXT
  );
  CREATE INDEX tasks_status ON tasks(status);
  CREATE INDEX tasks_wartet ON tasks(wartet_auf_id);
  CREATE INDEX tasks_person ON tasks(person_id);
  CREATE UNIQUE INDEX tasks_client ON tasks(client_id) WHERE client_id IS NOT NULL;

  CREATE TABLE entries (
    id INTEGER PRIMARY KEY,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    quelle TEXT NOT NULL DEFAULT 'manuell',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX entries_task ON entries(task_id);

  CREATE TABLE users (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    password_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 2: mehrere Benutzer, TOTP, verschlüsselte Inhalte
  `
  CREATE TABLE users_neu (
    id INTEGER PRIMARY KEY,
    benutzername TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    schluessel TEXT,
    totp_geheimnis TEXT,
    totp_aktiv INTEGER NOT NULL DEFAULT 0,
    totp_letzter_schritt INTEGER NOT NULL DEFAULT 0,
    admin INTEGER NOT NULL DEFAULT 0,
    aktiv INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  INSERT INTO users_neu(id, benutzername, password_hash, admin, updated_at)
    SELECT id, 'jan', password_hash, 1, updated_at FROM users;
  DROP TABLE users;
  ALTER TABLE users_neu RENAME TO users;

  DROP TABLE sessions;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    totp_ok INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    expires_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  ALTER TABLE persons ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX persons_user ON persons(user_id);
  ALTER TABLE tasks ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX tasks_user_status ON tasks(user_id, status);
  DROP INDEX tasks_client;
  CREATE UNIQUE INDEX tasks_client ON tasks(user_id, client_id) WHERE client_id IS NOT NULL;

  CREATE TABLE settings_neu (
    user_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
  );
  INSERT INTO settings_neu(user_id, key, value) SELECT 1, key, value FROM settings;
  DROP TABLE settings;
  ALTER TABLE settings_neu RENAME TO settings;
  `,
  // 3: Benutzerverwaltung (Einladungen, Wiederherstellungscodes, Sicherheitsprotokoll),
  //    Sitzungen mit Gerät/IP, Rollen je Benutzer (Prüfung A–Z statt fester fünf Buchstaben)
  `
  ALTER TABLE users ADD COLUMN anzeigename TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN letzte_anmeldung TEXT;
  ALTER TABLE users ADD COLUMN passwort_geaendert TEXT;
  ALTER TABLE users ADD COLUMN totp_neu TEXT;
  ALTER TABLE users ADD COLUMN email TEXT; -- mit dem Hauptschlüssel verschlüsselt

  ALTER TABLE sessions ADD COLUMN ip TEXT NOT NULL DEFAULT '';
  ALTER TABLE sessions ADD COLUMN zuletzt TEXT;
  ALTER TABLE sessions ADD COLUMN admin_bis TEXT;

  CREATE TABLE einmal_links (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    zweck TEXT NOT NULL CHECK (zweck IN ('einladung','reset')),
    erstellt_von INTEGER,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX einmal_links_user ON einmal_links(user_id);

  CREATE TABLE wiederherstellung (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    benutzt_at TEXT
  );
  CREATE INDEX wiederherstellung_user ON wiederherstellung(user_id);

  CREATE TABLE sicherheitslog (
    id INTEGER PRIMARY KEY,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    user_id INTEGER,
    akteur_id INTEGER,
    ereignis TEXT NOT NULL,
    ip TEXT NOT NULL DEFAULT '',
    geraet TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX sicherheitslog_zeit ON sicherheitslog(created_at);
  CREATE INDEX sicherheitslog_user ON sicherheitslog(user_id, created_at);

  CREATE TABLE tasks_neu (
    id INTEGER PRIMARY KEY,
    titel TEXT NOT NULL,
    notiz TEXT NOT NULL DEFAULT '',
    rolle TEXT NOT NULL CHECK (length(rolle) = 1 AND rolle GLOB '[A-Z]'),
    art TEXT NOT NULL DEFAULT 'aufgabe' CHECK (art IN ('aufgabe','thema')),
    status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','wartet','erledigt','verworfen')),
    prio INTEGER NOT NULL DEFAULT 0 CHECK (prio BETWEEN 0 AND 2),
    faellig TEXT,
    person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    wartet_auf_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    nachhaken TEXT,
    delegiert_at TEXT,
    termin TEXT NOT NULL DEFAULT '',
    termin_datum TEXT,
    vertraulich INTEGER NOT NULL DEFAULT 0,
    fokus TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    quelle TEXT NOT NULL DEFAULT 'manuell',
    client_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    erledigt_at TEXT,
    user_id INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO tasks_neu(id, titel, notiz, rolle, art, status, prio, faellig, person_id, wartet_auf_id, nachhaken,
      delegiert_at, termin, termin_datum, vertraulich, fokus, tags, quelle, client_id, created_at, updated_at,
      erledigt_at, user_id)
    SELECT id, titel, notiz, rolle, art, status, prio, faellig, person_id, wartet_auf_id, nachhaken,
      delegiert_at, termin, termin_datum, vertraulich, fokus, tags, quelle, client_id, created_at, updated_at,
      erledigt_at, user_id FROM tasks;
  DROP TABLE tasks;
  ALTER TABLE tasks_neu RENAME TO tasks;
  CREATE INDEX tasks_status ON tasks(status);
  CREATE INDEX tasks_wartet ON tasks(wartet_auf_id);
  CREATE INDEX tasks_person ON tasks(person_id);
  CREATE INDEX tasks_user_status ON tasks(user_id, status);
  CREATE UNIQUE INDEX tasks_client ON tasks(user_id, client_id) WHERE client_id IS NOT NULL;
  `,
  // 4: persönliche API-Tokens (nur SHA-256-Hash gespeichert, Rechte als JSON-Liste)
  `
  CREATE TABLE api_tokens (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    kennung TEXT NOT NULL,
    rechte TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    last_used_at TEXT,
    expires_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX api_tokens_user ON api_tokens(user_id);
  `,
  // 5: Notizbuch-Scans (Foto, Ergebnis und Hinweis mit dem Datenschlüssel des Benutzers verschlüsselt)
  `
  CREATE TABLE scans (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'neu' CHECK (status IN ('neu','in_arbeit','vorschlag','erledigt','fehler')),
    mime TEXT NOT NULL,
    groesse INTEGER NOT NULL,
    hash TEXT NOT NULL,
    bild TEXT,
    ergebnis TEXT,
    hinweis TEXT,
    leser TEXT,
    versuche INTEGER NOT NULL DEFAULT 0,
    gesperrt_bis TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    erkannt_at TEXT,
    abgeschlossen_at TEXT
  );
  CREATE INDEX scans_user_status ON scans(user_id, status);
  CREATE UNIQUE INDEX scans_hash ON scans(user_id, hash);
  `,
  // 6: mehrere Personen je Aufgabe, Unteraufgaben, Abhängigkeiten zwischen Aufgaben.
  // tasks.person_id bleibt als erste (Haupt-)Person erhalten und wird mit task_personen synchron gehalten.
  `
  ALTER TABLE tasks ADD COLUMN parent_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL;
  CREATE INDEX tasks_parent ON tasks(parent_id);

  CREATE TABLE task_personen (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    pos INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (task_id, person_id)
  );
  CREATE INDEX task_personen_person ON task_personen(person_id);
  INSERT INTO task_personen(task_id, person_id, pos) SELECT id, person_id, 0 FROM tasks WHERE person_id IS NOT NULL;

  CREATE TABLE task_abhaengigkeiten (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    haengt_von_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (task_id, haengt_von_id),
    CHECK (task_id <> haengt_von_id)
  );
  CREATE INDEX task_abhaengigkeiten_von ON task_abhaengigkeiten(haengt_von_id);
  `,
  // 7: Aufgaben an Kollegen in der App zuweisen. Einwilligungen als Klartext-Spalten (die Suche im
  // Verzeichnis braucht sie ohne Benutzerschlüssel), Verknüpfung Person → App-Benutzer, Zuweisungen.
  // inhalt (Titel, Notiz, Fälligkeit, Absendername bis zur Annahme) ist mit dem Schlüssel des
  // Empfängers verschlüsselt, grund (Ablehnung) mit dem des Absenders.
  `
  ALTER TABLE users ADD COLUMN empfangen INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN zuweisung_mail INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE persons ADD COLUMN benutzer_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
  CREATE INDEX persons_benutzer ON persons(benutzer_id) WHERE benutzer_id IS NOT NULL;

  CREATE TABLE zuweisungen (
    id INTEGER PRIMARY KEY,
    von_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    von_task INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    von_person INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    an_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    an_task INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'offen'
      CHECK (status IN ('offen','angenommen','abgelehnt','zurueckgezogen','erledigt','verworfen')),
    vertraulich INTEGER NOT NULL DEFAULT 0,
    inhalt TEXT,
    grund TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    angenommen_at TEXT,
    CHECK (von_user <> an_user)
  );
  CREATE INDEX zuweisungen_an ON zuweisungen(an_user, status);
  CREATE INDEX zuweisungen_von ON zuweisungen(von_user, created_at);
  CREATE INDEX zuweisungen_von_task ON zuweisungen(von_task);
  CREATE INDEX zuweisungen_an_task ON zuweisungen(an_task);
  `,
  // 8: Alltagsfunktionen. Wiederkehrende Aufgaben (Regel als JSON im Klartext, keine Inhalte),
  // Liegengebliebenes (ruhe_bis), Chef-Mappe (Kategorie eines Themas), Sammel-Nachhaken (Zeitpunkt, Anzahl),
  // Runden (Personen mit Mitgliedern, z. B. Weekly), Anrede, Gesprächsprotokolle, Personalakte und
  // Push-Abos. Inhalte (Protokoll, Akte, Push-Endpunkt) mit dem Datenschlüssel des Benutzers verschlüsselt.
  `
  ALTER TABLE tasks ADD COLUMN wiederholung TEXT;
  ALTER TABLE tasks ADD COLUMN serie_id INTEGER;
  ALTER TABLE tasks ADD COLUMN ruhe_bis TEXT;
  ALTER TABLE tasks ADD COLUMN mappe TEXT CHECK (mappe IS NULL OR mappe IN ('entscheiden','eskalieren','informieren'));
  ALTER TABLE tasks ADD COLUMN nachgehakt_at TEXT;
  ALTER TABLE tasks ADD COLUMN nachgehakt_n INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE persons ADD COLUMN mitglieder TEXT;
  ALTER TABLE persons ADD COLUMN anrede TEXT NOT NULL DEFAULT 'du' CHECK (anrede IN ('du','sie'));

  CREATE TABLE gespraeche (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    beginn TEXT NOT NULL,
    ende TEXT,
    protokoll TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX gespraeche_person ON gespraeche(user_id, person_id, beginn);

  CREATE TABLE personalakte (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    art TEXT NOT NULL CHECK (art IN ('ziel','feedback','notiz','entwicklung')),
    datum TEXT NOT NULL,
    status TEXT CHECK (status IS NULL OR status IN ('offen','erreicht','teilweise','verfehlt')),
    titel TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX personalakte_person ON personalakte(user_id, person_id, datum);

  CREATE TABLE push_abos (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpunkt TEXT NOT NULL,
    endpunkt_hash TEXT NOT NULL UNIQUE,
    geraet TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    zuletzt_ok TEXT,
    fehler INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX push_abos_user ON push_abos(user_id);
  `,
  // 9: Regeltermin einer Person oder Runde (z. B. Weekly mittwochs 13:00), je Woche anpassbar.
  // JSON im Klartext: nur Wochentag, Uhrzeit und Abweichungen, keine Inhalte.
  `
  ALTER TABLE persons ADD COLUMN termin TEXT;
  `,
  // 10: Regeltermine als eigene Einträge statt an der Person: optional mit Person oder Runde (Agenda,
  // Gesprächsmodus), Titel verschlüsselt (leer = Name der Person), Regel als JSON im Klartext,
  // ausgeblendet_am = von „Heute“ von Hand entfernt an diesem Tag. Vorhandene Termine werden übernommen.
  `
  CREATE TABLE termine (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    titel TEXT,
    regel TEXT NOT NULL,
    aktiv INTEGER NOT NULL DEFAULT 1,
    ausgeblendet_am TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX termine_user ON termine(user_id);
  INSERT INTO termine(user_id, person_id, regel) SELECT user_id, id, termin FROM persons WHERE termin IS NOT NULL AND termin != '';
  ALTER TABLE persons DROP COLUMN termin;
  `,
  // 11: Modul „Zielkarten“ (Zielvereinbarung je Mitarbeiter und Zeitraum mit Zielen, Nachweisen und Verlauf).
  // Im Klartext nur, was zum Suchen, Sortieren und Prüfen nötig ist (Zeitraum, Status, Nummer, Herkunft,
  // Bestätigung); alle Inhalte als JSON in „inhalt“, verschlüsselt mit dem Datenschlüssel des Benutzers
  // (AAD „<tabelle>.inhalt:<userId>“). Berechnete Werte werden nie gespeichert, außer dem beim Abschluss
  // festgeschriebenen Gesamtergebnis (im Inhalt der Zielkarte).
  `
  CREATE TABLE zielkarten (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    zeitraum_von TEXT NOT NULL,
    zeitraum_bis TEXT NOT NULL,
    stand_per TEXT,
    status TEXT NOT NULL DEFAULT 'entwurf' CHECK (status IN ('entwurf','vereinbart','abgeschlossen')),
    vereinbart_am TEXT,
    abgeschlossen_am TEXT,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (user_id, person_id, zeitraum_von)
  );
  CREATE INDEX zielkarten_user ON zielkarten(user_id, zeitraum_von);

  CREATE TABLE ziele (
    id INTEGER PRIMARY KEY,
    zielkarte_id INTEGER NOT NULL REFERENCES zielkarten(id) ON DELETE CASCADE,
    nr INTEGER NOT NULL CHECK (nr BETWEEN 1 AND 8),
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (zielkarte_id, nr)
  );

  CREATE TABLE ziel_nachweise (
    id INTEGER PRIMARY KEY,
    ziel_id INTEGER NOT NULL REFERENCES ziele(id) ON DELETE CASCADE,
    herkunft TEXT NOT NULL CHECK (herkunft IN ('fakt_eigen','fakt_system','ki_vorschlag')),
    bestaetigt INTEGER CHECK (bestaetigt IS NULL OR bestaetigt IN (0, 1)),
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX ziel_nachweise_ziel ON ziel_nachweise(ziel_id);

  CREATE TABLE ziel_verlauf (
    id INTEGER PRIMARY KEY,
    zielkarte_id INTEGER NOT NULL REFERENCES zielkarten(id) ON DELETE CASCADE,
    ziel_id INTEGER REFERENCES ziele(id) ON DELETE SET NULL,
    datum TEXT NOT NULL,
    anlass TEXT NOT NULL CHECK (anlass IN ('zielvereinbarung','jour_fixe','quartalsreview','halbjahresgespraech','zielanpassung','jahresabschluss')),
    herkunft TEXT NOT NULL CHECK (herkunft IN ('fakt_eigen','fakt_system','ki_vorschlag')),
    aufgabe_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX ziel_verlauf_karte ON ziel_verlauf(zielkarte_id, datum);
  `,
  // 12: Entscheidungslog. Im Klartext nur Datum, Status, Prüfdatum und Bezüge; Text, Begründung,
  // entschieden von und Beteiligte als JSON in „inhalt“, verschlüsselt (AAD „entscheidungen.inhalt:<userId>“).
  `
  CREATE TABLE entscheidungen (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'gueltig' CHECK (status IN ('gueltig','aufgehoben','ersetzt')),
    ersetzt_durch INTEGER REFERENCES entscheidungen(id) ON DELETE SET NULL,
    pruefen_am TEXT,
    person_id INTEGER REFERENCES persons(id) ON DELETE SET NULL,
    gespraech_id INTEGER REFERENCES gespraeche(id) ON DELETE SET NULL,
    aufgabe_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX entscheidungen_user ON entscheidungen(user_id, datum);

  CREATE TABLE entscheidung_aufgaben (
    entscheidung_id INTEGER NOT NULL REFERENCES entscheidungen(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (entscheidung_id, task_id)
  );
  `,
  // 13: Datenschutz und Nachweis-Vorschlag. Erledigte Aufgaben als Zielkarten-Nachweis (Verweis), „nicht
  // fragen“ je Aufgabe, Datum des Inaktiv-Setzens einer Person (Löschfrist der Personalakte) und
  // Aufschub einzelner Löschungen mit Grund (verschlüsselt, AAD „loeschaufschub.grund:<userId>“).
  `
  ALTER TABLE ziel_nachweise ADD COLUMN aufgabe_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL;
  ALTER TABLE tasks ADD COLUMN nachweis_gefragt INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE persons ADD COLUMN inaktiv_seit TEXT;
  UPDATE persons SET inaktiv_seit = strftime('%Y-%m-%d','now') WHERE aktiv = 0;

  CREATE TABLE loeschaufschub (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    art TEXT NOT NULL CHECK (art IN ('aufgabe','gespraech','entscheidung','zielkarte','personalakte')),
    objekt_id INTEGER NOT NULL,
    bis TEXT NOT NULL,
    grund TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (user_id, art, objekt_id)
  );
  `,
  // 14: Sicherheitsübersicht: Abfragen je Konto und Ereignis (Fehlversuche, letzte Anmeldung).
  `
  CREATE INDEX sicherheitslog_ereignis ON sicherheitslog(user_id, ereignis, created_at);
  `,
  // 15: Vorhaben, gemeinsam mit anderen Benutzern. Inhalte verschlüsselt mit dem Schlüssel des Vorhabens
  // (abgeleitet aus Hauptschlüssel und Vorhaben-Id, AAD „<tabelle>.inhalt:v<vorhabenId>“), nicht mit dem
  // eines Benutzers. Der Verantwortliche hat keinen ON DELETE: vor dem Löschen seines Kontos wird die
  // Verantwortung übergeben bzw. das Vorhaben gelöscht (AlltagModul.vorKontoLoeschen).
  `
  CREATE TABLE vorhaben (
    id INTEGER PRIMARY KEY,
    verantwortlich_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'aktiv' CHECK (status IN ('aktiv','pausiert','abgeschlossen')),
    ampel TEXT CHECK (ampel IS NULL OR ampel IN ('gruen','gelb','rot')),
    von TEXT,
    bis TEXT,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE vorhaben_mitglieder (
    vorhaben_id INTEGER NOT NULL REFERENCES vorhaben(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seit TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (vorhaben_id, user_id)
  );
  CREATE INDEX vorhaben_mitglieder_user ON vorhaben_mitglieder(user_id);

  CREATE TABLE vorhaben_meilensteine (
    id INTEGER PRIMARY KEY,
    vorhaben_id INTEGER NOT NULL REFERENCES vorhaben(id) ON DELETE CASCADE,
    datum TEXT NOT NULL,
    erledigt_at TEXT,
    pos INTEGER NOT NULL DEFAULT 0,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX vorhaben_meilensteine_v ON vorhaben_meilensteine(vorhaben_id, datum);

  CREATE TABLE vorhaben_aufgaben (
    id INTEGER PRIMARY KEY,
    vorhaben_id INTEGER NOT NULL REFERENCES vorhaben(id) ON DELETE CASCADE,
    meilenstein_id INTEGER REFERENCES vorhaben_meilensteine(id) ON DELETE SET NULL,
    zustaendig_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    erstellt_von INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','wartet','erledigt','verworfen')),
    prio INTEGER NOT NULL DEFAULT 0 CHECK (prio BETWEEN 0 AND 2),
    faellig TEXT,
    erledigt_at TEXT,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX vorhaben_aufgaben_v ON vorhaben_aufgaben(vorhaben_id, status);
  CREATE INDEX vorhaben_aufgaben_zustaendig ON vorhaben_aufgaben(zustaendig_id, status);

  CREATE TABLE vorhaben_verlauf (
    id INTEGER PRIMARY KEY,
    vorhaben_id INTEGER NOT NULL REFERENCES vorhaben(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    art TEXT NOT NULL CHECK (art IN ('notiz','entscheidung','status','system')),
    datum TEXT NOT NULL,
    inhalt TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX vorhaben_verlauf_v ON vorhaben_verlauf(vorhaben_id, datum);
  `,
  // 16: Zugänge für Personen (Tools von Mitarbeitern holen ihre Aufgaben und schreiben zurück, je Person ein
  // Schlüssel; nur der Hash wird gespeichert, wie bei api_tokens) und die übliche Nachhakfrist je Person
  // (Werktage, NULL = Standard der App).
  `
  ALTER TABLE persons ADD COLUMN nachhak_tage INTEGER CHECK (nachhak_tage IS NULL OR nachhak_tage BETWEEN 1 AND 60);

  CREATE TABLE person_zugaenge (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    kennung TEXT NOT NULL,
    rechte TEXT NOT NULL DEFAULT '["lesen"]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    last_used_at TEXT,
    expires_at TEXT,
    revoked_at TEXT
  );
  CREATE INDEX person_zugaenge_person ON person_zugaenge(user_id, person_id);
  `,
  // 17: Abnahme: Ein Mitarbeiter hat die Aufgabe als erledigt gemeldet (Zugang für Tools oder Zuweisung in
  // der App); sie bleibt offen bzw. wartend und markiert, bis der Benutzer sie abnimmt oder zurückgibt.
  // gemeldet_person ist die Person beim Benutzer (nur die Id, nichts Verschlüsseltes).
  `
  ALTER TABLE tasks ADD COLUMN gemeldet_at TEXT;
  ALTER TABLE tasks ADD COLUMN gemeldet_person INTEGER;
  `,
  // 18: Vorhaben mit Personen ohne Konto: Ein Mitglied bindet eigene Personen mit gültigem Personen-Schlüssel ein;
  // sie rufen das Vorhaben über /api/extern bzw. MCP ab. Der Name steht verschlüsselt mit dem Schlüssel des
  // Vorhabens (inhalt), damit alle Mitglieder ihn lesen können. Aufgaben können einer solchen Person gehören und
  // von ihr als erledigt gemeldet werden (Abnahme).
  `
  CREATE TABLE vorhaben_personen (
    vorhaben_id INTEGER NOT NULL REFERENCES vorhaben(id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    inhalt TEXT NOT NULL,
    seit TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (vorhaben_id, person_id)
  );
  CREATE INDEX vorhaben_personen_person ON vorhaben_personen(person_id);
  ALTER TABLE vorhaben_aufgaben ADD COLUMN zustaendig_person INTEGER REFERENCES persons(id) ON DELETE SET NULL;
  ALTER TABLE vorhaben_aufgaben ADD COLUMN gemeldet_at TEXT;
  `,
];

export type DB = DatabaseSync;

/** Öffnet die Datenbank und migriert sie; `bis` hält bei einer älteren Version an (nur für Tests der Migration). */
export function oeffneDb(dataDir: string, bis = MIGRATIONEN.length): DB {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDir, 'aufgaben.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migriere(db, Math.min(bis, MIGRATIONEN.length));
  return db;
}

function migriere(db: DB, bis: number): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  let v = row.user_version;
  if (v >= bis) return;
  // Tabellen werden teils neu aufgebaut: Fremdschlüssel währenddessen aus, sonst löscht
  // DROP TABLE tasks per Kaskade alle Verlaufseinträge. Vor dem COMMIT Konsistenz prüfen.
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    while (v < bis) {
      db.exec('BEGIN');
      try {
        db.exec(MIGRATIONEN[v]);
        v++;
        db.exec(`PRAGMA user_version = ${v}`);
        const verletzt = db.prepare('PRAGMA foreign_key_check').all();
        if (verletzt.length) throw new Error(`Migration ${v}: ${verletzt.length} Fremdschlüssel-Verletzungen`);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

/** Tägliche Sicherung per VACUUM INTO, die letzten `behalten` Sicherungen bleiben erhalten. */
export function sichere(db: DB, dataDir: string, behalten = 14): string {
  const dir = join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().slice(0, 10);
  const ziel = join(dir, `aufgaben-${stamp}.db`);
  rmSync(ziel, { force: true });
  db.prepare('VACUUM INTO ?').run(ziel);
  const alle = readdirSync(dir)
    .filter((f) => /^aufgaben-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort();
  for (const alt of alle.slice(0, Math.max(0, alle.length - behalten))) rmSync(join(dir, alt));
  return ziel;
}
