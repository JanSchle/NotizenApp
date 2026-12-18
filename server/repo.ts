// Datenzugriff für Aufgaben, Personen, Verlaufseinträge und Einstellungen.
// Jede Funktion arbeitet im Kontext genau eines Benutzers; Inhaltsfelder werden
// mit dessen Datenschlüssel verschlüsselt gespeichert (siehe crypto.ts).

import type { DB } from './db.ts';
import type { Aufgabe, AufgabeEingabe, Beziehung, Eintrag, Person, RollenDef, Status } from '../shared/types.ts';
import { BEZIEHUNGEN, MAPPEN, MAX_ABHAENGIGKEITEN, MAX_MITGLIEDER, MAX_PERSONEN_JE_AUFGABE, MAX_ROLLEN, STANDARD_ROLLEN } from '../shared/types.ts';
import { naechstesDatum, pruefeWiederholung, wiederholungText, type Wiederholung } from '../shared/wiederholung.ts';
import { isoTag } from '../shared/dates.ts';
import { nachhakDatum, pruefeNachhakTage } from '../shared/nachhakfrist.ts';
import { abgeschlossen, blockiertDurch, pruefeAbhaengigkeiten, pruefeParent } from '../shared/struktur.ts';
import { entschluessele, verschluessele } from './crypto.ts';
// Zuweisungen an Kollegen: der Abgleich hängt an den Änderungen hier, damit er für Oberfläche, REST und MCP gleich greift.
// (Gegenseitiger Import: zuweisung.ts nutzt repo.ts; beide verwenden die Funktionen des anderen erst beim Aufruf.)
import * as zuweisung from './zuweisung.ts';

export class Fehler extends Error {
  status: number;
  constructor(status: number, nachricht: string) {
    super(nachricht);
    this.status = status;
  }
}

/** Benutzerkontext: Datenbank, Benutzer-ID und entpackter Datenschlüssel. */
export interface Kontext {
  db: DB;
  userId: number;
  schluessel: Buffer;
  /** Vertrauliche Aufgaben verdecken und vor Änderungen schützen (API-Token ohne Recht „vertraulich“). */
  verdecken?: boolean;
  /** Zugriff über API-Token: Quelle neuer Aufgaben und Verlaufseinträge, Name für das Protokoll. */
  zugang?: { quelle: 'api' | 'mcp'; name: string };
  /** Hauptschlüssel (aus auth.kontext): nötig, um bei Zuweisungen das Konto des Kollegen zu öffnen. */
  haupt?: Buffer;
  /** Abgleich einer Zuweisung läuft: diese Zuweisung nicht zurückspiegeln (keine Schleifen). */
  ausZuweisung?: number;
  /** Tiefe verketteter Zuweisungen (A → B → C), begrenzt den Abgleich. */
  zuweisungTiefe?: number;
}

const KEIN_ZUGRIFF = 'Vertrauliche Aufgabe: Dieser API-Zugang hat kein Recht „vertraulich“';

const jetzt = () => new Date().toISOString();
const DATUM = /^\d{4}-\d{2}-\d{2}$/;

const enc = (k: Kontext, feld: string, wert: string) => verschluessele(k.schluessel, wert, `${feld}:${k.userId}`);
const dec = (k: Kontext, feld: string, wert: string) => entschluessele(k.schluessel, wert, `${feld}:${k.userId}`);

// ---------- Personen ----------

interface PersonRow {
  id: number;
  name: string;
  kuerzel: string;
  bereich: string;
  beziehung: Beziehung;
  aktiv: number;
  benutzer_id: number | null;
  /** Anzeigename (sonst Benutzername) des verknüpften App-Benutzers */
  b_name: string | null;
  b_zuweisbar: number | null;
  mitglieder: string | null;
  anrede: 'du' | 'sie';
  nachhak_tage: number | null;
}

function leseMitglieder(roh: string | null): number[] {
  try {
    const x = JSON.parse(roh ?? '[]');
    return Array.isArray(x) ? x.filter((v): v is number => Number.isInteger(v)) : [];
  } catch {
    return [];
  }
}

const zuPerson = (k: Kontext, r: PersonRow): Person => ({
  id: r.id,
  name: dec(k, 'persons.name', r.name),
  kuerzel: dec(k, 'persons.kuerzel', r.kuerzel),
  bereich: dec(k, 'persons.bereich', r.bereich),
  beziehung: r.beziehung,
  aktiv: r.aktiv === 1,
  benutzer_id: r.benutzer_id ?? null,
  mitglieder: leseMitglieder(r.mitglieder),
  anrede: r.anrede ?? 'du',
  nachhak_tage: r.nachhak_tage ?? null,
  ...(r.benutzer_id != null ? { benutzer_name: r.b_name ?? null, zuweisbar: r.b_zuweisbar === 1 } : {}),
});

// Verknüpfter App-Benutzer: nur Anzeigename und ob er gerade Zuweisungen empfängt, nichts weiter aus dem fremden Konto
const P_SPALTEN = `p.id, p.name, p.kuerzel, p.bereich, p.beziehung, p.aktiv, p.benutzer_id, p.mitglieder, p.anrede,
  CASE WHEN u.id IS NULL THEN NULL WHEN u.anzeigename != '' THEN u.anzeigename ELSE u.benutzername END AS b_name,
  CASE WHEN u.id IS NULL THEN NULL WHEN u.empfangen = 1 AND u.aktiv = 1 AND u.password_hash != '' THEN 1 ELSE 0 END AS b_zuweisbar`;
const P_VON = 'persons p LEFT JOIN users u ON u.id = p.benutzer_id';

/** Gibt es die Spalte persons.nachhak_tage (Migration 16)? Ältere Stände nur in Migrationstests; je Datenbank gemerkt. */
const mitFristSpalte = new WeakMap<DB, boolean>();
function hatFristSpalte(db: DB): boolean {
  let da = mitFristSpalte.get(db);
  if (da === undefined) {
    da = (db.prepare('PRAGMA table_info(persons)').all() as { name: string }[]).some((s) => s.name === 'nachhak_tage');
    mitFristSpalte.set(db, da);
  }
  return da;
}
const pSpalten = (db: DB) => `${P_SPALTEN}, ${hatFristSpalte(db) ? 'p.nachhak_tage' : 'NULL AS nachhak_tage'}`;

export function listePersonen(k: Kontext): Person[] {
  return (k.db.prepare(`SELECT ${pSpalten(k.db)} FROM ${P_VON} WHERE p.user_id = ?`).all(k.userId) as unknown as PersonRow[])
    .map((r) => zuPerson(k, r))
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.name.localeCompare(b.name, 'de'));
}

export function holePerson(k: Kontext, id: number): Person {
  const r = k.db.prepare(`SELECT ${pSpalten(k.db)} FROM ${P_VON} WHERE p.id = ? AND p.user_id = ?`).get(id, k.userId) as PersonRow | undefined;
  if (!r) throw new Fehler(404, 'Person nicht gefunden');
  return zuPerson(k, r);
}

const BEZ: Beziehung[] = ['mitarbeiter', 'chef', 'kollege', 'kunde', 'privat', 'sonstige'];

function pruefePerson(p: Partial<Person>, neu: boolean): void {
  if (neu || p.name !== undefined) {
    if (typeof p.name !== 'string' || !p.name.trim()) throw new Fehler(400, 'Name fehlt');
    if (p.name.length > 100) throw new Fehler(400, 'Name zu lang');
  }
  if (p.beziehung !== undefined && !BEZ.includes(p.beziehung)) throw new Fehler(400, 'Ungültige Beziehung');
  for (const f of ['kuerzel', 'bereich'] as const) {
    if (p[f] !== undefined && (typeof p[f] !== 'string' || p[f]!.length > 100)) throw new Fehler(400, `Ungültiges Feld ${f}`);
  }
  if (p.anrede !== undefined && p.anrede !== 'du' && p.anrede !== 'sie') throw new Fehler(400, 'anrede: du oder sie');
  if (p.nachhak_tage !== undefined) nachhakTageSpalte(p.nachhak_tage);
}

/** Übliche Nachhakfrist (Werktage 1–60) oder null für den Standard; 400 bei ungültigem Wert. */
function nachhakTageSpalte(v: unknown): number | null {
  try {
    return pruefeNachhakTage(v);
  } catch (err) {
    throw new Fehler(400, (err as Error).message);
  }
}

/** Mitglieder einer Runde: nur eigene Personen, keine Runden in Runden, nicht sich selbst. JSON oder null. */
function mitgliederSpalte(k: Kontext, v: unknown, selbst: number | null): string | null {
  if (v === null) return null;
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || !Number.isInteger(x))) throw new Fehler(400, 'mitglieder: Liste von Personen-Ids');
  const liste = [...new Set(v as number[])];
  if (liste.length > MAX_MITGLIEDER) throw new Fehler(400, `Höchstens ${MAX_MITGLIEDER} Mitglieder je Runde`);
  if (!liste.length) return null;
  const eigene = new Map(
    (k.db.prepare('SELECT id, mitglieder FROM persons WHERE user_id = ?').all(k.userId) as unknown as { id: number; mitglieder: string | null }[]).map((r) => [
      r.id,
      leseMitglieder(r.mitglieder).length > 0,
    ]),
  );
  for (const m of liste) {
    if (m === selbst) throw new Fehler(400, 'Eine Runde kann nicht Mitglied von sich selbst sein');
    if (!eigene.has(m)) throw new Fehler(400, `Unbekannte Person ${m} in mitglieder`);
    if (eigene.get(m)) throw new Fehler(400, 'Runden können keine anderen Runden enthalten');
  }
  return JSON.stringify(liste);
}

export function erstellePerson(k: Kontext, p: Partial<Person>): Person {
  pruefePerson(p, true);
  const benutzer = p.benutzer_id !== undefined ? zuweisung.pruefeVerknuepfung(k, p.benutzer_id, null) : null;
  const r = k.db
    .prepare(
      'INSERT INTO persons(user_id, name, kuerzel, bereich, beziehung, benutzer_id, mitglieder, anrede) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    )
    .get(
      k.userId,
      enc(k, 'persons.name', p.name!.trim()),
      enc(k, 'persons.kuerzel', (p.kuerzel ?? '').trim()),
      enc(k, 'persons.bereich', (p.bereich ?? '').trim()),
      p.beziehung ?? 'sonstige',
      benutzer,
      p.mitglieder !== undefined ? mitgliederSpalte(k, p.mitglieder, null) : null,
      p.anrede ?? 'du',
    ) as { id: number };
  // übliche Nachhakfrist (Standard NULL)
  const frist = p.nachhak_tage !== undefined ? nachhakTageSpalte(p.nachhak_tage) : null;
  if (frist !== null) k.db.prepare('UPDATE persons SET nachhak_tage = ? WHERE id = ? AND user_id = ?').run(frist, r.id, k.userId);
  return holePerson(k, r.id);
}

export function aenderePerson(k: Kontext, id: number, p: Partial<Person>): Person {
  holePerson(k, id);
  pruefePerson(p, false);
  const felder: string[] = [];
  const werte: (string | number | null)[] = [];
  // Verknüpfung mit einem App-Benutzer: nur auffindbare Kollegen (Einwilligung), null löst sie
  if (p.benutzer_id !== undefined) {
    felder.push('benutzer_id = ?');
    werte.push(zuweisung.pruefeVerknuepfung(k, p.benutzer_id, id));
  }
  for (const f of ['name', 'kuerzel', 'bereich'] as const) {
    if (p[f] !== undefined) {
      felder.push(`${f} = ?`);
      werte.push(enc(k, `persons.${f}`, String(p[f]).trim()));
    }
  }
  if (p.beziehung !== undefined) {
    felder.push('beziehung = ?');
    werte.push(p.beziehung);
  }
  if (p.aktiv !== undefined) {
    felder.push('aktiv = ?');
    werte.push(p.aktiv ? 1 : 0);
    // Löschfrist der Personalakte zählt ab dem Inaktiv-Setzen (Datenschutz); Reaktivieren hebt sie auf
    felder.push('inaktiv_seit = CASE WHEN ? = 1 THEN NULL ELSE coalesce(inaktiv_seit, ?) END');
    werte.push(p.aktiv ? 1 : 0, jetzt().slice(0, 10));
  }
  if (p.mitglieder !== undefined) {
    const spalte = mitgliederSpalte(k, p.mitglieder, id);
    // eine Person, die selbst Mitglied einer Runde ist, kann keine Runde werden
    if (spalte) {
      const andere = k.db.prepare('SELECT mitglieder FROM persons WHERE user_id = ? AND id != ?').all(k.userId, id) as unknown as {
        mitglieder: string | null;
      }[];
      if (andere.some((r) => leseMitglieder(r.mitglieder).includes(id)))
        throw new Fehler(400, 'Diese Person ist Mitglied einer Runde und kann selbst keine Runde sein');
    }
    felder.push('mitglieder = ?');
    werte.push(spalte);
  }
  if (p.anrede !== undefined) {
    felder.push('anrede = ?');
    werte.push(p.anrede);
  }
  if (p.nachhak_tage !== undefined) {
    felder.push('nachhak_tage = ?');
    werte.push(nachhakTageSpalte(p.nachhak_tage));
  }
  if (felder.length) k.db.prepare(`UPDATE persons SET ${felder.join(', ')} WHERE id = ? AND user_id = ?`).run(...werte, id, k.userId);
  return holePerson(k, id);
}

// ---------- Aufgaben ----------

interface TaskRow extends Omit<Aufgabe, 'vertraulich' | 'tags' | 'personen' | 'haengt_von' | 'wiederholung'> {
  vertraulich: number;
  tags: string;
  wiederholung: string | null;
}

function leseWiederholung(roh: string | null): Wiederholung | null {
  if (!roh) return null;
  try {
    return pruefeWiederholung(JSON.parse(roh));
  } catch {
    return null;
  }
}

const SPALTEN = `id, titel, notiz, rolle, art, status, prio, faellig, person_id, wartet_auf_id, parent_id, nachhaken, delegiert_at,
  termin, termin_datum, vertraulich, fokus, tags, quelle, created_at, updated_at, erledigt_at,
  wiederholung, serie_id, ruhe_bis, mappe, nachgehakt_at, nachgehakt_n, gemeldet_at, gemeldet_person`;

/** Verknüpfungen einer Aufgabe (nur Ids, nichts Verschlüsseltes). */
interface Links {
  personen: number[];
  haengt_von: number[];
}

const zuAufgabe = (k: Kontext, r: TaskRow, l: Links): Aufgabe => {
  // person_id ist immer die erste Person; ältere Bestände ohne Eintrag in task_personen bekommen sie hier
  const personen = r.person_id == null ? l.personen : [r.person_id, ...l.personen.filter((p) => p !== r.person_id)];
  const basis = {
    ...r,
    person_id: personen[0] ?? null,
    personen,
    haengt_von: l.haengt_von,
    parent_id: r.parent_id ?? null,
    wiederholung: leseWiederholung(r.wiederholung),
    serie_id: r.serie_id ?? null,
    ruhe_bis: r.ruhe_bis ?? null,
    mappe: r.mappe ?? null,
    nachgehakt_at: r.nachgehakt_at ?? null,
    nachgehakt_n: r.nachgehakt_n ?? 0,
    gemeldet_at: r.gemeldet_at ?? null,
    gemeldet_person: r.gemeldet_person ?? null,
  };
  return k.verdecken && r.vertraulich === 1
    ? // wie in der Oberfläche: Titel „Vertraulich“, Inhalte werden gar nicht erst entschlüsselt
      { ...basis, titel: 'Vertraulich', notiz: '', termin: '', vertraulich: true, tags: [], verdeckt: true }
    : {
        ...basis,
        titel: dec(k, 'tasks.titel', r.titel),
        notiz: dec(k, 'tasks.notiz', r.notiz),
        termin: dec(k, 'tasks.termin', r.termin),
        vertraulich: r.vertraulich === 1,
        tags: JSON.parse(dec(k, 'tasks.tags', r.tags)) as string[],
      };
};

/** Liest Personen und Abhängigkeiten aller Aufgaben des Benutzers (je Tabelle eine Abfrage) oder nur einer Aufgabe. */
function leseLinks(k: Kontext, taskId?: number): (id: number) => Links {
  const nur = taskId !== undefined ? ' AND x.task_id = ?' : '';
  const werte = taskId !== undefined ? [k.userId, taskId] : [k.userId];
  const personen = new Map<number, number[]>();
  for (const r of k.db
    .prepare(`SELECT x.task_id, x.person_id FROM task_personen x JOIN tasks t ON t.id = x.task_id WHERE t.user_id = ?${nur} ORDER BY x.task_id, x.pos, x.rowid`)
    .all(...werte) as unknown as { task_id: number; person_id: number }[])
    personen.set(r.task_id, [...(personen.get(r.task_id) ?? []), r.person_id]);
  const abh = new Map<number, number[]>();
  for (const r of k.db
    .prepare(
      `SELECT x.task_id, x.haengt_von_id FROM task_abhaengigkeiten x JOIN tasks t ON t.id = x.task_id WHERE t.user_id = ?${nur} ORDER BY x.task_id, x.rowid`,
    )
    .all(...werte) as unknown as { task_id: number; haengt_von_id: number }[])
    abh.set(r.task_id, [...(abh.get(r.task_id) ?? []), r.haengt_von_id]);
  return (id) => ({ personen: personen.get(id) ?? [], haengt_von: abh.get(id) ?? [] });
}

/** Aufbau aller Aufgaben des Benutzers ohne Inhalte (nichts wird entschlüsselt): für Prüfungen und Auswertungen. */
export interface Knoten {
  id: number;
  status: Status;
  rolle: string;
  vertraulich: boolean;
  parent_id: number | null;
  haengt_von: number[];
  erledigt_at: string | null;
}

export function strukturKnoten(k: Kontext): Knoten[] {
  const links = leseLinks(k);
  return (
    k.db.prepare('SELECT id, status, rolle, vertraulich, parent_id, erledigt_at FROM tasks WHERE user_id = ? ORDER BY id').all(k.userId) as unknown as (Omit<
      Knoten,
      'vertraulich' | 'haengt_von'
    > & { vertraulich: number })[]
  ).map((r) => ({ ...r, vertraulich: r.vertraulich === 1, parent_id: r.parent_id ?? null, haengt_von: links(r.id).haengt_von }));
}

/** Führt fn in einer Transaktion aus (oder in der bereits laufenden). */
export function transaktion<T>(db: DB, fn: () => T): T {
  if (db.isTransaction) return fn();
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Wirft 403, wenn der Kontext vertrauliche Aufgaben verdeckt und die Aufgabe vertraulich ist. */
function pruefeVertraulich(k: Kontext, a: Aufgabe): void {
  if (k.verdecken && a.vertraulich) throw new Fehler(403, KEIN_ZUGRIFF);
}

export interface Filter {
  status?: 'aktiv' | 'alle' | Status;
  seit?: string; // geändert/erstellt seit (ISO-Zeitpunkt)
}

export function listeAufgaben(k: Kontext, f: Filter = {}): Aufgabe[] {
  const status = f.status ?? 'aktiv';
  let where = 'user_id = ?';
  const werte: (string | number)[] = [k.userId];
  if (status === 'aktiv') where += " AND status IN ('offen','wartet')";
  else if (status !== 'alle') {
    where += ' AND status = ?';
    werte.push(status);
  }
  if (f.seit) {
    where += ' AND (updated_at >= ? OR created_at >= ?)';
    werte.push(f.seit, f.seit);
  }
  const rows = k.db.prepare(`SELECT ${SPALTEN} FROM tasks WHERE ${where} ORDER BY id`).all(...werte) as unknown as TaskRow[];
  const links = rows.length ? leseLinks(k) : () => ({ personen: [], haengt_von: [] });
  const zw = rows.length ? zuweisung.infos(k) : new Map();
  return rows.map((r) => mitZuweisung(zuAufgabe(k, r, links(r.id)), zw));
}

export function holeAufgabe(k: Kontext, id: number): Aufgabe {
  const r = k.db.prepare(`SELECT ${SPALTEN} FROM tasks WHERE id = ? AND user_id = ?`).get(id, k.userId) as TaskRow | undefined;
  if (!r) throw new Fehler(404, 'Aufgabe nicht gefunden');
  return mitZuweisung(zuAufgabe(k, r, leseLinks(k, id)(id)), zuweisung.infos(k, id));
}

/** Hängt die Zuweisungs-Info an (nur wenn es eine gibt, sonst bleibt das Feld weg). */
function mitZuweisung(a: Aufgabe, zw: Map<number, NonNullable<Aufgabe['zuweisung']>>): Aufgabe {
  const z = zw.get(a.id);
  return z ? { ...a, zuweisung: z } : a;
}

/** Prüft und normalisiert Eingaben; liefert Spalte → Wert (Inhalte bereits verschlüsselt). */
function spaltenAus(k: Kontext, e: AufgabeEingabe, neu: boolean): Record<string, string | number | null> {
  const s: Record<string, string | number | null> = {};
  const datum = (feld: string, v: unknown) => {
    if (v === null || v === '') return null;
    if (typeof v !== 'string' || !DATUM.test(v)) throw new Fehler(400, `Ungültiges Datum in ${feld}`);
    return v;
  };
  const text = (feld: string, v: unknown, max: number) => {
    if (typeof v !== 'string') throw new Fehler(400, `Ungültiges Feld ${feld}`);
    if (v.length > max) throw new Fehler(400, `${feld} ist zu lang`);
    return v;
  };
  const personId = (feld: string, v: unknown) => {
    if (v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v)) throw new Fehler(400, `Ungültige Person in ${feld}`);
    holePerson(k, v); // nur eigene Personen (404 wie bisher)
    return v;
  };

  if (neu || e.titel !== undefined) {
    const t = text('titel', e.titel ?? '', 500).trim();
    if (!t) throw new Fehler(400, 'Titel fehlt');
    s.titel = enc(k, 'tasks.titel', t);
  }
  if (neu || e.rolle !== undefined) {
    if (typeof e.rolle !== 'string' || !rollen(k).some((r) => r.code === e.rolle)) throw new Fehler(400, 'Rolle fehlt oder ist ungültig');
    s.rolle = e.rolle!;
  }
  if (e.notiz !== undefined) s.notiz = enc(k, 'tasks.notiz', text('notiz', e.notiz, 20000));
  else if (neu) s.notiz = enc(k, 'tasks.notiz', '');
  if (e.termin !== undefined) s.termin = enc(k, 'tasks.termin', text('termin', e.termin, 200));
  else if (neu) s.termin = enc(k, 'tasks.termin', '');
  if (e.art !== undefined) {
    if (e.art !== 'aufgabe' && e.art !== 'thema') throw new Fehler(400, 'Ungültige Art');
    s.art = e.art;
  }
  if (e.status !== undefined) {
    if (!['offen', 'wartet', 'erledigt', 'verworfen'].includes(e.status)) throw new Fehler(400, 'Ungültiger Status');
    s.status = e.status;
  }
  if (e.prio !== undefined) {
    if (![0, 1, 2].includes(e.prio)) throw new Fehler(400, 'Ungültige Priorität');
    s.prio = e.prio;
  }
  if (e.faellig !== undefined) s.faellig = datum('faellig', e.faellig);
  if (e.nachhaken !== undefined) s.nachhaken = datum('nachhaken', e.nachhaken);
  if (e.termin_datum !== undefined) s.termin_datum = datum('termin_datum', e.termin_datum);
  if (e.fokus !== undefined) s.fokus = datum('fokus', e.fokus);
  if (e.ruhe_bis !== undefined) s.ruhe_bis = datum('ruhe_bis', e.ruhe_bis);
  if (e.wiederholung !== undefined) {
    if (e.wiederholung === null) s.wiederholung = null;
    else {
      try {
        s.wiederholung = JSON.stringify(pruefeWiederholung(e.wiederholung));
      } catch (err) {
        throw new Fehler(400, (err as Error).message);
      }
    }
  }
  if (e.mappe !== undefined) {
    if (e.mappe !== null && !Object.hasOwn(MAPPEN, e.mappe)) throw new Fehler(400, `mappe: ${Object.keys(MAPPEN).join(', ')} oder null`);
    s.mappe = e.mappe;
  }
  if (e.person_id !== undefined) s.person_id = personId('person_id', e.person_id);
  if (e.wartet_auf_id !== undefined) s.wartet_auf_id = personId('wartet_auf_id', e.wartet_auf_id);
  if (e.vertraulich !== undefined) s.vertraulich = e.vertraulich ? 1 : 0;
  if (e.tags !== undefined) {
    if (!Array.isArray(e.tags) || e.tags.some((t) => typeof t !== 'string' || t.length > 50) || e.tags.length > 20)
      throw new Fehler(400, 'Ungültige Tags');
    s.tags = enc(k, 'tasks.tags', JSON.stringify([...new Set(e.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))]));
  } else if (neu) s.tags = enc(k, 'tasks.tags', '[]');
  if (e.quelle !== undefined) {
    if (!['manuell', 'scan', 'offline', 'api', 'mcp', 'zuweisung'].includes(e.quelle)) throw new Fehler(400, 'Ungültige Quelle');
    s.quelle = e.quelle;
  }
  return s;
}

/** Neue Personen- und Abhängigkeitslisten (undefined = unverändert). */
interface NeueLinks {
  personen?: number[];
  haengt_von?: number[];
}

function idListe(feld: string, v: unknown, max: number, was: string): number[] {
  if (v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== 'number' || !Number.isInteger(x))) throw new Fehler(400, `${feld}: Liste von Ids erwartet`);
  const liste = [...new Set(v as number[])];
  if (liste.length > max) throw new Fehler(400, `Höchstens ${max} ${was} je Aufgabe`);
  return liste;
}

/**
 * Prüft Personen, Eltern-Aufgabe und Abhängigkeiten. Setzt person_id und parent_id in `s`
 * und liefert die neuen Listen. `personen` ersetzt die Liste vollständig; kommt nur `person_id`
 * (ältere Clients), wird nur die Hauptperson ersetzt und die übrigen bleiben.
 */
function linksAus(
  k: Kontext,
  e: AufgabeEingabe,
  s: Record<string, string | number | null>,
  id: number | null,
  alt: Aufgabe | null,
  knoten: () => Knoten[],
): NeueLinks {
  const l: NeueLinks = {};
  if (e.personen !== undefined) {
    const liste = idListe('personen', e.personen, MAX_PERSONEN_JE_AUFGABE, 'Personen');
    if (liste.length) {
      const eigene = new Set(
        (k.db.prepare('SELECT id FROM persons WHERE user_id = ?').all(k.userId) as unknown as { id: number }[]).map((r) => r.id),
      );
      const fremd = liste.find((p) => !eigene.has(p));
      if (fremd !== undefined) throw new Fehler(400, `Unbekannte Person ${fremd} in personen`);
    }
    l.personen = liste;
  } else if (s.person_id !== undefined) {
    const x = s.person_id as number | null;
    const rest = (alt?.personen ?? []).slice(1).filter((p) => p !== x);
    l.personen = x == null ? rest : [x, ...rest];
    if (l.personen.length > MAX_PERSONEN_JE_AUFGABE) throw new Fehler(400, `Höchstens ${MAX_PERSONEN_JE_AUFGABE} Personen je Aufgabe`);
  }
  if (l.personen) s.person_id = l.personen[0] ?? null;

  if (e.parent_id !== undefined) {
    const p = e.parent_id;
    if (p === null) s.parent_id = null;
    else {
      if (typeof p !== 'number' || !Number.isInteger(p)) throw new Fehler(400, 'Ungültige übergeordnete Aufgabe in parent_id');
      if (p !== alt?.parent_id) {
        const f = pruefeParent(id, p, knoten());
        if (f) throw new Fehler(400, f);
      }
      s.parent_id = p;
    }
  }

  if (e.haengt_von !== undefined) {
    const liste = idListe('haengt_von', e.haengt_von, MAX_ABHAENGIGKEITEN, 'Abhängigkeiten');
    const f = pruefeAbhaengigkeiten(id, liste, knoten());
    if (f) throw new Fehler(400, f);
    l.haengt_von = liste;
  }
  return l;
}

/** Schreibt die Verknüpfungstabellen einer Aufgabe. */
function speichereLinks(k: Kontext, id: number, l: NeueLinks, alt: Aufgabe | null): void {
  if (l.personen) {
    k.db.prepare('DELETE FROM task_personen WHERE task_id = ?').run(id);
    const ins = k.db.prepare('INSERT INTO task_personen(task_id, person_id, pos) VALUES (?, ?, ?)');
    l.personen.forEach((p, i) => ins.run(id, p, i));
  }
  if (l.haengt_von) {
    const vorher = alt?.haengt_von ?? [];
    const weg = k.db.prepare('DELETE FROM task_abhaengigkeiten WHERE task_id = ? AND haengt_von_id = ?');
    for (const v of vorher) if (!l.haengt_von.includes(v)) weg.run(id, v);
    const ins = k.db.prepare('INSERT OR IGNORE INTO task_abhaengigkeiten(task_id, haengt_von_id) VALUES (?, ?)');
    for (const v of l.haengt_von) if (!vorher.includes(v)) ins.run(id, v);
  }
}

/**
 * Titel einer anderen Aufgabe für einen Verlaufseintrag an `ziel`. Titel vertraulicher Aufgaben
 * landen nur im Verlauf ebenfalls vertraulicher Aufgaben.
 */
function titelFuer(k: Kontext, refId: number, ziel: { vertraulich: boolean }): string {
  const r = k.db.prepare('SELECT titel, vertraulich FROM tasks WHERE id = ? AND user_id = ?').get(refId, k.userId) as
    | { titel: string; vertraulich: number }
    | undefined;
  if (!r) return `#${refId}`;
  if (r.vertraulich === 1 && !ziel.vertraulich) return `vertrauliche Aufgabe #${refId}`;
  return `„${dec(k, 'tasks.titel', r.titel)}“`;
}

/**
 * Aktive Aufgaben, die von einer der Aufgaben `ids` abhängen und jetzt durch nichts mehr blockiert sind.
 */
export function freieNachfolger(k: Kontext, ids: number[]): number[] {
  if (!ids.length) return [];
  const knoten = strukturKnoten(k);
  const nachId = new Map(knoten.map((x) => [x.id, x]));
  return knoten
    .filter((x) => !abgeschlossen(x.status) && x.haengt_von.some((v) => ids.includes(v)) && blockiertDurch(x, nachId).length === 0)
    .map((x) => x.id);
}

/** Verlaufseintrag „Voraussetzung erledigt“ an allen Aufgaben, die durch `a` frei geworden sind. */
function meldeFreigaben(k: Kontext, a: Aufgabe): void {
  if (!k.db.prepare('SELECT 1 FROM task_abhaengigkeiten WHERE haengt_von_id = ? LIMIT 1').get(a.id)) return; // niemand wartet darauf
  const frei = freieNachfolger(k, [a.id]);
  if (!frei.length) return;
  const quelle = k.zugang?.quelle ?? 'manuell';
  const n = jetzt();
  const vertr = new Map(
    (k.db.prepare('SELECT id, vertraulich FROM tasks WHERE user_id = ?').all(k.userId) as unknown as { id: number; vertraulich: number }[]).map((r) => [
      r.id,
      r.vertraulich === 1,
    ]),
  );
  for (const id of frei) {
    const was = a.status === 'verworfen' ? 'Voraussetzung erledigt (verworfen)' : 'Voraussetzung erledigt';
    const text = `${was}: ${titelFuer(k, a.id, { vertraulich: vertr.get(id) ?? false })}`;
    k.db.prepare('INSERT INTO entries(task_id, text, quelle) VALUES (?, ?, ?)').run(id, enc(k, 'entries.text', text), quelle);
    k.db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(n, id);
  }
}

/**
 * Neu delegiert (auch per REST ohne Nachhak-Datum) und noch kein Nachhak-Datum: übliche Frist der Person
 * (shared/nachhakfrist.ts). Ein ausdrückliches nachhaken (auch null) bleibt unangetastet.
 */
function nachhakVorgabe(k: Kontext, alt: Aufgabe | null, s: Record<string, string | number | null>, e: AufgabeEingabe): void {
  if (e.nachhaken !== undefined || alt?.nachhaken) return;
  const an = s.wartet_auf_id;
  if (typeof an !== 'number' || an === (alt?.wartet_auf_id ?? null)) return;
  if ((s.status ?? alt?.status ?? 'offen') !== 'wartet') return;
  s.nachhaken = nachhakDatum(holePerson(k, an), isoTag(new Date()));
}

/** Hält Status und Delegation stimmig. */
function abgleichen(alt: Aufgabe | null, s: Record<string, string | number | null>): void {
  const wartetAuf = s.wartet_auf_id !== undefined ? s.wartet_auf_id : (alt?.wartet_auf_id ?? null);
  const status = (s.status ?? alt?.status ?? 'offen') as Status;
  // Delegation gesetzt und Aufgabe aktiv → wartet; Delegation entfernt → offen
  if (s.wartet_auf_id !== undefined && s.status === undefined && (status === 'offen' || status === 'wartet')) {
    s.status = wartetAuf ? 'wartet' : 'offen';
  }
  if (s.status === 'wartet' && !wartetAuf) s.status = 'offen';
  if (s.status === 'offen' && wartetAuf) s.status = 'wartet';
  if (s.wartet_auf_id !== undefined && s.wartet_auf_id !== (alt?.wartet_auf_id ?? null)) {
    s.delegiert_at = s.wartet_auf_id ? jetzt() : null;
  }
  const neuerStatus = (s.status ?? status) as Status;
  // Abnahme: Abhaken, Verwerfen oder eine neue Delegation beenden die Meldung „erledigt gemeldet“
  if (alt?.gemeldet_at && ((s.status !== undefined && s.status !== alt.status) || (s.wartet_auf_id !== undefined && s.wartet_auf_id !== alt.wartet_auf_id))) {
    s.gemeldet_at = null;
    s.gemeldet_person = null;
  }
  if (s.status !== undefined) {
    const warErledigt = alt?.status === 'erledigt' || alt?.status === 'verworfen';
    const istErledigt = neuerStatus === 'erledigt' || neuerStatus === 'verworfen';
    if (istErledigt && !warErledigt) s.erledigt_at = jetzt();
    if (!istErledigt) s.erledigt_at = null;
  }
}

export function erstelleAufgabe(k: Kontext, e: AufgabeEingabe & { client_id?: string }): Aufgabe {
  // Idempotenz: Offline-Warteschlange sendet bei Wiederholung dieselbe client_id
  if (e.client_id !== undefined) {
    if (typeof e.client_id !== 'string' || !/^[\w-]{8,64}$/.test(e.client_id)) throw new Fehler(400, 'Ungültige client_id');
    const vorhanden = k.db.prepare('SELECT id FROM tasks WHERE client_id = ? AND user_id = ?').get(e.client_id, k.userId) as
      | { id: number }
      | undefined;
    if (vorhanden) return holeAufgabe(k, vorhanden.id);
  }
  let knotenCache: Knoten[] | null = null;
  const knoten = () => (knotenCache ??= strukturKnoten(k));
  // Unteraufgabe: Rolle und vertraulich ohne eigene Angabe von der Eltern-Aufgabe übernehmen
  if (typeof e.parent_id === 'number') {
    const eltern = knoten().find((x) => x.id === e.parent_id);
    if (!eltern) throw new Fehler(400, 'Übergeordnete Aufgabe nicht gefunden');
    e = { ...e, rolle: e.rolle ?? eltern.rolle, vertraulich: e.vertraulich ?? eltern.vertraulich };
  }
  const s = spaltenAus(k, e, true);
  const l = linksAus(k, e, s, null, null, knoten);
  if (k.zugang) s.quelle = k.zugang.quelle; // über API-Token angelegt
  if (e.client_id) s.client_id = e.client_id;
  abgleichen(null, s);
  if (s.wartet_auf_id && s.status === undefined) s.status = 'wartet';
  nachhakVorgabe(k, null, s, e);
  s.user_id = k.userId;
  // Zuweisen an einen Kollegen in der App: vorab prüfen (Verknüpfung, Einwilligung, Grenzen), damit nichts halb entsteht
  const zuweisen =
    e.zuweisen === true && zuweisung.pruefeZuweisen(k, null, (s.wartet_auf_id as number | null | undefined) ?? null, (s.status as Status | undefined) ?? 'offen');
  const spalten = Object.keys(s);
  const id = transaktion(k.db, () => {
    const r = k.db
      .prepare(`INSERT INTO tasks(${spalten.join(', ')}) VALUES (${spalten.map(() => '?').join(', ')}) RETURNING id`)
      .get(...Object.values(s)) as { id: number };
    speichereLinks(k, r.id, l, null);
    if (zuweisen) zuweisung.erstelle(k, r.id);
    return r.id;
  });
  return holeAufgabe(k, id);
}

const FELD_NAMEN: Record<string, string> = {
  titel: 'Titel',
  notiz: 'Notiz',
  rolle: 'Rolle',
  art: 'Art',
  status: 'Status',
  prio: 'Priorität',
  faellig: 'Fälligkeit',
  wartet_auf_id: 'Wartet auf',
  nachhaken: 'Nachhaken',
  termin: 'Termin',
  termin_datum: 'Termindatum',
  vertraulich: 'Vertraulich',
  fokus: 'Top 3',
  tags: 'Tags',
};
// Felder, deren neuer Wert im Protokoll stehen darf (keine Inhalte)
const WERT_ZEIGEN = new Set(['status', 'prio', 'faellig', 'nachhaken', 'rolle', 'fokus', 'termin_datum', 'art']);

export function aendereAufgabe(k: Kontext, id: number, e: AufgabeEingabe): Aufgabe {
  const alt = holeAufgabe(k, id);
  pruefeVertraulich(k, alt);
  const s = spaltenAus(k, e, false);
  let knotenCache: Knoten[] | null = null;
  const l = linksAus(k, e, s, id, alt, () => (knotenCache ??= strukturKnoten(k)));
  if (k.zugang) delete s.quelle; // über API-Token ändert sich die Herkunft einer Aufgabe nicht
  abgleichen(alt, s);
  nachhakVorgabe(k, alt, s, e);
  s.updated_at = jetzt();
  // Zuweisen an einen Kollegen in der App: vorab prüfen; false, wenn die Aufgabe schon bei ihm liegt
  const zuweisen =
    e.zuweisen === true &&
    zuweisung.pruefeZuweisen(
      k,
      id,
      s.wartet_auf_id !== undefined ? (s.wartet_auf_id as number | null) : alt.wartet_auf_id,
      (s.status as Status | undefined) ?? alt.status,
    );
  const spalten = Object.keys(s);
  return transaktion(k.db, () => {
    k.db.prepare(`UPDATE tasks SET ${spalten.map((x) => `${x} = ?`).join(', ')} WHERE id = ? AND user_id = ?`).run(...Object.values(s), id, k.userId);
    speichereLinks(k, id, l, alt);
    const neu = holeAufgabe(k, id);
    if (k.zugang) protokolliere(k, alt, neu);
    if (!abgeschlossen(alt.status) && abgeschlossen(neu.status)) meldeFreigaben(k, neu);
    // Wiederkehrend: beim Erledigen (nicht beim Verwerfen) die nächste Aufgabe der Serie anlegen
    if (!abgeschlossen(alt.status) && neu.status === 'erledigt' && neu.wiederholung) naechsteDerSerie(k, neu);
    // Abgleich mit dem Kollegen (zurückziehen, Status zurückmelden, Änderungen weiterreichen), danach neu zuweisen
    let geaendert = zuweisung.nachAenderung(k, alt, neu);
    // zuweisen: false zieht die Zuweisung zurück, die Delegation bleibt
    if (e.zuweisen === false) geaendert = zuweisung.zurueckziehen(k, id) || geaendert;
    if (zuweisen) zuweisung.erstelle(k, id);
    return geaendert || zuweisen ? holeAufgabe(k, id) : neu;
  });
}

/**
 * Legt die nächste Aufgabe einer Serie an: gleiche Inhalte, Personen, Delegation und Regel,
 * nächste Fälligkeit (Nachhaken um denselben Abstand verschoben). Unteraufgaben und
 * Abhängigkeiten werden nicht übernommen. Liefert die Id der neuen Aufgabe.
 */
export function naechsteDerSerie(k: Kontext, a: Aufgabe): number | null {
  const w = a.wiederholung!;
  // Wieder geöffnet und erneut erledigt: die Nachfolgerin gibt es schon, keine zweite anlegen
  const nachfolgerin = k.db
    .prepare("SELECT id FROM tasks WHERE user_id = ? AND serie_id = ? AND id > ? AND status IN ('offen','wartet') LIMIT 1")
    .get(k.userId, a.serie_id ?? a.id, a.id) as { id: number } | undefined;
  if (nachfolgerin) return null;
  const tag = isoTag(new Date()); // Ortszeit des Servers (Europe/Berlin), nicht UTC
  const basis = w.ab === 'erledigt' || !a.faellig ? tag : a.faellig;
  const faellig = naechstesDatum(w, basis, w.ab === 'erledigt' ? undefined : tag);
  const abstand = a.faellig && a.nachhaken ? Math.round((Date.parse(a.nachhaken) - Date.parse(a.faellig)) / 86400000) : null;
  const nachhaken =
    a.wartet_auf_id == null ? null : abstand != null ? new Date(Date.parse(faellig) + abstand * 86400000).toISOString().slice(0, 10) : faellig;
  const s: Record<string, string | number | null> = {
    user_id: k.userId,
    titel: enc(k, 'tasks.titel', a.titel),
    notiz: enc(k, 'tasks.notiz', a.notiz),
    termin: enc(k, 'tasks.termin', a.termin),
    tags: enc(k, 'tasks.tags', JSON.stringify(a.tags)),
    rolle: a.rolle,
    art: a.art,
    prio: a.prio,
    status: a.wartet_auf_id != null ? 'wartet' : 'offen',
    faellig,
    nachhaken,
    person_id: a.person_id,
    wartet_auf_id: a.wartet_auf_id,
    delegiert_at: a.wartet_auf_id != null ? jetzt() : null,
    parent_id: a.parent_id,
    vertraulich: a.vertraulich ? 1 : 0,
    mappe: a.mappe,
    quelle: a.quelle,
    wiederholung: JSON.stringify(w),
    serie_id: a.serie_id ?? a.id,
  };
  const spalten = Object.keys(s);
  const r = k.db
    .prepare(`INSERT INTO tasks(${spalten.join(', ')}) VALUES (${spalten.map(() => '?').join(', ')}) RETURNING id`)
    .get(...Object.values(s)) as { id: number };
  speichereLinks(k, r.id, { personen: a.personen }, null);
  const text = `Wiederkehrend (${wiederholungText(w)}): nächste Aufgabe angelegt, fällig ${faellig.split('-').reverse().join('.')}`;
  k.db.prepare('INSERT INTO entries(task_id, text, quelle) VALUES (?, ?, ?)').run(a.id, enc(k, 'entries.text', text), 'manuell');
  return r.id;
}

const gleicheMenge = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Schreibt Änderungen über API-Token in den Verlauf der Aufgabe (Quelle „api“ bzw. „mcp“). */
function protokolliere(k: Kontext, alt: Aufgabe, neu: Aufgabe): void {
  const teile: string[] = [];
  for (const [f, name] of Object.entries(FELD_NAMEN)) {
    const vorher = (alt as unknown as Record<string, unknown>)[f];
    const nachher = (neu as unknown as Record<string, unknown>)[f];
    if (JSON.stringify(vorher) === JSON.stringify(nachher)) continue;
    // Inhalte nur benennen, nicht wiederholen
    teile.push(WERT_ZEIGEN.has(f) ? `${name} → ${nachher ?? '–'}` : name);
  }
  // Verknüpfungen mit Namen statt Ids (der Verlauf ist verschlüsselt); eigener Trenner, weil Listen Kommas enthalten
  const bezuege: string[] = [];
  if (JSON.stringify(alt.personen) !== JSON.stringify(neu.personen)) {
    const namen = new Map(listePersonen(k).map((p) => [p.id, p.name]));
    bezuege.push(`Personen: ${neu.personen.map((p) => namen.get(p) ?? `#${p}`).join(', ') || 'keine'}`);
  }
  if (alt.parent_id !== neu.parent_id) bezuege.push(`Unteraufgabe von: ${neu.parent_id != null ? titelFuer(k, neu.parent_id, neu) : '–'}`);
  if (!gleicheMenge(alt.haengt_von, neu.haengt_von))
    bezuege.push(`Hängt ab von: ${neu.haengt_von.map((v) => titelFuer(k, v, neu)).join(', ') || 'nichts mehr'}`);
  if (!teile.length && !bezuege.length) return;
  const { quelle, name } = k.zugang!;
  const text = `Geändert über ${quelle.toUpperCase()} (${name}): ${[teile.join(', '), ...bezuege].filter(Boolean).join('; ')}`;
  k.db.prepare('INSERT INTO entries(task_id, text, quelle) VALUES (?, ?, ?)').run(neu.id, enc(k, 'entries.text', text), quelle);
}

export function loescheAufgabe(k: Kontext, id: number): void {
  const a = holeAufgabe(k, id);
  pruefeVertraulich(k, a);
  transaktion(k.db, () => {
    zuweisung.vorLoeschen(k, a); // Zuweisung zurückziehen bzw. dem Absender melden
    k.db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(id, k.userId);
  });
}

// ---------- Verlauf ----------

export function listeEintraege(k: Kontext, taskId: number): Eintrag[] {
  pruefeVertraulich(k, holeAufgabe(k, taskId));
  return (
    k.db
      .prepare('SELECT id, task_id, text, quelle, created_at FROM entries WHERE task_id = ? ORDER BY created_at DESC, id DESC')
      .all(taskId) as unknown as Eintrag[]
  ).map((e) => ({ ...e, text: dec(k, 'entries.text', e.text) }));
}

/**
 * Abnahme: Ein Mitarbeiter meldet die Aufgabe als erledigt. Status und Fälligkeit bleiben, die Aufgabe
 * wird nur markiert (gemeldet_at, gemeldet_person), bis der Benutzer sie abnimmt (erledigt) oder zurückgibt.
 */
export function meldeErledigt(k: Kontext, taskId: number, personId: number | null): Aufgabe {
  const jetztZeit = jetzt();
  k.db.prepare('UPDATE tasks SET gemeldet_at = ?, gemeldet_person = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(jetztZeit, personId, jetztZeit, taskId, k.userId);
  return holeAufgabe(k, taskId);
}

/** Abnahme: Meldung entfernen (beim Zurückgeben); Status bleibt. */
export function loescheMeldung(k: Kontext, taskId: number): void {
  k.db.prepare('UPDATE tasks SET gemeldet_at = NULL, gemeldet_person = NULL, updated_at = ? WHERE id = ? AND user_id = ?').run(jetzt(), taskId, k.userId);
}

export function erstelleEintrag(k: Kontext, taskId: number, text: unknown, quelle = k.zugang?.quelle ?? 'manuell'): Eintrag {
  pruefeVertraulich(k, holeAufgabe(k, taskId));
  if (typeof text !== 'string' || !text.trim()) throw new Fehler(400, 'Text fehlt');
  if (text.length > 20000) throw new Fehler(400, 'Text zu lang');
  return transaktion(k.db, () => {
    const r = k.db
      .prepare('INSERT INTO entries(task_id, text, quelle) VALUES (?, ?, ?) RETURNING id, task_id, text, quelle, created_at')
      .get(taskId, enc(k, 'entries.text', text.trim()), quelle) as unknown as Eintrag;
    k.db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(jetzt(), taskId);
    // eigene Einträge erscheinen beim Kollegen als „Name: Text“ (gespiegelte mit Quelle „zuweisung“ nicht zurück)
    zuweisung.nachEintrag(k, taskId, text.trim(), quelle);
    return { ...r, text: text.trim() };
  });
}

export function loescheEintrag(k: Kontext, id: number): void {
  if (k.verdecken) {
    const r = k.db
      .prepare('SELECT t.vertraulich FROM entries e JOIN tasks t ON t.id = e.task_id WHERE e.id = ? AND t.user_id = ?')
      .get(id, k.userId) as { vertraulich: number } | undefined;
    if (r?.vertraulich === 1) throw new Fehler(403, KEIN_ZUGRIFF);
  }
  // nur Einträge zu eigenen Aufgaben
  k.db.prepare('DELETE FROM entries WHERE id = ? AND task_id IN (SELECT id FROM tasks WHERE user_id = ?)').run(id, k.userId);
}

// ---------- Einstellungen je Benutzer ----------

export function einstellung(k: Kontext, key: string): string | null {
  const r = k.db.prepare('SELECT value FROM settings WHERE user_id = ? AND key = ?').get(k.userId, key) as { value: string } | undefined;
  return r ? dec(k, 'settings.value', r.value) : null;
}

export function setzeEinstellung(k: Kontext, key: string, value: string | null): void {
  if (value === null) k.db.prepare('DELETE FROM settings WHERE user_id = ? AND key = ?').run(k.userId, key);
  else
    k.db
      .prepare(
        'INSERT INTO settings(user_id, key, value) VALUES (?, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value',
      )
      .run(k.userId, key, enc(k, 'settings.value', value));
}

// ---------- Rollen je Benutzer ----------

const FARBE = /^#[0-9a-f]{6}$/i;

/** Prüft und normalisiert eine Rollenliste (auch für die Vorlage des Admins). */
export function pruefeRollen(liste: unknown): RollenDef[] {
  if (!Array.isArray(liste) || liste.length < 1 || liste.length > MAX_ROLLEN)
    throw new Fehler(400, `1 bis ${MAX_ROLLEN} Rollen angeben`);
  const codes = new Set<string>();
  return liste.map((r: any) => {
    if (!r || typeof r !== 'object') throw new Fehler(400, 'Ungültige Rolle');
    const code = String(r.code ?? '').toUpperCase();
    if (!/^[A-Z]$/.test(code)) throw new Fehler(400, 'Rollen-Buchstabe: genau ein Buchstabe A–Z');
    if (codes.has(code)) throw new Fehler(400, `Rollen-Buchstabe ${code} doppelt`);
    codes.add(code);
    const name = typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
    const kurz = typeof r.kurz === 'string' ? r.kurz.trim().slice(0, 20) : '';
    if (!name) throw new Fehler(400, `Rolle ${code}: Name fehlt`);
    const farbe = typeof r.farbe === 'string' && FARBE.test(r.farbe) ? r.farbe.toLowerCase() : '#6f6f6f';
    const beziehung = Array.isArray(r.beziehung) ? [...new Set(r.beziehung.filter((b: unknown) => typeof b === 'string' && b in BEZIEHUNGEN))] : [];
    return { code, name, kurz: kurz || name.slice(0, 20), farbe, beziehung: beziehung as Beziehung[] };
  });
}

/** Rollen des Benutzers; Konten aus der Zeit vor M1.7 haben die ursprünglichen fünf. */
export function rollen(k: Kontext): RollenDef[] {
  const roh = einstellung(k, 'rollen');
  if (!roh) return STANDARD_ROLLEN;
  try {
    return pruefeRollen(JSON.parse(roh));
  } catch {
    return STANDARD_ROLLEN;
  }
}

/**
 * Speichert die Rollen. Aufgaben mit einem Buchstaben, den es nicht mehr gibt, brauchen eine
 * Zuordnung in `ersatz` (alter Buchstabe → neuer), sonst wird abgelehnt.
 */
export function setzeRollen(k: Kontext, liste: unknown, ersatz: Record<string, string> = {}): RollenDef[] {
  const neu = pruefeRollen(liste);
  const codes = new Set(neu.map((r) => r.code));
  const benutzt = (k.db.prepare('SELECT rolle, count(*) n FROM tasks WHERE user_id = ? GROUP BY rolle').all(k.userId) as unknown as { rolle: string; n: number }[]);
  const fehlend = benutzt.filter((b) => !codes.has(b.rolle) && !(ersatz[b.rolle] && codes.has(ersatz[b.rolle])));
  if (fehlend.length)
    throw new Fehler(409, `Für ${fehlend.map((f) => `${f.rolle} (${f.n} Aufgaben)`).join(', ')} bitte eine neue Rolle wählen`);
  k.db.exec('BEGIN');
  try {
    for (const b of benutzt) {
      if (!codes.has(b.rolle)) k.db.prepare('UPDATE tasks SET rolle = ? WHERE user_id = ? AND rolle = ?').run(ersatz[b.rolle], k.userId, b.rolle);
    }
    setzeEinstellung(k, 'rollen', JSON.stringify(neu));
    k.db.exec('COMMIT');
  } catch (err) {
    k.db.exec('ROLLBACK');
    throw err;
  }
  return neu;
}

// ---------- Bestand nachträglich verschlüsseln ----------

/** Verschlüsselt Klartext-Felder aus der Zeit vor der Verschlüsselung (einmalig, idempotent). */
export function verschluesseleBestand(k: Kontext): number {
  let n = 0;
  const pruefe = (v: string) => !v.startsWith('v1:');
  const db = k.db;
  db.exec('BEGIN');
  try {
    for (const r of db.prepare('SELECT id, name, kuerzel, bereich FROM persons WHERE user_id = ?').all(k.userId) as unknown as PersonRow[]) {
      if ([r.name, r.kuerzel, r.bereich].some(pruefe)) {
        db.prepare('UPDATE persons SET name = ?, kuerzel = ?, bereich = ? WHERE id = ?').run(
          pruefe(r.name) ? enc(k, 'persons.name', r.name) : r.name,
          pruefe(r.kuerzel) ? enc(k, 'persons.kuerzel', r.kuerzel) : r.kuerzel,
          pruefe(r.bereich) ? enc(k, 'persons.bereich', r.bereich) : r.bereich,
          r.id,
        );
        n++;
      }
    }
    for (const r of db.prepare('SELECT id, titel, notiz, termin, tags FROM tasks WHERE user_id = ?').all(k.userId) as unknown as TaskRow[]) {
      if ([r.titel, r.notiz, r.termin, r.tags].some(pruefe)) {
        db.prepare('UPDATE tasks SET titel = ?, notiz = ?, termin = ?, tags = ? WHERE id = ?').run(
          pruefe(r.titel) ? enc(k, 'tasks.titel', r.titel) : r.titel,
          pruefe(r.notiz) ? enc(k, 'tasks.notiz', r.notiz) : r.notiz,
          pruefe(r.termin) ? enc(k, 'tasks.termin', r.termin) : r.termin,
          pruefe(r.tags) ? enc(k, 'tasks.tags', r.tags) : r.tags,
          r.id,
        );
        n++;
      }
    }
    for (const r of db
      .prepare('SELECT e.id, e.text FROM entries e JOIN tasks t ON t.id = e.task_id WHERE t.user_id = ?')
      .all(k.userId) as unknown as { id: number; text: string }[]) {
      if (pruefe(r.text)) {
        db.prepare('UPDATE entries SET text = ? WHERE id = ?').run(enc(k, 'entries.text', r.text), r.id);
        n++;
      }
    }
    for (const r of db.prepare('SELECT key, value FROM settings WHERE user_id = ?').all(k.userId) as unknown as { key: string; value: string }[]) {
      if (pruefe(r.value)) {
        db.prepare('UPDATE settings SET value = ? WHERE user_id = ? AND key = ?').run(enc(k, 'settings.value', r.value), k.userId, r.key);
        n++;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return n;
}
