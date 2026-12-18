// Sicherung und Wiederherstellung aller Daten eines Benutzers.
//
// Die Sicherungsdatei enthält die Datensätze des Benutzers (Aufgaben, Verlauf, Personen,
// Einstellungen) genau so, wie sie in der Datenbank liegen, also mit bereits verschlüsselten
// Inhaltsfeldern, und ist als Ganzes noch einmal mit dem Datenschlüssel des Benutzers
// verschlüsselt (AES-256-GCM). Die zusätzlichen authentifizierten Daten binden sie an
// Benutzer und Erstellungszeitpunkt: Eine Sicherung lässt sich nur auf diesem Server
// (Hauptschlüssel) und nur für diesen Benutzer einspielen, Manipulationen fallen auf.
//
// Nicht enthalten sind Verknüpfungen von Personen mit App-Benutzern (Kollegen) und Zuweisungen:
// Sie betreffen auch andere Konten. Beim Einspielen werden sie für dieses Konto gelöst (ausgehende
// zurückgezogen, angenommene eingehende beendet, siehe loeseKonto in zuweisung.ts).
// Ebenfalls nicht enthalten sind Zugänge für Personen (Schlüssel, alltag/personenzugang.ts): Beim Einspielen
// werden die Personen neu angelegt, ihre Schlüssel fallen per Kaskade weg und müssen neu ausgegeben werden.
// Gewollt: Ein alter Stand soll keine längst widerrufenen Schlüssel wieder gültig machen.
//
// Lesbar ist die Datei nur über den Server. Wer sie ohne den Server lesen will, braucht den
// Hauptschlüssel (z. B. /opt/aufgaben/secrets/master_key) und die Datenbank (Datenschlüssel).

import type { DB } from './db.ts';
import { entschluessele, istVerschluesselt, verschluessele } from './crypto.ts';
import { Fehler, type Kontext } from './repo.ts';
import { loeseKonto } from './zuweisung.ts';

export const SICHERUNG_FORMAT = 'aufgaben-sicherung';
const VERSION = 1;

export interface SicherungsDatei {
  format: typeof SICHERUNG_FORMAT;
  version: number;
  schema: number; // Datenbank-Migration beim Erstellen
  erstellt: string;
  benutzer: string;
  anzahl: Anzahl;
  daten: string; // "v1:" + AES-256-GCM
}

export interface Anzahl {
  aufgaben: number;
  eintraege: number;
  personen: number;
  einstellungen: number;
}

type Zeile = Record<string, string | number | null>;

interface Inhalt {
  personen: Zeile[];
  aufgaben: Zeile[];
  eintraege: Zeile[];
  einstellungen: Zeile[];
  /** ab Schema 6: Personen je Aufgabe (task_id, person_id, pos); fehlt in älteren Sicherungen */
  aufgaben_personen?: Zeile[];
  /** ab Schema 6: Abhängigkeiten (task_id, haengt_von_id, created_at); fehlt in älteren Sicherungen */
  abhaengigkeiten?: Zeile[];
  /** ab Schema 8: Gesprächsprotokolle (Protokoll verschlüsselt wie in der Datenbank); fehlt in älteren Sicherungen */
  gespraeche?: Zeile[];
  /** ab Schema 8: Personalakte (Titel und Text verschlüsselt); fehlt in älteren Sicherungen */
  personalakte?: Zeile[];
  /** ab Schema 10: Regeltermine (Titel verschlüsselt, Regel als JSON); fehlt in älteren Sicherungen */
  termine?: Zeile[];
  /** ab Schema 11: Zielkarten mit Zielen, Nachweisen und Verlauf (Inhalte verschlüsselt); fehlen in älteren Sicherungen */
  zielkarten?: Zeile[];
  ziele?: Zeile[];
  ziel_nachweise?: Zeile[];
  ziel_verlauf?: Zeile[];
  /** ab Schema 12: Entscheidungslog (Inhalt verschlüsselt) und Folgeaufgaben; fehlen in älteren Sicherungen */
  entscheidungen?: Zeile[];
  entscheidung_aufgaben?: Zeile[];
}

/** Teile, die erst spätere Schemas kennen und in älteren Sicherungen fehlen dürfen */
const OPTIONAL = new Set(['aufgaben_personen', 'abhaengigkeiten', 'gespraeche', 'personalakte', 'termine', 'zielkarten', 'ziele', 'ziel_nachweise', 'ziel_verlauf', 'entscheidungen', 'entscheidung_aufgaben']);

const aad = (userId: number, erstellt: string) => `sicherung:v${VERSION}:${userId}:${erstellt}`;

/** Spalten einer Tabelle laut Schema (Namen kommen nie aus der Sicherung in das SQL). */
function spalten(db: DB, tabelle: string): string[] {
  return (db.prepare(`PRAGMA table_info(${tabelle})`).all() as { name: string }[]).map((s) => s.name);
}

const schemaVersion = (db: DB) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

function lies(k: Kontext): Inhalt {
  const ohne = (tabelle: string, weg: string[]) =>
    spalten(k.db, tabelle)
      .filter((s) => !weg.includes(s))
      .map((s) => `x.${s}`)
      .join(', ');
  const db = k.db;
  return {
    // Verknüpfungen mit App-Benutzern (Kollegen) gehören nicht zu den eigenen Daten und werden nicht gesichert
    personen: db.prepare(`SELECT ${ohne('persons', ['user_id', 'benutzer_id'])} FROM persons x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    aufgaben: db.prepare(`SELECT ${ohne('tasks', ['user_id'])} FROM tasks x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    eintraege: db
      .prepare(`SELECT ${ohne('entries', [])} FROM entries x JOIN tasks t ON t.id = x.task_id WHERE t.user_id = ? ORDER BY x.id`)
      .all(k.userId) as Zeile[],
    // interne Zustände der Push-Mitteilungen (gesendet bis …) nicht sichern, sonst kämen nach dem Einspielen Meldungen doppelt
    einstellungen: db.prepare("SELECT key, value FROM settings WHERE user_id = ? AND key NOT LIKE 'push:%' ORDER BY key").all(k.userId) as Zeile[],
    aufgaben_personen: db
      .prepare('SELECT x.task_id, x.person_id, x.pos FROM task_personen x JOIN tasks t ON t.id = x.task_id WHERE t.user_id = ? ORDER BY x.task_id, x.pos')
      .all(k.userId) as Zeile[],
    abhaengigkeiten: db
      .prepare(
        'SELECT x.task_id, x.haengt_von_id, x.created_at FROM task_abhaengigkeiten x JOIN tasks t ON t.id = x.task_id WHERE t.user_id = ? ORDER BY x.rowid',
      )
      .all(k.userId) as Zeile[],
    gespraeche: db.prepare(`SELECT ${ohne('gespraeche', ['user_id'])} FROM gespraeche x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    personalakte: db.prepare(`SELECT ${ohne('personalakte', ['user_id'])} FROM personalakte x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    termine: db.prepare(`SELECT ${ohne('termine', ['user_id'])} FROM termine x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    zielkarten: db.prepare(`SELECT ${ohne('zielkarten', ['user_id'])} FROM zielkarten x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    ziele: db
      .prepare(`SELECT ${ohne('ziele', [])} FROM ziele x JOIN zielkarten c ON c.id = x.zielkarte_id WHERE c.user_id = ? ORDER BY x.id`)
      .all(k.userId) as Zeile[],
    ziel_nachweise: db
      .prepare(
        `SELECT ${ohne('ziel_nachweise', [])} FROM ziel_nachweise x JOIN ziele z ON z.id = x.ziel_id JOIN zielkarten c ON c.id = z.zielkarte_id WHERE c.user_id = ? ORDER BY x.id`,
      )
      .all(k.userId) as Zeile[],
    ziel_verlauf: db
      .prepare(`SELECT ${ohne('ziel_verlauf', [])} FROM ziel_verlauf x JOIN zielkarten c ON c.id = x.zielkarte_id WHERE c.user_id = ? ORDER BY x.id`)
      .all(k.userId) as Zeile[],
    entscheidungen: db.prepare(`SELECT ${ohne('entscheidungen', ['user_id'])} FROM entscheidungen x WHERE x.user_id = ? ORDER BY x.id`).all(k.userId) as Zeile[],
    entscheidung_aufgaben: db
      .prepare('SELECT x.entscheidung_id, x.task_id FROM entscheidung_aufgaben x JOIN entscheidungen e ON e.id = x.entscheidung_id WHERE e.user_id = ? ORDER BY x.rowid')
      .all(k.userId) as Zeile[],
  };
}

const zaehle = (i: Inhalt): Anzahl => ({
  aufgaben: i.aufgaben.length,
  eintraege: i.eintraege.length,
  personen: i.personen.length,
  einstellungen: i.einstellungen.length,
});

export function erstelleSicherung(k: Kontext, benutzername: string): SicherungsDatei {
  const inhalt = lies(k);
  const erstellt = new Date().toISOString();
  return {
    format: SICHERUNG_FORMAT,
    version: VERSION,
    schema: schemaVersion(k.db),
    erstellt,
    benutzer: benutzername,
    anzahl: zaehle(inhalt),
    daten: verschluessele(k.schluessel, JSON.stringify(inhalt), aad(k.userId, erstellt)),
  };
}

/** Entschlüsselt und prüft eine Sicherung; wirft 400, wenn sie nicht zu diesem Benutzer passt. */
function oeffne(k: Kontext, datei: unknown): { kopf: SicherungsDatei; inhalt: Inhalt } {
  const d = datei as Partial<SicherungsDatei> | null;
  if (!d || typeof d !== 'object' || d.format !== SICHERUNG_FORMAT) throw new Fehler(400, 'Keine Sicherungsdatei der Aufgaben-App');
  if (d.version !== VERSION) throw new Fehler(400, `Sicherungsformat ${String(d.version)} wird nicht unterstützt`);
  if (typeof d.schema !== 'number' || d.schema > schemaVersion(k.db))
    throw new Fehler(400, 'Die Sicherung stammt aus einer neueren Version der App. Bitte zuerst den Server aktualisieren.');
  if (typeof d.erstellt !== 'string' || typeof d.daten !== 'string' || !istVerschluesselt(d.daten)) throw new Fehler(400, 'Sicherungsdatei unvollständig');
  let inhalt: Inhalt;
  try {
    inhalt = JSON.parse(entschluessele(k.schluessel, d.daten, aad(k.userId, d.erstellt)));
  } catch {
    throw new Fehler(400, 'Sicherung gehört zu einem anderen Benutzer oder Server oder ist beschädigt');
  }
  for (const teil of [
    'personen',
    'aufgaben',
    'eintraege',
    'einstellungen',
    'aufgaben_personen',
    'abhaengigkeiten',
    'gespraeche',
    'personalakte',
    'termine',
    'zielkarten',
    'ziele',
    'ziel_nachweise',
    'ziel_verlauf',
    'entscheidungen',
    'entscheidung_aufgaben',
  ] as const) {
    const liste = inhalt?.[teil];
    // spätere Teile (Verknüpfungen ab Schema 6, Gespräche und Personalakte ab Schema 8) fehlen in älteren Sicherungen
    if (liste === undefined && OPTIONAL.has(teil)) continue;
    if (!Array.isArray(liste)) throw new Fehler(400, 'Sicherung beschädigt');
    for (const z of liste) {
      if (!z || typeof z !== 'object' || Array.isArray(z)) throw new Fehler(400, 'Sicherung beschädigt');
      for (const v of Object.values(z)) if (v !== null && typeof v !== 'string' && typeof v !== 'number') throw new Fehler(400, 'Sicherung beschädigt');
    }
  }
  return { kopf: d as SicherungsDatei, inhalt };
}

export interface Pruefung {
  benutzer: string;
  erstellt: string;
  anzahl: Anzahl; // in der Sicherung
  aktuell: Anzahl; // jetzt auf dem Server
}

export function pruefeSicherung(k: Kontext, datei: unknown): Pruefung {
  const { kopf, inhalt } = oeffne(k, datei);
  return { benutzer: kopf.benutzer, erstellt: kopf.erstellt, anzahl: zaehle(inhalt), aktuell: zaehle(lies(k)) };
}

/** Ersetzt alle Daten des Benutzers durch die Sicherung (eine Transaktion). */
export function spieleSicherungEin(k: Kontext, datei: unknown): Pruefung {
  const { kopf, inhalt } = oeffne(k, datei);
  const vorher = zaehle(lies(k));
  const db = k.db;

  const einfuegen = (tabelle: string, z: Zeile, weg: string[], zusatz: Zeile): number => {
    const erlaubt = new Set(spalten(db, tabelle).filter((s) => !weg.includes(s)));
    const werte: Zeile = { ...Object.fromEntries(Object.entries(z).filter(([s]) => erlaubt.has(s))), ...zusatz };
    const namen = Object.keys(werte);
    const r = db
      .prepare(`INSERT INTO ${tabelle}(${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')}) RETURNING id`)
      .get(...Object.values(werte)) as { id: number } | undefined;
    return r?.id ?? 0;
  };

  db.exec('BEGIN');
  try {
    // Zuweisungen an und von Kollegen sind nicht Teil der Sicherung: für dieses Konto lösen
    loeseKonto(k);
    // Zielkarten hängen an Personen und Aufgaben: vor ihnen löschen (Kinder ausdrücklich, nicht nur per Kaskade)
    db.prepare('DELETE FROM ziel_verlauf WHERE zielkarte_id IN (SELECT id FROM zielkarten WHERE user_id = ?)').run(k.userId);
    db.prepare('DELETE FROM ziel_nachweise WHERE ziel_id IN (SELECT z.id FROM ziele z JOIN zielkarten c ON c.id = z.zielkarte_id WHERE c.user_id = ?)').run(k.userId);
    db.prepare('DELETE FROM ziele WHERE zielkarte_id IN (SELECT id FROM zielkarten WHERE user_id = ?)').run(k.userId);
    db.prepare('DELETE FROM zielkarten WHERE user_id = ?').run(k.userId);
    // Entscheidungen verweisen auf Gespräche, Personen und Aufgaben (Folgeaufgaben per Kaskade)
    db.prepare('DELETE FROM entscheidungen WHERE user_id = ?').run(k.userId);
    db.prepare('DELETE FROM gespraeche WHERE user_id = ?').run(k.userId);
    db.prepare('DELETE FROM personalakte WHERE user_id = ?').run(k.userId);
    db.prepare('DELETE FROM termine WHERE user_id = ?').run(k.userId);
    db.prepare('DELETE FROM entries WHERE task_id IN (SELECT id FROM tasks WHERE user_id = ?)').run(k.userId);
    db.prepare('DELETE FROM tasks WHERE user_id = ?').run(k.userId);
    db.prepare('DELETE FROM persons WHERE user_id = ?').run(k.userId);
    db.prepare('DELETE FROM settings WHERE user_id = ?').run(k.userId);

    const personen = new Map<number, number>();
    for (const p of inhalt.personen)
      personen.set(Number(p.id), einfuegen('persons', p, ['id', 'user_id', 'benutzer_id', 'mitglieder'], { user_id: k.userId }));
    const person = (v: unknown) => (v == null ? null : (personen.get(Number(v)) ?? null));
    // Runden: Mitglieder verweisen auf Personen-Ids, nach dem Einfügen aller Personen neu zuordnen
    const mitglieder = db.prepare('UPDATE persons SET mitglieder = ? WHERE id = ?');
    for (const p of inhalt.personen) {
      if (typeof p.mitglieder !== 'string') continue;
      let alt: unknown;
      try {
        alt = JSON.parse(p.mitglieder);
      } catch {
        continue;
      }
      const neu = Array.isArray(alt) ? alt.map(person).filter((x): x is number => x != null) : [];
      if (neu.length) mitglieder.run(JSON.stringify([...new Set(neu)]), person(p.id));
    }

    // Eltern-Aufgaben können nach ihren Unteraufgaben kommen: parent_id erst nach allen Aufgaben setzen
    const aufgaben = new Map<number, number>();
    for (const a of inhalt.aufgaben)
      aufgaben.set(
        Number(a.id),
        einfuegen('tasks', a, ['id', 'user_id'], {
          user_id: k.userId,
          person_id: person(a.person_id),
          wartet_auf_id: person(a.wartet_auf_id),
          parent_id: null,
          serie_id: null,
        }),
      );
    const aufgabe = (v: unknown) => (v == null ? null : (aufgaben.get(Number(v)) ?? null));
    const eltern = db.prepare('UPDATE tasks SET parent_id = ? WHERE id = ?');
    const serie = db.prepare('UPDATE tasks SET serie_id = ? WHERE id = ?');
    for (const a of inhalt.aufgaben) {
      const p = aufgabe(a.parent_id);
      if (p != null && p !== aufgabe(a.id)) eltern.run(p, aufgabe(a.id));
      // Serie wiederkehrender Aufgaben: Verweis auf die erste Aufgabe (fehlt sie, bleibt die Serie offen)
      const s = aufgabe(a.serie_id);
      if (s != null && s !== aufgabe(a.id)) serie.run(s, aufgabe(a.id));
    }

    // Personen je Aufgabe; ältere Sicherungen kennen nur person_id als einzige Person
    const zuordnen = db.prepare('INSERT OR IGNORE INTO task_personen(task_id, person_id, pos) VALUES (?, ?, ?)');
    for (const z of inhalt.aufgaben_personen ?? []) {
      const t = aufgabe(z.task_id);
      const p = person(z.person_id);
      if (t != null && p != null) zuordnen.run(t, p, Number(z.pos) || 0);
    }
    for (const a of inhalt.aufgaben) {
      const t = aufgabe(a.id);
      const p = person(a.person_id);
      if (t != null && p != null) {
        // Hauptperson steht immer vorn (pos -1 vor allen übrigen), auch wenn die Zuordnung fehlte
        db.prepare('INSERT INTO task_personen(task_id, person_id, pos) VALUES (?, ?, -1) ON CONFLICT(task_id, person_id) DO UPDATE SET pos = -1').run(t, p);
      }
    }

    const abh = db.prepare('INSERT OR IGNORE INTO task_abhaengigkeiten(task_id, haengt_von_id, created_at) VALUES (?, ?, ?)');
    for (const z of inhalt.abhaengigkeiten ?? []) {
      const t = aufgabe(z.task_id);
      const v = aufgabe(z.haengt_von_id);
      if (t != null && v != null && t !== v) abh.run(t, v, typeof z.created_at === 'string' ? z.created_at : new Date().toISOString());
    }

    for (const e of inhalt.eintraege) {
      const taskId = aufgaben.get(Number(e.task_id));
      if (taskId) einfuegen('entries', e, ['id'], { task_id: taskId });
    }
    // Gesprächsprotokolle und Personalakte hängen an Personen
    const gespraeche = new Map<number, number>();
    for (const g of inhalt.gespraeche ?? [])
      gespraeche.set(Number(g.id), einfuegen('gespraeche', g, ['id', 'user_id'], { user_id: k.userId, person_id: person(g.person_id) }));
    for (const e of inhalt.personalakte ?? []) {
      const p = person(e.person_id);
      if (p != null) einfuegen('personalakte', e, ['id', 'user_id'], { user_id: k.userId, person_id: p });
    }
    for (const t of inhalt.termine ?? []) einfuegen('termine', t, ['id', 'user_id'], { user_id: k.userId, person_id: person(t.person_id) });
    // ältere Sicherungen (Schema 9) trugen den Regeltermin an der Person: als eigenen Termin übernehmen
    for (const p of inhalt.personen) {
      if (typeof p.termin === 'string' && p.termin && person(p.id) != null && !(inhalt.termine ?? []).length)
        db.prepare('INSERT INTO termine(user_id, person_id, regel) VALUES (?, ?, ?)').run(k.userId, person(p.id), p.termin);
    }
    // Zielkarten: Ids von Person, Karte, Ziel und Aufgabe neu zuordnen (Inhalte sind an Tabelle und Benutzer gebunden, nicht an die Id)
    const karten = new Map<number, number>();
    for (const z of inhalt.zielkarten ?? []) {
      const p = person(z.person_id);
      if (p != null) karten.set(Number(z.id), einfuegen('zielkarten', z, ['id', 'user_id'], { user_id: k.userId, person_id: p }));
    }
    const ziele = new Map<number, number>();
    for (const z of inhalt.ziele ?? []) {
      const kid = karten.get(Number(z.zielkarte_id));
      if (kid != null) ziele.set(Number(z.id), einfuegen('ziele', z, ['id'], { zielkarte_id: kid }));
    }
    for (const n of inhalt.ziel_nachweise ?? []) {
      const zid = ziele.get(Number(n.ziel_id));
      if (zid != null) einfuegen('ziel_nachweise', n, ['id'], { ziel_id: zid });
    }
    for (const v of inhalt.ziel_verlauf ?? []) {
      const kid = karten.get(Number(v.zielkarte_id));
      if (kid != null)
        einfuegen('ziel_verlauf', v, ['id'], {
          zielkarte_id: kid,
          ziel_id: v.ziel_id == null ? null : (ziele.get(Number(v.ziel_id)) ?? null),
          aufgabe_id: aufgabe(v.aufgabe_id),
        });
    }
    // Entscheidungslog: Ids von Person, Gespräch und Aufgabe neu zuordnen, „ersetzt durch“ nach allen Entscheidungen
    const entscheidungen = new Map<number, number>();
    for (const e of inhalt.entscheidungen ?? [])
      entscheidungen.set(
        Number(e.id),
        einfuegen('entscheidungen', e, ['id', 'user_id'], {
          user_id: k.userId,
          person_id: person(e.person_id),
          gespraech_id: e.gespraech_id == null ? null : (gespraeche.get(Number(e.gespraech_id)) ?? null),
          aufgabe_id: aufgabe(e.aufgabe_id),
          ersetzt_durch: null,
        }),
      );
    const ersetztDurch = db.prepare('UPDATE entscheidungen SET ersetzt_durch = ? WHERE id = ?');
    for (const e of inhalt.entscheidungen ?? []) {
      const id = entscheidungen.get(Number(e.id));
      const neu = e.ersetzt_durch == null ? null : (entscheidungen.get(Number(e.ersetzt_durch)) ?? null);
      if (id == null) continue;
      if (neu != null) ersetztDurch.run(neu, id);
      // fehlt die neuere Entscheidung, gilt die alte wieder
      else if (e.status === 'ersetzt') db.prepare("UPDATE entscheidungen SET status = 'gueltig' WHERE id = ?").run(id);
    }
    const folge = db.prepare('INSERT OR IGNORE INTO entscheidung_aufgaben(entscheidung_id, task_id) VALUES (?, ?)');
    for (const z of inhalt.entscheidung_aufgaben ?? []) {
      const e = entscheidungen.get(Number(z.entscheidung_id));
      const t = aufgabe(z.task_id);
      if (e != null && t != null) folge.run(e, t);
    }
    const setze = db.prepare('INSERT INTO settings(user_id, key, value) VALUES (?, ?, ?)');
    for (const s of inhalt.einstellungen) if (typeof s.key === 'string' && typeof s.value === 'string') setze.run(k.userId, s.key, s.value);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    if (err instanceof Fehler) throw err;
    throw new Fehler(400, `Sicherung konnte nicht eingespielt werden: ${(err as Error).message}`);
  }
  return { benutzer: kopf.benutzer, erstellt: kopf.erstellt, anzahl: zaehle(inhalt), aktuell: vorher };
}
