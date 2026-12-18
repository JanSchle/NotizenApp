// Aufgaben an Kollegen in der App zuweisen (KONZEPT.md, Abschnitt 18).
//
// Ablauf: Der Absender delegiert eine Aufgabe an eine Person, die mit einem auffindbaren App-Benutzer
// verknüpft ist, und weist sie zu. Beim Empfänger entsteht eine offene Zuweisung; ihr Inhalt (Titel,
// Notiz, Fälligkeit, Absendername) ist mit dem Schlüssel des Empfängers verschlüsselt. Nimmt er an,
// bekommt er eine eigene Aufgabe in seinem System. Danach gleicht der Server beide Seiten ab:
// Status zurück zum Absender, Verlauf in beide Richtungen, Titel/Notiz/Fälligkeit vom Absender zum
// Empfänger, beim Absender der Fortschritt der Unteraufgaben (nur Zahlen).
//
// Grundsätze:
// - Ein Konto sieht vom anderen nur, was zur Zuweisung gehört: Anzeigename, die zugewiesenen Inhalte,
//   gespiegelte Verlaufseinträge und beim Absender die Zahl der Unteraufgaben, nie deren Titel.
// - Der Abgleich hängt an repo.ts (aendereAufgabe, loescheAufgabe, erstelleEintrag) und läuft in derselben
//   Transaktion wie die auslösende Änderung, also für Oberfläche, REST und MCP gleich.
// - Gespiegelte Einträge haben die Quelle „zuweisung“ und werden nicht zurückgespiegelt. Der Abgleich
//   einer Zuweisung löst sie selbst nicht erneut aus (Kontext.ausZuweisung); Ketten sind begrenzt.
// - Vertrauliche Aufgaben bleiben beim Empfänger vertraulich. Ihre Titel stehen in keiner Mail und in
//   keinem Verlaufseintrag einer nicht vertraulichen Aufgabe.
// - Die Mail an den Empfänger geht erst nach der Transaktion; Fehler werden nur protokolliert.

import type { DB } from './db.ts';
import type { Aufgabe, AufgabeEingabe, EingehendeZuweisung, Status, ZuweisungInfo, ZuweisungStatus } from '../shared/types.ts';
import { MAX_OFFENE_ZUWEISUNGEN, MAX_ZUWEISUNGEN_JE_STUNDE } from '../shared/types.ts';
import { abgeschlossen } from '../shared/struktur.ts';
import { entschluessele, verschluessele } from './crypto.ts';
import { kontext, leseEmail } from './auth.ts';
import * as repo from './repo.ts';
import { funktionAn } from './funktionen.ts';
import { Fehler, type Kontext } from './repo.ts';
import { mailBereit, sende, type Nachricht } from './mail.ts';
import { absatz, esc, F, karte, knopf, mailRahmen } from './mail-html.ts';

const jetzt = () => new Date().toISOString();
/** Die Verknüpfung besteht (offen oder beim Empfänger als Aufgabe). */
const LAUFEND: ZuweisungStatus[] = ['offen', 'angenommen', 'erledigt', 'verworfen'];
/** Beim Empfänger gibt es eine eigene Aufgabe dazu. */
const VERKNUEPFT: ZuweisungStatus[] = ['angenommen', 'erledigt', 'verworfen'];
/** Höchstens so viele verkettete Zuweisungen (A → B → C …) gleicht eine Änderung ab. */
const MAX_KETTE = 4;
const KEIN_ZUGRIFF = 'Vertrauliche Aufgabe: Dieser API-Zugang hat kein Recht „vertraulich“';

const inSql = (liste: readonly string[]) => liste.map((s) => `'${s}'`).join(', ');

interface ZRow {
  id: number;
  von_user: number;
  von_task: number | null;
  von_person: number | null;
  an_user: number;
  an_task: number | null;
  status: ZuweisungStatus;
  vertraulich: number;
  inhalt: string | null;
  grund: string | null;
  created_at: string;
  updated_at: string;
  angenommen_at: string | null;
}

/** Bis zur Annahme, mit dem Schlüssel des Empfängers verschlüsselt. */
interface Inhalt {
  titel: string;
  notiz: string;
  faellig: string | null;
  von_name: string;
}

const encInhalt = (kAn: Kontext, i: Inhalt) => verschluessele(kAn.schluessel, JSON.stringify(i), `zuweisungen.inhalt:${kAn.userId}`);
const decInhalt = (kAn: Kontext, wert: string): Inhalt => JSON.parse(entschluessele(kAn.schluessel, wert, `zuweisungen.inhalt:${kAn.userId}`));
const encGrund = (kVon: Kontext, t: string) => verschluessele(kVon.schluessel, t, `zuweisungen.grund:${kVon.userId}`);
const decGrund = (kVon: Kontext, wert: string) => entschluessele(kVon.schluessel, wert, `zuweisungen.grund:${kVon.userId}`);

// ---------- Hilfen ----------

/** Anzeigename eines Kontos, sonst der Benutzername. */
export function anzeigeName(db: DB, userId: number): string {
  const r = db.prepare('SELECT benutzername, anzeigename FROM users WHERE id = ?').get(userId) as { benutzername: string; anzeigename: string } | undefined;
  return r ? r.anzeigename || r.benutzername : 'Unbekannt';
}

/** Genitiv für „In Martinas App“ (Max → Max’). */
export function genitiv(name: string): string {
  return /[sßxz]$/i.test(name) ? `${name}’` : `${name}s`;
}

const aufzaehlung = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} und ${l[l.length - 1]}` : (l[0] ?? ''));

const zeile = (db: DB, id: number) => db.prepare('SELECT * FROM zuweisungen WHERE id = ?').get(id) as ZRow | undefined;

function setzeStatus(db: DB, id: number, status: ZuweisungStatus, extra: Record<string, string | number | null> = {}): void {
  const f: Record<string, string | number | null> = { status, updated_at: jetzt(), ...extra };
  db.prepare(`UPDATE zuweisungen SET ${Object.keys(f).map((x) => `${x} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(f), id);
}

/** Kontext eines anderen Kontos für den Abgleich: ohne Verdecken und API-Zugang, mit Schleifenschutz. */
function fremd(k: Kontext, userId: number, z: ZRow): Kontext {
  if (!k.haupt) throw new Fehler(500, 'Abgleich der Zuweisung nicht möglich (Hauptschlüssel fehlt)');
  return { ...kontext(k.db, k.haupt, userId), ausZuweisung: z.id, zuweisungTiefe: (k.zuweisungTiefe ?? 0) + 1 };
}

/** Eigener Kontext für Änderungen, die die Zuweisung selbst vornimmt (Quelle „zuweisung“, kein Zurückspiegeln). */
function intern(k: Kontext, z: ZRow): Kontext {
  return { db: k.db, userId: k.userId, schluessel: k.schluessel, haupt: k.haupt, ausZuweisung: z.id, zuweisungTiefe: k.zuweisungTiefe ?? 0 };
}

/** Kontext ohne Verdecken: interne Lesezugriffe brauchen die echten Inhalte. */
const roh = (k: Kontext): Kontext => (k.verdecken ? { ...k, verdecken: false } : k);

const aufgabeDa = (k: Kontext, id: number | null): id is number =>
  id != null && !!k.db.prepare('SELECT 1 FROM tasks WHERE id = ? AND user_id = ?').get(id, k.userId);

const istVertraulich = (db: DB, taskId: number) =>
  (db.prepare('SELECT vertraulich FROM tasks WHERE id = ?').get(taskId) as { vertraulich: number } | undefined)?.vertraulich === 1;

/** Verlaufseintrag mit Quelle „zuweisung“ (wird nicht gespiegelt). */
function eintrag(k: Kontext, taskId: number | null, text: string): void {
  if (!aufgabeDa(k, taskId)) return;
  repo.erstelleEintrag(k, taskId, text.slice(0, 20000), 'zuweisung');
}

/** Wie der Absender den Empfänger nennt: Name seiner Person, sonst der Anzeigename. */
function nameBeimAbsender(kVon: Kontext, z: ZRow): string {
  if (z.von_person != null) {
    try {
      return repo.holePerson(kVon, z.von_person).name;
    } catch {
      /* Person gibt es nicht mehr */
    }
  }
  return anzeigeName(kVon.db, z.an_user);
}

/** Wie der Empfänger den Absender nennt: Name seiner mit dem Absender verknüpften Person, sonst der Anzeigename. */
function nameBeimEmpfaenger(kAn: Kontext, vonUser: number): string {
  const p = verknuepftePerson(kAn, vonUser);
  if (p) {
    try {
      return repo.holePerson(kAn, p.id).name;
    } catch {
      /* weiter mit dem Anzeigenamen */
    }
  }
  return anzeigeName(kAn.db, vonUser);
}

function verknuepftePerson(k: Kontext, benutzerId: number): { id: number; beziehung: string } | undefined {
  return k.db
    .prepare('SELECT id, beziehung FROM persons WHERE user_id = ? AND benutzer_id = ? ORDER BY aktiv DESC, id LIMIT 1')
    .get(k.userId, benutzerId) as { id: number; beziehung: string } | undefined;
}

// ---------- Einwilligung, Verzeichnis, Verknüpfung ----------

/** Auffindbar: eingewilligt, aktiv, Passwort gesetzt und nicht man selbst. */
export function istAuffindbar(db: DB, benutzerId: number, fuer: number): boolean {
  if (benutzerId === fuer) return false;
  return !!db.prepare("SELECT 1 FROM users WHERE id = ? AND empfangen = 1 AND aktiv = 1 AND password_hash != ''").get(benutzerId);
}

export function zusammenarbeit(db: DB, userId: number): { empfangen: boolean; zuweisungMail: boolean } {
  const r = db.prepare('SELECT empfangen, zuweisung_mail FROM users WHERE id = ?').get(userId) as { empfangen: number; zuweisung_mail: number } | undefined;
  return { empfangen: r?.empfangen === 1, zuweisungMail: r?.zuweisung_mail === 1 };
}

export function setzeZusammenarbeit(db: DB, userId: number, teil: { empfangen?: boolean; zuweisungMail?: boolean }): void {
  if (teil.empfangen !== undefined) db.prepare('UPDATE users SET empfangen = ? WHERE id = ?').run(teil.empfangen ? 1 : 0, userId);
  if (teil.zuweisungMail !== undefined) db.prepare('UPDATE users SET zuweisung_mail = ? WHERE id = ?').run(teil.zuweisungMail ? 1 : 0, userId);
}

const normal = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Suche im Verzeichnis: nur auffindbare Kollegen, nach Anzeigename (bzw. Benutzername), mindestens 2 Zeichen, höchstens 10 Treffer. */
export function verzeichnis(k: Kontext, suche: unknown): { id: number; anzeigename: string }[] {
  if (typeof suche !== 'string') throw new Fehler(400, 'Suchtext fehlt (suche)');
  const q = normal(suche.trim());
  if (q.length < 2) throw new Fehler(400, 'Bitte mindestens 2 Zeichen eingeben');
  if (q.length > 80) throw new Fehler(400, 'Suchtext zu lang');
  const rows = k.db
    .prepare("SELECT id, benutzername, anzeigename FROM users WHERE empfangen = 1 AND aktiv = 1 AND password_hash != '' AND id != ?")
    .all(k.userId) as unknown as { id: number; benutzername: string; anzeigename: string }[];
  return rows
    .map((r) => ({ id: r.id, anzeigename: r.anzeigename || r.benutzername }))
    .filter((x) => normal(x.anzeigename).includes(q))
    .sort((a, b) => Number(!normal(a.anzeigename).startsWith(q)) - Number(!normal(b.anzeigename).startsWith(q)) || a.anzeigename.localeCompare(b.anzeigename, 'de'))
    .slice(0, 10);
}

/**
 * Prüft eine neue Verknüpfung Person → App-Benutzer (null löst sie). Nur auffindbare Kollegen;
 * je Konto höchstens eine Person je Kollege. Eine unveränderte Verknüpfung ist immer erlaubt.
 */
export function pruefeVerknuepfung(k: Kontext, wert: unknown, personId: number | null): number | null {
  if (wert === null) return null;
  if (typeof wert !== 'number' || !Number.isInteger(wert)) throw new Fehler(400, 'benutzer_id: Id eines App-Benutzers oder null');
  if (personId != null) {
    const r = k.db.prepare('SELECT benutzer_id FROM persons WHERE id = ? AND user_id = ?').get(personId, k.userId) as { benutzer_id: number | null } | undefined;
    if (r?.benutzer_id === wert) return wert;
  }
  if (!istAuffindbar(k.db, wert, k.userId))
    throw new Fehler(404, 'App-Benutzer nicht gefunden. Verknüpfen geht nur mit Kollegen, die „Aufgaben von Kollegen empfangen“ eingeschaltet haben.');
  const andere = k.db
    .prepare('SELECT id FROM persons WHERE user_id = ? AND benutzer_id = ? AND id != ?')
    .get(k.userId, wert, personId ?? -1) as { id: number } | undefined;
  if (andere) throw new Fehler(409, `Dieser App-Benutzer ist schon mit ${repo.holePerson(k, andere.id).name} verknüpft`);
  return wert;
}

// ---------- Zuweisen ----------

/**
 * Prüft vor dem Speichern, ob die Aufgabe an `personId` zugewiesen werden kann. false: Sie liegt dort
 * schon (offen oder angenommen), nichts zu tun. Wirft 400/404/409 bzw. 429 bei den Grenzen.
 */
export function pruefeZuweisen(k: Kontext, taskId: number | null, personId: number | null, status: Status): boolean {
  if (personId == null) throw new Fehler(400, 'Zum Zuweisen die Aufgabe an eine Person delegieren (wartet_auf_id)');
  if (abgeschlossen(status)) throw new Fehler(400, 'Nur offene Aufgaben lassen sich zuweisen');
  const p = k.db.prepare('SELECT benutzer_id FROM persons WHERE id = ? AND user_id = ?').get(personId, k.userId) as { benutzer_id: number | null } | undefined;
  if (!p) throw new Fehler(404, 'Person nicht gefunden');
  if (p.benutzer_id == null) throw new Fehler(409, 'Diese Person ist mit keinem App-Benutzer verknüpft (im Personen-Detail verknüpfen)');
  if (taskId != null) {
    const da = k.db
      .prepare("SELECT 1 FROM zuweisungen WHERE von_task = ? AND von_user = ? AND von_person = ? AND an_user = ? AND status IN ('offen', 'angenommen')")
      .get(taskId, k.userId, personId, p.benutzer_id);
    if (da) return false;
  }
  if (!istAuffindbar(k.db, p.benutzer_id, k.userId)) throw new Fehler(409, 'Dieser Kollege empfängt zurzeit keine Aufgaben über die App');
  const seit = new Date(Date.now() - 3600_000).toISOString();
  const stunde = (k.db.prepare('SELECT count(*) n FROM zuweisungen WHERE von_user = ? AND created_at >= ?').get(k.userId, seit) as { n: number }).n;
  if (stunde >= MAX_ZUWEISUNGEN_JE_STUNDE)
    throw new Fehler(429, `Höchstens ${MAX_ZUWEISUNGEN_JE_STUNDE} Zuweisungen pro Stunde. Bitte später erneut versuchen.`);
  const offen = (k.db.prepare("SELECT count(*) n FROM zuweisungen WHERE an_user = ? AND status = 'offen'").get(p.benutzer_id) as { n: number }).n;
  if (offen >= MAX_OFFENE_ZUWEISUNGEN)
    throw new Fehler(429, `Bei diesem Kollegen liegen schon ${MAX_OFFENE_ZUWEISUNGEN} offene Zuweisungen. Bitte warten, bis er welche angenommen oder abgelehnt hat.`);
  return true;
}

/** Weist die (bereits an die verknüpfte Person delegierte) Aufgabe zu. Läuft in der Transaktion des Aufrufers. */
export function erstelle(k: Kontext, taskId: number): number {
  const a = repo.holeAufgabe(roh(k), taskId);
  if (a.wartet_auf_id == null) throw new Fehler(400, 'Zum Zuweisen die Aufgabe an eine Person delegieren (wartet_auf_id)');
  const person = repo.holePerson(k, a.wartet_auf_id);
  if (person.benutzer_id == null) throw new Fehler(409, 'Diese Person ist mit keinem App-Benutzer verknüpft');
  if (!k.haupt) throw new Fehler(500, 'Zuweisen nicht möglich (Hauptschlüssel fehlt)');
  // eine bestehende Zuweisung dieser Aufgabe endet (z. B. neu zuweisen, nachdem der Kollege erledigt oder verworfen hat)
  for (const alt of laufende(k.db, 'von', k.userId, taskId)) beende(k, alt, 'zurueckgezogen');
  const kAn = kontext(k.db, k.haupt, person.benutzer_id);
  const n = jetzt();
  const inhalt: Inhalt = { titel: a.titel, notiz: a.notiz, faellig: a.faellig, von_name: nameBeimEmpfaenger(kAn, k.userId) };
  const r = k.db
    .prepare(
      'INSERT INTO zuweisungen(von_user, von_task, von_person, an_user, status, vertraulich, inhalt, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    )
    .get(k.userId, taskId, person.id, person.benutzer_id, 'offen', a.vertraulich ? 1 : 0, encInhalt(kAn, inhalt), n, n) as { id: number };
  const z = zeile(k.db, r.id)!;
  eintrag(intern(k, z), taskId, `In ${genitiv(person.name)} App zugewiesen`);
  planeMail(k.db, k.haupt, r.id);
  return r.id;
}

/** Zuweisung einer eigenen Aufgabe zurückziehen, die Delegation bleibt (PATCH mit zuweisen: false). */
export function zurueckziehen(k: Kontext, taskId: number): boolean {
  const liste = laufende(k.db, 'von', k.userId, taskId);
  for (const z of liste) beende(k, z, 'zurueckgezogen');
  return liste.length > 0;
}

function laufende(db: DB, seite: 'von' | 'an', userId: number, taskId: number, status = LAUFEND): ZRow[] {
  return db
    .prepare(`SELECT * FROM zuweisungen WHERE ${seite}_user = ? AND ${seite}_task = ? AND status IN (${inSql(status)}) ORDER BY id`)
    .all(userId, taskId) as unknown as ZRow[];
}

/** Absender beendet die Zuweisung: offen → verschwindet beim Empfänger; angenommen → Eintrag dort, Verknüpfung endet. */
function beende(k: Kontext, z: ZRow, art: 'zurueckgezogen' | 'abgeschlossen' | 'sicherung'): void {
  if (z.status !== 'offen' && z.an_task != null) {
    const kAn = fremd(k, z.an_user, z);
    const name = nameBeimEmpfaenger(kAn, z.von_user);
    eintrag(kAn, z.an_task, art === 'abgeschlossen' ? `${name} hat die Aufgabe abgeschlossen, die Zuweisung ist beendet` : `${name} hat die Zuweisung zurückgezogen`);
  }
  setzeStatus(k.db, z.id, 'zurueckgezogen', { inhalt: null });
}

// ---------- Abgleich (aus repo.ts aufgerufen) ----------

/**
 * Nach einer Änderung an einer Aufgabe. Als Absender: zurückziehen (Delegation aufgehoben, an jemand
 * anderen delegiert, verworfen), beenden (selbst erledigt) oder Titel, Notiz und Fälligkeit weiterreichen.
 * Als Empfänger: Erledigt, Verworfen und Wieder geöffnet an den Absender melden. true, wenn sich an
 * einer Zuweisung dieser Aufgabe etwas geändert hat.
 */
export function nachAenderung(k: Kontext, alt: Aufgabe, neu: Aufgabe): boolean {
  if ((k.zuweisungTiefe ?? 0) > MAX_KETTE) return false;
  const aus = laufende(k.db, 'von', k.userId, neu.id).filter((z) => z.id !== k.ausZuweisung);
  const ein = laufende(k.db, 'an', k.userId, neu.id, VERKNUEPFT).filter((z) => z.id !== k.ausZuweisung);
  if (!aus.length && !ein.length) return false;
  if (k.verdecken) neu = repo.holeAufgabe(roh(k), neu.id);
  let geaendert = false;
  for (const z of aus) {
    if (neu.status === 'verworfen' && alt.status !== 'verworfen') beende(k, z, 'zurueckgezogen');
    else if (neu.status === 'erledigt' && alt.status !== 'erledigt') {
      if (z.status !== 'offen' && z.status !== 'angenommen') continue; // vom Kollegen erledigt: das ist die Rückmeldung selbst
      beende(k, z, 'abgeschlossen');
    } else if (alt.wartet_auf_id !== neu.wartet_auf_id && neu.wartet_auf_id !== z.von_person) beende(k, z, 'zurueckgezogen');
    else {
      reicheWeiter(k, z, alt, neu);
      continue;
    }
    geaendert = true;
  }
  for (const z of ein) {
    if (neu.status === 'verworfen' && alt.status !== 'verworfen') meldeZurueck(k, z, 'verworfen', 'Verworfen');
    else if (neu.status === 'erledigt' && alt.status !== 'erledigt') meldeZurueck(k, z, 'erledigt', 'Erledigt');
    else if (abgeschlossen(alt.status) && !abgeschlossen(neu.status)) meldeZurueck(k, z, 'angenommen', 'Wieder geöffnet');
    else continue;
    geaendert = true;
  }
  return geaendert;
}

/** Titel, Notiz und Fälligkeit (und „vertraulich“ beim Einschalten) vom Absender zum Empfänger. */
function reicheWeiter(k: Kontext, z: ZRow, alt: Aufgabe, neu: Aufgabe): void {
  const felder: string[] = [];
  const e: AufgabeEingabe = {};
  if (alt.titel !== neu.titel) {
    e.titel = neu.titel;
    felder.push('Titel');
  }
  if (alt.notiz !== neu.notiz) {
    e.notiz = neu.notiz;
    felder.push('Notiz');
  }
  if (alt.faellig !== neu.faellig) {
    e.faellig = neu.faellig;
    felder.push('Fälligkeit');
  }
  const geheim = !alt.vertraulich && neu.vertraulich;
  if (!felder.length && !geheim) return;
  const kAn = fremd(k, z.an_user, z);
  if (z.status === 'offen') {
    // vor dem Annehmen: nur die offene Zuweisung aktualisieren
    const i = decInhalt(kAn, z.inhalt!);
    const neuInhalt: Inhalt = { ...i, titel: neu.titel, notiz: neu.notiz, faellig: neu.faellig };
    k.db
      .prepare('UPDATE zuweisungen SET inhalt = ?, vertraulich = max(vertraulich, ?), updated_at = ? WHERE id = ?')
      .run(encInhalt(kAn, neuInhalt), geheim ? 1 : 0, jetzt(), z.id);
    return;
  }
  if (!aufgabeDa(kAn, z.an_task)) return;
  if (geheim) {
    e.vertraulich = true;
    k.db.prepare('UPDATE zuweisungen SET vertraulich = 1, updated_at = ? WHERE id = ?').run(jetzt(), z.id);
  }
  repo.aendereAufgabe(kAn, z.an_task, e);
  if (felder.length) eintrag(kAn, z.an_task, `${nameBeimEmpfaenger(kAn, z.von_user)}: ${aufzaehlung(felder)} geändert`);
}

/** Empfänger meldet den Status an den Absender zurück. */
function meldeZurueck(k: Kontext, z: ZRow, neuerStatus: 'erledigt' | 'verworfen' | 'angenommen', was: string): void {
  const kVon = fremd(k, z.von_user, z);
  const name = nameBeimAbsender(kVon, z);
  if (aufgabeDa(kVon, z.von_task)) {
    // Abnahme: beim Absender bleibt die Aufgabe markiert, bis er sie abnimmt oder zurückgibt
    if (neuerStatus === 'erledigt' && funktionAn(kVon, 'abnahme')) {
      repo.meldeErledigt(kVon, z.von_task, z.von_person);
      eintrag(kVon, z.von_task, `Erledigt gemeldet von ${name} – bitte abnehmen`);
      setzeStatus(k.db, z.id, neuerStatus);
      return;
    }
    if (neuerStatus === 'erledigt') repo.aendereAufgabe(kVon, z.von_task, { status: 'erledigt' });
    else if (neuerStatus === 'verworfen') repo.aendereAufgabe(kVon, z.von_task, { wartet_auf_id: null, status: 'offen' });
    else {
      // wieder geöffnet: beim Absender wartet die Aufgabe wieder auf den Kollegen
      const person = z.von_person != null && !!kVon.db.prepare('SELECT 1 FROM persons WHERE id = ? AND user_id = ?').get(z.von_person, kVon.userId);
      repo.aendereAufgabe(kVon, z.von_task, person ? { wartet_auf_id: z.von_person, status: 'wartet' } : { status: 'offen' });
    }
    eintrag(kVon, z.von_task, `${was} von ${name}`);
  }
  setzeStatus(k.db, z.id, neuerStatus);
}

/**
 * Abnahme, Zurückgeben: Der Absender nimmt eine als erledigt gemeldete Aufgabe nicht ab. Beim Kollegen
 * ist sie wieder offen (mit dem Grund im Verlauf), die Zuweisung läuft weiter. true, wenn es eine gab.
 */
export function gibZurueck(k: Kontext, taskId: number, grund: string): boolean {
  const zs = laufende(k.db, 'von', k.userId, taskId, ['erledigt']);
  for (const z of zs) {
    const kAn = fremd(k, z.an_user, z);
    if (aufgabeDa(kAn, z.an_task)) {
      repo.aendereAufgabe(kAn, z.an_task, { status: 'offen' });
      eintrag(kAn, z.an_task, `${nameBeimEmpfaenger(kAn, z.von_user)}: Zurückgegeben, noch nicht abgenommen${grund ? ` – ${grund}` : ''}`);
    }
    setzeStatus(k.db, z.id, 'angenommen');
  }
  return zs.length > 0;
}

/** Vor dem Löschen einer Aufgabe: als Absender zurückziehen, als Empfänger dem Absender melden. */
export function vorLoeschen(k: Kontext, a: Aufgabe): void {
  if ((k.zuweisungTiefe ?? 0) > MAX_KETTE) return;
  for (const z of laufende(k.db, 'von', k.userId, a.id)) if (z.id !== k.ausZuweisung) beende(k, z, 'zurueckgezogen');
  for (const z of laufende(k.db, 'an', k.userId, a.id, ['angenommen'])) {
    if (z.id === k.ausZuweisung) continue;
    meldeZurueck(k, z, 'verworfen', 'Gelöscht');
  }
}

/** Eigene Verlaufseinträge erscheinen auf der anderen Seite als „Name: Text“ (Quelle „zuweisung“). */
export function nachEintrag(k: Kontext, taskId: number, text: string, quelle: string): void {
  if (quelle === 'zuweisung') return; // gespiegelte und Einträge der Zuweisung selbst nicht zurückspiegeln
  const rows = k.db
    .prepare(`SELECT * FROM zuweisungen WHERE ((von_user = ? AND von_task = ?) OR (an_user = ? AND an_task = ?)) AND status IN (${inSql(VERKNUEPFT)}) ORDER BY id`)
    .all(k.userId, taskId, k.userId, taskId) as unknown as ZRow[];
  if (!rows.length) return;
  const quellGeheim = istVertraulich(k.db, taskId);
  for (const z of rows) {
    const ausgehend = z.von_user === k.userId;
    const zielTask = ausgehend ? z.an_task : z.von_task;
    if (zielTask == null) continue;
    const kZiel = fremd(k, ausgehend ? z.an_user : z.von_user, z);
    const name = ausgehend ? nameBeimEmpfaenger(kZiel, k.userId) : nameBeimAbsender(kZiel, z);
    // Inhalte vertraulicher Aufgaben nie in den Verlauf einer nicht vertraulichen
    const text2 = quellGeheim && !istVertraulich(k.db, zielTask) ? `${name} hat einen Eintrag ergänzt (vertraulich, nur in der eigenen App sichtbar)` : `${name}: ${text}`;
    eintrag(kZiel, zielTask, text2);
  }
}

// ---------- Annehmen, Ablehnen, Lesen ----------

function eingehend(k: Kontext, id: number): ZRow {
  const z = k.db.prepare('SELECT * FROM zuweisungen WHERE id = ? AND an_user = ?').get(id, k.userId) as ZRow | undefined;
  if (!z) throw new Fehler(404, 'Zuweisung nicht gefunden');
  if (z.status !== 'offen') throw new Fehler(409, 'Diese Zuweisung ist nicht mehr offen');
  if (k.verdecken && z.vertraulich === 1) throw new Fehler(403, KEIN_ZUGRIFF);
  return z;
}

/** Vorbelegung: Rolle aus der Beziehung der mit dem Absender verknüpften Person, sonst die erste Rolle. */
function vorschlag(k: Kontext, vonUser: number): { rolle: string; person_id: number | null } {
  const p = verknuepftePerson(k, vonUser);
  const rl = repo.rollen(k);
  const rolle = (p && rl.find((r) => (r.beziehung as string[]).includes(p.beziehung))?.code) || rl[0].code;
  return { rolle, person_id: p?.id ?? null };
}

/** Annehmen: eigene Aufgabe beim Empfänger, mit seinem Schlüssel verschlüsselt. */
export function annehmen(k: Kontext, id: number, body: { rolle?: unknown } = {}): Aufgabe {
  const z = eingehend(k, id);
  const v = vorschlag(k, z.von_user);
  let rolle = v.rolle;
  if (body.rolle !== undefined && body.rolle !== null) {
    const codes = repo.rollen(k).map((r) => r.code);
    if (typeof body.rolle !== 'string' || !codes.includes(body.rolle.toUpperCase())) throw new Fehler(400, `rolle: eine von ${codes.join(', ')}`);
    rolle = body.rolle.toUpperCase();
  }
  const inhalt = decInhalt(k, z.inhalt!);
  return repo.transaktion(k.db, () => {
    const ki = intern(k, z);
    const a = repo.erstelleAufgabe(ki, {
      titel: inhalt.titel,
      notiz: inhalt.notiz,
      faellig: inhalt.faellig,
      rolle,
      vertraulich: z.vertraulich === 1,
      personen: v.person_id != null ? [v.person_id] : [],
      quelle: 'zuweisung',
    });
    setzeStatus(k.db, z.id, 'angenommen', { an_task: a.id, inhalt: null, angenommen_at: jetzt() });
    eintrag(ki, a.id, `Zugewiesen von ${nameBeimEmpfaenger(k, z.von_user)}`);
    const kVon = fremd(k, z.von_user, z);
    eintrag(kVon, z.von_task, `Angenommen von ${nameBeimAbsender(kVon, z)}`);
    return repo.holeAufgabe(k, a.id);
  });
}

/** Ablehnen (Grund optional): beim Absender wird die Delegation aufgehoben. */
export function ablehnen(k: Kontext, id: number, body: { grund?: unknown } = {}): { ok: true } {
  const z = eingehend(k, id);
  const g = body.grund;
  if (g !== undefined && g !== null && typeof g !== 'string') throw new Fehler(400, 'grund: Text');
  const grund = typeof g === 'string' ? g.trim() : '';
  if (grund.length > 500) throw new Fehler(400, 'Grund ist zu lang (höchstens 500 Zeichen)');
  repo.transaktion(k.db, () => {
    const kVon = fremd(k, z.von_user, z);
    setzeStatus(k.db, z.id, 'abgelehnt', { inhalt: null, grund: grund ? encGrund(kVon, grund) : null });
    if (aufgabeDa(kVon, z.von_task)) {
      const t = repo.holeAufgabe(kVon, z.von_task);
      if (t.wartet_auf_id === z.von_person && t.status === 'wartet') repo.aendereAufgabe(kVon, t.id, { wartet_auf_id: null });
      eintrag(kVon, t.id, `Abgelehnt von ${nameBeimAbsender(kVon, z)}${grund ? `: ${grund}` : ''}`);
    }
  });
  return { ok: true };
}

/** Offene eingehende Zuweisungen (für „Neu zugewiesen“ in Heute und /api/daten). */
export function offeneEingehende(k: Kontext): EingehendeZuweisung[] {
  const rows = k.db.prepare("SELECT * FROM zuweisungen WHERE an_user = ? AND status = 'offen' ORDER BY created_at, id").all(k.userId) as unknown as ZRow[];
  return rows.map((z) => {
    const i = decInhalt(k, z.inhalt!);
    const verdeckt = !!k.verdecken && z.vertraulich === 1;
    return {
      id: z.id,
      status: z.status,
      von_name: nameBeimEmpfaenger(k, z.von_user),
      titel: verdeckt ? 'Vertraulich' : i.titel,
      notiz: verdeckt ? '' : i.notiz,
      faellig: i.faellig,
      vertraulich: z.vertraulich === 1,
      ...(verdeckt ? { verdeckt: true } : {}),
      created_at: z.created_at,
      vorschlag: vorschlag(k, z.von_user),
    };
  });
}

function unteraufgaben(db: DB, z: ZRow): { erledigt: number; gesamt: number } | undefined {
  if (z.an_task == null) return undefined;
  const r = db
    .prepare("SELECT count(*) gesamt, coalesce(sum(status = 'erledigt'), 0) erledigt FROM tasks WHERE parent_id = ? AND user_id = ? AND status != 'verworfen'")
    .get(z.an_task, z.an_user) as { gesamt: number; erledigt: number };
  return r.gesamt ? { erledigt: r.erledigt, gesamt: r.gesamt } : undefined;
}

export interface AusgehendeZuweisung {
  id: number;
  status: ZuweisungStatus;
  aufgabe_id: number | null;
  an_name: string;
  grund?: string;
  unteraufgaben?: { erledigt: number; gesamt: number };
  created_at: string;
  updated_at: string;
}

/** Alle eigenen Zuweisungen: offene eingehende, angenommene eingehende (mit Aufgabe) und ausgehende. */
export function liste(k: Kontext): {
  eingehend: EingehendeZuweisung[];
  angenommen: { id: number; status: ZuweisungStatus; von_name: string; aufgabe_id: number }[];
  ausgehend: AusgehendeZuweisung[];
} {
  const angenommen = (
    k.db.prepare(`SELECT * FROM zuweisungen WHERE an_user = ? AND an_task IS NOT NULL AND status IN (${inSql(VERKNUEPFT)}) ORDER BY id DESC LIMIT 200`).all(k.userId) as unknown as ZRow[]
  ).map((z) => ({ id: z.id, status: z.status, von_name: nameBeimEmpfaenger(k, z.von_user), aufgabe_id: z.an_task! }));
  const ausgehend = (
    k.db.prepare("SELECT * FROM zuweisungen WHERE von_user = ? AND status != 'zurueckgezogen' ORDER BY id DESC LIMIT 200").all(k.userId) as unknown as ZRow[]
  ).map((z) => {
    const u = unteraufgaben(k.db, z);
    return {
      id: z.id,
      status: z.status,
      aufgabe_id: z.von_task,
      an_name: nameBeimAbsender(k, z),
      ...(z.grund && !(k.verdecken && z.vertraulich === 1) ? { grund: decGrund(k, z.grund) } : {}),
      ...(u ? { unteraufgaben: u } : {}),
      created_at: z.created_at,
      updated_at: z.updated_at,
    };
  });
  return { eingehend: offeneEingehende(k), angenommen, ausgehend };
}

/**
 * Zuweisungs-Info je Aufgabe (für /api/daten, REST und MCP). Beim Absender die jüngste nicht
 * zurückgezogene Zuweisung; eine Ablehnung nur, solange die Aufgabe nicht wieder delegiert ist.
 */
export function infos(k: Kontext, taskId?: number): Map<number, ZuweisungInfo> {
  const nur = taskId !== undefined;
  const rows = k.db
    .prepare(
      `SELECT z.*, t.wartet_auf_id AS t_wartet FROM zuweisungen z LEFT JOIN tasks t ON t.id = z.von_task
       WHERE (z.von_user = ? AND z.von_task IS NOT NULL AND z.status != 'zurueckgezogen'${nur ? ' AND z.von_task = ?' : ''})
          OR (z.an_user = ? AND z.an_task IS NOT NULL${nur ? ' AND z.an_task = ?' : ''})
       ORDER BY z.id`,
    )
    .all(...(nur ? [k.userId, taskId, k.userId, taskId] : [k.userId, k.userId])) as unknown as (ZRow & { t_wartet: number | null })[];
  const ergebnis = new Map<number, ZuweisungInfo>();
  if (!rows.length) return ergebnis;
  const aus = new Map<number, ZRow & { t_wartet: number | null }>();
  const ein = new Map<number, ZRow>();
  for (const r of rows) {
    if (r.von_user === k.userId && r.von_task != null && r.status !== 'zurueckgezogen') aus.set(r.von_task, r);
    if (r.an_user === k.userId && r.an_task != null) ein.set(r.an_task, r);
  }
  for (const [tid, z] of aus) {
    if (z.status === 'abgelehnt' && z.t_wartet != null) continue;
    const u = unteraufgaben(k.db, z);
    ergebnis.set(tid, {
      id: z.id,
      status: z.status,
      an_name: nameBeimAbsender(k, z),
      ...(z.status === 'abgelehnt' && z.grund && !(k.verdecken && z.vertraulich === 1) ? { grund: decGrund(k, z.grund) } : {}),
      ...(u ? { unteraufgaben: u } : {}),
    });
  }
  const namen = new Map<number, string>();
  for (const [tid, z] of ein) {
    if (!namen.has(z.von_user)) namen.set(z.von_user, nameBeimEmpfaenger(k, z.von_user));
    const da = ergebnis.get(tid);
    if (da) da.von_name = namen.get(z.von_user)!;
    else ergebnis.set(tid, { id: z.id, status: z.status, von_name: namen.get(z.von_user)! });
  }
  return ergebnis;
}

// ---------- Sicherung ----------

/**
 * Vor dem Einspielen einer Sicherung: Zuweisungen dieses Kontos lösen (sie werden nicht mitgesichert).
 * Ausgehende werden zurückgezogen, angenommene eingehende enden mit einem Hinweis beim Absender.
 * Offene eingehende bleiben, sie hängen an keinen Daten dieses Kontos.
 */
export function loeseKonto(k: Kontext): void {
  const aus = k.db.prepare(`SELECT * FROM zuweisungen WHERE von_user = ? AND status IN (${inSql(LAUFEND)})`).all(k.userId) as unknown as ZRow[];
  for (const z of aus) beende(k, z, 'sicherung');
  const ein = k.db.prepare(`SELECT * FROM zuweisungen WHERE an_user = ? AND status IN (${inSql(VERKNUEPFT)})`).all(k.userId) as unknown as ZRow[];
  for (const z of ein) {
    const kVon = fremd(k, z.von_user, z);
    eintrag(kVon, z.von_task, `${nameBeimAbsender(kVon, z)} hat eine Sicherung eingespielt, die Verknüpfung mit dieser Aufgabe ist beendet`);
    setzeStatus(k.db, z.id, 'zurueckgezogen');
  }
}

// ---------- Mail an den Empfänger ----------

const deDatum = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Mail bei neuer Zuweisung; bei vertraulichen Aufgaben ohne Titel. */
export function zuweisungsMail(
  o: { vonName: string; anName: string; titel: string; faellig: string | null; vertraulich: boolean },
  adresse?: string,
): Omit<Nachricht, 'an'> {
  const basis = adresse?.replace(/\/+$/, '');
  const ziel = basis ? `${basis}/#/heute` : '';
  const titel = o.vertraulich ? 'Vertrauliche Aufgabe (Titel nur in der App)' : o.titel;
  const faellig = o.faellig ? `fällig ${deDatum(o.faellig)}` : '';
  const fuss =
    'Diese Mail hast du in der App unter Konto → Zusammenarbeit eingeschaltet. Dort kannst du sie wieder ausschalten. Vertrauliche Aufgaben erscheinen hier ohne Titel.';
  return {
    betreff: `Neue Aufgabe von ${o.vonName}`,
    html: mailRahmen({
      titel: `Neue Aufgabe von ${o.vonName}`,
      unterzeile: 'Neu zugewiesen',
      anrede: `Hallo ${o.anName},`,
      einleitung: `${o.vonName} hat dir in der App eine Aufgabe zugewiesen.`,
      inhalt:
        karte(`<span style="font-weight:bold">${esc(titel)}</span>${faellig ? `<br><span style="font-size:13px;color:${F.grau}">${esc(faellig)}</span>` : ''}`, {
          ueberschrift: 'Neu zugewiesen',
          farbe: o.vertraulich ? F.navy : F.petrol,
        }) +
        absatz('Du kannst sie annehmen und einer deiner Rollen zuordnen oder mit einem kurzen Grund ablehnen.') +
        (ziel ? knopf('Ansehen und annehmen', ziel) : ''),
      fuss,
    }),
    text:
      `Hallo ${o.anName},\n\n${o.vonName} hat dir in der App eine Aufgabe zugewiesen:\n\n- ${titel}${faellig ? ` (${faellig})` : ''}\n\n` +
      'Du kannst sie annehmen und einer deiner Rollen zuordnen oder mit einem kurzen Grund ablehnen.' +
      (ziel ? `\n\nAnsehen und annehmen: ${ziel}` : '') +
      `\n\n--\n${fuss}`,
  };
}

type Versand = (n: Nachricht) => Promise<void>;
let versand: Versand | null = null;
let mailAdresse: string | undefined = process.env.OEFFENTLICHE_ADRESSE || undefined;
const unterwegs = new Set<Promise<void>>();

/** Für Tests: Versand austauschen (null = SMTP) und Adresse für den Knopf setzen. */
export function setzeZuweisungsVersand(opt: { senden?: Versand | null; adresse?: string }): void {
  if (opt.senden !== undefined) versand = opt.senden;
  if ('adresse' in opt) mailAdresse = opt.adresse;
}

/** Wartet, bis alle angestoßenen Mails versendet oder gescheitert sind (für Tests). */
export async function ausstehendeMails(): Promise<void> {
  while (unterwegs.size) await Promise.all([...unterwegs]);
}

/** Nach der Transaktion senden; der Versand blockiert das Zuweisen nicht, Fehler werden nur protokolliert. */
function planeMail(db: DB, haupt: Buffer, id: number): void {
  const p: Promise<void> = new Promise<void>((ok) => setImmediate(ok))
    .then(() => sendeMail(db, haupt, id))
    .catch((err) => console.error('Mail zur Zuweisung nicht gesendet:', (err as Error).message))
    .finally(() => unterwegs.delete(p));
  unterwegs.add(p);
}

async function sendeMail(db: DB, haupt: Buffer, id: number): Promise<void> {
  const z = zeile(db, id);
  if (!z || z.status !== 'offen' || !z.inhalt) return; // zurückgerollt, schon erledigt oder zurückgezogen
  const u = db.prepare('SELECT zuweisung_mail, aktiv FROM users WHERE id = ?').get(z.an_user) as { zuweisung_mail: number; aktiv: number } | undefined;
  if (!u || u.zuweisung_mail !== 1 || u.aktiv !== 1) return; // nur mit Einwilligung
  if (!versand && !mailBereit(db)) return;
  const an = leseEmail(db, haupt, z.an_user);
  if (!an) return;
  const kAn = kontext(db, haupt, z.an_user);
  const i = decInhalt(kAn, z.inhalt);
  const n = zuweisungsMail(
    { vonName: nameBeimEmpfaenger(kAn, z.von_user), anName: anzeigeName(db, z.an_user), titel: i.titel, faellig: i.faellig, vertraulich: z.vertraulich === 1 },
    mailAdresse,
  );
  await (versand ?? ((x: Nachricht) => sende(db, haupt, x)))({ an, ...n });
}
