// Kontoverwaltung: globale Einstellungen, Sicherheitsprotokoll, Einmal-Links (Einladung, Reset)
// und Wiederherstellungscodes. Alles ohne Zugriff auf Inhalte der Benutzer.

import { createHash, randomBytes } from 'node:crypto';
import type { DB } from './db.ts';
import type { RollenDef } from '../shared/types.ts';
import { VORLAGE_ROLLEN } from '../shared/types.ts';
import { Fehler, pruefeRollen } from './repo.ts';

const jetzt = () => new Date().toISOString();
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// ---------- Globale Einstellungen (settings mit user_id = 0, Klartext, keine Inhalte) ----------

export interface GlobaleEinstellungen {
  einladung_stunden: number;
  sitzung_tage: number;
  passwort_min: number;
  protokoll_tage: number;
  rollen_vorlage: RollenDef[];
}

const GRENZEN: Record<Exclude<keyof GlobaleEinstellungen, 'rollen_vorlage'>, [number, number, number]> = {
  // [Standard, min, max]
  einladung_stunden: [72, 1, 336],
  sitzung_tage: [30, 1, 365],
  passwort_min: [12, 10, 64],
  protokoll_tage: [180, 30, 730],
};

export function globaleEinstellungen(db: DB): GlobaleEinstellungen {
  const rows = db.prepare('SELECT key, value FROM settings WHERE user_id = 0').all() as unknown as { key: string; value: string }[];
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const zahl = (k: keyof typeof GRENZEN) => {
    const [std, min, max] = GRENZEN[k];
    const n = Number(m.get(k));
    return Number.isInteger(n) && n >= min && n <= max ? n : std;
  };
  let vorlage = VORLAGE_ROLLEN;
  try {
    if (m.has('rollen_vorlage')) vorlage = pruefeRollen(JSON.parse(m.get('rollen_vorlage')!));
  } catch {
    /* ungültig gespeichert: Standard */
  }
  return {
    einladung_stunden: zahl('einladung_stunden'),
    sitzung_tage: zahl('sitzung_tage'),
    passwort_min: zahl('passwort_min'),
    protokoll_tage: zahl('protokoll_tage'),
    rollen_vorlage: vorlage,
  };
}

export function setzeGlobaleEinstellungen(db: DB, teil: Record<string, unknown>): GlobaleEinstellungen {
  const schreibe = db.prepare(
    'INSERT INTO settings(user_id, key, value) VALUES (0, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value',
  );
  for (const [k, v] of Object.entries(teil)) {
    if (k === 'rollen_vorlage') {
      schreibe.run(k, JSON.stringify(pruefeRollen(v)));
    } else if (k in GRENZEN) {
      const [, min, max] = GRENZEN[k as keyof typeof GRENZEN];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Fehler(400, `${k}: Wert zwischen ${min} und ${max}`);
      schreibe.run(k, String(v));
    } else throw new Fehler(400, `Unbekannte Einstellung: ${k}`);
  }
  return globaleEinstellungen(db);
}

// ---------- Sicherheitsprotokoll ----------

export type Ereignis =
  | 'anmeldung'
  | 'anmeldung_fehlgeschlagen'
  | 'code_falsch'
  | 'wiederherstellungscode_benutzt'
  | 'abmeldung'
  | 'passwort_geaendert'
  | 'totp_eingerichtet'
  | 'totp_gewechselt'
  | 'codes_neu'
  | 'link_eingeloest'
  | 'link_ungueltig'
  | 'sitzung_beendet'
  | 'admin_bestaetigt'
  | 'admin_bestaetigung_fehlgeschlagen'
  | 'benutzer_eingeladen'
  | 'einladung_erneuert'
  | 'reset_link'
  | 'gesperrt'
  | 'entsperrt'
  | 'totp_zurueckgesetzt'
  | 'sitzungen_beendet'
  | 'admin_recht'
  | 'anzeigename_geaendert'
  | 'benutzer_geloescht'
  | 'einstellungen_geaendert'
  | 'token_angelegt'
  | 'token_widerrufen'
  | 'personenzugang_angelegt'
  | 'personenzugang_widerrufen'
  | 'sicherung_eingespielt'
  | 'erinnerungen_geaendert'
  | 'zusammenarbeit_geaendert'
  | 'gesperrt_fehlversuche'
  | 'export'
  | 'datenauskunft'
  | 'konto_selbst_geloescht'
  | 'loeschfristen_geaendert'
  | 'loeschung_aufgeschoben';

export interface Herkunft {
  ip?: string;
  ua?: string;
}

/** Kurze Gerätebezeichnung aus dem User-Agent, z. B. "iPhone · Safari". */
export function geraet(ua = ''): string {
  if (!ua) return '';
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : /node|undici|curl|claude/i.test(ua)
            ? 'Programm'
            : '';
  return [system, browser].filter(Boolean).join(' · ') || ua.slice(0, 40);
}

/** Wird nach jedem Eintrag aufgerufen (z. B. für Sicherheitshinweise per E-Mail); Fehler darin sind unkritisch. */
type Melder = (db: DB, ereignis: Ereignis, userId: number, herkunft: Herkunft | undefined) => void;
let melder: Melder | null = null;
export function setzeMelder(m: Melder | null): void {
  melder = m;
}

export function protokolliere(
  db: DB,
  ereignis: Ereignis,
  e: { userId?: number | null; akteurId?: number | null; herkunft?: Herkunft; details?: Record<string, unknown> } = {},
): void {
  if (melder && e.userId) {
    try {
      melder(db, ereignis, e.userId, e.herkunft);
    } catch (err) {
      console.error('Benachrichtigung fehlgeschlagen:', err);
    }
  }
  db.prepare('INSERT INTO sicherheitslog(user_id, akteur_id, ereignis, ip, geraet, details) VALUES (?, ?, ?, ?, ?, ?)').run(
    e.userId ?? null,
    e.akteurId ?? null,
    ereignis,
    (e.herkunft?.ip ?? '').slice(0, 64),
    geraet(e.herkunft?.ua),
    JSON.stringify(e.details ?? {}),
  );
}

export interface ProtokollEintrag {
  id: number;
  created_at: string;
  ereignis: Ereignis;
  benutzer: string | null;
  akteur: string | null;
  ip: string;
  geraet: string;
  details: Record<string, unknown>;
}

export function leseProtokoll(db: DB, opt: { userId?: number; limit?: number; vorId?: number } = {}): ProtokollEintrag[] {
  const limit = Math.min(Math.max(opt.limit ?? 100, 1), 500);
  const bed: string[] = [];
  const werte: (number | string)[] = [];
  if (opt.userId !== undefined) {
    bed.push('l.user_id = ?');
    werte.push(opt.userId);
  }
  if (opt.vorId !== undefined) {
    bed.push('l.id < ?');
    werte.push(opt.vorId);
  }
  const rows = db
    .prepare(
      `SELECT l.id, l.created_at, l.ereignis, l.ip, l.geraet, l.details,
              u.benutzername AS benutzer, a.benutzername AS akteur
       FROM sicherheitslog l
       LEFT JOIN users u ON u.id = l.user_id
       LEFT JOIN users a ON a.id = l.akteur_id
       ${bed.length ? 'WHERE ' + bed.join(' AND ') : ''}
       ORDER BY l.id DESC LIMIT ${limit}`,
    )
    .all(...werte) as unknown as (Omit<ProtokollEintrag, 'details'> & { details: string })[];
  return rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(r.details);
    } catch {
      /* leer */
    }
    return { ...r, details };
  });
}

export function raeumeProtokoll(db: DB): void {
  const tage = globaleEinstellungen(db).protokoll_tage;
  db.prepare('DELETE FROM sicherheitslog WHERE created_at < ?').run(new Date(Date.now() - tage * 86400000).toISOString());
  db.prepare('DELETE FROM einmal_links WHERE expires_at < ?').run(jetzt());
}

// ---------- Einmal-Links ----------

export type LinkZweck = 'einladung' | 'reset';

export function erzeugeLink(db: DB, userId: number, zweck: LinkZweck, akteurId: number | null): { token: string; ablauf: string } {
  const token = randomBytes(32).toString('base64url');
  const ablauf = new Date(Date.now() + globaleEinstellungen(db).einladung_stunden * 3600000).toISOString();
  db.prepare('DELETE FROM einmal_links WHERE user_id = ?').run(userId); // es gilt immer nur der neueste Link
  db.prepare('INSERT INTO einmal_links(token_hash, user_id, zweck, erstellt_von, expires_at) VALUES (?, ?, ?, ?, ?)').run(
    sha256(token),
    userId,
    zweck,
    akteurId,
    ablauf,
  );
  return { token, ablauf };
}

export interface LinkInfo {
  userId: number;
  zweck: LinkZweck;
  benutzername: string;
  anzeigename: string;
  ablauf: string;
}

export function pruefeLink(db: DB, token: unknown): LinkInfo | null {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const r = db
    .prepare(
      `SELECT l.user_id, l.zweck, l.expires_at, u.benutzername, u.anzeigename, u.aktiv
       FROM einmal_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ?`,
    )
    .get(sha256(token)) as
    | { user_id: number; zweck: LinkZweck; expires_at: string; benutzername: string; anzeigename: string; aktiv: number }
    | undefined;
  if (!r || r.expires_at < jetzt() || r.aktiv !== 1) return null;
  return { userId: r.user_id, zweck: r.zweck, benutzername: r.benutzername, anzeigename: r.anzeigename, ablauf: r.expires_at };
}

export function entwerteLinks(db: DB, userId: number): void {
  db.prepare('DELETE FROM einmal_links WHERE user_id = ?').run(userId);
}

export function offenerLink(db: DB, userId: number): { zweck: LinkZweck; ablauf: string } | null {
  const r = db
    .prepare('SELECT zweck, expires_at FROM einmal_links WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1')
    .get(userId, jetzt()) as { zweck: LinkZweck; expires_at: string } | undefined;
  return r ? { zweck: r.zweck, ablauf: r.expires_at } : null;
}

// ---------- Wiederherstellungscodes ----------

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';
const CODE_MUSTER = /^[a-z2-7]{4}-?[a-z2-7]{4}-?[a-z2-7]{4}-?[a-z2-7]{4}$/;

function normalisiereCode(eingabe: string): string {
  return eingabe.toLowerCase().replace(/[\s-]/g, '');
}

export function istWiederherstellungscode(eingabe: string): boolean {
  return CODE_MUSTER.test(eingabe.trim().toLowerCase().replace(/\s/g, ''));
}

/** Erzeugt 10 neue Codes (je 80 Bit) und ersetzt alle alten. Klartext nur hier, gespeichert wird der Hash. */
export function erzeugeCodes(db: DB, userId: number): string[] {
  const codes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const b = randomBytes(16);
    let s = '';
    for (let j = 0; j < 16; j++) s += BASE32[b[j] & 31];
    codes.push(s.match(/.{4}/g)!.join('-'));
  }
  db.prepare('DELETE FROM wiederherstellung WHERE user_id = ?').run(userId);
  const ins = db.prepare('INSERT INTO wiederherstellung(user_id, code_hash) VALUES (?, ?)');
  for (const c of codes) ins.run(userId, sha256(`wh:${userId}:${normalisiereCode(c)}`));
  return codes;
}

/** Prüft einen Code und entwertet ihn. */
export function verbraucheCode(db: DB, userId: number, eingabe: string): boolean {
  const h = sha256(`wh:${userId}:${normalisiereCode(eingabe)}`);
  const r = db.prepare('UPDATE wiederherstellung SET benutzt_at = ? WHERE user_id = ? AND code_hash = ? AND benutzt_at IS NULL').run(jetzt(), userId, h);
  return Number(r.changes) === 1;
}

export function codesUebrig(db: DB, userId: number): number {
  return (db.prepare('SELECT count(*) n FROM wiederherstellung WHERE user_id = ? AND benutzt_at IS NULL').get(userId) as { n: number }).n;
}
