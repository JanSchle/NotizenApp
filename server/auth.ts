// Anmeldung für mehrere Benutzer: Passwort (scrypt) + TOTP oder Wiederherstellungscode,
// Sitzungen als zufällige 256-Bit-Tokens (in der Datenbank nur als SHA-256-Hash).
// Alle Verfahren sind symmetrisch bzw. hashbasiert.

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DB } from './db.ts';
import type { RollenDef } from '../shared/types.ts';
import { entpackeSchluessel, entschluessele, neuerSchluessel, verpackeSchluessel, verschluessele } from './crypto.ts';
import { neuesGeheimnis, otpauthUri, pruefeCode } from './totp.ts';
import { Fehler, setzeEinstellung, verschluesseleBestand, type Kontext } from './repo.ts';
import {
  codesUebrig,
  entwerteLinks,
  erzeugeCodes,
  geraet,
  globaleEinstellungen,
  istWiederherstellungscode,
  protokolliere,
  verbraucheCode,
  type Herkunft,
} from './konten.ts';
import { widerrufeAlleTokens } from './tokens.ts';

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const NAME = /^[a-z0-9][a-z0-9._-]{1,31}$/i;
const ADMIN_BESTAETIGUNG_MIN = 15;
const jetzt = () => new Date().toISOString();

export function hashPasswort(passwort: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(passwort.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function pruefePasswort(passwort: string, gespeichert: string): boolean {
  const teile = gespeichert.split('$');
  if (teile.length !== 6 || teile[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = teile;
  const soll = Buffer.from(hashB64, 'base64');
  const ist = scryptSync(passwort.normalize('NFKC'), Buffer.from(saltB64, 'base64'), soll.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return ist.length === soll.length && timingSafeEqual(ist, soll);
}

// Vergleichswert, damit unbekannte oder nur eingeladene Konten genauso lange brauchen wie bekannte
const DUMMY_HASH = hashPasswort(randomBytes(16).toString('hex'));

export function pruefePasswortRegel(db: DB, passwort: string, benutzername?: string): void {
  const min = globaleEinstellungen(db).passwort_min;
  if (passwort.length < min) throw new Fehler(400, `Das Passwort muss mindestens ${min} Zeichen lang sein.`);
  if (passwort.length > 1000) throw new Fehler(400, 'Das Passwort ist zu lang.');
  if (benutzername && passwort.toLowerCase().includes(benutzername.toLowerCase()))
    throw new Fehler(400, 'Das Passwort darf den Benutzernamen nicht enthalten.');
  if (/^(.)\1+$/.test(passwort) || /^(?:0123456789|1234567890|qwertzuiop|passwort|password)/i.test(passwort))
    throw new Fehler(400, 'Das Passwort ist zu leicht zu erraten.');
}

// ---------- Benutzer ----------

export interface Benutzer {
  id: number;
  benutzername: string;
  anzeigename: string;
  admin: boolean;
  aktiv: boolean;
  eingeladen: boolean; // Passwort noch nicht gesetzt
  totp_aktiv: boolean;
  letzte_anmeldung: string | null;
  created_at: string;
}

interface UserRow {
  id: number;
  benutzername: string;
  anzeigename: string;
  password_hash: string;
  schluessel: string | null;
  totp_geheimnis: string | null;
  totp_aktiv: number;
  totp_letzter_schritt: number;
  totp_neu: string | null;
  admin: number;
  aktiv: number;
  letzte_anmeldung: string | null;
  created_at: string;
}

const zuBenutzer = (r: UserRow): Benutzer => ({
  id: r.id,
  benutzername: r.benutzername,
  anzeigename: r.anzeigename,
  admin: r.admin === 1,
  aktiv: r.aktiv === 1,
  eingeladen: r.password_hash === '',
  totp_aktiv: r.totp_aktiv === 1,
  letzte_anmeldung: r.letzte_anmeldung,
  created_at: r.created_at,
});

function userRow(db: DB, id: number): UserRow {
  const r = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  if (!r) throw new Fehler(404, 'Benutzer nicht gefunden');
  return r;
}

export function holeBenutzer(db: DB, id: number): Benutzer {
  return zuBenutzer(userRow(db, id));
}

export function listeBenutzer(db: DB): Benutzer[] {
  return (db.prepare('SELECT * FROM users ORDER BY benutzername').all() as unknown as UserRow[]).map(zuBenutzer);
}

export function findeBenutzer(db: DB, benutzername: string): Benutzer | null {
  const r = db.prepare('SELECT * FROM users WHERE benutzername = ?').get(benutzername) as UserRow | undefined;
  return r ? zuBenutzer(r) : null;
}

export function anzahlBenutzer(db: DB): number {
  return (db.prepare('SELECT count(*) n FROM users').get() as { n: number }).n;
}

export function anzahlAktiveAdmins(db: DB): number {
  return (db.prepare("SELECT count(*) n FROM users WHERE admin = 1 AND aktiv = 1 AND password_hash != ''").get() as { n: number }).n;
}

/**
 * Legt ein Konto an. Ohne Passwort ist es nur eingeladen (Anmeldung erst nach Einlösen des Links).
 * Mit `rollen` bekommt das Konto diese Rollen, sonst die ursprünglichen fünf.
 */
export function legeBenutzerAn(
  db: DB,
  haupt: Buffer,
  benutzername: string,
  passwort: string | null,
  admin = false,
  opt: { anzeigename?: string; rollen?: RollenDef[]; standards?: boolean } = {},
): Benutzer {
  benutzername = benutzername.trim();
  if (!NAME.test(benutzername)) throw new Fehler(400, 'Benutzername: 2–32 Zeichen, Buchstaben, Ziffern, . _ -');
  if (passwort !== null) pruefePasswortRegel(db, passwort, benutzername);
  if (findeBenutzer(db, benutzername)) throw new Fehler(409, 'Benutzername ist vergeben');
  const anzeigename = (opt.anzeigename ?? '').trim().slice(0, 80);
  const r = db
    .prepare('INSERT INTO users(benutzername, anzeigename, password_hash, admin, passwort_geaendert) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .get(benutzername, anzeigename, passwort === null ? '' : hashPasswort(passwort), admin ? 1 : 0, passwort === null ? null : jetzt()) as { id: number };
  const k = neuerSchluessel();
  db.prepare('UPDATE users SET schluessel = ? WHERE id = ?').run(verpackeSchluessel(haupt, k, r.id), r.id);
  if (opt.rollen) setzeEinstellung({ db, userId: r.id, schluessel: k }, 'rollen', JSON.stringify(opt.rollen));
  if (opt.standards) {
    // Voreinstellungen für neu angelegte und eingeladene Konten (Vorgabe 15.12.2026): tägliche Erinnerung per Mail,
    // Aufgaben von Kollegen empfangen (auffindbar) und Mail bei neuen Zuweisungen. Der Benutzer kann alles im Konto abschalten.
    db.prepare('UPDATE users SET empfangen = 1, zuweisung_mail = 1 WHERE id = ?').run(r.id);
    setzeEinstellung({ db, userId: r.id, schluessel: k }, 'erinnerung_mail', '1'); // = ERINNERUNG_AN in erinnerung.ts
  }
  return zuBenutzer(userRow(db, r.id));
}

export function setzePasswort(db: DB, userId: number, passwort: string): void {
  const r = userRow(db, userId);
  pruefePasswortRegel(db, passwort, r.benutzername);
  db.prepare("UPDATE users SET password_hash = ?, passwort_geaendert = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(
    hashPasswort(passwort),
    jetzt(),
    userId,
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId); // Passwortwechsel beendet alle Sitzungen
  entwerteLinks(db, userId);
  widerrufeAlleTokens(db, userId); // und alle API-Zugänge
}

export function setzeAktiv(db: DB, userId: number, aktiv: boolean): void {
  userRow(db, userId);
  db.prepare('UPDATE users SET aktiv = ? WHERE id = ?').run(aktiv ? 1 : 0, userId);
  if (!aktiv) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    entwerteLinks(db, userId);
  }
}

export function setzeAdmin(db: DB, userId: number, admin: boolean): void {
  userRow(db, userId);
  db.prepare('UPDATE users SET admin = ? WHERE id = ?').run(admin ? 1 : 0, userId);
  if (!admin) db.prepare('UPDATE sessions SET admin_bis = NULL WHERE user_id = ?').run(userId);
}

export function setzeAnzeigename(db: DB, userId: number, name: unknown): void {
  if (typeof name !== 'string' || name.length > 80) throw new Fehler(400, 'Anzeigename: höchstens 80 Zeichen');
  db.prepare('UPDATE users SET anzeigename = ? WHERE id = ?').run(name.trim(), userId);
}

/** E-Mail-Adresse, verschlüsselt mit dem Hauptschlüssel (der Server braucht sie ohne Benutzerschlüssel). */
export function leseEmail(db: DB, haupt: Buffer, userId: number): string {
  const r = db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as { email: string | null } | undefined;
  return r?.email ? entschluessele(haupt, r.email, `email:${userId}`) : '';
}

export function setzeEmail(db: DB, haupt: Buffer, userId: number, email: unknown): void {
  if (email !== '' && email !== null) {
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@<>()"',;:\\]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}$/.test(email.trim()))
      throw new Fehler(400, 'E-Mail-Adresse ist ungültig');
  }
  const wert = typeof email === 'string' && email.trim() ? verschluessele(haupt, email.trim(), `email:${userId}`) : null;
  db.prepare('UPDATE users SET email = ? WHERE id = ?').run(wert, userId);
}

export function setzeTotpZurueck(db: DB, userId: number): void {
  userRow(db, userId);
  db.prepare('UPDATE users SET totp_geheimnis = NULL, totp_neu = NULL, totp_aktiv = 0, totp_letzter_schritt = 0 WHERE id = ?').run(userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM wiederherstellung WHERE user_id = ?').run(userId);
}

/** Löscht ein Konto mit allen Inhalten (Aufgaben, Verlauf, Personen, Einstellungen). */
/** Löscht ein Konto mit allen Daten. `vorher` läuft in derselben Transaktion (z. B. geteilte Vorhaben übergeben). */
export function loescheKonto(db: DB, userId: number, vorher?: () => void): void {
  userRow(db, userId);
  db.exec('BEGIN');
  try {
    vorher?.();
    db.prepare('DELETE FROM tasks WHERE user_id = ?').run(userId); // Verlauf per Kaskade
    db.prepare('DELETE FROM persons WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM settings WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId); // Sitzungen, Links, Codes per Kaskade
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  schluesselCache.delete(userId);
}

// ---------- Datenschlüssel / Kontext ----------

const schluesselCache = new Map<number, Buffer>();

/** Liefert den Benutzerkontext mit entpacktem Datenschlüssel (legt ihn bei Altbestand an). */
export function kontext(db: DB, haupt: Buffer, userId: number): Kontext {
  let k = schluesselCache.get(userId);
  if (!k) {
    const r = userRow(db, userId);
    if (r.schluessel) k = entpackeSchluessel(haupt, r.schluessel, userId);
    else {
      // Benutzer aus der Zeit vor der Verschlüsselung: Schlüssel anlegen und Bestand verschlüsseln
      k = neuerSchluessel();
      db.prepare('UPDATE users SET schluessel = ? WHERE id = ?').run(verpackeSchluessel(haupt, k, userId), userId);
      const n = verschluesseleBestand({ db, userId, schluessel: k });
      if (n) console.log(`Benutzer ${userId}: ${n} Datensätze nachträglich verschlüsselt`);
    }
    schluesselCache.set(userId, k);
  }
  return { db, userId, schluessel: k, haupt };
}

// ---------- Zweiter Faktor ----------

/** Prüft einen TOTP-Code gegen das aktive Geheimnis; ein Code gilt nur einmal. */
function totpGueltig(db: DB, haupt: Buffer, r: UserRow, code: string): boolean {
  if (r.totp_aktiv !== 1 || !r.totp_geheimnis) return false;
  const schritt = pruefeCode(entschluessele(haupt, r.totp_geheimnis, `totp:${r.id}`), code);
  if (schritt === null || schritt <= r.totp_letzter_schritt) return false;
  db.prepare('UPDATE users SET totp_letzter_schritt = ? WHERE id = ?').run(schritt, r.id);
  r.totp_letzter_schritt = schritt;
  return true;
}

/** TOTP-Code oder Wiederherstellungscode. */
function zweiterFaktor(db: DB, haupt: Buffer, r: UserRow, code: string, herkunft: Herkunft): boolean {
  if (istWiederherstellungscode(code)) {
    if (!verbraucheCode(db, r.id, code)) return false;
    protokolliere(db, 'wiederherstellungscode_benutzt', { userId: r.id, herkunft, details: { uebrig: codesUebrig(db, r.id) } });
    return true;
  }
  return totpGueltig(db, haupt, r, code);
}

// ---------- Sitzungen ----------

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface Sitzung {
  sitzungId: number;
  userId: number;
  benutzername: string;
  anzeigename: string;
  admin: boolean;
  adminBestaetigt: boolean;
  totpAktiv: boolean;
  totpOk: boolean;
}

export type AnmeldeErgebnis = { token: string; sitzung: Sitzung } | { totpNoetig: true } | { fehler: 'daten' | 'code' };

export function anmelden(
  db: DB,
  haupt: Buffer,
  benutzername: string,
  passwort: string,
  code: string | undefined,
  herkunft: Herkunft,
): AnmeldeErgebnis {
  const r = db.prepare('SELECT * FROM users WHERE benutzername = ?').get(benutzername) as UserRow | undefined;
  const ok = pruefePasswort(passwort, r?.password_hash || DUMMY_HASH);
  if (!r || !ok || r.aktiv !== 1 || r.password_hash === '') {
    if (r) protokolliere(db, 'anmeldung_fehlgeschlagen', { userId: r.id, herkunft, details: { grund: r.aktiv !== 1 ? 'gesperrt' : 'passwort' } });
    else protokolliere(db, 'anmeldung_fehlgeschlagen', { herkunft, details: { grund: 'unbekannt', name: benutzername.slice(0, 32) } });
    return { fehler: 'daten' };
  }

  let totpOk = false;
  if (r.totp_aktiv === 1) {
    if (!code) return { totpNoetig: true };
    if (!zweiterFaktor(db, haupt, r, code.trim(), herkunft)) {
      protokolliere(db, 'code_falsch', { userId: r.id, herkunft });
      return { fehler: 'code' };
    }
    totpOk = true;
  }

  const token = randomBytes(32).toString('base64url');
  const ablauf = new Date(Date.now() + globaleEinstellungen(db).sitzung_tage * 86400000).toISOString();
  const s = db
    .prepare('INSERT INTO sessions(token_hash, user_id, totp_ok, expires_at, user_agent, ip, zuletzt) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING rowid')
    .get(tokenHash(token), r.id, totpOk ? 1 : 0, ablauf, (herkunft.ua ?? '').slice(0, 200), (herkunft.ip ?? '').slice(0, 64), jetzt()) as { rowid: number };
  if (totpOk || r.totp_aktiv !== 1) {
    db.prepare('UPDATE users SET letzte_anmeldung = ? WHERE id = ?').run(jetzt(), r.id);
    protokolliere(db, 'anmeldung', { userId: r.id, herkunft });
  }
  return {
    token,
    sitzung: {
      sitzungId: s.rowid,
      userId: r.id,
      benutzername: r.benutzername,
      anzeigename: r.anzeigename,
      admin: r.admin === 1,
      adminBestaetigt: false,
      totpAktiv: r.totp_aktiv === 1,
      totpOk,
    },
  };
}

export function pruefeSitzung(db: DB, token: string | undefined): Sitzung | null {
  if (!token) return null;
  const h = tokenHash(token);
  const r = db
    .prepare(
      `SELECT s.rowid AS sid, s.expires_at, s.totp_ok, s.zuletzt, s.admin_bis,
              u.id, u.benutzername, u.anzeigename, u.admin, u.aktiv, u.totp_aktiv
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
    )
    .get(h) as
    | {
        sid: number;
        expires_at: string;
        totp_ok: number;
        zuletzt: string | null;
        admin_bis: string | null;
        id: number;
        benutzername: string;
        anzeigename: string;
        admin: number;
        aktiv: number;
        totp_aktiv: number;
      }
    | undefined;
  if (!r) return null;
  const nun = jetzt();
  if (r.expires_at < nun || r.aktiv !== 1) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(h);
    return null;
  }
  // letzte Nutzung höchstens alle 5 Minuten schreiben
  if (!r.zuletzt || Date.parse(nun) - Date.parse(r.zuletzt) > 5 * 60000) db.prepare('UPDATE sessions SET zuletzt = ? WHERE token_hash = ?').run(nun, h);
  return {
    sitzungId: r.sid,
    userId: r.id,
    benutzername: r.benutzername,
    anzeigename: r.anzeigename,
    admin: r.admin === 1,
    adminBestaetigt: r.admin === 1 && !!r.admin_bis && r.admin_bis > nun,
    totpAktiv: r.totp_aktiv === 1,
    totpOk: r.totp_ok === 1,
  };
}

export function abmelden(db: DB, token: string | undefined): void {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
}

export function aufraeumen(db: DB): void {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(jetzt());
}

export interface SitzungsInfo {
  id: number;
  aktuell: boolean;
  geraet: string;
  ip: string;
  created_at: string;
  zuletzt: string | null;
}

export function listeSitzungen(db: DB, userId: number, aktuelleId?: number): SitzungsInfo[] {
  const rows = db
    .prepare('SELECT rowid AS id, user_agent, ip, created_at, zuletzt FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY coalesce(zuletzt, created_at) DESC')
    .all(userId, jetzt()) as unknown as { id: number; user_agent: string; ip: string; created_at: string; zuletzt: string | null }[];
  return rows.map((r) => ({ id: r.id, aktuell: r.id === aktuelleId, geraet: geraet(r.user_agent), ip: r.ip, created_at: r.created_at, zuletzt: r.zuletzt }));
}

export function beendeSitzung(db: DB, userId: number, sitzungId: number): boolean {
  return Number(db.prepare('DELETE FROM sessions WHERE rowid = ? AND user_id = ?').run(sitzungId, userId).changes) === 1;
}

export function beendeAndereSitzungen(db: DB, userId: number, ausserId: number | null): number {
  return Number(db.prepare('DELETE FROM sessions WHERE user_id = ? AND rowid != ?').run(userId, ausserId ?? -1).changes);
}

export function anzahlSitzungen(db: DB, userId: number): number {
  return (db.prepare('SELECT count(*) n FROM sessions WHERE user_id = ? AND expires_at > ?').get(userId, jetzt()) as { n: number }).n;
}

// ---------- Admin-Bestätigung ("sudo") ----------

/** Bestätigt Admin-Aktionen für 15 Minuten: per TOTP-Code bzw. ohne TOTP per Passwort. */
export function bestaetigeAdmin(db: DB, haupt: Buffer, s: Sitzung, eingabe: { code?: unknown; passwort?: unknown }, herkunft: Herkunft): boolean {
  const r = userRow(db, s.userId);
  if (r.admin !== 1) throw new Fehler(403, 'Nur für Admins');
  let ok = false;
  if (r.totp_aktiv === 1) ok = typeof eingabe.code === 'string' && totpGueltig(db, haupt, r, eingabe.code.trim());
  else ok = typeof eingabe.passwort === 'string' && pruefePasswort(eingabe.passwort, r.password_hash || DUMMY_HASH);
  protokolliere(db, ok ? 'admin_bestaetigt' : 'admin_bestaetigung_fehlgeschlagen', { userId: r.id, herkunft });
  if (ok) {
    const bis = new Date(Date.now() + ADMIN_BESTAETIGUNG_MIN * 60000).toISOString();
    db.prepare('UPDATE sessions SET admin_bis = ? WHERE rowid = ?').run(bis, s.sitzungId);
  }
  return ok;
}

// ---------- TOTP einrichten und umziehen ----------

/** Erzeugt ein neues (noch inaktives) TOTP-Geheimnis. */
export function totpVorbereiten(db: DB, haupt: Buffer, userId: number): { geheimnis: string; uri: string } {
  const r = userRow(db, userId);
  if (r.totp_aktiv === 1) throw new Fehler(409, 'Zwei-Faktor-Anmeldung ist bereits eingerichtet');
  const geheimnis = neuesGeheimnis();
  db.prepare('UPDATE users SET totp_geheimnis = ? WHERE id = ?').run(verschluessele(haupt, geheimnis, `totp:${userId}`), userId);
  return { geheimnis, uri: otpauthUri(geheimnis, r.benutzername) };
}

/**
 * Aktiviert TOTP nach erfolgreicher Prüfung eines Codes; die aktuelle Sitzung gilt danach als bestätigt.
 * Liefert die Wiederherstellungscodes (einmalig im Klartext).
 */
export function totpAktivieren(db: DB, haupt: Buffer, userId: number, code: string, token: string, herkunft: Herkunft): string[] {
  const r = userRow(db, userId);
  if (r.totp_aktiv === 1) throw new Fehler(409, 'Zwei-Faktor-Anmeldung ist bereits eingerichtet');
  if (!r.totp_geheimnis) throw new Fehler(400, 'Bitte zuerst einrichten');
  const schritt = pruefeCode(entschluessele(haupt, r.totp_geheimnis, `totp:${userId}`), code);
  if (schritt === null) throw new Fehler(400, 'Code stimmt nicht. Uhrzeit des Handys prüfen und erneut versuchen.');
  db.prepare('UPDATE users SET totp_aktiv = 1, totp_letzter_schritt = ?, letzte_anmeldung = ? WHERE id = ?').run(schritt, jetzt(), userId);
  // alle anderen Sitzungen beenden, diese bestätigen
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, tokenHash(token));
  db.prepare('UPDATE sessions SET totp_ok = 1 WHERE token_hash = ?').run(tokenHash(token));
  protokolliere(db, 'totp_eingerichtet', { userId, herkunft });
  return erzeugeCodes(db, userId);
}

/** Umzug auf ein neues Gerät, Schritt 1: mit gültigem Code (altes Gerät oder Wiederherstellungscode) neues Geheimnis anfordern. */
export function totpWechselStart(db: DB, haupt: Buffer, userId: number, code: unknown, herkunft: Herkunft): { geheimnis: string; uri: string } {
  const r = userRow(db, userId);
  if (r.totp_aktiv !== 1) throw new Fehler(409, 'Zwei-Faktor-Anmeldung ist nicht eingerichtet');
  if (typeof code !== 'string' || !zweiterFaktor(db, haupt, r, code.trim(), herkunft)) {
    protokolliere(db, 'code_falsch', { userId, herkunft, details: { bei: 'totp_wechsel' } });
    throw new Fehler(400, 'Code stimmt nicht');
  }
  const geheimnis = neuesGeheimnis();
  db.prepare('UPDATE users SET totp_neu = ? WHERE id = ?').run(verschluessele(haupt, geheimnis, `totp_neu:${userId}`), userId);
  return { geheimnis, uri: otpauthUri(geheimnis, r.benutzername) };
}

/** Schritt 2: Code des neuen Geräts bestätigt den Wechsel. */
export function totpWechselBestaetigen(db: DB, haupt: Buffer, userId: number, code: unknown, herkunft: Herkunft): void {
  const r = userRow(db, userId);
  if (!r.totp_neu) throw new Fehler(400, 'Bitte den Wechsel zuerst starten');
  const geheimnis = entschluessele(haupt, r.totp_neu, `totp_neu:${userId}`);
  const schritt = typeof code === 'string' ? pruefeCode(geheimnis, code.trim()) : null;
  if (schritt === null) throw new Fehler(400, 'Code des neuen Geräts stimmt nicht');
  db.prepare('UPDATE users SET totp_geheimnis = ?, totp_neu = NULL, totp_letzter_schritt = ? WHERE id = ?').run(
    verschluessele(haupt, geheimnis, `totp:${userId}`),
    schritt,
    userId,
  );
  protokolliere(db, 'totp_gewechselt', { userId, herkunft });
}

/** Neue Wiederherstellungscodes, nur mit aktuellem Code. */
export function neueCodes(db: DB, haupt: Buffer, userId: number, code: unknown, herkunft: Herkunft): string[] {
  const r = userRow(db, userId);
  if (r.totp_aktiv !== 1) throw new Fehler(409, 'Zwei-Faktor-Anmeldung ist nicht eingerichtet');
  if (typeof code !== 'string' || !zweiterFaktor(db, haupt, r, code.trim(), herkunft)) {
    protokolliere(db, 'code_falsch', { userId, herkunft, details: { bei: 'codes_neu' } });
    throw new Fehler(400, 'Code stimmt nicht');
  }
  protokolliere(db, 'codes_neu', { userId, herkunft });
  return erzeugeCodes(db, userId);
}

// ---------- Bremse gegen Passwort-Raten ----------

/** Je Schlüssel (Benutzername bzw. IP): nach 5 Fehlversuchen exponentiell wachsende Sperre, max. 15 min. */
export class LoginBremse {
  private eintraege = new Map<string, { fehler: number; gesperrtBis: number }>();

  wartezeitMs(...schluessel: string[]): number {
    const nun = Date.now();
    return Math.max(0, ...schluessel.map((s) => (this.eintraege.get(s)?.gesperrtBis ?? 0) - nun));
  }

  /** Liefert die Schlüssel, die durch diesen Fehlversuch neu gesperrt wurden (für das Sicherheitsprotokoll). */
  fehlversuch(...schluessel: string[]): string[] {
    const gesperrt: string[] = [];
    for (const s of schluessel) {
      const e = this.eintraege.get(s) ?? { fehler: 0, gesperrtBis: 0 };
      e.fehler++;
      if (e.fehler >= 5) {
        e.gesperrtBis = Date.now() + Math.min(15 * 60, 2 ** (e.fehler - 5) * 5) * 1000;
        gesperrt.push(s);
      }
      this.eintraege.set(s, e);
    }
    if (this.eintraege.size > 10000) this.eintraege.clear(); // Speicher begrenzen
    return gesperrt;
  }

  erfolg(...schluessel: string[]): void {
    for (const s of schluessel) this.eintraege.delete(s);
  }
}
