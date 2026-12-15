// E-Mail an Benutzer: kleiner SMTP-Client ohne Fremdabhängigkeit (implizites TLS oder STARTTLS,
// AUTH PLAIN/LOGIN), Konfiguration im Admin-Bereich, Vorlagen für Einladung, Reset und Sicherheitshinweise.
//
// Schlüsselaustausch: "pq" = nur X25519MLKEM768 (TLS 1.3). "klassisch" bietet ML-KEM zuerst an, erlaubt aber
// X25519/P-256 als Rückfall. Standard ist "klassisch", weil IONOS (Stand 13.12.2026) kein ML-KEM kann und der
// User den Versand über IONOS am 13.12.2026 ausdrücklich erlaubt hat (dokumentierte Ausnahme, KONZEPT.md Abschnitt 13).

import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import type { Duplex } from 'node:stream';
import type { DB } from './db.ts';
import { entschluessele, verschluessele } from './crypto.ts';
import { Fehler } from './repo.ts';
import { absatz, esc, F, karte, knopf, mailRahmen } from './mail-html.ts';

export type Sicherheit = 'tls' | 'starttls';
export type Schluesselaustausch = 'pq' | 'klassisch';

export interface MailKonfig {
  aktiv: boolean;
  host: string;
  port: number;
  sicherheit: Sicherheit;
  schluesselaustausch: Schluesselaustausch;
  benutzer: string;
  absender: string;
  absender_name: string;
  passwort_gesetzt: boolean;
}

const STANDARD: Omit<MailKonfig, 'passwort_gesetzt'> = {
  aktiv: false,
  host: 'smtp.ionos.de',
  port: 465,
  sicherheit: 'tls',
  schluesselaustausch: 'klassisch',
  benutzer: '',
  absender: '',
  absender_name: 'Aufgaben',
};

const ADRESSE = /^[^\s@<>()"',;:\\]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}$/;
const HOST = /^[A-Za-z0-9.-]{1,253}$/;

export function pruefeAdresse(a: unknown, feld = 'E-Mail-Adresse'): string {
  if (typeof a !== 'string' || !ADRESSE.test(a.trim())) throw new Fehler(400, `${feld} ist ungültig`);
  return a.trim();
}

function lese(db: DB): Map<string, string> {
  const rows = db.prepare("SELECT key, value FROM settings WHERE user_id = 0 AND key LIKE 'smtp_%'").all() as unknown as { key: string; value: string }[];
  return new Map(rows.map((r) => [r.key.slice(5), r.value]));
}

export function mailKonfig(db: DB): MailKonfig {
  const m = lese(db);
  const port = Number(m.get('port'));
  return {
    aktiv: m.get('aktiv') === '1',
    host: m.get('host') ?? STANDARD.host,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : STANDARD.port,
    sicherheit: m.get('sicherheit') === 'starttls' ? 'starttls' : 'tls',
    schluesselaustausch: m.get('schluesselaustausch') === 'pq' ? 'pq' : 'klassisch',
    benutzer: m.get('benutzer') ?? STANDARD.benutzer,
    absender: m.get('absender') ?? STANDARD.absender,
    absender_name: m.get('absender_name') ?? STANDARD.absender_name,
    passwort_gesetzt: !!m.get('passwort'),
  };
}

/** Speichert die Konfiguration; das Passwort wird mit dem Hauptschlüssel verschlüsselt und nie zurückgegeben. */
export function setzeMailKonfig(db: DB, haupt: Buffer, e: Record<string, unknown>): MailKonfig {
  const schreibe = db.prepare(
    'INSERT INTO settings(user_id, key, value) VALUES (0, ?, ?) ON CONFLICT(user_id, key) DO UPDATE SET value = excluded.value',
  );
  const setze = (k: string, v: string) => schreibe.run(`smtp_${k}`, v);
  for (const [k, v] of Object.entries(e)) {
    switch (k) {
      case 'aktiv':
        if (typeof v !== 'boolean') throw new Fehler(400, 'aktiv: true oder false');
        setze(k, v ? '1' : '0');
        break;
      case 'host':
        if (typeof v !== 'string' || !HOST.test(v.trim())) throw new Fehler(400, 'Ungültiger SMTP-Server');
        setze(k, v.trim());
        break;
      case 'port':
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 65535) throw new Fehler(400, 'Ungültiger Port');
        setze(k, String(v));
        break;
      case 'sicherheit':
        if (v !== 'tls' && v !== 'starttls') throw new Fehler(400, 'Verschlüsselung: tls oder starttls');
        setze(k, v);
        break;
      case 'schluesselaustausch':
        if (v !== 'pq' && v !== 'klassisch') throw new Fehler(400, 'Schlüsselaustausch: pq oder klassisch');
        setze(k, v);
        break;
      case 'benutzer':
        if (typeof v !== 'string' || v.length > 254 || /[\r\n]/.test(v)) throw new Fehler(400, 'Ungültiger SMTP-Benutzer');
        setze(k, v.trim());
        break;
      case 'absender':
        setze(k, v === '' ? '' : pruefeAdresse(v, 'Absender'));
        break;
      case 'absender_name':
        if (typeof v !== 'string' || v.length > 80 || /[\r\n]/.test(v)) throw new Fehler(400, 'Ungültiger Absendername');
        setze(k, v.trim());
        break;
      case 'passwort':
        if (typeof v !== 'string' || v.length > 500) throw new Fehler(400, 'Ungültiges Passwort');
        if (v) setze(k, verschluessele(haupt, v, 'smtp:passwort'));
        break;
      default:
        throw new Fehler(400, `Unbekannte Einstellung: ${k}`);
    }
  }
  return mailKonfig(db);
}

export function mailBereit(db: DB): boolean {
  const k = mailKonfig(db);
  return k.aktiv && !!k.host && !!k.absender && !!k.benutzer && k.passwort_gesetzt;
}

// ---------- SMTP ----------

export interface Nachricht {
  an: string;
  betreff: string;
  text: string;
  /** Optional: HTML-Fassung. Dann geht die Mail als multipart/alternative, der Text bleibt Rückfall. */
  html?: string;
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const kodiereKopf = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

export function baueNachricht(k: Pick<MailKonfig, 'absender' | 'absender_name'>, n: Nachricht): string {
  const an = pruefeAdresse(n.an);
  const domain = k.absender.split('@')[1] ?? 'localhost';
  const kopf = [
    `From: ${kodiereKopf(k.absender_name.replace(/["\\]/g, ''))} <${k.absender}>`,
    `To: <${an}>`,
    `Subject: ${kodiereKopf(n.betreff.replace(/[\r\n]+/g, ' '))}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Auto-Submitted: auto-generated',
  ];
  const teil = (s: string) => b64(s.replace(/\r?\n/g, '\r\n')).match(/.{1,76}/g) ?? [];
  if (!n.html) {
    return [...kopf, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', ...teil(n.text)].join('\r\n');
  }
  const grenze = `=_${randomBytes(12).toString('hex')}`;
  return [
    ...kopf,
    `Content-Type: multipart/alternative; boundary="${grenze}"`,
    '',
    `--${grenze}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    ...teil(n.text),
    `--${grenze}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    ...teil(n.html),
    `--${grenze}--`,
    '',
  ].join('\r\n');
}

/** TLS-Optionen je nach Einstellung; "pq" lässt nur ML-KEM zu. */
export function tlsOptionen(k: Pick<MailKonfig, 'host' | 'schluesselaustausch'>): tls.ConnectionOptions {
  return k.schluesselaustausch === 'pq'
    ? { servername: k.host, ecdhCurve: 'X25519MLKEM768', minVersion: 'TLSv1.3' }
    : { servername: k.host, ecdhCurve: 'X25519MLKEM768:X25519:P-256', minVersion: 'TLSv1.2' };
}

class SmtpVerbindung {
  private puffer = '';
  private warter: ((z: string[]) => void) | null = null;
  private fehler: Error | null = null;
  sock: Duplex;

  constructor(sock: Duplex) {
    this.sock = sock;
    this.binde(sock);
  }

  binde(sock: Duplex): void {
    this.sock = sock;
    sock.setEncoding?.('utf8');
    sock.on('data', (d: string | Buffer) => {
      this.puffer += d.toString();
      this.pruefe();
    });
    sock.on('error', (e: Error) => {
      this.fehler = e;
      this.warter?.([]);
    });
  }

  private pruefe(): void {
    if (!this.warter) return;
    const zeilen = this.puffer.split('\r\n');
    for (let i = 0; i < zeilen.length - 1; i++) {
      if (/^\d{3} /.test(zeilen[i]) || /^\d{3}$/.test(zeilen[i])) {
        const antwort = zeilen.slice(0, i + 1);
        this.puffer = zeilen.slice(i + 1).join('\r\n');
        const w = this.warter;
        this.warter = null;
        w(antwort);
        return;
      }
    }
  }

  antwort(erwartet: number, timeoutMs = 20000): Promise<string[]> {
    return new Promise((ok, nein) => {
      const t = setTimeout(() => nein(new Error('SMTP: Zeitüberschreitung')), timeoutMs);
      this.warter = (z) => {
        clearTimeout(t);
        if (this.fehler) return nein(this.fehler);
        const code = Number(z[z.length - 1]?.slice(0, 3));
        if (code !== erwartet) return nein(new Error(`SMTP ${code || '?'}: ${z.join(' ').slice(0, 200)}`));
        ok(z);
      };
      this.pruefe();
    });
  }

  async befehl(zeile: string, erwartet: number): Promise<string[]> {
    this.sock.write(zeile + '\r\n');
    return this.antwort(erwartet);
  }
}

export interface SendeOptionen {
  /** Nur für Tests: eigene Verbindung statt TLS zum Server. */
  verbinde?: () => Promise<Duplex>;
  passwort?: string;
}

export async function smtpSenden(k: MailKonfig, passwort: string, n: Nachricht, opt: SendeOptionen = {}): Promise<void> {
  const daten = baueNachricht(k, n);
  const tlsOpt = tlsOptionen(k);
  const sock: Duplex = opt.verbinde
    ? await opt.verbinde()
    : k.sicherheit === 'tls'
      ? await new Promise<Duplex>((ok, nein) => {
          const s = tls.connect({ ...tlsOpt, host: k.host, port: k.port }, () => ok(s));
          s.once('error', nein);
        })
      : await new Promise<Duplex>((ok, nein) => {
          const s = net.connect(k.port, k.host, () => ok(s));
          s.once('error', nein);
        });
  const v = new SmtpVerbindung(sock);
  try {
    await v.antwort(220);
    const ehlo = `EHLO ${k.absender.split('@')[1] || 'localhost'}`;
    let faehig = await v.befehl(ehlo, 250);
    if (k.sicherheit === 'starttls' && !opt.verbinde) {
      if (!faehig.some((z) => /STARTTLS/i.test(z))) throw new Error('SMTP: Server bietet kein STARTTLS an');
      await v.befehl('STARTTLS', 220);
      const roh = v.sock as net.Socket;
      roh.removeAllListeners('data');
      const sicher = await new Promise<tls.TLSSocket>((ok, nein) => {
        const s = tls.connect({ ...tlsOpt, socket: roh }, () => ok(s));
        s.once('error', nein);
      });
      v.binde(sicher);
      faehig = await v.befehl(ehlo, 250);
    }
    const auth = faehig.find((z) => /AUTH/i.test(z)) ?? '';
    if (/PLAIN/i.test(auth)) await v.befehl(`AUTH PLAIN ${b64(`\0${k.benutzer}\0${passwort}`)}`, 235);
    else {
      await v.befehl('AUTH LOGIN', 334);
      await v.befehl(b64(k.benutzer), 334);
      await v.befehl(b64(passwort), 235);
    }
    await v.befehl(`MAIL FROM:<${k.absender}>`, 250);
    await v.befehl(`RCPT TO:<${pruefeAdresse(n.an)}>`, 250);
    await v.befehl('DATA', 354);
    await v.befehl(daten.replace(/^\./gm, '..') + '\r\n.', 250);
    await v.befehl('QUIT', 221).catch(() => {});
  } finally {
    v.sock.end();
  }
}

/** Sendet mit der gespeicherten Konfiguration. Wirft, wenn nicht eingerichtet. */
export async function sende(db: DB, haupt: Buffer, n: Nachricht, opt: SendeOptionen = {}): Promise<void> {
  const k = mailKonfig(db);
  if (!mailBereit(db) && !opt.verbinde) throw new Fehler(409, 'E-Mail-Versand ist nicht eingerichtet');
  const roh = (db.prepare("SELECT value FROM settings WHERE user_id = 0 AND key = 'smtp_passwort'").get() as { value: string } | undefined)?.value;
  const passwort = opt.passwort ?? (roh ? entschluessele(haupt, roh, 'smtp:passwort') : '');
  try {
    await smtpSenden(k, passwort, n, opt);
  } catch (err) {
    const text = (err as Error).message ?? String(err);
    // Klartext-Passwort nie in Fehlermeldungen durchreichen
    throw new Fehler(502, `E-Mail nicht gesendet: ${text.replaceAll(passwort, '***').slice(0, 300)}`);
  }
}

// ---------- Vorlagen ----------

const FUSS = '\n\n--\nDiese Nachricht wurde automatisch versendet. Bitte nicht darauf antworten.';

const bis = (ablauf: string) => new Date(ablauf).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'full', timeStyle: 'short' });
const AUTOMATISCH = 'Diese Nachricht wurde automatisch versendet. Bitte nicht darauf antworten.';

/** Link als kopierbarer Text unter dem Knopf, falls der Knopf im Mailprogramm nicht klickbar ist. */
const linkText = (link: string) =>
  absatz(`Funktioniert der Knopf nicht, kopiere diesen Link in den Browser:<br><span style="word-break:break-all;color:${F.petrol}">${esc(link)}</span>`, true);

function schritte(liste: [string, string][]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${liste
    .map(
      ([titel, text], i) =>
        `<tr><td style="padding:8px 0;vertical-align:top;width:34px"><span style="display:inline-block;width:24px;height:24px;border-radius:12px;background:${F.hell};color:${F.navy};font-size:13px;font-weight:bold;text-align:center;line-height:24px">${i + 1}</span></td>` +
        `<td style="padding:8px 0;font-size:15px;line-height:21px;color:${F.text}"><b>${esc(titel)}</b><br><span style="font-size:13px;color:${F.grau}">${esc(text)}</span></td></tr>`,
    )
    .join('')}</table>`;
}

export function vorlageEinladung(name: string, benutzername: string, link: string, ablauf: string): Omit<Nachricht, 'an'> {
  return {
    html: mailRahmen({
      titel: 'Einladung zur Aufgaben-App',
      unterzeile: 'Einladung',
      anrede: `Hallo ${name || benutzername},`,
      einleitung: 'für dich wurde ein Konto in der Aufgaben-App angelegt.',
      inhalt:
        karte(
          `<span style="font-size:13px;color:${F.grau}">Dein Benutzername</span><br><span style="font-size:20px;font-weight:bold;letter-spacing:0.5px">${esc(benutzername)}</span>`,
          { farbe: F.gelb },
        ) +
        knopf('Passwort festlegen', link) +
        absatz(`Der Link gilt einmal und bis <b>${esc(bis(ablauf))}</b>.`, true) +
        karte(
          schritte([
            ['Passwort festlegen', 'Mindestens 12 Zeichen, am besten aus deinem Passwortmanager.'],
            ['Zwei-Faktor-Anmeldung einrichten', 'Die App zeigt einen QR-Code. Scanne ihn mit Apple Passwörter, Microsoft Authenticator oder einer anderen Authenticator-App.'],
            ['Wiederherstellungscodes sichern', 'Bewahre sie im Passwortmanager auf, falls das Handy einmal fehlt.'],
            ['Auf das iPhone holen', 'In Safari öffnen, Teilen → „Zum Home-Bildschirm“. Dann läuft die App wie eine eigene App, auch offline.'],
          ]),
          { ueberschrift: 'So geht es weiter' },
        ) +
        linkText(link),
      fuss: `${AUTOMATISCH} Hast du diese Einladung nicht erwartet, ignoriere sie einfach.`,
    }),
    betreff: 'Einladung zur Aufgaben-App',
    text:
      `Hallo ${name || benutzername},\n\n` +
      `für dich wurde ein Konto in der Aufgaben-App angelegt. Dein Benutzername: ${benutzername}\n\n` +
      `Über diesen Link legst du dein Passwort fest:\n${link}\n\n` +
      `Der Link gilt einmal und bis ${new Date(ablauf).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}. ` +
      `Danach richtest du die Zwei-Faktor-Anmeldung mit einer Authenticator-App ein (z. B. Apple Passwörter oder Microsoft Authenticator).` +
      FUSS,
  };
}

export function vorlageReset(name: string, benutzername: string, link: string, ablauf: string): Omit<Nachricht, 'an'> {
  return {
    html: mailRahmen({
      titel: 'Neues Passwort für die Aufgaben-App',
      unterzeile: 'Neues Passwort',
      anrede: `Hallo ${name || benutzername},`,
      einleitung: `für dein Konto „${benutzername}“ wurde ein Link zum Setzen eines neuen Passworts erstellt.`,
      inhalt:
        knopf('Neues Passwort festlegen', link) +
        absatz(`Der Link gilt einmal und bis <b>${esc(bis(ablauf))}</b>. Dein bisheriges Passwort gilt bis dahin weiter.`, true) +
        karte('Hast du das nicht erwartet, melde dich bitte beim Admin.', { farbe: F.rot }) +
        linkText(link),
      fuss: AUTOMATISCH,
    }),
    betreff: 'Neues Passwort für die Aufgaben-App',
    text:
      `Hallo ${name || benutzername},\n\n` +
      `für dein Konto „${benutzername}“ wurde ein Link zum Setzen eines neuen Passworts erstellt:\n${link}\n\n` +
      `Der Link gilt einmal und bis ${new Date(ablauf).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}. ` +
      `Dein bisheriges Passwort gilt bis dahin weiter. Hast du das nicht erwartet, melde dich bitte beim Admin.` +
      FUSS,
  };
}

const HINWEIS: Record<string, string> = {
  passwort_geaendert: 'Das Passwort deines Kontos wurde geändert. Alle Geräte wurden abgemeldet.',
  totp_gewechselt: 'Die Zwei-Faktor-Anmeldung deines Kontos wurde auf ein neues Gerät umgezogen.',
  totp_zurueckgesetzt: 'Die Zwei-Faktor-Anmeldung deines Kontos wurde vom Admin zurückgesetzt. Beim nächsten Anmelden richtest du sie neu ein.',
  wiederherstellungscode_benutzt: 'Für eine Anmeldung wurde einer deiner Wiederherstellungscodes verwendet.',
  codes_neu: 'Für dein Konto wurden neue Wiederherstellungscodes erzeugt. Die alten gelten nicht mehr.',
  gesperrt: 'Dein Konto wurde vom Admin gesperrt.',
  link_eingeloest: 'Für dein Konto wurde über einen Einmal-Link ein Passwort gesetzt.',
  sicherung_eingespielt: 'In dein Konto wurde eine Sicherung eingespielt. Alle Aufgaben, Personen, der Verlauf und die Einstellungen wurden durch deren Stand ersetzt.',
};

export const MELDEPFLICHTIGE_EREIGNISSE = Object.keys(HINWEIS);

export function vorlageSicherheit(ereignis: string, name: string, wann: string, ort: string): Omit<Nachricht, 'an'> | null {
  const text = HINWEIS[ereignis];
  if (!text) return null;
  const zeit = new Date(wann).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });
  return {
    html: mailRahmen({
      titel: 'Sicherheitshinweis zu deinem Konto',
      unterzeile: 'Sicherheitshinweis',
      anrede: `Hallo ${name},`,
      inhalt:
        karte(
          `${esc(text)}<br><span style="font-size:13px;color:${F.grau}">Zeitpunkt: ${esc(zeit)}${ort ? ` · Herkunft: ${esc(ort)}` : ''}</span>`,
          { farbe: F.petrol },
        ) + karte('Warst du das nicht, ändere bitte sofort dein Passwort und melde dich beim Admin.', { farbe: F.rot }),
      fuss: AUTOMATISCH,
    }),
    betreff: 'Sicherheitshinweis zu deinem Konto',
    text:
      `Hallo ${name},\n\n${text}\n\nZeitpunkt: ${new Date(wann).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}` +
      (ort ? `\nHerkunft: ${ort}` : '') +
      `\n\nWarst du das nicht, ändere bitte sofort dein Passwort und melde dich beim Admin.` +
      FUSS,
  };
}
