// Persönliche API-Tokens: 256 Bit Zufall mit erkennbarem Präfix, in der Datenbank nur als SHA-256-Hash.
// Opake Tokens statt JWT, weil JWT-Signaturen (ECDSA/RSA) nicht quantensicher sind.
//
// Rechtemodell: eine Liste benannter Rechte je Token. Neue Rechte (z. B. „scan“ für den
// Scan-Eingang in M2) werden in RECHTE ergänzt; Routen und MCP-Werkzeuge nennen das Recht,
// das sie brauchen.

import { createHash, randomBytes } from 'node:crypto';
import type { DB } from './db.ts';
import { Fehler } from './repo.ts';

export const TOKEN_PRAEFIX = 'aufg_';

export const RECHTE = {
  lesen: 'Aufgaben, Personen und Verlauf lesen',
  schreiben: 'Aufgaben anlegen und ändern, Verlauf eintragen',
  vertraulich: 'Vertrauliche Aufgaben im Klartext sehen und ändern',
  sicherung: 'Verschlüsselte Sicherung herunterladen; einspielen zusätzlich nur mit schreiben und vertraulich',
  scan: 'Notizbuch-Scans abholen und Vorschläge ablegen (Leser auf dem eigenen Rechner)',
} as const;
export type Recht = keyof typeof RECHTE;
export const ALLE_RECHTE = Object.keys(RECHTE) as Recht[];

const MAX_TOKENS = 20; // aktive Tokens je Benutzer
const MAX_ABLAUF_TAGE = 366;

export interface ApiToken {
  id: number;
  name: string;
  kennung: string; // Anfang des Tokens zum Wiedererkennen, z. B. aufg_Ab3x
  rechte: Recht[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
}

/** Zugang über ein gültiges Token. */
export interface TokenZugang {
  tokenId: number;
  userId: number;
  name: string;
  rechte: Recht[];
}

interface TokenRow extends Omit<ApiToken, 'rechte'> {
  rechte: string;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const zuToken = (r: TokenRow): ApiToken => ({
  id: r.id,
  name: r.name,
  kennung: r.kennung,
  rechte: leseRechte(r.rechte),
  created_at: r.created_at,
  last_used_at: r.last_used_at,
  expires_at: r.expires_at,
  revoked_at: r.revoked_at,
});

/** Unbekannte Rechte (etwa aus einer neueren Version) werden ignoriert, nie erweitert. */
function leseRechte(json: string): Recht[] {
  try {
    const liste = JSON.parse(json);
    return Array.isArray(liste) ? ALLE_RECHTE.filter((r) => liste.includes(r)) : [];
  } catch {
    return [];
  }
}

/** Prüft und vervollständigt Rechte: wer schreiben oder vertraulich darf, darf auch lesen. */
export function normalisiereRechte(eingabe: unknown): Recht[] {
  if (!Array.isArray(eingabe) || eingabe.some((r) => typeof r !== 'string' || !(r in RECHTE)))
    throw new Fehler(400, `Ungültige Rechte. Erlaubt: ${ALLE_RECHTE.join(', ')}`);
  const menge = new Set(eingabe as Recht[]);
  if (menge.size) menge.add('lesen');
  if (!menge.size) throw new Fehler(400, 'Mindestens ein Recht wählen');
  return ALLE_RECHTE.filter((r) => menge.has(r));
}

export function listeTokens(db: DB, userId: number): ApiToken[] {
  return (
    db.prepare('SELECT * FROM api_tokens WHERE user_id = ? ORDER BY revoked_at IS NOT NULL, created_at DESC').all(userId) as unknown as TokenRow[]
  ).map(zuToken);
}

/** Legt ein Token an. Der Klartext wird nur hier zurückgegeben und nirgends gespeichert. */
export function legeTokenAn(
  db: DB,
  userId: number,
  e: { name?: unknown; rechte?: unknown; ablaufTage?: unknown },
): { token: string; eintrag: ApiToken } {
  if (typeof e.name !== 'string' || !e.name.trim()) throw new Fehler(400, 'Name fehlt');
  const name = e.name.trim();
  if (name.length > 60) throw new Fehler(400, 'Name zu lang (max. 60 Zeichen)');
  const rechte = normalisiereRechte(e.rechte);
  let ablauf: string | null = null;
  if (e.ablaufTage !== undefined && e.ablaufTage !== null) {
    if (typeof e.ablaufTage !== 'number' || !Number.isInteger(e.ablaufTage) || e.ablaufTage < 1 || e.ablaufTage > MAX_ABLAUF_TAGE)
      throw new Fehler(400, `Ablauf: 1 bis ${MAX_ABLAUF_TAGE} Tage oder unbegrenzt`);
    ablauf = new Date(Date.now() + e.ablaufTage * 86400000).toISOString();
  }
  const aktiv = (
    db
      .prepare('SELECT count(*) n FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)')
      .get(userId, new Date().toISOString()) as { n: number }
  ).n;
  if (aktiv >= MAX_TOKENS) throw new Fehler(409, `Höchstens ${MAX_TOKENS} aktive API-Zugänge. Bitte alte widerrufen.`);

  const token = TOKEN_PRAEFIX + randomBytes(32).toString('base64url');
  const r = db
    .prepare('INSERT INTO api_tokens(user_id, name, token_hash, kennung, rechte, expires_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
    .get(userId, name, hash(token), token.slice(0, TOKEN_PRAEFIX.length + 4), JSON.stringify(rechte), ablauf) as unknown as TokenRow;
  return { token, eintrag: zuToken(r) };
}

export function widerrufeToken(db: DB, userId: number, id: number): ApiToken {
  const r = db.prepare('SELECT * FROM api_tokens WHERE id = ? AND user_id = ?').get(id, userId) as TokenRow | undefined;
  if (!r) throw new Fehler(404, 'API-Zugang nicht gefunden');
  if (!r.revoked_at) db.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  return zuToken(db.prepare('SELECT * FROM api_tokens WHERE id = ?').get(id) as unknown as TokenRow);
}

/** Widerruft alle Tokens eines Benutzers (Passwortwechsel, Deaktivierung), auch die Schlüssel seiner Personen. */
export function widerrufeAlleTokens(db: DB, userId: number): void {
  db.prepare('UPDATE api_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), userId);
  // Zugänge für Personen (server/alltag/personenzugang.ts)
  db.prepare('UPDATE person_zugaenge SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), userId);
}

/** Prüft ein Token; liefert null bei unbekannt, widerrufen, abgelaufen oder deaktiviertem Benutzer. */
export function pruefeToken(db: DB, token: string): TokenZugang | null {
  if (!token.startsWith(TOKEN_PRAEFIX) || token.length > 100) return null;
  const r = db
    .prepare(
      `SELECT t.id, t.user_id, t.name, t.rechte, t.expires_at, t.revoked_at, u.aktiv
       FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`,
    )
    .get(hash(token)) as
    | { id: number; user_id: number; name: string; rechte: string; expires_at: string | null; revoked_at: string | null; aktiv: number }
    | undefined;
  const jetzt = new Date().toISOString();
  if (!r || r.revoked_at || r.aktiv !== 1 || (r.expires_at && r.expires_at <= jetzt)) return null;
  // letzte Nutzung höchstens einmal pro Stunde schreiben (Sicherheitsübersicht, KONZEPT.md 21.5)
  const vorStunde = new Date(Date.now() - 3600000).toISOString();
  db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at < ?)').run(jetzt, r.id, vorStunde);
  return { tokenId: r.id, userId: r.user_id, name: r.name, rechte: leseRechte(r.rechte) };
}

/** Begrenzte Anfragerate je Token (gleitendes Fenster von einer Minute). */
export class Ratenbegrenzung {
  private fenster = new Map<number, number[]>();
  private proMinute: number;
  constructor(proMinute = 120) {
    this.proMinute = proMinute;
  }

  /** Liefert 0, wenn erlaubt, sonst die Wartezeit in Sekunden. */
  pruefe(tokenId: number): number {
    const jetzt = Date.now();
    const liste = (this.fenster.get(tokenId) ?? []).filter((t) => t > jetzt - 60000);
    if (liste.length >= this.proMinute) {
      this.fenster.set(tokenId, liste);
      return Math.ceil((liste[0] + 60000 - jetzt) / 1000);
    }
    liste.push(jetzt);
    this.fenster.set(tokenId, liste);
    return 0;
  }
}
