// Push-Mitteilungen (Web Push ohne Inhalt, siehe webpush.ts).
//
// Ablauf: Der Server schickt dem Push-Dienst (Apple, Google, Mozilla, Microsoft) nur ein leeres Signal.
// Der Service Worker (web/public/sw.js) holt daraufhin über die eigene Verbindung der App
// GET /api/push/inhalt und zeigt die Mitteilung an. Inhalt sind nur Zahlen (und bei Zuweisungen der
// Name des Kollegen), nie Titel von Aufgaben.
//
// Auslöser (job, alle 10 Minuten, nur bei eingeschalteter Funktion „push“):
// - morgens einmal am Tag ab alltag:push_zeit (Standard 07:30 Berliner Zeit, höchstens 3 Stunden danach),
//   wenn es Überfälliges, heute Fälliges oder Nachzuhakendes gibt
// - neue eingehende Zuweisungen von Kollegen, die noch nicht gemeldet wurden
//
// Push-Abos: Endpunkt mit dem Datenschlüssel des Benutzers verschlüsselt, dazu SHA-256 des Endpunkts
// (eindeutig, zum Wiederfinden). Die Schlüssel des Abos (p256dh, auth) werden nicht gebraucht und nicht gespeichert.

import type { DB } from '../db.ts';
import type { Aufgabe } from '../../shared/types.ts';
import { entschluessele, verschluessele } from '../crypto.ts';
import { kontext } from '../auth.ts';
import { einstellung, Fehler, listeAufgaben, setzeEinstellung, type Kontext } from '../repo.ts';
import { funktionAn } from '../funktionen.ts';
import type { AlltagModul } from './basis.ts';
import type { Doku } from '../openapi.ts';
import { endpunktHash, httpsSender, pruefeEndpunkt, pushHeader, vapidSchluessel, type PushSender } from './webpush.ts';

export const PUSH_ZEIT = 'alltag:push_zeit';
export const STANDARD_ZEIT = '07:30';
const MORGEN_TAG = 'push:morgen';
const ZUWEISUNG_BIS = 'push:zuweisung_bis';
const LETZTE = 'push:letzte';
const FENSTER_MIN = 180; // Morgen-Mitteilung höchstens 3 Stunden nach der eingestellten Zeit
const LETZTE_GUELTIG_MS = 6 * 3600 * 1000;
const MAX_ABOS = 10;
const ALLGEMEIN = 'Aufgaben: Neues für dich';

export interface PushInhalt {
  titel: string;
  text: string;
  url: string;
}

// ---------- Zeit ----------

/** Tag (YYYY-MM-DD) und Minuten seit Mitternacht in Berlin. */
export function berlinJetzt(jetzt = new Date()): { tag: string; minuten: number } {
  const t = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Berlin',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(jetzt)
      .map((p) => [p.type, p.value]),
  );
  return { tag: `${t.year}-${t.month}-${t.day}`, minuten: Number(t.hour) * 60 + Number(t.minute) };
}

const ZEIT = /^([01]\d|2[0-3]):([0-5]\d)$/;
export function pushZeit(k: Kontext): string {
  const z = einstellung(k, PUSH_ZEIT);
  return z && ZEIT.test(z) ? z : STANDARD_ZEIT;
}
const minutenVon = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// ---------- Inhalt: nur Zahlen ----------

export interface Zahlen {
  ueberfaellig: number;
  heute: number;
  nachhaken: number;
}

/** Zählt Überfälliges, heute Fälliges und heute Nachzuhakendes (vertrauliche zählen mit, Titel spielen keine Rolle). */
export function zaehle(k: Kontext, tag: string): Zahlen {
  const aktiv: Aufgabe[] = listeAufgaben({ ...k, verdecken: true }, { status: 'aktiv' });
  return {
    ueberfaellig: aktiv.filter((a) => a.status === 'offen' && a.faellig && a.faellig < tag).length,
    heute: aktiv.filter((a) => a.status === 'offen' && a.faellig === tag).length,
    nachhaken: aktiv.filter((a) => a.status === 'wartet' && a.nachhaken && a.nachhaken <= tag).length,
  };
}

/** „3 Punkte heute: 1 überfällig, 2 nachhaken“; null, wenn nichts ansteht. */
export function morgenText(z: Zahlen): string | null {
  const n = z.ueberfaellig + z.heute + z.nachhaken;
  if (!n) return null;
  const teile = [
    z.ueberfaellig ? `${z.ueberfaellig} überfällig` : '',
    z.heute ? `${z.heute} heute fällig` : '',
    z.nachhaken ? `${z.nachhaken} nachhaken` : '',
  ].filter(Boolean);
  return `${n} ${n === 1 ? 'Punkt' : 'Punkte'} heute: ${teile.join(', ')}`;
}

/** „Neue Aufgabe von Max zugewiesen“ bzw. „3 neue Aufgaben zugewiesen“ (ohne Titel). */
export function zuweisungText(absender: string[]): string | null {
  if (!absender.length) return null;
  const namen = [...new Set(absender)];
  if (absender.length === 1) return `Neue Aufgabe von ${namen[0]} zugewiesen`;
  return `${absender.length} neue Aufgaben${namen.length === 1 ? ` von ${namen[0]}` : ''} zugewiesen`;
}

// ---------- Abos ----------

interface AboZeile {
  id: number;
  endpunkt: string;
  geraet: string;
  created_at: string;
  zuletzt_ok: string | null;
  fehler: number;
}
const aad = (k: Kontext) => `push_abos.endpunkt:${k.userId}`;

function abos(k: Kontext): (AboZeile & { url: string })[] {
  return (
    k.db.prepare('SELECT id, endpunkt, geraet, created_at, zuletzt_ok, fehler FROM push_abos WHERE user_id = ? ORDER BY id').all(k.userId) as unknown as AboZeile[]
  ).map((r) => ({ ...r, url: entschluessele(k.schluessel, r.endpunkt, aad(k)) }));
}

/** Höchste Id eingehender Zuweisungen: ab hier gilt alles als neu. */
const maxZuweisung = (k: Kontext) =>
  (k.db.prepare('SELECT coalesce(max(id), 0) m FROM zuweisungen WHERE an_user = ?').get(k.userId) as { m: number }).m;

export function speichereAbo(k: Kontext, endpoint: unknown, geraet: unknown): { ok: true } {
  const u = pruefeEndpunkt(endpoint);
  if (!u)
    throw new Fehler(400, 'Unbekannter Push-Dienst: erlaubt sind nur https-Adressen von Apple, Google, Microsoft und Mozilla');
  const name = typeof geraet === 'string' ? geraet.trim().slice(0, 100) : '';
  const url = endpoint as string; // unverändert speichern: der Hash muss zu dem passen, was das Gerät beim Abmelden schickt
  // Ein Gerät, auf dem sich ein anderer Benutzer anmeldet, wechselt den Besitzer (Hash eindeutig)
  k.db
    .prepare(
      `INSERT INTO push_abos(user_id, endpunkt, endpunkt_hash, geraet) VALUES (?, ?, ?, ?)
       ON CONFLICT(endpunkt_hash) DO UPDATE SET user_id = excluded.user_id, endpunkt = excluded.endpunkt, geraet = excluded.geraet, fehler = 0`,
    )
    .run(k.userId, verschluessele(k.schluessel, url, aad(k)), endpunktHash(url), name);
  // höchstens MAX_ABOS Geräte: die ältesten fallen weg
  k.db
    .prepare(`DELETE FROM push_abos WHERE user_id = ? AND id NOT IN (SELECT id FROM push_abos WHERE user_id = ? ORDER BY id DESC LIMIT ${MAX_ABOS})`)
    .run(k.userId, k.userId);
  // ältere Zuweisungen nicht nachträglich melden
  if (einstellung(k, ZUWEISUNG_BIS) === null) setzeEinstellung(k, ZUWEISUNG_BIS, String(maxZuweisung(k)));
  return { ok: true };
}

export function loescheAbo(k: Kontext, endpoint: unknown): { ok: true; geloescht: number } {
  if (typeof endpoint !== 'string' || !endpoint) throw new Fehler(400, 'endpoint fehlt');
  const r = k.db.prepare('DELETE FROM push_abos WHERE user_id = ? AND endpunkt_hash = ?').run(k.userId, endpunktHash(endpoint));
  return { ok: true, geloescht: Number(r.changes) };
}

// ---------- Senden ----------

export interface SendeOptionen {
  senden?: PushSender;
  /** VAPID „sub“: Kontakt des Absenders (https-Adresse der App oder mailto:) */
  kontakt?: string;
  jetzt?: Date;
}

let standardSender: PushSender = httpsSender;
/** Nur für Tests: Sendefunktion für Routen ersetzen (nie echte Push-Dienste aufrufen). */
export function setzeSender(s: PushSender | null): void {
  standardSender = s ?? httpsSender;
}

const kontaktAus = (adresse?: string) => {
  const a = (adresse ?? process.env.OEFFENTLICHE_ADRESSE ?? '').replace(/\/+$/, '');
  return a.startsWith('https://') ? a : 'mailto:push@localhost';
};

/** Merkt sich den Inhalt (für GET /api/push/inhalt) und schickt allen Geräten des Benutzers ein leeres Signal. */
export async function sendeAnBenutzer(
  db: DB,
  haupt: Buffer,
  k: Kontext,
  inhalt: PushInhalt,
  opt: SendeOptionen = {},
): Promise<{ gesendet: number; entfernt: number; fehler: number }> {
  const jetzt = opt.jetzt ?? new Date();
  setzeEinstellung(k, LETZTE, JSON.stringify({ ...inhalt, zeit: jetzt.toISOString() }));
  const s = vapidSchluessel(db, haupt);
  const senden = opt.senden ?? standardSender;
  const kontakt = opt.kontakt ?? kontaktAus();
  const ergebnis = { gesendet: 0, entfernt: 0, fehler: 0 };
  for (const a of abos(k)) {
    let status = 0;
    try {
      status = (await senden(a.url, pushHeader(a.url, s, kontakt, { jetzt }))).status;
    } catch (err) {
      console.error(`Push an ${new URL(a.url).hostname} nicht gesendet:`, (err as Error).message);
    }
    if (status >= 200 && status < 300) {
      ergebnis.gesendet++;
      db.prepare('UPDATE push_abos SET zuletzt_ok = ?, fehler = 0 WHERE id = ?').run(jetzt.toISOString(), a.id);
    } else if (status === 404 || status === 410) {
      // Abo abgelaufen oder auf dem Gerät abgemeldet
      ergebnis.entfernt++;
      db.prepare('DELETE FROM push_abos WHERE id = ?').run(a.id);
    } else {
      ergebnis.fehler++;
      db.prepare('UPDATE push_abos SET fehler = fehler + 1 WHERE id = ?').run(a.id);
    }
  }
  return ergebnis;
}

/** Inhalt für den Service Worker: die zuletzt gemeldete Mitteilung (6 Stunden), sonst der aktuelle Stand. */
export function inhalt(k: Kontext, jetzt = new Date()): PushInhalt {
  const roh = einstellung(k, LETZTE);
  if (roh) {
    try {
      const l = JSON.parse(roh) as PushInhalt & { zeit: string };
      if (jetzt.getTime() - Date.parse(l.zeit) < LETZTE_GUELTIG_MS) return { titel: l.titel, text: l.text, url: l.url };
    } catch {
      /* beschädigt: Stand neu berechnen */
    }
  }
  const text = morgenText(zaehle(k, berlinJetzt(jetzt).tag));
  return { titel: 'Aufgaben', text: text ?? ALLGEMEIN, url: '/#/heute' };
}

// ---------- Hintergrund-Job ----------

/** Noch nicht gemeldete offene Zuweisungen: Absender (Anzeigename, sonst Benutzername) und neue Obergrenze. */
function neueZuweisungen(k: Kontext): { bis: number; absender: string[] } {
  const bis = Number(einstellung(k, ZUWEISUNG_BIS) ?? 0) || 0;
  const rows = k.db
    .prepare(
      `SELECT z.id, CASE WHEN u.anzeigename != '' THEN u.anzeigename ELSE u.benutzername END AS name
       FROM zuweisungen z JOIN users u ON u.id = z.von_user WHERE z.an_user = ? AND z.status = 'offen' AND z.id > ? ORDER BY z.id`,
    )
    .all(k.userId, bis) as unknown as { id: number; name: string }[];
  return { bis: rows.length ? rows[rows.length - 1].id : bis, absender: rows.map((r) => r.name) };
}

/**
 * Prüft alle Benutzer mit Push-Abo und schickt höchstens eine Mitteilung je Benutzer und Lauf.
 * Zeit und Sendefunktion sind für Tests injizierbar. Liefert die Zahl der benachrichtigten Benutzer.
 */
export async function pushJob(db: DB, haupt: Buffer, opt: SendeOptionen & { adresse?: string } = {}): Promise<number> {
  const jetzt = opt.jetzt ?? new Date();
  const { tag, minuten } = berlinJetzt(jetzt);
  const nutzer = db
    .prepare("SELECT DISTINCT a.user_id AS id FROM push_abos a JOIN users u ON u.id = a.user_id WHERE u.aktiv = 1 AND u.password_hash != ''")
    .all() as unknown as { id: number }[];
  let n = 0;
  for (const { id } of nutzer) {
    try {
      const k = kontext(db, haupt, id);
      if (!funktionAn(k, 'push')) continue;
      const teile: string[] = [];

      const z = neueZuweisungen(k);
      const zText = zuweisungText(z.absender);
      if (zText) teile.push(zText);
      setzeEinstellung(k, ZUWEISUNG_BIS, String(z.bis));

      const ab = minutenVon(pushZeit(k));
      if (minuten >= ab && minuten < ab + FENSTER_MIN && einstellung(k, MORGEN_TAG) !== tag) {
        setzeEinstellung(k, MORGEN_TAG, tag); // vor dem Versand: lieber eine verpasste als eine doppelte Mitteilung
        const m = morgenText(zaehle(k, tag));
        if (m) teile.push(m);
      }

      if (!teile.length) continue;
      await sendeAnBenutzer(db, haupt, k, { titel: 'Aufgaben', text: teile.join(' · '), url: '/#/heute' }, { ...opt, jetzt, kontakt: opt.kontakt ?? kontaktAus(opt.adresse) });
      n++;
    } catch (err) {
      console.error(`Push für Konto ${id} fehlgeschlagen:`, (err as Error).message);
    }
  }
  return n;
}

// ---------- Modul: REST, OpenAPI ----------

const ok = (s: Record<string, unknown>) => ({ description: 'OK', content: { 'application/json': { schema: s } } });
const NUR_SITZUNG = 'Nur aus der angemeldeten Oberfläche (Service Worker bzw. Einstellungen), nie mit API-Token.';
const INHALT_SCHEMA = { type: 'object', properties: { titel: { type: 'string' }, text: { type: 'string' }, url: { type: 'string' } } };
const ENDPOINT = { endpoint: { type: 'string', format: 'uri', description: 'https-Endpunkt aus PushSubscription.endpoint' } };

const doku: Record<string, Doku> = {
  'GET /api/push/schluessel': {
    tag: 'Einstellungen',
    summary: 'Öffentlicher VAPID-Schlüssel (applicationServerKey, P-256, base64url)',
    description: NUR_SITZUNG,
    antwort: { 200: ok({ type: 'object', properties: { schluessel: { type: 'string' } } }) },
  },
  'GET /api/push/status': {
    tag: 'Einstellungen',
    summary: 'Geräte mit Push-Mitteilungen und Uhrzeit der Morgen-Mitteilung',
    description: NUR_SITZUNG,
    antwort: { 200: ok({ type: 'object', properties: { geraete: { type: 'array' }, zeit: { type: 'string' } } }) },
  },
  'POST /api/push/abo': {
    tag: 'Einstellungen',
    summary: 'Push-Abo dieses Geräts speichern (nur bekannte Push-Dienste über https)',
    description: `${NUR_SITZUNG} Erlaubt: *.push.apple.com, fcm.googleapis.com, *.notify.windows.com, updates.push.services.mozilla.com.`,
    body: { type: 'object', required: ['endpoint'], properties: { ...ENDPOINT, geraet: { type: 'string', maxLength: 100 } } },
    antwort: { 200: ok({ type: 'object', properties: { ok: { const: true } } }) },
  },
  'DELETE /api/push/abo': {
    tag: 'Einstellungen',
    summary: 'Push-Abo dieses Geräts löschen',
    description: NUR_SITZUNG,
    body: { type: 'object', required: ['endpoint'], properties: ENDPOINT },
    antwort: { 200: ok({ type: 'object', properties: { ok: { const: true }, geloescht: { type: 'integer' } } }) },
  },
  'POST /api/push/test': {
    tag: 'Einstellungen',
    summary: 'Test-Mitteilung an alle eigenen Geräte mit Push-Abo',
    description: NUR_SITZUNG,
    antwort: { 200: ok({ type: 'object', properties: { gesendet: { type: 'integer' }, entfernt: { type: 'integer' }, fehler: { type: 'integer' } } }) },
  },
  'GET /api/push/inhalt': {
    tag: 'Einstellungen',
    summary: 'Inhalt der letzten Mitteilung (nur Zahlen), abgeholt vom Service Worker',
    description: `${NUR_SITZUNG} Die Push-Nachricht selbst ist leer; der Service Worker holt hier Titel, Text und Ziel.`,
    antwort: { 200: ok(INHALT_SCHEMA) },
  },
};

export const modul: AlltagModul = {
  name: 'push',
  doku,
  routen: (r) => {
    r.nurSitzung('GET', '/api/push/schluessel', () => ({ json: { schluessel: vapidSchluessel(r.db, r.haupt).oeffentlich } }));
    r.nurSitzung('GET', '/api/push/status', (c) => ({
      json: {
        geraete: abos(c.k).map((a) => ({ geraet: a.geraet, dienst: new URL(a.url).hostname, seit: a.created_at, zuletzt_ok: a.zuletzt_ok, fehler: a.fehler })),
        zeit: pushZeit(c.k),
      },
    }));
    r.nurSitzung('POST', '/api/push/abo', async (c) => {
      const { endpoint, geraet } = (await c.body()) ?? {};
      return { json: speichereAbo(c.k, endpoint, geraet) };
    });
    r.nurSitzung('DELETE', '/api/push/abo', async (c) => {
      const { endpoint } = (await c.body()) ?? {};
      return { json: loescheAbo(c.k, endpoint) };
    });
    r.nurSitzung('POST', '/api/push/test', async (c) => {
      if (!abos(c.k).length) throw new Fehler(409, 'Auf keinem Gerät eingeschaltet. Zuerst „Auf diesem Gerät einschalten“.');
      const host = String(c.req.headers.host ?? '');
      const kontakt = kontaktAus(process.env.OEFFENTLICHE_ADRESSE || (host ? `https://${host}` : undefined));
      const e = await sendeAnBenutzer(r.db, r.haupt, c.k, { titel: 'Aufgaben', text: 'Test: Mitteilungen kommen an.', url: '/#/heute' }, { kontakt });
      return { json: e };
    });
    r.nurSitzung('GET', '/api/push/inhalt', (c) => ({ json: inhalt(c.k) }));
  },
  job: async (db, haupt, opt) => {
    await pushJob(db, haupt, { jetzt: opt.jetzt, adresse: opt.adresse });
  },
};
