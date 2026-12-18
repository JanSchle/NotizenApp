// Zugänge für Personen: je Person ein API-Schlüssel, mit dem die Tools dieser Person ihre Aufgaben beim
// Benutzer abrufen und zurückschreiben (REST unter /api/extern, eigener MCP-Endpunkt, Doku per API).
//
// Hier: Schlüssel anlegen, prüfen und widerrufen sowie die Routen für den Besitzer (nur aus einer Sitzung
// mit Zwei-Faktor-Anmeldung, nie per Token). Was die Person mit dem Schlüssel sieht und darf, steht in
// server/extern.ts. Opt-in-Funktion „personenzugang“: ausgeschaltet lehnt der Server alle Schlüssel ab.
//
// Schlüssel: 256 Bit Zufall mit eigenem Präfix (pers_), gespeichert nur als SHA-256-Hash, Klartext nur
// einmal beim Anlegen. Ein Passwortwechsel widerruft sie (tokens.ts, widerrufeAlleTokens). Eine Sicherung
// enthält sie nicht; beim Einspielen werden die Personen neu angelegt und die Schlüssel damit gelöscht.

import { createHash, randomBytes } from 'node:crypto';
import type { DB } from '../db.ts';
import type { AlltagModul } from './basis.ts';
import type { AngemeldeteAnfrage } from '../app.ts';
import { Fehler, holePerson } from '../repo.ts';
import { funktionAn } from '../funktionen.ts';
import { protokolliere } from '../konten.ts';
import { istRunde } from '../../shared/types.ts';
import { MAX_PERSON_ZUGAENGE, PERSON_PRAEFIX, type PersonZugang } from '../../shared/personenzugang.ts';

const MAX_ABLAUF_TAGE = 366;
export const TEXT_AUS = 'Die Funktion „Zugänge für Personen“ ist ausgeschaltet (Einstellungen → Funktionen).';

interface Zeile {
  id: number;
  person_id: number;
  name: string;
  kennung: string;
  rechte: string;
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');

function leseRechte(json: string): string[] {
  try {
    const x = JSON.parse(json);
    return Array.isArray(x) ? x.filter((r): r is string => typeof r === 'string') : [];
  } catch {
    return [];
  }
}

const zuZugang = (r: Zeile): PersonZugang => {
  const rechte = leseRechte(r.rechte);
  return {
    id: r.id,
    person_id: r.person_id,
    name: r.name,
    kennung: r.kennung,
    schreiben: rechte.includes('schreiben'),
    notizen: rechte.includes('notizen'),
    created_at: r.created_at,
    last_used_at: r.last_used_at,
    expires_at: r.expires_at,
    revoked_at: r.revoked_at,
  };
};

const SPALTEN = 'id, person_id, name, kennung, rechte, created_at, last_used_at, expires_at, revoked_at';

/** Schlüssel einer Person (personId) oder aller Personen des Benutzers, aktive zuerst. */
export function listePersonZugaenge(db: DB, userId: number, personId?: number): PersonZugang[] {
  const rows = (
    personId === undefined
      ? db.prepare(`SELECT ${SPALTEN} FROM person_zugaenge WHERE user_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC`).all(userId)
      : db
          .prepare(`SELECT ${SPALTEN} FROM person_zugaenge WHERE user_id = ? AND person_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC`)
          .all(userId, personId)
  ) as unknown as Zeile[];
  return rows.map(zuZugang);
}

/** Legt einen Schlüssel an. Der Klartext wird nur hier zurückgegeben und nirgends gespeichert. */
export function legePersonZugangAn(
  db: DB,
  userId: number,
  personId: number,
  e: { name?: unknown; schreiben?: unknown; notizen?: unknown; ablaufTage?: unknown },
): { schluessel: string; eintrag: PersonZugang } {
  if (typeof e.name !== 'string' || !e.name.trim()) throw new Fehler(400, 'Name fehlt');
  const name = e.name.trim().replace(/\s+/g, ' ');
  if (name.length > 60) throw new Fehler(400, 'Name zu lang (max. 60 Zeichen)');
  for (const f of ['schreiben', 'notizen'] as const)
    if (e[f] !== undefined && typeof e[f] !== 'boolean') throw new Fehler(400, `${f}: true oder false`);
  let ablauf: string | null = null;
  if (e.ablaufTage !== undefined && e.ablaufTage !== null) {
    if (typeof e.ablaufTage !== 'number' || !Number.isInteger(e.ablaufTage) || e.ablaufTage < 1 || e.ablaufTage > MAX_ABLAUF_TAGE)
      throw new Fehler(400, `Ablauf: 1 bis ${MAX_ABLAUF_TAGE} Tage oder unbegrenzt`);
    ablauf = new Date(Date.now() + e.ablaufTage * 86400000).toISOString();
  }
  // Der Name kennzeichnet die Einträge der Person im Verlauf (Quelle extern:<Name>) und gehört deshalb zu genau einer Person
  if (db.prepare('SELECT 1 FROM person_zugaenge WHERE user_id = ? AND name = ? AND person_id != ?').get(userId, name, personId))
    throw new Fehler(409, 'Diesen Namen hat schon ein Schlüssel einer anderen Person. Bitte einen anderen wählen.');
  const jetzt = new Date().toISOString();
  const aktiv = (
    db
      .prepare('SELECT count(*) n FROM person_zugaenge WHERE user_id = ? AND person_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)')
      .get(userId, personId, jetzt) as { n: number }
  ).n;
  if (aktiv >= MAX_PERSON_ZUGAENGE) throw new Fehler(409, `Höchstens ${MAX_PERSON_ZUGAENGE} aktive Schlüssel je Person. Bitte alte widerrufen.`);

  const rechte = ['lesen', ...(e.schreiben === true ? ['schreiben'] : []), ...(e.notizen === true ? ['notizen'] : [])];
  const schluessel = PERSON_PRAEFIX + randomBytes(32).toString('base64url');
  const r = db
    .prepare(`INSERT INTO person_zugaenge(user_id, person_id, name, token_hash, kennung, rechte, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${SPALTEN}`)
    .get(userId, personId, name, hash(schluessel), schluessel.slice(0, PERSON_PRAEFIX.length + 4), JSON.stringify(rechte), ablauf) as unknown as Zeile;
  return { schluessel, eintrag: zuZugang(r) };
}

export function widerrufePersonZugang(db: DB, userId: number, personId: number, id: number): PersonZugang {
  const r = db.prepare(`SELECT ${SPALTEN} FROM person_zugaenge WHERE id = ? AND user_id = ? AND person_id = ?`).get(id, userId, personId) as Zeile | undefined;
  if (!r) throw new Fehler(404, 'Schlüssel nicht gefunden');
  if (!r.revoked_at) db.prepare('UPDATE person_zugaenge SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  return zuZugang(db.prepare(`SELECT ${SPALTEN} FROM person_zugaenge WHERE id = ?`).get(id) as unknown as Zeile);
}

/** Zugang über einen gültigen Personen-Schlüssel. */
export interface PersonSchluesselZugang {
  id: number;
  userId: number;
  personId: number;
  name: string;
  schreiben: boolean;
  notizen: boolean;
  expires_at: string | null;
}

/**
 * Prüft einen Personen-Schlüssel; null bei falschem Präfix, unbekannt, widerrufen, abgelaufen oder
 * deaktiviertem Benutzer. Ob die Funktion beim Besitzer eingeschaltet ist, prüft server/extern.ts.
 */
export function pruefePersonSchluessel(db: DB, schluessel: string): PersonSchluesselZugang | null {
  if (!schluessel.startsWith(PERSON_PRAEFIX) || schluessel.length > 100) return null;
  const r = db
    .prepare(
      `SELECT z.id, z.user_id, z.person_id, z.name, z.rechte, z.expires_at, z.revoked_at, u.aktiv
       FROM person_zugaenge z JOIN users u ON u.id = z.user_id WHERE z.token_hash = ?`,
    )
    .get(hash(schluessel)) as
    | { id: number; user_id: number; person_id: number; name: string; rechte: string; expires_at: string | null; revoked_at: string | null; aktiv: number }
    | undefined;
  const jetzt = new Date().toISOString();
  if (!r || r.revoked_at || r.aktiv !== 1 || (r.expires_at && r.expires_at <= jetzt)) return null;
  // letzte Nutzung höchstens einmal pro Stunde schreiben (wie bei den API-Tokens)
  const vorStunde = new Date(Date.now() - 3600000).toISOString();
  db.prepare('UPDATE person_zugaenge SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)').run(jetzt, r.id, vorStunde);
  const rechte = leseRechte(r.rechte);
  return {
    id: r.id,
    userId: r.user_id,
    personId: r.person_id,
    name: r.name,
    schreiben: rechte.includes('schreiben'),
    notizen: rechte.includes('notizen'),
    expires_at: r.expires_at,
  };
}

/** Namen aller Schlüssel einer Person (auch widerrufene): Quellen ihrer Einträge im Verlauf. */
export function schluesselNamen(db: DB, userId: number, personId: number): string[] {
  return (db.prepare('SELECT DISTINCT name FROM person_zugaenge WHERE user_id = ? AND person_id = ?').all(userId, personId) as { name: string }[]).map(
    (r) => r.name,
  );
}

// ---------- Routen für den Besitzer ----------

const zahl = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new Fehler(400, 'Ungültige ID');
  return n;
};

/** Nur in einer Sitzung mit bestätigter Zwei-Faktor-Anmeldung (wie bei den API-Tokens). */
function mitTotp(c: AngemeldeteAnfrage): void {
  if (!c.sitzung.totpAktiv || !c.sitzung.totpOk) throw new Fehler(403, 'Für Zugänge zuerst die Zwei-Faktor-Anmeldung einrichten und damit anmelden');
}

const ZUGANG_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    person_id: { type: 'integer' },
    name: { type: 'string' },
    kennung: { type: 'string', description: 'Anfang des Schlüssels, z. B. pers_Ab3x' },
    schreiben: { type: 'boolean' },
    notizen: { type: 'boolean', description: 'Notizen teilen' },
    created_at: { type: 'string', format: 'date-time' },
    last_used_at: { type: ['string', 'null'], format: 'date-time' },
    expires_at: { type: ['string', 'null'], format: 'date-time' },
    revoked_at: { type: ['string', 'null'], format: 'date-time' },
  },
};
const okJson = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });
const NUR_SITZUNG = 'Nur in der angemeldeten Oberfläche mit Zwei-Faktor-Anmeldung, nie mit API-Token. Die Person selbst nutzt die Schnittstelle unter /api/extern (eigene Beschreibung: GET /api/extern/openapi.json mit dem Personen-Schlüssel).';

export const modul: AlltagModul = {
  name: 'personenzugang',
  doku: {
    'GET /api/personen/{id}/zugaenge': {
      tag: 'Personen',
      summary: 'Zugänge für Personen: Schlüssel einer Person auflisten (ohne Klartext)',
      description: NUR_SITZUNG,
      antwort: { 200: okJson({ type: 'array', items: ZUGANG_SCHEMA }) },
    },
    'POST /api/personen/{id}/zugaenge': {
      tag: 'Personen',
      summary: 'Zugänge für Personen: Schlüssel anlegen (Klartext nur in dieser Antwort)',
      description: `${NUR_SITZUNG} Nur mit eingeschalteter Funktion „Zugänge für Personen“.`,
      body: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', maxLength: 60, description: 'z. B. „Jira-Skript von Martina“; erscheint als Quelle im Verlauf' },
          schreiben: { type: 'boolean', default: false, description: 'erledigt melden, kommentieren, Datum vorschlagen, Themen anlegen' },
          notizen: { type: 'boolean', default: false, description: 'Notizen an den Aufgaben mitliefern' },
          ablaufTage: { type: ['integer', 'null'], minimum: 1, maximum: MAX_ABLAUF_TAGE },
        },
      },
      antwort: {
        201: okJson({ type: 'object', properties: { schluessel: { type: 'string', description: 'pers_…, nur jetzt sichtbar' }, eintrag: ZUGANG_SCHEMA } }, 'Angelegt'),
      },
    },
    'DELETE /api/personen/{id}/zugaenge/{zid}': {
      tag: 'Personen',
      summary: 'Zugänge für Personen: Schlüssel widerrufen',
      description: NUR_SITZUNG,
      antwort: { 200: okJson(ZUGANG_SCHEMA) },
    },
  },
  routen: (r) => {
    const person = (c: AngemeldeteAnfrage) => holePerson(c.k, zahl(c.params.id)); // 404 bei fremden Personen
    r.nurSitzung('GET', '/api/personen/:id/zugaenge', (c) => ({ json: listePersonZugaenge(r.db, c.sitzung.userId, person(c).id) }));
    r.nurSitzung('POST', '/api/personen/:id/zugaenge', async (c) => {
      mitTotp(c);
      const p = person(c);
      if (!funktionAn(c.k, 'personenzugang')) throw new Fehler(403, TEXT_AUS);
      if (istRunde(p)) throw new Fehler(400, 'Schlüssel gibt es nur für einzelne Personen, nicht für Runden');
      if (!p.aktiv) throw new Fehler(400, 'Die Person ist als inaktiv markiert');
      const t = legePersonZugangAn(r.db, c.sitzung.userId, p.id, await c.body());
      protokolliere(r.db, 'personenzugang_angelegt', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { zugang: t.eintrag.id } });
      return { status: 201, json: t };
    });
    r.nurSitzung('DELETE', '/api/personen/:id/zugaenge/:zid', (c) => {
      mitTotp(c);
      const z = widerrufePersonZugang(r.db, c.sitzung.userId, person(c).id, zahl(c.params.zid));
      protokolliere(r.db, 'personenzugang_widerrufen', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { zugang: z.id } });
      return { json: z };
    });
  },
};
