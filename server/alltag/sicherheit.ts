// Sicherheitsübersicht für Admins (KONZEPT.md Abschnitt 21.5): je Konto Zwei-Faktor, Rest-Codes, letzte
// Anmeldung, Fehlversuche, Sitzungen, API-Zugänge und offene Einladungen, dazu Hinweise. Admin-Mails bei
// Sperren und gehäuften Fehlversuchen, bei Admin-Recht, eingespielter Sicherung und gelöschten Konten,
// dazu ein Wochenbericht montags ab 7 Uhr. Nie Passwörter, Tokens oder Inhalte der Benutzer.

import type { DB } from '../db.ts';
import type { Doku } from '../openapi.ts';
import type { AlltagModul } from './basis.ts';
import { codesUebrig, protokolliere } from '../konten.ts';
import { mailBereit, type Nachricht } from '../mail.ts';
import { absatz, esc, F, karte, knopf, mailRahmen } from '../mail-html.ts';
import { mailAnAdmins } from '../adminmail.ts';
import { berlin } from '../erinnerung.ts';
import { Fehler } from '../repo.ts';

// ---------- Einstellungen (settings mit user_id = 0, keine Inhalte) ----------

export const ALARME_KEY = 'sicherheit_alarme';
export const LETZTE_ID_KEY = 'sicherheit_letzte_id';
export const GEMELDET_KEY = 'sicherheit_gemeldet';
export const WOCHENBERICHT_KEY = 'sicherheit_wochenbericht';

export interface Alarme {
  /** Konto oder IP wegen Fehlversuchen gesperrt bzw. mehr als 10 Fehlversuche in einer Stunde */
  sperre: boolean;
  /** Admin-Recht vergeben oder entzogen, Sicherung eingespielt, Konto durch einen Admin gelöscht */
  admin: boolean;
  /** Wochenbericht montags ab 7 Uhr */
  wochenbericht: boolean;
}

const STANDARD_ALARME: Alarme = { sperre: true, admin: true, wochenbericht: true };
const ALARM_FELDER = Object.keys(STANDARD_ALARME) as (keyof Alarme)[];

function lese(db: DB, key: string): string | undefined {
  return (db.prepare('SELECT value FROM settings WHERE user_id = 0 AND key = ?').get(key) as { value: string } | undefined)?.value;
}

function schreibe(db: DB, key: string, value: string): void {
  db.prepare('INSERT INTO settings(user_id, key, value) VALUES (0, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function leseAlarme(db: DB): Alarme {
  try {
    const roh = JSON.parse(lese(db, ALARME_KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(ALARM_FELDER.map((f) => [f, typeof roh[f] === 'boolean' ? roh[f] : STANDARD_ALARME[f]])) as unknown as Alarme;
  } catch {
    return { ...STANDARD_ALARME };
  }
}

export function setzeAlarme(db: DB, teil: unknown): Alarme {
  if (typeof teil !== 'object' || teil === null || Array.isArray(teil)) throw new Fehler(400, 'Objekt erwartet');
  const neu = leseAlarme(db);
  for (const [k, v] of Object.entries(teil)) {
    if (!ALARM_FELDER.includes(k as keyof Alarme)) throw new Fehler(400, `Unbekannte Einstellung: ${k}`);
    if (typeof v !== 'boolean') throw new Fehler(400, `${k}: true oder false`);
    neu[k as keyof Alarme] = v;
  }
  schreibe(db, ALARME_KEY, JSON.stringify(neu));
  return neu;
}

// ---------- Übersicht ----------

const FEHL_EREIGNISSE = ['anmeldung_fehlgeschlagen', 'code_falsch'] as const;
const FEHL_IN = `('${FEHL_EREIGNISSE.join("','")}')`;
const TAG = 86400000;
const UNGENUTZT_TAGE = 90;
const WENIGE_CODES = 2;
/** mehr als so viele Fehlversuche in einer Stunde je Konto oder IP lösen eine Mail aus */
export const FEHL_SCHWELLE = 10;

export interface TokenInfo {
  id: number;
  name: string;
  rechte: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
}

export interface KontoSicherheit {
  id: number;
  benutzername: string;
  anzeigename: string;
  admin: boolean;
  aktiv: boolean;
  eingeladen: boolean;
  email: boolean;
  zwei_faktor: boolean;
  rest_codes: number | null;
  letzte_anmeldung: string | null;
  fehlversuche_24h: number;
  fehlversuche_7t: number;
  gesperrt_7t: number;
  sitzungen: number;
  tokens: TokenInfo[];
  einladung: { zweck: string; ablauf: string } | null;
}

export type HinweisArt = 'ohne_anmeldung' | 'token_ungenutzt' | 'wenige_codes' | 'admin_ohne_mail';

export interface SicherheitsHinweis {
  art: HinweisArt;
  user_id: number;
  token_id?: number;
  text: string;
}

export interface Uebersicht {
  stand: string;
  konten: KontoSicherheit[];
  hinweise: SicherheitsHinweis[];
  alarme: Alarme;
  mail_bereit: boolean;
}

interface UserZeile {
  id: number;
  benutzername: string;
  anzeigename: string;
  admin: number;
  aktiv: number;
  password_hash: string;
  totp_aktiv: number;
  letzte_anmeldung: string | null;
  created_at: string;
  email: string | null;
}

const leseRechte = (json: string): string[] => {
  try {
    const l = JSON.parse(json);
    return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const datumDe = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : 'nie');
const nameVon = (k: Pick<KontoSicherheit, 'benutzername' | 'anzeigename'>) => (k.anzeigename ? `${k.anzeigename} (${k.benutzername})` : k.benutzername);

/** Übersicht je Konto mit Hinweisen. Liest nur Metadaten, keine Inhalte; Token-Geheimnisse und Hashes nie. */
export function uebersicht(db: DB, jetzt = new Date()): Uebersicht {
  const nun = jetzt.toISOString();
  const vor = (ms: number) => new Date(jetzt.getTime() - ms).toISOString();
  const users = db
    .prepare('SELECT id, benutzername, anzeigename, admin, aktiv, password_hash, totp_aktiv, letzte_anmeldung, created_at, email FROM users ORDER BY benutzername')
    .all() as unknown as UserZeile[];
  const fehl = db.prepare(`SELECT count(*) n FROM sicherheitslog WHERE user_id = ? AND ereignis IN ${FEHL_IN} AND created_at >= ?`);
  const gesperrt = db.prepare("SELECT count(*) n FROM sicherheitslog WHERE user_id = ? AND ereignis = 'gesperrt_fehlversuche' AND created_at >= ?");
  const sitzungen = db.prepare('SELECT count(*) n FROM sessions WHERE user_id = ? AND expires_at > ?');
  const tokens = db.prepare(
    'SELECT id, name, rechte, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at',
  );
  const link = db.prepare('SELECT zweck, expires_at FROM einmal_links WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1');
  const zahl = (stmt: ReturnType<DB['prepare']>, ...werte: (string | number)[]) => (stmt.get(...werte) as { n: number }).n;

  const konten: KontoSicherheit[] = users.map((u) => {
    const l = link.get(u.id, nun) as { zweck: string; expires_at: string } | undefined;
    return {
      id: u.id,
      benutzername: u.benutzername,
      anzeigename: u.anzeigename,
      admin: u.admin === 1,
      aktiv: u.aktiv === 1,
      eingeladen: u.password_hash === '',
      email: !!u.email,
      zwei_faktor: u.totp_aktiv === 1,
      rest_codes: u.totp_aktiv === 1 ? codesUebrig(db, u.id) : null,
      letzte_anmeldung: u.letzte_anmeldung,
      fehlversuche_24h: zahl(fehl, u.id, vor(TAG)),
      fehlversuche_7t: zahl(fehl, u.id, vor(7 * TAG)),
      gesperrt_7t: zahl(gesperrt, u.id, vor(7 * TAG)),
      sitzungen: zahl(sitzungen, u.id, nun),
      tokens: (tokens.all(u.id, nun) as unknown as (Omit<TokenInfo, 'rechte'> & { rechte: string })[]).map((t) => ({
        id: t.id,
        name: t.name,
        rechte: leseRechte(t.rechte),
        created_at: t.created_at,
        last_used_at: t.last_used_at,
        expires_at: t.expires_at,
      })),
      einladung: l ? { zweck: l.zweck, ablauf: l.expires_at } : null,
    };
  });

  const grenze = vor(UNGENUTZT_TAGE * TAG);
  const hinweise: SicherheitsHinweis[] = [];
  for (const k of konten) {
    if (!k.aktiv) continue;
    if (!k.eingeladen && (k.letzte_anmeldung ?? users.find((u) => u.id === k.id)!.created_at) < grenze)
      hinweise.push({
        art: 'ohne_anmeldung',
        user_id: k.id,
        text: `${nameVon(k)}: seit ${UNGENUTZT_TAGE} Tagen keine Anmeldung (zuletzt ${datumDe(k.letzte_anmeldung)}). Konto sperren, wenn es nicht mehr gebraucht wird.`,
      });
    for (const t of k.tokens)
      if ((t.last_used_at ?? t.created_at) < grenze)
        hinweise.push({
          art: 'token_ungenutzt',
          user_id: k.id,
          token_id: t.id,
          text: `${nameVon(k)}: API-Zugang „${t.name}“ seit ${UNGENUTZT_TAGE} Tagen ungenutzt (zuletzt ${datumDe(t.last_used_at)}). Die Person kann ihn unter Konto widerrufen.`,
        });
    if (k.zwei_faktor && k.rest_codes !== null && k.rest_codes <= WENIGE_CODES)
      hinweise.push({
        art: 'wenige_codes',
        user_id: k.id,
        text: `${nameVon(k)}: nur noch ${k.rest_codes} Wiederherstellungscode${k.rest_codes === 1 ? '' : 's'}. Neue Codes gibt es unter Konto.`,
      });
    if (k.admin && !k.eingeladen && !k.email)
      hinweise.push({ art: 'admin_ohne_mail', user_id: k.id, text: `${nameVon(k)}: Admin ohne E-Mail-Adresse, bekommt keine Sicherheits-Mails.` });
  }
  return { stand: nun, konten, hinweise, alarme: leseAlarme(db), mail_bereit: mailBereit(db) };
}

// ---------- Admin-Mails ----------

interface LogZeile {
  id: number;
  created_at: string;
  user_id: number | null;
  akteur_id: number | null;
  ereignis: string;
  ip: string;
  details: string;
}

// Selbst gelöschte Konten meldet das Modul Datenschutz sofort und immer (KONZEPT.md 21.4), hier nicht noch einmal.
const ADMIN_EREIGNISSE = ['admin_recht', 'sicherung_eingespielt', 'benutzer_geloescht'];

const zeitDe = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'short' });

function details(z: LogZeile): Record<string, unknown> {
  try {
    const d = JSON.parse(z.details);
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
  }
}

/** Benutzername zu einer Id (gelöschte Konten: Name aus den Details, sonst „Konto #id“). */
function kontoName(db: DB, id: number | null, ersatz?: unknown): string {
  if (id === null) return typeof ersatz === 'string' && ersatz ? ersatz : 'unbekannt';
  const u = db.prepare('SELECT benutzername FROM users WHERE id = ?').get(id) as { benutzername: string } | undefined;
  return u?.benutzername ?? (typeof ersatz === 'string' && ersatz ? ersatz : `Konto #${id}`);
}

function adminText(db: DB, z: LogZeile): string {
  const d = details(z);
  const wer = kontoName(db, z.user_id, d.benutzername);
  const durch = z.akteur_id !== null && z.akteur_id !== z.user_id ? ` durch „${kontoName(db, z.akteur_id)}“` : '';
  switch (z.ereignis) {
    case 'admin_recht':
      return `Admin-Recht für „${wer}“ ${d.admin ? 'vergeben' : 'entzogen'}${durch}`;
    case 'sicherung_eingespielt':
      return `„${wer}“ hat eine Sicherung in das eigene Konto eingespielt${typeof d.durch === 'string' ? ` (über ${d.durch})` : ''}`;
    case 'benutzer_geloescht':
      return `Konto „${wer}“ gelöscht${durch}`;
    case 'konto_selbst_geloescht':
      return `„${wer}“ hat das eigene Konto gelöscht`;
    default:
      return z.ereignis;
  }
}

const adminZeile = (db: DB, z: LogZeile) => `${zeitDe(z.created_at)}: ${adminText(db, z)}`;

type Sender = (n: Omit<Nachricht, 'an'>) => Promise<unknown>;

const FUSS = 'Diese Mail geht an alle Admins mit hinterlegter Adresse. Ein- und ausschalten unter Verwaltung → Sicherheit.';

function baueMail(betreff: string, unterzeile: string, einleitung: string, zeilen: string[], adresse: string | undefined, extra = ''): Omit<Nachricht, 'an'> {
  const basis = adresse?.replace(/\/+$/, '');
  const liste = zeilen
    .map((z) => `<tr><td style="padding:8px 0;border-top:1px solid ${F.linie};font-size:15px;line-height:21px;color:${F.text}">${esc(z)}</td></tr>`)
    .join('');
  return {
    betreff,
    text: `Hallo,\n\n${einleitung}\n\n${zeilen.map((z) => `- ${z}`).join('\n')}${extra ? `\n\n${extra}` : ''}${basis ? `\n\nZur Verwaltung: ${basis}/#/verwaltung` : ''}\n\n--\n${FUSS}`,
    html: mailRahmen({
      titel: betreff,
      unterzeile,
      anrede: 'Hallo,',
      einleitung,
      inhalt:
        karte(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${liste}</table>`, { farbe: F.rot }) +
        (extra ? absatz(esc(extra)) : '') +
        (basis ? knopf('Verwaltung öffnen', `${basis}/#/verwaltung`) : ''),
      fuss: FUSS,
    }),
  };
}

interface Fall {
  schluessel: string;
  text: string;
}

/** Konten und IPs mit Sperre oder mehr als FEHL_SCHWELLE Fehlversuchen in der letzten Stunde (je höchstens eine Mail pro Stunde). */
function sperrFaelle(db: DB, neue: LogZeile[], jetzt: Date, gemeldet: Record<string, string>): Fall[] {
  const stunde = new Date(jetzt.getTime() - 3600000).toISOString();
  const kandidaten = new Map<string, { userId: number | null; ip: string; gesperrt: boolean; name?: unknown }>();
  for (const z of neue) {
    if (z.ereignis === 'gesperrt_fehlversuche') {
      const d = details(z);
      const s = d.art === 'ip' ? `ip:${z.ip}` : z.user_id !== null ? `u:${z.user_id}` : `n:${String(d.name ?? '')}`;
      kandidaten.set(s, { userId: d.art === 'ip' ? null : z.user_id, ip: z.ip, gesperrt: true });
    } else if ((FEHL_EREIGNISSE as readonly string[]).includes(z.ereignis)) {
      if (z.user_id !== null && !kandidaten.has(`u:${z.user_id}`)) kandidaten.set(`u:${z.user_id}`, { userId: z.user_id, ip: '', gesperrt: false });
      if (z.ip && !kandidaten.has(`ip:${z.ip}`)) kandidaten.set(`ip:${z.ip}`, { userId: null, ip: z.ip, gesperrt: false });
    }
  }
  const proKonto = db.prepare(`SELECT count(*) n FROM sicherheitslog WHERE user_id = ? AND ereignis IN ${FEHL_IN} AND created_at >= ?`);
  const proIp = db.prepare(`SELECT count(*) n FROM sicherheitslog WHERE ip = ? AND ereignis IN ${FEHL_IN} AND created_at >= ?`);
  const faelle: Fall[] = [];
  for (const [s, k] of kandidaten) {
    if (gemeldet[s]) continue;
    const anzahl = s.startsWith('u:')
      ? (proKonto.get(k.userId, stunde) as { n: number }).n
      : s.startsWith('ip:')
        ? (proIp.get(k.ip, stunde) as { n: number }).n
        : 0;
    if (!k.gesperrt && anzahl <= FEHL_SCHWELLE) continue;
    const wer = s.startsWith('u:') ? `Konto „${kontoName(db, k.userId)}“` : s.startsWith('ip:') ? `IP-Adresse ${k.ip}` : 'Unbekannter Benutzername';
    const zahl = `${anzahl} Fehlversuch${anzahl === 1 ? '' : 'e'} in der letzten Stunde`;
    faelle.push({ schluessel: s, text: k.gesperrt ? `${wer} vorübergehend gesperrt (${zahl})` : `${wer}: ${zahl}` });
  }
  return faelle;
}

/** Wochenbericht: Anmeldungen und Fehlversuche der letzten 7 Tage und die Hinweise der Übersicht. */
export function wochenbericht(db: DB, jetzt: Date, adresse?: string): Omit<Nachricht, 'an'> {
  const seit = new Date(jetzt.getTime() - 7 * TAG).toISOString();
  const zaehle = (bed: string) => (db.prepare(`SELECT count(*) n FROM sicherheitslog WHERE created_at >= ? AND ${bed}`).get(seit) as { n: number }).n;
  const anmeldungen = zaehle("ereignis = 'anmeldung'");
  const konten = (db.prepare("SELECT count(DISTINCT user_id) n FROM sicherheitslog WHERE created_at >= ? AND ereignis = 'anmeldung'").get(seit) as { n: number }).n;
  const fehl = zaehle(`ereignis IN ${FEHL_IN}`);
  const sperren = zaehle("ereignis = 'gesperrt_fehlversuche'");
  const u = uebersicht(db, jetzt);
  const zeilen = [
    `Anmeldungen: ${anmeldungen} (${konten} Konto${konten === 1 ? '' : 'en'})`,
    `Fehlversuche (Passwort oder Code): ${fehl}`,
    `Sperren durch Fehlversuche: ${sperren}`,
    `Aktive Konten: ${u.konten.filter((k) => k.aktiv && !k.eingeladen).length}, offene Einladungen: ${u.konten.filter((k) => k.einladung?.zweck === 'einladung').length}`,
  ];
  const hinweise = u.hinweise.map((h) => h.text);
  const basis = adresse?.replace(/\/+$/, '');
  const tag = berlin(jetzt).tag;
  const betreff = `Sicherheit: Wochenbericht${hinweise.length ? ` (${hinweise.length} Hinweis${hinweise.length === 1 ? '' : 'e'})` : ''}`;
  const block = (titel: string, z: string[], farbe: string) =>
    karte(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${z
        .map((x) => `<tr><td style="padding:8px 0;border-top:1px solid ${F.linie};font-size:15px;line-height:21px;color:${F.text}">${esc(x)}</td></tr>`)
        .join('')}</table>`,
      { ueberschrift: titel, farbe, anzahl: titel === 'Hinweise' ? z.length : undefined },
    );
  return {
    betreff,
    text:
      `Hallo,\n\nder Sicherheitsbericht der letzten 7 Tage.\n\n${zeilen.map((z) => `- ${z}`).join('\n')}\n\n` +
      (hinweise.length ? `Hinweise (${hinweise.length})\n${hinweise.map((h) => `- ${h}`).join('\n')}` : 'Keine Hinweise.') +
      (basis ? `\n\nZur Verwaltung: ${basis}/#/verwaltung` : '') +
      `\n\n--\n${FUSS}`,
    html: mailRahmen({
      titel: betreff,
      unterzeile: `Wochenbericht vom ${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`,
      anrede: 'Hallo,',
      einleitung: 'der Sicherheitsbericht der letzten 7 Tage.',
      inhalt:
        block('Letzte 7 Tage', zeilen, F.petrol) +
        (hinweise.length ? block('Hinweise', hinweise, F.gelb) : absatz('Keine Hinweise.')) +
        (basis ? knopf('Verwaltung öffnen', `${basis}/#/verwaltung`) : ''),
      fuss: FUSS,
    }),
  };
}

export interface PruefErgebnis {
  sperre: number;
  admin: number;
  wochenbericht: boolean;
}

/**
 * Wertet neue Einträge im Sicherheitsprotokoll aus (seit der zuletzt verarbeiteten Id) und mailt die Admins.
 * Der Zeiger wird vor dem Versand weitergesetzt: lieber eine verpasste als eine doppelte Mail.
 * `senden` ist für Tests austauschbar (Standard: an alle Admins mit Adresse).
 */
export async function pruefeSicherheit(db: DB, haupt: Buffer, opt: { jetzt?: Date; adresse?: string; senden?: Sender } = {}): Promise<PruefErgebnis> {
  const jetzt = opt.jetzt ?? new Date();
  const erg: PruefErgebnis = { sperre: 0, admin: 0, wochenbericht: false };
  const maxId = (db.prepare('SELECT coalesce(max(id), 0) m FROM sicherheitslog').get() as { m: number }).m;
  const letzteRoh = lese(db, LETZTE_ID_KEY);
  schreibe(db, LETZTE_ID_KEY, String(maxId));
  const senden: Sender | null = opt.senden ?? (mailBereit(db) ? (n) => mailAnAdmins(db, haupt, n) : null);
  // Erster Lauf: nur den Zeiger setzen, nichts aus der Vergangenheit melden. Ohne Mail-Versand: nur weiterzählen.
  if (!senden) return erg;
  const alarme = leseAlarme(db);

  if (letzteRoh !== undefined && Number(letzteRoh) < maxId) {
    const neue = db
      .prepare(
        `SELECT id, created_at, user_id, akteur_id, ereignis, ip, details FROM sicherheitslog
         WHERE id > ? AND id <= ? AND ereignis IN ('gesperrt_fehlversuche', ${FEHL_IN.slice(1, -1)}, '${ADMIN_EREIGNISSE.join("','")}') ORDER BY id`,
      )
      .all(Number(letzteRoh) || 0, maxId) as unknown as LogZeile[];

    if (alarme.sperre) {
      let gemeldet: Record<string, string> = {};
      try {
        gemeldet = JSON.parse(lese(db, GEMELDET_KEY) ?? '{}');
      } catch {
        /* neu anfangen */
      }
      const stunde = new Date(jetzt.getTime() - 3600000).toISOString();
      gemeldet = Object.fromEntries(Object.entries(gemeldet).filter(([, t]) => typeof t === 'string' && t > stunde));
      const faelle = sperrFaelle(db, neue, jetzt, gemeldet);
      for (const f of faelle) gemeldet[f.schluessel] = jetzt.toISOString();
      schreibe(db, GEMELDET_KEY, JSON.stringify(gemeldet));
      if (faelle.length) {
        erg.sperre = faelle.length;
        await senden(
          baueMail(
            faelle.some((f) => f.text.includes('gesperrt')) ? 'Sicherheit: Sperre nach Fehlversuchen' : 'Sicherheit: gehäufte Fehlversuche bei der Anmeldung',
            'Fehlversuche bei der Anmeldung',
            'bei der Anmeldung ist Folgendes aufgefallen:',
            faelle.map((f) => f.text),
            opt.adresse,
            'Wenn das nicht die Person selbst war: Konto im Protokoll prüfen, Sitzungen beenden oder Konto sperren. Sperren durch Fehlversuche heben sich nach höchstens 15 Minuten von selbst auf.',
          ),
        );
      }
    }

    if (alarme.admin) {
      const wichtige = neue.filter((z) => ADMIN_EREIGNISSE.includes(z.ereignis));
      if (wichtige.length) {
        erg.admin = wichtige.length;
        await senden(
          baueMail(
            wichtige.length === 1 ? `Sicherheit: ${adminText(db, wichtige[0])}` : `Sicherheit: ${wichtige.length} Änderungen an Konten`,
            'Änderungen an Konten',
            'an den Konten hat sich Folgendes geändert:',
            wichtige.map((z) => adminZeile(db, z)),
            opt.adresse,
          ),
        );
      }
    }
  }

  if (alarme.wochenbericht) {
    const { tag, stunde } = berlin(jetzt);
    const montag = new Date(`${tag}T12:00:00Z`).getUTCDay() === 1;
    if (montag && stunde >= 7 && lese(db, WOCHENBERICHT_KEY) !== tag) {
      schreibe(db, WOCHENBERICHT_KEY, tag);
      await senden(wochenbericht(db, jetzt, opt.adresse));
      erg.wochenbericht = true;
    }
  }
  return erg;
}

// ---------- OpenAPI ----------

const json = (schema: Record<string, unknown>, description = 'OK') => ({ description, content: { 'application/json': { schema } } });
const NUR_ADMIN = 'Nur für Admins mit frischer Bestätigung (Code aus der Authenticator-App), nie mit API-Token.';
const ALARME_SCHEMA = {
  type: 'object',
  properties: {
    sperre: { type: 'boolean', description: 'Mail bei Sperre durch Fehlversuche oder mehr als 10 Fehlversuchen in einer Stunde (je Konto/IP höchstens eine pro Stunde)' },
    admin: { type: 'boolean', description: 'Mail bei Admin-Recht vergeben/entzogen, eingespielter Sicherung, durch einen Admin gelöschtem Konto' },
    wochenbericht: { type: 'boolean', description: 'Wochenbericht montags ab 7 Uhr' },
  },
};

const doku: Record<string, Doku> = {
  'GET /api/admin/sicherheit': {
    tag: 'Verwaltung',
    summary:
      'Sicherheitsübersicht je Konto: Zwei-Faktor, Rest-Codes, letzte Anmeldung, Fehlversuche (24 h, 7 Tage), Sitzungen, API-Zugänge (ohne Geheimnisse), offene Einladungen; dazu Hinweise und die Einstellungen der Admin-Mails',
    description: `${NUR_ADMIN} Keine Inhalte der Benutzer.`,
    antwort: {
      200: json({
        type: 'object',
        properties: {
          stand: { type: 'string', format: 'date-time' },
          konten: { type: 'array', items: { type: 'object' } },
          hinweise: { type: 'array', items: { type: 'object', properties: { art: { type: 'string' }, user_id: { type: 'integer' }, text: { type: 'string' } } } },
          alarme: ALARME_SCHEMA,
          mail_bereit: { type: 'boolean' },
        },
      }),
    },
  },
  'PUT /api/admin/sicherheit/alarme': {
    tag: 'Verwaltung',
    summary: 'Admin-Mails ein- und ausschalten (Sperren und Fehlversuche, Änderungen an Konten, Wochenbericht)',
    description: NUR_ADMIN,
    body: ALARME_SCHEMA,
    antwort: { 200: json(ALARME_SCHEMA) },
  },
};

export const modul: AlltagModul = {
  name: 'sicherheit',
  doku,
  routen: (r) => {
    r.nurAdmin('GET', '/api/admin/sicherheit', () => ({ json: uebersicht(r.db) }));
    r.nurAdmin('PUT', '/api/admin/sicherheit/alarme', async (c) => {
      const a = setzeAlarme(r.db, await c.body());
      protokolliere(r.db, 'einstellungen_geaendert', { akteurId: c.sitzung.userId, herkunft: c.herkunft, details: { bereich: 'sicherheit_alarme', ...a } });
      return { json: a };
    });
  },
  job: async (db, haupt, opt) => {
    await pruefeSicherheit(db, haupt, opt);
  },
};
