// HTTP-Schicht ohne Framework: kleines Routing, JSON, Sicherheits-Header, statische Dateien.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { DB } from './db.ts';
import {
  abmelden,
  anmelden,
  anzahlAktiveAdmins,
  anzahlBenutzer,
  anzahlSitzungen,
  beendeAndereSitzungen,
  beendeSitzung,
  bestaetigeAdmin,
  holeBenutzer,
  kontext,
  legeBenutzerAn,
  leseEmail,
  listeBenutzer,
  listeSitzungen,
  loescheKonto,
  LoginBremse,
  neueCodes,
  pruefePasswort,
  pruefeSitzung,
  setzeAdmin,
  setzeAktiv,
  setzeAnzeigename,
  setzeEmail,
  setzePasswort,
  setzeTotpZurueck,
  totpAktivieren,
  totpVorbereiten,
  totpWechselBestaetigen,
  totpWechselStart,
  type Sitzung,
} from './auth.ts';
import {
  codesUebrig,
  erzeugeLink,
  globaleEinstellungen,
  leseProtokoll,
  offenerLink,
  protokolliere,
  pruefeLink,
  setzeGlobaleEinstellungen,
  setzeMelder,
  type Herkunft,
} from './konten.ts';
import { mailBereit, mailKonfig, MELDEPFLICHTIGE_EREIGNISSE, sende, setzeMailKonfig, vorlageEinladung, vorlageReset, vorlageSicherheit } from './mail.ts';
import * as repo from './repo.ts';
import * as scanEingang from './scans.ts';
import { erinnerungAn, setzeErinnerung } from './erinnerung.ts';
import * as zuweisung from './zuweisung.ts';
import { Fehler, type Kontext } from './repo.ts';
import { agendaMarkdown, exportCsv, exportJson, exportMarkdown } from './export.ts';
import { legeTokenAn, listeTokens, pruefeToken, Ratenbegrenzung, widerrufeToken, type Recht, type TokenZugang } from './tokens.ts';
import { MCP_PFAD, mcpVerarbeite } from './mcp.ts';
import { externVerteiler, istExternPfad } from './extern.ts';
import { ALLTAG, alltagVorKontoLoeschen } from './alltag/index.ts';
import { listeTermine } from './alltag/termine.ts';
import { openapiDokument, type RoutenInfo } from './openapi.ts';
import { dokuLesen, dokuListe } from './doku.ts';
import { einrichtungsPaket, PAKET_DATEINAME } from './paket.ts';
import { pruefePrompts, STANDARD_PROMPTS } from '../shared/prompts.ts';
import { erstelleSicherung, pruefeSicherung, spieleSicherungEin } from './sicherung.ts';
import {
  DASHBOARDS_KEY,
  dashboardsFuerNeuesKonto,
  entferneVorlage,
  filterAusText,
  gibAlsVorlageFrei,
  kalender,
  leseDashboards,
  leseVorlagenEinstellung,
  setzeVorlagenAuswahl,
  speichereDashboards,
  verfuegbareVorlagen,
  wochenStatistik,
} from './dashboards.ts';

export interface AppOptionen {
  db: DB;
  webDir: string; // gebaute Oberfläche (web/dist)
  hauptschluessel: Buffer;
  /** Hinter einem Reverse Proxy (nginx): X-Forwarded-Proto/-For auswerten. */
  hinterProxy?: boolean;
  /** Zwei-Faktor-Anmeldung ist Pflicht (Produktion). */
  totpPflicht?: boolean;
}

export type Antwort = { status?: number; json?: unknown; text?: string; daten?: Buffer; typ?: string; header?: Record<string, string> };

export interface Anfrage {
  req: IncomingMessage;
  params: Record<string, string>;
  query: URLSearchParams;
  body: (max?: number) => Promise<any>;
  token: string | undefined;
  ip: string;
  herkunft: Herkunft;
}
export interface AngemeldeteAnfrage extends Anfrage {
  sitzung: Sitzung;
  k: Kontext;
  /** gesetzt, wenn die Anfrage mit API-Token (Bearer) kommt */
  api: TokenZugang | null;
}

type Zugang = 'offen' | 'einrichtung' | 'voll' | 'admin';
/** Recht, das ein API-Token für die Route braucht; 'sitzung' = nur mit angemeldeter Sitzung. */
export type RoutenRecht = Recht | 'sitzung';

const MAX_BODY = 1024 * 1024;
const MAX_SICHERUNG = 50 * 1024 * 1024; // Sicherung einspielen
const API_VERSION = '1.6.0';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8',
  '.ps1': 'text/plain; charset=utf-8',
};

const SICHERHEITS_HEADER: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; " +
    "font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; " +
    "form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'geolocation=(), microphone=(), payment=(), usb=()',
};

// Einstellungen, die die Oberfläche lesen und schreiben darf
const EINSTELLUNG_ERLAUBT = /^(menue_aus|menue_reihenfolge|funktionen_aus|funktionen_an|alltag:[a-z_]{1,40}|wochenziel:\d{4}-W\d{2}:[A-Z]|tagesabschluss:\d{4}-\d{2}-\d{2}|wochenrueckblick:\d{4}-W\d{2})$/;

function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const teil of (req.headers.cookie ?? '').split(';')) {
    const i = teil.indexOf('=');
    if (i > 0) {
      try {
        out[teil.slice(0, i).trim()] = decodeURIComponent(teil.slice(i + 1).trim());
      } catch {
        /* ungültiges Cookie ignorieren */
      }
    }
  }
  return out;
}

function leseBody(req: IncomingMessage, max = MAX_BODY): Promise<any> {
  return new Promise((ok, fehler) => {
    const typ = req.headers['content-type'] ?? '';
    if (!typ.startsWith('application/json')) return fehler(new Fehler(415, 'JSON erwartet'));
    let groesse = 0;
    const teile: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      groesse += c.length;
      if (groesse > max) {
        fehler(new Fehler(413, 'Anfrage zu groß'));
        req.destroy();
      } else teile.push(c);
    });
    req.on('end', () => {
      try {
        ok(teile.length ? JSON.parse(Buffer.concat(teile).toString('utf8')) : {});
      } catch {
        fehler(new Fehler(400, 'Ungültiges JSON'));
      }
    });
    req.on('error', fehler);
  });
}

const id = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new Fehler(400, 'Ungültige ID');
  return n;
};

export function erstelleApp(opt: AppOptionen) {
  const { db, hauptschluessel: haupt } = opt;
  const bremse = new LoginBremse();

  // Sicherheitshinweise per E-Mail an den betroffenen Benutzer (nur wenn eingerichtet und Adresse hinterlegt)
  setzeMelder((mdb, ereignis, userId, herkunft) => {
    if (mdb !== db || !MELDEPFLICHTIGE_EREIGNISSE.includes(ereignis) || !mailBereit(db)) return;
    const an = leseEmail(db, haupt, userId);
    if (!an) return;
    const b = holeBenutzer(db, userId);
    const v = vorlageSicherheit(ereignis, b.anzeigename || b.benutzername, new Date().toISOString(), [herkunft?.ip].filter(Boolean).join(''));
    if (v) sende(db, haupt, { an, ...v }).catch((err) => console.error('Sicherheitshinweis nicht gesendet:', (err as Error).message));
  });
  const rate = new Ratenbegrenzung();
  // Zugänge für Personen: /api/extern und MCP_PFAD/extern, nur mit Personen-Schlüssel (server/extern.ts)
  const extern = externVerteiler({ db, haupt, bremse });
  const routen: {
    methode: string;
    pfad: string;
    muster: RegExp;
    namen: string[];
    zugang: Zugang;
    recht: RoutenRecht;
    handler: (a: any) => Promise<Antwort> | Antwort;
  }[] = [];

  const route = (
    zugang: Zugang,
    methode: string,
    pfad: string,
    handler: (a: AngemeldeteAnfrage) => Promise<Antwort> | Antwort,
    recht: RoutenRecht = methode === 'GET' ? 'lesen' : 'schreiben',
  ) => {
    const namen: string[] = [];
    const muster = new RegExp('^' + pfad.replace(/:(\w+)/g, (_, n) => (namen.push(n), '([^/]+)')) + '$');
    routen.push({ methode, pfad, muster, namen, zugang, recht: zugang === 'voll' ? recht : 'sitzung', handler });
  };
  const offen = (methode: string, pfad: string, handler: (a: Anfrage) => Promise<Antwort> | Antwort) =>
    route('offen', methode, pfad, handler as (a: AngemeldeteAnfrage) => Antwort);
  const einrichtung = (methode: string, pfad: string, handler: (a: AngemeldeteAnfrage) => Promise<Antwort> | Antwort) =>
    route('einrichtung', methode, pfad, handler);
  const voll = (methode: string, pfad: string, handler: (a: AngemeldeteAnfrage) => Promise<Antwort> | Antwort, recht?: RoutenRecht) =>
    route('voll', methode, pfad, handler, recht);
  /** Nur aus einer angemeldeten Sitzung, nie mit API-Token. */
  const nurSitzung = (methode: string, pfad: string, handler: (a: AngemeldeteAnfrage) => Promise<Antwort> | Antwort) =>
    route('voll', methode, pfad, handler, 'sitzung');

  /** Nur Admins mit frischer Bestätigung (Code aus der Authenticator-App, 15 Minuten gültig), nie mit API-Token. */
  const admin = (methode: string, pfad: string, handler: (a: AngemeldeteAnfrage) => Promise<Antwort> | Antwort) =>
    route('admin', methode, pfad, handler, 'sitzung');

  /**
   * Anmeldung per API-Token (Authorization: Bearer …). Das Sitzungs-Cookie wird dabei nie ausgewertet.
   * Ungültige Tokens zählen für die Login-Bremse wie falsche Passwörter.
   */
  const tokenAnmeldung = (req: IncomingMessage, ip: string, quelle: 'api' | 'mcp'): { api: TokenZugang; k: Kontext; sitzung: Sitzung } => {
    const warte = bremse.wartezeitMs(`ip:${ip}`);
    if (warte > 0) throw new Fehler(429, `Zu viele Fehlversuche. Bitte ${Math.ceil(warte / 1000)} s warten.`);
    const m = /^Bearer +(\S+)$/i.exec(String(req.headers.authorization ?? ''));
    const api = m ? pruefeToken(db, m[1]) : null;
    if (!api) {
      bremse.fehlversuch(`ip:${ip}`);
      throw new Fehler(401, 'API-Token ungültig, abgelaufen oder widerrufen');
    }
    const sekunden = rate.pruefe(api.tokenId);
    if (sekunden > 0) throw new Fehler(429, `Zu viele Anfragen. Bitte ${sekunden} s warten.`);
    const u = db.prepare('SELECT benutzername, admin FROM users WHERE id = ?').get(api.userId) as { benutzername: string; admin: number };
    const k: Kontext = {
      ...kontext(db, haupt, api.userId),
      verdecken: !api.rechte.includes('vertraulich'),
      zugang: { quelle, name: api.name },
    };
    // Sitzungsdaten nur zur Information; sitzungsgebundene Routen sind für Tokens gesperrt
    const sitzung: Sitzung = {
      sitzungId: -1,
      userId: api.userId,
      benutzername: u.benutzername,
      anzeigename: '',
      admin: false, // Verwaltung nie per Token
      adminBestaetigt: false,
      totpAktiv: true,
      totpOk: true,
    };
    return { api, k, sitzung };
  };

  const istHttps = (req: IncomingMessage) => (opt.hinterProxy ? req.headers['x-forwarded-proto'] === 'https' : false);
  const sitzungsCookie = (req: IncomingMessage, token: string, maxAge: number) =>
    `${istHttps(req) ? '__Host-' : ''}sid=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${istHttps(req) ? '; Secure' : ''}`;
  const clientIp = (req: IncomingMessage) => {
    if (opt.hinterProxy) {
      const real = req.headers['x-real-ip'];
      if (typeof real === 'string' && real) return real;
    }
    return req.socket.remoteAddress ?? '?';
  };

  /** Darf diese Sitzung alles, oder muss erst TOTP eingerichtet werden? */
  const zugangVon = (s: Sitzung): Zugang => {
    if (s.totpAktiv) return s.totpOk ? 'voll' : 'offen';
    return opt.totpPflicht ? 'einrichtung' : 'voll';
  };

  // ---------- Anmeldung ----------
  offen('GET', '/api/status', (c) => {
    const s = pruefeSitzung(db, c.token);
    const z = s ? zugangVon(s) : 'offen';
    return {
      json: {
        eingerichtet: anzahlBenutzer(db) > 0,
        angemeldet: z === 'voll',
        totpEinrichten: z === 'einrichtung',
        benutzer:
          s && z !== 'offen'
            ? {
                name: s.benutzername,
                anzeigename: s.anzeigename,
                admin: s.admin,
                totp: s.totpAktiv,
                codesUebrig: s.totpAktiv ? codesUebrig(db, s.userId) : null,
              }
            : null,
        totpPflicht: !!opt.totpPflicht,
      },
    };
  });

  offen('POST', '/api/login', async (c) => {
    const { benutzername, passwort, code } = await c.body();
    if (typeof benutzername !== 'string' || typeof passwort !== 'string' || passwort.length > 1000 || benutzername.length > 64)
      throw new Fehler(400, 'Benutzername und Passwort angeben');
    if (code !== undefined && (typeof code !== 'string' || code.length > 40)) throw new Fehler(400, 'Ungültiger Code');
    const schluessel = [`u:${benutzername.trim().toLowerCase()}`, `ip:${c.ip}`];
    const warte = bremse.wartezeitMs(...schluessel);
    if (warte > 0) throw new Fehler(429, `Zu viele Fehlversuche. Bitte ${Math.ceil(warte / 1000)} s warten.`);
    if (anzahlBenutzer(db) === 0) throw new Fehler(409, 'Noch kein Benutzer angelegt (npm run benutzer -- anlegen <name>)');

    const r = anmelden(db, haupt, benutzername.trim(), passwort, code || undefined, c.herkunft);
    if ('totpNoetig' in r) return { status: 401, json: { fehler: 'Bitte den Code aus der Authenticator-App eingeben', totp: true } };
    if ('fehler' in r) {
      // Sperre durch Fehlversuche einmal je Sperre protokollieren (Sicherheitsübersicht, Admin-Mails)
      for (const s of bremse.fehlversuch(...schluessel)) {
        const konto = s.startsWith('u:') ? (db.prepare('SELECT id FROM users WHERE benutzername = ?').get(benutzername.trim()) as { id: number } | undefined) : undefined;
        protokolliere(db, 'gesperrt_fehlversuche', {
          userId: konto?.id ?? null,
          herkunft: c.herkunft,
          details: s.startsWith('u:') ? { art: 'konto', ...(konto ? {} : { name: benutzername.trim().slice(0, 32) }) } : { art: 'ip' },
        });
      }
      throw new Fehler(401, r.fehler === 'code' ? 'Code falsch oder schon benutzt' : 'Benutzername oder Passwort falsch');
    }
    bremse.erfolg(...schluessel);
    return { json: { ok: true }, header: { 'Set-Cookie': sitzungsCookie(c.req, r.token, globaleEinstellungen(db).sitzung_tage * 86400) } };
  });

  offen('POST', '/api/logout', (c) => {
    const s = pruefeSitzung(db, c.token);
    if (s) protokolliere(db, 'abmeldung', { userId: s.userId, herkunft: c.herkunft });
    abmelden(db, c.token);
    return { json: { ok: true }, header: { 'Set-Cookie': sitzungsCookie(c.req, '', 0) } };
  });

  // ---------- Einladung und Passwort-Reset per Einmal-Link ----------
  const linkBremse = (c: Anfrage) => {
    const warte = bremse.wartezeitMs(`link:${c.ip}`);
    if (warte > 0) throw new Fehler(429, `Zu viele Versuche. Bitte ${Math.ceil(warte / 1000)} s warten.`);
  };
  offen('POST', '/api/link/pruefen', async (c) => {
    linkBremse(c);
    const { token } = await c.body();
    const l = pruefeLink(db, token);
    if (!l) {
      bremse.fehlversuch(`link:${c.ip}`);
      protokolliere(db, 'link_ungueltig', { herkunft: c.herkunft });
      throw new Fehler(410, 'Der Link ist ungültig oder abgelaufen. Bitte einen neuen anfordern.');
    }
    return { json: { zweck: l.zweck, benutzername: l.benutzername, anzeigename: l.anzeigename, ablauf: l.ablauf, passwortMin: globaleEinstellungen(db).passwort_min } };
  });
  offen('POST', '/api/link/einloesen', async (c) => {
    linkBremse(c);
    const { token, passwort } = await c.body();
    const l = pruefeLink(db, token);
    if (!l) {
      bremse.fehlversuch(`link:${c.ip}`);
      protokolliere(db, 'link_ungueltig', { herkunft: c.herkunft });
      throw new Fehler(410, 'Der Link ist ungültig oder abgelaufen. Bitte einen neuen anfordern.');
    }
    if (typeof passwort !== 'string') throw new Fehler(400, 'Passwort fehlt');
    setzePasswort(db, l.userId, passwort); // prüft Regeln, entwertet den Link, beendet Sitzungen
    protokolliere(db, 'link_eingeloest', { userId: l.userId, herkunft: c.herkunft, details: { zweck: l.zweck } });
    return { json: { ok: true, benutzername: l.benutzername } };
  });

  // ---------- Zwei-Faktor einrichten / Passwort ändern ----------
  einrichtung('POST', '/api/totp/vorbereiten', (c) => ({ json: totpVorbereiten(db, haupt, c.sitzung.userId) }));
  einrichtung('POST', '/api/totp/aktivieren', async (c) => {
    const { code } = await c.body();
    if (typeof code !== 'string') throw new Fehler(400, 'Code fehlt');
    const codes = totpAktivieren(db, haupt, c.sitzung.userId, code, c.token!, c.herkunft);
    return { json: { ok: true, codes } };
  });
  nurSitzung('POST', '/api/passwort', async (c) => {
    const { alt, neu } = await c.body();
    if (typeof alt !== 'string' || typeof neu !== 'string') throw new Fehler(400, 'Altes und neues Passwort angeben');
    const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(c.sitzung.userId) as { password_hash: string };
    if (!pruefePasswort(alt, u.password_hash)) throw new Fehler(400, 'Das bisherige Passwort stimmt nicht');
    setzePasswort(db, c.sitzung.userId, neu);
    protokolliere(db, 'passwort_geaendert', { userId: c.sitzung.userId, herkunft: c.herkunft });
    return { json: { ok: true }, header: { 'Set-Cookie': sitzungsCookie(c.req, '', 0) } };
  });

  // ---------- Eigenes Konto ----------
  nurSitzung('GET', '/api/konto', (c) => {
    const b = holeBenutzer(db, c.sitzung.userId);
    return {
      json: {
        benutzername: b.benutzername,
        anzeigename: b.anzeigename,
        admin: b.admin,
        totp: b.totp_aktiv,
        codesUebrig: codesUebrig(db, b.id),
        letzte_anmeldung: b.letzte_anmeldung,
        email: leseEmail(db, haupt, b.id),
        erinnerungMail: erinnerungAn(c.k),
        // Zusammenarbeit: auffindbar für Kollegen (Zuweisungen empfangen) und Mail bei neuen Zuweisungen
        ...zuweisung.zusammenarbeit(db, b.id),
        mailBereit: mailBereit(db),
        passwortMin: globaleEinstellungen(db).passwort_min,
      },
    };
  });
  nurSitzung('PATCH', '/api/konto', async (c) => {
    const { anzeigename, email, erinnerungMail, empfangen, zuweisungMail } = await c.body();
    if (erinnerungMail !== undefined && typeof erinnerungMail !== 'boolean') throw new Fehler(400, 'erinnerungMail: true oder false');
    if (empfangen !== undefined && typeof empfangen !== 'boolean') throw new Fehler(400, 'empfangen: true oder false');
    if (zuweisungMail !== undefined && typeof zuweisungMail !== 'boolean') throw new Fehler(400, 'zuweisungMail: true oder false');
    if (anzeigename !== undefined) setzeAnzeigename(db, c.sitzung.userId, anzeigename);
    if (email !== undefined) setzeEmail(db, haupt, c.sitzung.userId, email);
    if (erinnerungMail !== undefined && erinnerungMail !== erinnerungAn(c.k)) {
      if (erinnerungMail && !leseEmail(db, haupt, c.sitzung.userId)) throw new Fehler(400, 'Für Erinnerungen zuerst eine E-Mail-Adresse hinterlegen');
      setzeErinnerung(c.k, erinnerungMail);
      protokolliere(db, 'erinnerungen_geaendert', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { an: erinnerungMail } });
    }
    const vorher = zuweisung.zusammenarbeit(db, c.sitzung.userId);
    if ((empfangen !== undefined && empfangen !== vorher.empfangen) || (zuweisungMail !== undefined && zuweisungMail !== vorher.zuweisungMail)) {
      if (zuweisungMail && !leseEmail(db, haupt, c.sitzung.userId)) throw new Fehler(400, 'Für Mails bei neuen Zuweisungen zuerst eine E-Mail-Adresse hinterlegen');
      zuweisung.setzeZusammenarbeit(db, c.sitzung.userId, { empfangen, zuweisungMail });
      protokolliere(db, 'zusammenarbeit_geaendert', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { empfangen, zuweisungMail } });
    }
    return { json: { ok: true } };
  });
  nurSitzung('GET', '/api/konto/sitzungen', (c) => ({ json: listeSitzungen(db, c.sitzung.userId, c.sitzung.sitzungId) }));
  nurSitzung('DELETE', '/api/konto/sitzungen/:id', (c) => {
    if (!beendeSitzung(db, c.sitzung.userId, id(c.params.id))) throw new Fehler(404, 'Sitzung nicht gefunden');
    protokolliere(db, 'sitzung_beendet', { userId: c.sitzung.userId, herkunft: c.herkunft });
    return { json: { ok: true } };
  });
  nurSitzung('POST', '/api/konto/sitzungen/andere-beenden', (c) => {
    const n = beendeAndereSitzungen(db, c.sitzung.userId, c.sitzung.sitzungId);
    protokolliere(db, 'sitzungen_beendet', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { anzahl: n } });
    return { json: { ok: true, beendet: n } };
  });
  nurSitzung('GET', '/api/konto/protokoll', (c) => ({ json: leseProtokoll(db, { userId: c.sitzung.userId, limit: 50 }) }));
  nurSitzung('POST', '/api/konto/codes', async (c) => {
    const { code } = await c.body();
    return { json: { codes: neueCodes(db, haupt, c.sitzung.userId, code, c.herkunft) } };
  });
  nurSitzung('POST', '/api/konto/totp-wechsel', async (c) => {
    const { code } = await c.body();
    return { json: totpWechselStart(db, haupt, c.sitzung.userId, code, c.herkunft) };
  });
  nurSitzung('POST', '/api/konto/totp-wechsel/bestaetigen', async (c) => {
    const { code } = await c.body();
    totpWechselBestaetigen(db, haupt, c.sitzung.userId, code, c.herkunft);
    return { json: { ok: true } };
  });

  // ---------- Rollen je Benutzer ----------
  // ---------- Notizbuch-Scan ----------
  voll('GET', '/api/scans', (c) => ({ json: scanEingang.listeScans(c.k) }));
  voll(
    'GET',
    '/api/scans/anzahl',
    (c) => {
      // Lebenszeichen des Lesers: die App zeigt, ob gerade einer läuft (Vorprüfung etwa jede Minute)
      if (c.api) repo.setzeEinstellung(c.k, 'leser:zuletzt', new Date().toISOString());
      return { json: scanEingang.zaehleScans(c.k) };
    },
    'scan',
  );
  voll('POST', '/api/scans', async (c) => {
    const { bild } = await c.body(12 * 1024 * 1024);
    return { status: 201, json: scanEingang.speichereScan(c.k, bild) };
  });
  voll('GET', '/api/scans/:id', (c) => ({ json: scanEingang.holeScan(c.k, id(c.params.id)) }));
  voll('GET', '/api/scans/:id/bild', (c) => {
    const b = scanEingang.holeBild(c.k, id(c.params.id));
    return { daten: b.bytes, typ: b.mime };
  });
  nurSitzung('POST', '/api/scans/:id/abschliessen', (c) => ({ json: scanEingang.schliesseAb(c.k, id(c.params.id)) }));
  nurSitzung('POST', '/api/scans/:id/neu', (c) => ({ json: scanEingang.setzeZurueck(c.k, id(c.params.id)) }));
  nurSitzung('DELETE', '/api/scans/:id', (c) => {
    scanEingang.loescheScan(c.k, id(c.params.id));
    return { json: { ok: true } };
  });

  voll('GET', '/api/rollen', (c) => ({ json: repo.rollen(c.k) }));
  nurSitzung('PUT', '/api/rollen', async (c) => {
    const { rollen, ersatz } = await c.body();
    if (ersatz !== undefined && (typeof ersatz !== 'object' || ersatz === null || Array.isArray(ersatz))) throw new Fehler(400, 'Ungültige Zuordnung');
    return { json: repo.setzeRollen(c.k, rollen, ersatz ?? {}) };
  });

  // ---------- Verwaltung (Admin) ----------
  nurSitzung('POST', '/api/admin/bestaetigen', async (c) => {
    if (!c.sitzung.admin) throw new Fehler(403, 'Nur für Admins');
    const warte = bremse.wartezeitMs(`admin:${c.sitzung.userId}`);
    if (warte > 0) throw new Fehler(429, `Zu viele Fehlversuche. Bitte ${Math.ceil(warte / 1000)} s warten.`);
    const b = await c.body();
    if (!bestaetigeAdmin(db, haupt, c.sitzung, b, c.herkunft)) {
      bremse.fehlversuch(`admin:${c.sitzung.userId}`);
      throw new Fehler(400, 'Code stimmt nicht');
    }
    bremse.erfolg(`admin:${c.sitzung.userId}`);
    return { json: { ok: true } };
  });

  const linkUrl = (req: IncomingMessage, pfad: string, token: string) =>
    `${istHttps(req) ? 'https' : 'http'}://${req.headers.host}/#/${pfad}/${token}`;
  const zielKonto = (c: AngemeldeteAnfrage) => holeBenutzer(db, id(c.params.id));
  const nichtSelbst = (c: AngemeldeteAnfrage, zielId: number, was: string) => {
    if (zielId === c.sitzung.userId) throw new Fehler(400, `Das eigene Konto kann man nicht ${was}.`);
  };
  const adminLog = (c: AngemeldeteAnfrage, ereignis: Parameters<typeof protokolliere>[1], userId: number, details?: Record<string, unknown>) =>
    protokolliere(db, ereignis, { userId, akteurId: c.sitzung.userId, herkunft: c.herkunft, details });

  admin('GET', '/api/admin/benutzer', () => ({
    json: listeBenutzer(db).map((b) => ({
      ...b,
      email: leseEmail(db, haupt, b.id),
      sitzungen: anzahlSitzungen(db, b.id),
      tokens: (db.prepare('SELECT count(*) n FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)').get(b.id, new Date().toISOString()) as { n: number }).n,
      codesUebrig: b.totp_aktiv ? codesUebrig(db, b.id) : null,
      offenerLink: offenerLink(db, b.id),
    })),
  }));

  admin('POST', '/api/admin/benutzer', async (c) => {
    const { benutzername, anzeigename, admin: istAdmin, email, senden } = await c.body();
    if (typeof benutzername !== 'string') throw new Fehler(400, 'Benutzername fehlt');
    if (anzeigename !== undefined && typeof anzeigename !== 'string') throw new Fehler(400, 'Ungültiger Anzeigename');
    if (senden && !email) throw new Fehler(400, 'Zum Versenden eine E-Mail-Adresse angeben');
    if (senden && !mailBereit(db)) throw new Fehler(409, 'E-Mail-Versand ist nicht eingerichtet');
    const b = legeBenutzerAn(db, haupt, benutzername, null, istAdmin === true, {
      anzeigename,
      rollen: globaleEinstellungen(db).rollen_vorlage,
      standards: true,
    });
    if (email) setzeEmail(db, haupt, b.id, email);
    // Dashboards aus den gewählten Vorlagen (Standard: Wochenstart)
    const ds = dashboardsFuerNeuesKonto(db, haupt);
    if (ds.length) repo.setzeEinstellung(kontext(db, haupt, b.id), DASHBOARDS_KEY, JSON.stringify(ds));
    const l = erzeugeLink(db, b.id, 'einladung', c.sitzung.userId);
    const link = linkUrl(c.req, 'einladung', l.token);
    adminLog(c, 'benutzer_eingeladen', b.id, { admin: b.admin, per_mail: !!senden });
    let gesendet = false;
    let mailFehler: string | null = null;
    if (senden) {
      try {
        await sende(db, haupt, { an: leseEmail(db, haupt, b.id), ...vorlageEinladung(b.anzeigename, b.benutzername, link, l.ablauf) });
        gesendet = true;
      } catch (err) {
        mailFehler = (err as Error).message;
      }
    }
    return { status: 201, json: { benutzer: b, link, ablauf: l.ablauf, gesendet, mailFehler } };
  });

  admin('POST', '/api/admin/benutzer/:id/link', async (c) => {
    const b = zielKonto(c);
    const { senden } = await c.body();
    if (!b.aktiv) throw new Fehler(409, 'Das Konto ist gesperrt. Bitte zuerst entsperren.');
    const an = leseEmail(db, haupt, b.id);
    if (senden && !an) throw new Fehler(400, 'Für dieses Konto ist keine E-Mail-Adresse hinterlegt');
    if (senden && !mailBereit(db)) throw new Fehler(409, 'E-Mail-Versand ist nicht eingerichtet');
    const zweck = b.eingeladen ? 'einladung' : 'reset';
    const l = erzeugeLink(db, b.id, zweck, c.sitzung.userId);
    const link = linkUrl(c.req, zweck, l.token);
    adminLog(c, zweck === 'einladung' ? 'einladung_erneuert' : 'reset_link', b.id, { per_mail: !!senden });
    let gesendet = false;
    let mailFehler: string | null = null;
    if (senden) {
      const v = zweck === 'einladung' ? vorlageEinladung(b.anzeigename, b.benutzername, link, l.ablauf) : vorlageReset(b.anzeigename, b.benutzername, link, l.ablauf);
      try {
        await sende(db, haupt, { an, ...v });
        gesendet = true;
      } catch (err) {
        mailFehler = (err as Error).message;
      }
    }
    return { json: { link, ablauf: l.ablauf, zweck, gesendet, mailFehler } };
  });

  admin('POST', '/api/admin/benutzer/:id/sperren', (c) => {
    const b = zielKonto(c);
    nichtSelbst(c, b.id, 'sperren');
    if (b.admin && anzahlAktiveAdmins(db) <= 1) throw new Fehler(409, 'Der letzte aktive Admin kann nicht gesperrt werden.');
    setzeAktiv(db, b.id, false);
    adminLog(c, 'gesperrt', b.id);
    return { json: { ok: true } };
  });
  admin('POST', '/api/admin/benutzer/:id/entsperren', (c) => {
    const b = zielKonto(c);
    setzeAktiv(db, b.id, true);
    adminLog(c, 'entsperrt', b.id);
    return { json: { ok: true } };
  });
  admin('POST', '/api/admin/benutzer/:id/totp-zuruecksetzen', (c) => {
    const b = zielKonto(c);
    nichtSelbst(c, b.id, 'auf diesem Weg zurücksetzen (Konto → Gerät wechseln nutzen)');
    setzeTotpZurueck(db, b.id);
    adminLog(c, 'totp_zurueckgesetzt', b.id);
    return { json: { ok: true } };
  });
  admin('POST', '/api/admin/benutzer/:id/sitzungen-beenden', (c) => {
    const b = zielKonto(c);
    const n = beendeAndereSitzungen(db, b.id, b.id === c.sitzung.userId ? c.sitzung.sitzungId : null);
    adminLog(c, 'sitzungen_beendet', b.id, { anzahl: n });
    return { json: { ok: true, beendet: n } };
  });
  admin('POST', '/api/admin/benutzer/:id/admin', async (c) => {
    const b = zielKonto(c);
    const { admin: soll } = await c.body();
    if (typeof soll !== 'boolean') throw new Fehler(400, 'admin: true oder false');
    if (!soll) {
      nichtSelbst(c, b.id, 'als Admin entfernen');
      if (b.admin && anzahlAktiveAdmins(db) <= 1) throw new Fehler(409, 'Es muss mindestens einen aktiven Admin geben.');
    }
    setzeAdmin(db, b.id, soll);
    adminLog(c, 'admin_recht', b.id, { admin: soll });
    return { json: { ok: true } };
  });
  admin('PATCH', '/api/admin/benutzer/:id', async (c) => {
    const b = zielKonto(c);
    const { anzeigename, email } = await c.body();
    if (anzeigename !== undefined) setzeAnzeigename(db, b.id, anzeigename);
    if (email !== undefined) setzeEmail(db, haupt, b.id, email);
    adminLog(c, 'anzeigename_geaendert', b.id, { felder: [anzeigename !== undefined && 'anzeigename', email !== undefined && 'email'].filter(Boolean) });
    return { json: { ok: true } };
  });
  admin('DELETE', '/api/admin/benutzer/:id', async (c) => {
    const b = zielKonto(c);
    nichtSelbst(c, b.id, 'löschen');
    const { bestaetigung } = await c.body();
    if (b.aktiv) throw new Fehler(409, 'Bitte das Konto zuerst sperren.');
    if (bestaetigung !== b.benutzername) throw new Fehler(400, 'Zur Bestätigung den Benutzernamen eingeben');
    kontoLoeschen(b.id);
    adminLog(c, 'benutzer_geloescht', b.id, { benutzername: b.benutzername });
    return { json: { ok: true } };
  });

  admin('GET', '/api/admin/einstellungen', () => ({ json: globaleEinstellungen(db) }));
  admin('PUT', '/api/admin/einstellungen', async (c) => {
    const b = await c.body();
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fehler(400, 'Ungültige Einstellungen');
    const neu = setzeGlobaleEinstellungen(db, b);
    protokolliere(db, 'einstellungen_geaendert', { akteurId: c.sitzung.userId, herkunft: c.herkunft, details: { felder: Object.keys(b) } });
    return { json: neu };
  });

  // Dashboard-Vorlagen: welche neue Konten bekommen, eigene Dashboards als Vorlage freigeben
  const vorlagenAntwort = () => {
    const e = leseVorlagenEinstellung(db, haupt);
    return { vorlagen: verfuegbareVorlagen(db, haupt), neu: e.neu };
  };
  const vorlagenLog = (c: AngemeldeteAnfrage, aktion: string) =>
    protokolliere(db, 'einstellungen_geaendert', { akteurId: c.sitzung.userId, herkunft: c.herkunft, details: { bereich: 'dashboard_vorlagen', aktion } });
  admin('GET', '/api/admin/dashboard-vorlagen', () => ({ json: vorlagenAntwort() }));
  admin('PUT', '/api/admin/dashboard-vorlagen', async (c) => {
    const { neu } = await c.body();
    setzeVorlagenAuswahl(db, haupt, neu);
    vorlagenLog(c, 'auswahl');
    return { json: vorlagenAntwort() };
  });
  admin('POST', '/api/admin/dashboard-vorlagen', async (c) => {
    const { dashboard } = await c.body();
    const v = gibAlsVorlageFrei(db, haupt, c.k, dashboard);
    vorlagenLog(c, 'freigegeben');
    return { status: 201, json: { vorlage: v, ...vorlagenAntwort() } };
  });
  admin('DELETE', '/api/admin/dashboard-vorlagen/:id', (c) => {
    entferneVorlage(db, haupt, decodeURIComponent(c.params.id));
    vorlagenLog(c, 'entfernt');
    return { json: vorlagenAntwort() };
  });

  admin('GET', '/api/admin/mail', () => ({ json: { ...mailKonfig(db), bereit: mailBereit(db) } }));
  admin('PUT', '/api/admin/mail', async (c) => {
    const b = await c.body();
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Fehler(400, 'Ungültige Einstellungen');
    const k = setzeMailKonfig(db, haupt, b);
    protokolliere(db, 'einstellungen_geaendert', {
      akteurId: c.sitzung.userId,
      herkunft: c.herkunft,
      details: { bereich: 'mail', felder: Object.keys(b).map((f) => (f === 'passwort' ? 'passwort (geändert)' : f)) },
    });
    return { json: { ...k, bereit: mailBereit(db) } };
  });
  admin('POST', '/api/admin/mail/test', async (c) => {
    const { an } = await c.body();
    const ziel = typeof an === 'string' && an ? an : leseEmail(db, haupt, c.sitzung.userId);
    if (!ziel) throw new Fehler(400, 'Empfänger angeben oder im eigenen Konto eine E-Mail-Adresse hinterlegen');
    await sende(db, haupt, {
      an: ziel,
      betreff: 'Test der Aufgaben-App',
      text: `Diese Test-Nachricht bestätigt, dass der E-Mail-Versand funktioniert.\n\nServer: ${mailKonfig(db).host}`,
    });
    return { json: { ok: true, an: ziel } };
  });

  admin('GET', '/api/admin/protokoll', (c) => {
    const benutzer = c.query.get('benutzer');
    const vor = c.query.get('vor');
    return {
      json: leseProtokoll(db, {
        userId: benutzer ? id(benutzer) : undefined,
        vorId: vor ? id(vor) : undefined,
        limit: 200,
      }),
    };
  });

  // ---------- API-Zugänge (Tokens) ----------
  // Anlegen und Widerrufen nur aus einer Sitzung mit bestätigter Zwei-Faktor-Anmeldung
  const mitTotp = (s: Sitzung) => {
    if (!s.totpAktiv || !s.totpOk) throw new Fehler(403, 'Für API-Zugänge zuerst die Zwei-Faktor-Anmeldung einrichten und damit anmelden');
  };
  nurSitzung('GET', '/api/tokens', (c) => ({ json: listeTokens(db, c.sitzung.userId) }));
  nurSitzung('POST', '/api/tokens', async (c) => {
    mitTotp(c.sitzung);
    const t = legeTokenAn(db, c.sitzung.userId, await c.body());
    protokolliere(db, 'token_angelegt', { userId: c.sitzung.userId, herkunft: c.herkunft });
    return { status: 201, json: t };
  });
  nurSitzung('DELETE', '/api/tokens/:id', (c) => {
    mitTotp(c.sitzung);
    const r = widerrufeToken(db, c.sitzung.userId, id(c.params.id));
    protokolliere(db, 'token_widerrufen', { userId: c.sitzung.userId, herkunft: c.herkunft });
    return { json: r };
  });

  /** Wer bin ich? Für Clients mit API-Token zum Prüfen der Verbindung. */
  voll('GET', '/api/zugang', (c) => ({
    json: {
      benutzer: c.sitzung.benutzername,
      art: c.api ? 'token' : 'sitzung',
      token: c.api ? { name: c.api.name, rechte: c.api.rechte } : null,
    },
  }));

  // OpenAPI-Beschreibung nur für Angemeldete (Sitzung oder API-Token mit Recht lesen)
  const routenInfo = (): RoutenInfo[] => routen.map(({ methode, pfad, zugang, recht }) => ({ methode, pfad, zugang, recht }));
  voll('GET', '/api/openapi.json', () => ({ json: openapiDokument(routenInfo(), API_VERSION) }));

  // Dokumentation in der App: nur in einer angemeldeten Sitzung
  nurSitzung('GET', '/api/doku', (c) => ({ json: dokuListe(c.sitzung.admin) }));
  nurSitzung('GET', '/api/doku/:id', (c) => ({ json: dokuLesen(c.params.id, c.sitzung.admin) }));
  // Prompts für Copilot & Co.: je Benutzer bearbeitbar, sonst die Vorlagen
  nurSitzung('GET', '/api/prompts', (c) => {
    const roh = repo.einstellung(c.k, 'prompts');
    return { json: roh ? JSON.parse(roh) : STANDARD_PROMPTS };
  });
  nurSitzung('PUT', '/api/prompts', async (c) => {
    const { prompts } = await c.body();
    let liste;
    try {
      liste = pruefePrompts(prompts);
    } catch (err) {
      throw new Fehler(400, (err as Error).message);
    }
    repo.setzeEinstellung(c.k, 'prompts', JSON.stringify(liste));
    return { json: liste };
  });
  nurSitzung('DELETE', '/api/prompts', (c) => {
    repo.setzeEinstellung(c.k, 'prompts', null); // alle auf die Vorlagen zurücksetzen
    return { json: STANDARD_PROMPTS };
  });

  // Einrichtungspaket für Claude Code (Plugin-Zip), mit der Adresse dieses Servers
  nurSitzung('GET', '/api/einrichtung/paket', (c) => {
    const host = String(c.req.headers.host ?? '127.0.0.1');
    const adresse = (process.env.OEFFENTLICHE_ADRESSE || `${opt.hinterProxy ? 'https' : 'http'}://${host}`).replace(/\/+$/, '');
    return {
      daten: einrichtungsPaket(opt.webDir, adresse),
      typ: 'application/zip',
      header: { 'Content-Disposition': `attachment; filename="${PAKET_DATEINAME}"`, 'Cache-Control': 'no-store' },
    };
  });

  // ---------- Daten ----------
  voll('GET', '/api/daten', (c) => {
    const seit = new Date(Date.now() - 21 * 86400000).toISOString();
    const aktiv = repo.listeAufgaben(c.k, { status: 'aktiv' });
    const erledigt = repo.listeAufgaben(c.k, { status: 'erledigt', seit });
    return {
      json: {
        aufgaben: [...aktiv, ...erledigt],
        personen: repo.listePersonen(c.k),
        rollen: repo.rollen(c.k),
        dashboards: leseDashboards(c.k),
        scans: { ...scanEingang.zaehleScans(c.k), leser_zuletzt: repo.einstellung(c.k, 'leser:zuletzt') },
        zuweisungen: zuweisung.offeneEingehende(c.k),
        termine: listeTermine(c.k),
        stand: new Date().toISOString(),
      },
    };
  });

  // ---------- Zuweisungen an Kollegen in der App ----------
  // Verzeichnis: nur Kollegen, die „Aufgaben von Kollegen empfangen“ eingeschaltet haben
  voll('GET', '/api/benutzer-verzeichnis', (c) => ({ json: zuweisung.verzeichnis(c.k, c.query.get('suche')) }));
  voll('GET', '/api/zuweisungen', (c) => ({ json: zuweisung.liste(c.k) }));
  voll('POST', '/api/zuweisungen/:id/annehmen', async (c) => {
    const b = await c.body();
    return { json: zuweisung.annehmen(c.k, id(c.params.id), b ?? {}) };
  });
  voll('POST', '/api/zuweisungen/:id/ablehnen', async (c) => {
    const b = await c.body();
    return { json: zuweisung.ablehnen(c.k, id(c.params.id), b ?? {}) };
  });

  // ---------- Dashboards, Statistik, Kalender ----------
  // Alltagsfunktionen (server/alltag/*): eigene Routen je Modul
  const kontoLoeschen = (userId: number) => loescheKonto(db, userId, () => alltagVorKontoLoeschen(db, haupt, userId));
  for (const m of ALLTAG) m.routen?.({ voll, nurSitzung, nurAdmin: admin, kontoLoeschen, db, haupt });

  voll('GET', '/api/dashboards', (c) => ({ json: leseDashboards(c.k) }));
  voll('PUT', '/api/dashboards', async (c) => {
    const { dashboards } = await c.body();
    return { json: speichereDashboards(c.k, dashboards) };
  });
  voll('GET', '/api/dashboard-vorlagen', () => ({ json: verfuegbareVorlagen(db, haupt) }));
  voll('GET', '/api/statistik', (c) => {
    const w = c.query.get('wochen');
    return {
      json: wochenStatistik(c.k, {
        wochen: w === null ? undefined : Number(w),
        filter: filterAusText(c.query.get('filter')),
        nach: c.query.get('nach'),
      }),
    };
  });
  voll('GET', '/api/kalender', (c) => ({ json: kalender(c.k, c.query.get('von'), c.query.get('bis')) }));

  voll('GET', '/api/aufgaben', (c) => {
    const status = (c.query.get('status') ?? 'aktiv') as repo.Filter['status'];
    if (!['aktiv', 'alle', 'offen', 'wartet', 'erledigt', 'verworfen'].includes(status!)) throw new Fehler(400, 'Ungültiger Status');
    return { json: repo.listeAufgaben(c.k, { status, seit: c.query.get('seit') ?? undefined }) };
  });
  voll('POST', '/api/aufgaben', async (c) => ({ status: 201, json: repo.erstelleAufgabe(c.k, await c.body()) }));
  voll('GET', '/api/aufgaben/:id', (c) => ({ json: repo.holeAufgabe(c.k, id(c.params.id)) }));
  voll('PATCH', '/api/aufgaben/:id', async (c) => ({ json: repo.aendereAufgabe(c.k, id(c.params.id), await c.body()) }));
  voll('DELETE', '/api/aufgaben/:id', (c) => {
    repo.loescheAufgabe(c.k, id(c.params.id));
    return { json: { ok: true } };
  });

  voll('GET', '/api/aufgaben/:id/verlauf', (c) => ({ json: repo.listeEintraege(c.k, id(c.params.id)) }));
  voll('POST', '/api/aufgaben/:id/verlauf', async (c) => {
    const b = await c.body();
    return { status: 201, json: repo.erstelleEintrag(c.k, id(c.params.id), b.text) };
  });
  voll('DELETE', '/api/verlauf/:id', (c) => {
    repo.loescheEintrag(c.k, id(c.params.id));
    return { json: { ok: true } };
  });

  voll('GET', '/api/personen', (c) => ({ json: repo.listePersonen(c.k) }));
  voll('POST', '/api/personen', async (c) => ({ status: 201, json: repo.erstellePerson(c.k, await c.body()) }));
  voll('PATCH', '/api/personen/:id', async (c) => ({ json: repo.aenderePerson(c.k, id(c.params.id), await c.body()) }));

  voll('GET', '/api/einstellungen/:key', (c) => {
    const key = decodeURIComponent(c.params.key);
    if (!EINSTELLUNG_ERLAUBT.test(key)) throw new Fehler(400, 'Unbekannte Einstellung');
    return { json: { key, value: repo.einstellung(c.k, key) } };
  });
  voll('PUT', '/api/einstellungen/:key', async (c) => {
    const key = decodeURIComponent(c.params.key);
    if (!EINSTELLUNG_ERLAUBT.test(key)) throw new Fehler(400, 'Unbekannte Einstellung');
    const { value } = await c.body();
    if (value !== null && (typeof value !== 'string' || value.length > 2000)) throw new Fehler(400, 'Ungültiger Wert');
    repo.setzeEinstellung(c.k, key, value);
    return { json: { key, value } };
  });

  // ---------- Sicherung ----------
  // Herunterladen: Recht „sicherung“. Die Datei ist mit dem Datenschlüssel des Benutzers verschlüsselt
  // und nur über diesen Server wieder lesbar. Einspielen ersetzt alle Daten und braucht deshalb mit
  // API-Token zusätzlich „schreiben“ und „vertraulich“ sowie eine ausdrückliche Bestätigung.
  const datei = (name: string) => ({ 'Content-Disposition': `attachment; filename="${name}"` });
  const SICHERUNG_ZULETZT = 'sicherung:zuletzt';
  voll(
    'GET',
    '/api/sicherung',
    (c) => {
      const s = erstelleSicherung(c.k, c.sitzung.benutzername);
      repo.setzeEinstellung(c.k, SICHERUNG_ZULETZT, JSON.stringify({ zeit: s.erstellt, durch: c.api ? c.api.name : 'Oberfläche' }));
      const name = `aufgaben-${c.sitzung.benutzername}-${s.erstellt.slice(0, 19).replace(/[:T]/g, '-')}.sicherung.json`;
      return { text: JSON.stringify(s), typ: 'application/json; charset=utf-8', header: datei(name) };
    },
    'sicherung',
  );
  voll('GET', '/api/sicherung/status', (c) => {
    const v = repo.einstellung(c.k, SICHERUNG_ZULETZT);
    return { json: v ? JSON.parse(v) : { zeit: null, durch: null } };
  });
  voll('POST', '/api/sicherung/pruefen', async (c) => ({ json: pruefeSicherung(c.k, await c.body(MAX_SICHERUNG)) }), 'sicherung');
  voll(
    'POST',
    '/api/sicherung/einspielen',
    async (c) => {
      const fehlt = c.api ? (['schreiben', 'vertraulich'] as const).filter((r) => !c.api!.rechte.includes(r)) : [];
      if (fehlt.length) throw new Fehler(403, `Zum Einspielen fehlt diesem API-Zugang: ${fehlt.join(', ')}`);
      const { sicherung, bestaetigung } = await c.body(MAX_SICHERUNG);
      if (bestaetigung !== 'ALLES ERSETZEN')
        throw new Fehler(
          400,
          'Einspielen ersetzt alle Aufgaben, Personen, den Verlauf und die Einstellungen. Zur Bestätigung bestaetigung: "ALLES ERSETZEN" mitsenden.',
        );
      const ergebnis = spieleSicherungEin(c.k, sicherung);
      protokolliere(db, 'sicherung_eingespielt', {
        userId: c.sitzung.userId,
        herkunft: c.herkunft,
        details: { erstellt: ergebnis.erstellt, durch: c.api ? c.api.name : 'Oberfläche', aufgaben: ergebnis.anzahl.aufgaben },
      });
      return { json: ergebnis };
    },
    'sicherung',
  );

  // ---------- Export ----------
  const tag = () => new Date().toISOString().slice(0, 10);
  // Export im Sicherheitsprotokoll vermerken (ohne Inhalte, nur Format und Zugang)
  const exportLog = (c: AngemeldeteAnfrage, format: string) =>
    protokolliere(db, 'export', { userId: c.sitzung.userId, herkunft: c.herkunft, details: { format, durch: c.api ? c.api.name : 'Oberfläche' } });
  voll('GET', '/api/export/csv', (c) => (exportLog(c, 'csv'), {
    text: exportCsv(c.k, c.query.get('alle') === '1'),
    typ: 'text/csv; charset=utf-8',
    header: datei(`aufgaben-${tag()}.csv`),
  }));
  voll('GET', '/api/export/markdown', (c) => (exportLog(c, 'markdown'), {
    text: exportMarkdown(c.k),
    typ: 'text/markdown; charset=utf-8',
    header: datei(`aufgaben-${tag()}.md`),
  }));
  voll('GET', '/api/export/json', (c) => (exportLog(c, 'json'), {
    text: exportJson(c.k),
    typ: 'application/json; charset=utf-8',
    header: datei(`aufgaben-${tag()}.json`),
  }));
  voll('GET', '/api/agenda/:id', (c) => ({ text: agendaMarkdown(c.k, id(c.params.id)), typ: 'text/markdown; charset=utf-8' }));

  // ---------- Statische Dateien ----------
  const webRoot = resolve(opt.webDir);

  function statisch(pfad: string, res: ServerResponse): void {
    let roh: string;
    try {
      roh = decodeURIComponent(pfad);
    } catch {
      res.writeHead(400).end();
      return;
    }
    let datei = normalize(join(webRoot, roh));
    if (datei !== webRoot && !datei.startsWith(webRoot + sep)) {
      res.writeHead(400).end();
      return;
    }
    if (!existsSync(datei) || statSync(datei).isDirectory()) {
      // SPA: unbekannte Pfade liefern die Oberfläche
      datei = join(webRoot, 'index.html');
      if (!existsSync(datei)) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Oberfläche nicht gebaut. Bitte: npm run build');
        return;
      }
    }
    const endung = extname(datei);
    const cache = pfad.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[endung] ?? 'application/octet-stream', 'Cache-Control': cache });
    createReadStream(datei).pipe(res);
  }

  // ---------- MCP (Streamable HTTP, zustandslos, nur mit API-Token) ----------
  async function mcpEndpunkt(req: IncomingMessage, res: ServerResponse, methode: string): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const sende = (status: number, json?: unknown, header: Record<string, string> = {}) => {
      if (json === undefined) res.writeHead(status, header).end();
      else res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...header }).end(JSON.stringify(json));
    };
    const rpcFehler = (code: number, message: string) => ({ jsonrpc: '2.0', id: null, error: { code, message } });
    try {
      // Kein SSE-Strom und keine Sitzungen: GET und DELETE sind laut Spezifikation dann mit 405 zu beantworten
      if (methode !== 'POST') return sende(405, undefined, { Allow: 'POST' });
      // Schutz vor DNS-Rebinding: Browser-Ursprünge nur vom eigenen Host
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return sende(403, rpcFehler(-32000, 'Fremder Ursprung'));
      const t = tokenAnmeldung(req, clientIp(req), 'mcp');
      let nachricht: unknown;
      try {
        nachricht = await leseBody(req, 12 * 1024 * 1024); // Bild-Upload per MCP (scan_hochladen)
      } catch (err) {
        if (err instanceof Fehler && err.status === 400) return sende(400, rpcFehler(-32700, 'Ungültiges JSON'));
        throw err;
      }
      const antwort = await mcpVerarbeite(nachricht, {
        k: t.k,
        rechte: t.api.rechte,
        benutzer: t.sitzung.benutzername,
        vorlagen: () => verfuegbareVorlagen(db, haupt),
      });
      // nur Benachrichtigungen/Antworten erhalten: 202 ohne Inhalt
      if (antwort === null) return sende(202);
      sende(200, antwort);
    } catch (err) {
      const status = err instanceof Fehler ? err.status : 500;
      if (status === 500) console.error(err);
      if (!res.headersSent)
        sende(status, rpcFehler(-32000, status === 500 ? 'Interner Fehler' : (err as Error).message), status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {});
    }
  }

  // ---------- Verteiler ----------
  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    for (const [k, v] of Object.entries(SICHERHEITS_HEADER)) res.setHeader(k, v);
    if (istHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    const url = new URL(req.url ?? '/', 'http://localhost');
    const methode = req.method ?? 'GET';

    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
      return;
    }

    // vor allen übrigen Routen: dort gilt nur der Personen-Schlüssel, nie Sitzung oder API-Token
    if (istExternPfad(url.pathname)) {
      await extern(req, res, url, clientIp(req), (max) => leseBody(req, max));
      return;
    }

    if (url.pathname === MCP_PFAD) {
      await mcpEndpunkt(req, res, methode);
      return;
    }

    if (!url.pathname.startsWith('/api/')) {
      if (methode !== 'GET' && methode !== 'HEAD') {
        res.writeHead(405).end();
        return;
      }
      statisch(url.pathname, res);
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    // Mit Authorization-Header gilt ausschließlich das API-Token, das Sitzungs-Cookie wird ignoriert.
    const mitToken = req.headers.authorization !== undefined;
    try {
      // CSRF-Schutz: ändernde Anfragen brauchen den eigenen Header (erzwingt CORS-Preflight,
      // den dieser Server nie beantwortet) und dürfen nur vom eigenen Ursprung kommen.
      // Anfragen mit API-Token brauchen das nicht: Browser senden keinen Authorization-Header von selbst.
      if (methode !== 'GET' && methode !== 'HEAD' && !mitToken) {
        if (req.headers['x-aufgaben'] !== '1') throw new Fehler(403, 'Anfrage abgelehnt');
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) throw new Fehler(403, 'Fremder Ursprung');
      }

      const kandidaten = routen.filter((r) => r.muster.test(url.pathname));
      const r = kandidaten.find((k) => k.methode === methode);
      if (!r) throw new Fehler(kandidaten.length ? 405 : 404, kandidaten.length ? 'Methode nicht erlaubt' : 'Nicht gefunden');

      const c = mitToken ? {} : cookies(req);
      const token: string | undefined = c['__Host-sid'] ?? c.sid;
      const m = r.muster.exec(url.pathname)!;
      const params: Record<string, string> = {};
      r.namen.forEach((n, i) => (params[n] = m[i + 1]));
      const ip = clientIp(req);
      const anfrage: Anfrage = {
        req,
        params,
        query: url.searchParams,
        body: (max?: number) => leseBody(req, max),
        token,
        ip,
        herkunft: { ip, ua: String(req.headers['user-agent'] ?? '') },
      };

      let a: Antwort;
      if (mitToken) {
        const t = tokenAnmeldung(req, ip, 'api');
        if (r.recht === 'sitzung') throw new Fehler(403, 'Mit API-Token nicht möglich, nur in der angemeldeten Oberfläche');
        if (!t.api.rechte.includes(r.recht)) throw new Fehler(403, `Diesem API-Zugang fehlt das Recht „${r.recht}“`);
        a = await r.handler({ ...anfrage, ...t });
      } else if (r.zugang === 'offen') a = await r.handler(anfrage);
      else {
        const sitzung = pruefeSitzung(db, token);
        const zugang = sitzung ? zugangVon(sitzung) : 'offen';
        if (!sitzung || zugang === 'offen') throw new Fehler(401, 'Nicht angemeldet');
        if ((r.zugang === 'voll' || r.zugang === 'admin') && zugang !== 'voll') throw new Fehler(403, 'Bitte zuerst die Zwei-Faktor-Anmeldung einrichten');
        if (r.zugang === 'admin') {
          if (!sitzung.admin) throw new Fehler(403, 'Nur für Admins');
          if (!sitzung.adminBestaetigt) {
            res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ fehler: 'Bitte mit einem Code aus der Authenticator-App bestätigen', bestaetigen: true }));
            return;
          }
        }
        a = await r.handler({ ...anfrage, sitzung, k: kontext(db, haupt, sitzung.userId), api: null });
      }

      const header = a.header ?? {};
      if (a.daten !== undefined) {
        res.writeHead(a.status ?? 200, { 'Content-Type': a.typ ?? 'application/octet-stream', 'Content-Length': String(a.daten.length), ...header });
        res.end(a.daten);
      } else if (a.text !== undefined) {
        res.writeHead(a.status ?? 200, { 'Content-Type': a.typ ?? 'text/plain; charset=utf-8', ...header });
        res.end(a.text);
      } else {
        res.writeHead(a.status ?? 200, { 'Content-Type': 'application/json; charset=utf-8', ...header });
        res.end(JSON.stringify(a.json ?? null));
      }
    } catch (err) {
      const status = err instanceof Fehler ? err.status : 500;
      if (status === 500) console.error(err);
      if (!res.headersSent) {
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          ...(status === 401 && mitToken ? { 'WWW-Authenticate': 'Bearer' } : {}),
        });
        res.end(JSON.stringify({ fehler: status === 500 ? 'Interner Fehler' : (err as Error).message }));
      }
    }
  }
  // Routenliste für Tests (Vollständigkeit der OpenAPI-Beschreibung)
  return Object.assign(handle, { routenInfo });
}
