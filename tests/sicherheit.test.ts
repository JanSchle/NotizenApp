// Sicherheitsübersicht für Admins (KONZEPT.md 21.5): nur Admins mit Bestätigung, Daten je Konto ohne
// Geheimnisse, Hinweise, Einstellungen der Admin-Mails, Protokoll von Export und Sperre durch Fehlversuche,
// Alarm-Job mit Schwelle und höchstens einer Mail pro Stunde, Wochenbericht einmal pro Woche. Erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn, setzeEmail } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { erzeugeCodes, protokolliere } from '../server/konten.ts';
import type { Nachricht } from '../server/mail.ts';
import { LETZTE_ID_KEY, pruefeSicherheit, setzeAlarme, uebersicht } from '../server/alltag/sicherheit.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-sicherheit-'));
const haupt = randomBytes(32);
const pwChef = randomBytes(12).toString('base64url');
const pwAnna = randomBytes(12).toString('base64url');
const pwBert = randomBytes(12).toString('base64url');

class Client {
  cookie = '';
  token = '';
  async api(methode: string, pfad: string, body?: unknown) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : { 'X-Aufgaben': '1', Cookie: this.cookie }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}

const chef = new Client(); // Admin ohne TOTP (Bestätigung per Passwort)
const anna = new Client();
const annaToken = new Client();
let chefId = 0;
let annaId = 0;
let bertId = 0;
let annaTokenKlartext = '';

before(async () => {
  db = oeffneDb(dir);
  chefId = legeBenutzerAn(db, haupt, 'chef', pwChef, true, { anzeigename: 'Chefin Beispiel' }).id;
  annaId = legeBenutzerAn(db, haupt, 'anna', pwAnna, false, { anzeigename: 'Anna Muster' }).id;
  bertId = legeBenutzerAn(db, haupt, 'bert', pwBert, false).id;
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await chef.api('POST', '/api/login', { benutzername: 'chef', passwort: pwChef })).status, 200);
  assert.equal((await anna.api('POST', '/api/login', { benutzername: 'anna', passwort: pwAnna })).status, 200);
  annaTokenKlartext = legeTokenAn(db, annaId, { name: 'Laptop alt', rechte: ['lesen'] }).token;
  annaToken.token = annaTokenKlartext;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Nur Admins mit Bestätigung, nie mit Token', async () => {
  assert.equal((await anna.api('GET', '/api/admin/sicherheit')).status, 403);
  assert.equal((await annaToken.api('GET', '/api/admin/sicherheit')).status, 403);
  const ohne = await chef.api('GET', '/api/admin/sicherheit');
  assert.equal(ohne.status, 403);
  assert.equal(ohne.daten.bestaetigen, true);
  assert.equal((await chef.api('POST', '/api/admin/bestaetigen', { passwort: pwChef })).status, 200);
  assert.equal((await chef.api('GET', '/api/admin/sicherheit')).status, 200);
  assert.equal((await anna.api('PUT', '/api/admin/sicherheit/alarme', { sperre: false })).status, 403);
});

test('Übersicht je Konto mit Hinweisen, ohne Geheimnisse', async () => {
  // ein Fehlversuch für Anna (weniger als 5, sonst sperrt die Bremse die IP für die übrigen Tests)
  assert.equal((await new Client().api('POST', '/api/login', { benutzername: 'anna', passwort: 'falsch-falsch' })).status, 401);
  // Anna: Zwei-Faktor mit nur noch 2 Codes, Token seit 100 Tagen ungenutzt
  db.prepare('UPDATE users SET totp_aktiv = 1 WHERE id = ?').run(annaId);
  erzeugeCodes(db, annaId);
  db.prepare('UPDATE wiederherstellung SET benutzt_at = ? WHERE user_id = ? AND id IN (SELECT id FROM wiederherstellung WHERE user_id = ? LIMIT 8)').run(
    new Date().toISOString(),
    annaId,
    annaId,
  );
  const alt = new Date(Date.now() - 100 * 86400000).toISOString();
  db.prepare('UPDATE api_tokens SET created_at = ?, last_used_at = NULL WHERE user_id = ?').run(alt, annaId);
  // Bert: seit 100 Tagen nicht angemeldet
  db.prepare('UPDATE users SET letzte_anmeldung = ?, created_at = ? WHERE id = ?').run(alt, alt, bertId);

  const r = await chef.api('GET', '/api/admin/sicherheit');
  assert.equal(r.status, 200);
  const a = r.daten.konten.find((k: any) => k.benutzername === 'anna');
  assert.equal(a.zwei_faktor, true);
  assert.equal(a.rest_codes, 2);
  assert.equal(a.fehlversuche_24h, 1);
  assert.equal(a.fehlversuche_7t, 1);
  assert.equal(a.sitzungen, 1);
  assert.ok(a.letzte_anmeldung);
  assert.equal(a.tokens.length, 1);
  assert.deepEqual(Object.keys(a.tokens[0]).sort(), ['created_at', 'expires_at', 'id', 'last_used_at', 'name', 'rechte']);
  assert.equal(a.tokens[0].name, 'Laptop alt');
  assert.deepEqual(a.tokens[0].rechte, ['lesen']);
  const c = r.daten.konten.find((k: any) => k.benutzername === 'chef');
  assert.equal(c.admin, true);
  assert.equal(c.email, false);

  const arten = r.daten.hinweise.map((h: any) => `${h.art}:${h.user_id}`).sort();
  assert.deepEqual(arten, [`admin_ohne_mail:${chefId}`, `ohne_anmeldung:${bertId}`, `token_ungenutzt:${annaId}`, `wenige_codes:${annaId}`].sort());
  assert.deepEqual(r.daten.alarme, { sperre: true, admin: true, wochenbericht: true });
  assert.equal(r.daten.mail_bereit, false);

  // keine Geheimnisse
  const text = JSON.stringify(r.daten);
  assert.ok(!text.includes(annaTokenKlartext));
  assert.ok(!text.includes(annaTokenKlartext.slice(0, 9)), 'auch keine Kennung');
  for (const verboten of ['token_hash', 'password_hash', 'totp_geheimnis', 'code_hash', 'aufg_', pwAnna]) assert.ok(!text.includes(verboten), verboten);

  // Token-Nutzung wird vermerkt, höchstens einmal pro Stunde
  assert.equal((await annaToken.api('GET', '/api/aufgaben')).status, 200);
  const erst = (db.prepare('SELECT last_used_at FROM api_tokens WHERE user_id = ?').get(annaId) as { last_used_at: string }).last_used_at;
  assert.ok(erst);
  await annaToken.api('GET', '/api/aufgaben');
  assert.equal((db.prepare('SELECT last_used_at FROM api_tokens WHERE user_id = ?').get(annaId) as { last_used_at: string }).last_used_at, erst);
  const nachher = uebersicht(db);
  assert.ok(!nachher.hinweise.some((h) => h.art === 'token_ungenutzt'));

  // Admin mit Adresse: Hinweis verschwindet
  setzeEmail(db, haupt, chefId, 'chefin@example.org');
  assert.ok(!uebersicht(db).hinweise.some((h) => h.art === 'admin_ohne_mail'));
});

test('Einstellungen der Admin-Mails', async () => {
  const r = await chef.api('PUT', '/api/admin/sicherheit/alarme', { wochenbericht: false });
  assert.equal(r.status, 200);
  assert.deepEqual(r.daten, { sperre: true, admin: true, wochenbericht: false });
  assert.equal((await chef.api('PUT', '/api/admin/sicherheit/alarme', { neu: true })).status, 400);
  assert.equal((await chef.api('PUT', '/api/admin/sicherheit/alarme', { sperre: 'ja' })).status, 400);
  assert.equal((await chef.api('GET', '/api/admin/sicherheit')).daten.alarme.wochenbericht, false);
  const log = db.prepare("SELECT details FROM sicherheitslog WHERE ereignis = 'einstellungen_geaendert' ORDER BY id DESC LIMIT 1").get() as { details: string };
  assert.match(log.details, /sicherheit_alarme/);
});

test('Export wird protokolliert', async () => {
  // Annas Sitzung gilt seit dem Einschalten der Zwei-Faktor-Anmeldung oben nicht mehr: per Token
  for (const f of ['csv', 'markdown', 'json']) assert.equal((await annaToken.api('GET', `/api/export/${f}`)).status, 200);
  const r = db.prepare("SELECT details FROM sicherheitslog WHERE ereignis = 'export' AND user_id = ? ORDER BY id").all(annaId) as { details: string }[];
  assert.deepEqual(
    r.map((x) => JSON.parse(x.details).format),
    ['csv', 'markdown', 'json'],
  );
  assert.equal(JSON.parse(r[0].details).durch, 'Laptop alt');
});

test('Alarm-Job: Schwelle, höchstens eine Mail pro Stunde, Änderungen an Konten', async () => {
  const post: Omit<Nachricht, 'an'>[] = [];
  const senden = async (n: Omit<Nachricht, 'an'>) => void post.push(n);
  setzeAlarme(db, { wochenbericht: false });
  db.prepare('DELETE FROM settings WHERE user_id = 0 AND key = ?').run(LETZTE_ID_KEY);
  const jetzt = new Date();

  // erster Lauf: nur Zeiger setzen, Vergangenes nicht melden
  assert.deepEqual(await pruefeSicherheit(db, haupt, { jetzt, senden }), { sperre: 0, admin: 0, wochenbericht: false });
  assert.equal(post.length, 0);

  // 10 Fehlversuche: noch nicht
  const fehl = (n: number, ip = '203.0.113.9') => {
    for (let i = 0; i < n; i++) protokolliere(db, 'anmeldung_fehlgeschlagen', { userId: annaId, herkunft: { ip }, details: { grund: 'passwort' } });
  };
  fehl(9);
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt, senden })).sperre, 0);
  assert.equal(post.length, 0);
  // der elfte (Anna hatte schon einen aus dem Test oben, aber von 127.0.0.1): Konto und IP über der Schwelle
  fehl(2);
  const e = await pruefeSicherheit(db, haupt, { jetzt, senden });
  assert.equal(e.sperre, 2);
  assert.equal(post.length, 1);
  assert.match(post[0].betreff, /Fehlversuche/);
  assert.match(post[0].text, /Konto „anna“: 1[12] Fehlversuche/);
  assert.match(post[0].text, /IP-Adresse 203\.0\.113\.9: 11 Fehlversuche/);
  assert.ok(post[0].html?.includes('Fehlversuche'));
  assert.ok(!post[0].text.includes(pwAnna));

  // innerhalb der Stunde keine zweite Mail für dieselben
  fehl(3);
  protokolliere(db, 'gesperrt_fehlversuche', { userId: annaId, herkunft: { ip: '203.0.113.9' }, details: { art: 'konto' } });
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt, senden })).sperre, 0);
  assert.equal(post.length, 1);

  // nach über einer Stunde: Sperre meldet wieder
  const spaeter = new Date(jetzt.getTime() + 61 * 60000);
  protokolliere(db, 'gesperrt_fehlversuche', { userId: annaId, herkunft: { ip: '203.0.113.9' }, details: { art: 'konto' } });
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: spaeter, senden })).sperre, 1);
  assert.equal(post.length, 2);
  assert.match(post[1].betreff, /Sperre/);
  assert.match(post[1].text, /Konto „anna“ vorübergehend gesperrt/);

  // Änderungen an Konten; neue API-Zugänge lösen nichts aus
  protokolliere(db, 'admin_recht', { userId: annaId, akteurId: chefId, details: { admin: true } });
  protokolliere(db, 'token_angelegt', { userId: annaId });
  protokolliere(db, 'benutzer_geloescht', { userId: 9999, akteurId: chefId, details: { benutzername: 'ehemalig' } });
  const a = await pruefeSicherheit(db, haupt, { jetzt: spaeter, senden });
  assert.equal(a.admin, 2);
  assert.equal(post.length, 3);
  assert.match(post[2].text, /Admin-Recht für „anna“ vergeben durch „chef“/);
  assert.match(post[2].text, /Konto „ehemalig“ gelöscht durch „chef“/);
  assert.ok(!post[2].text.includes('token'));

  // nichts Neues: nichts
  assert.deepEqual(await pruefeSicherheit(db, haupt, { jetzt: spaeter, senden }), { sperre: 0, admin: 0, wochenbericht: false });

  // ausgeschaltet: keine Mail
  setzeAlarme(db, { admin: false });
  protokolliere(db, 'sicherung_eingespielt', { userId: annaId, details: { durch: 'Oberfläche' } });
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: spaeter, senden })).admin, 0);
  assert.equal(post.length, 3);
  setzeAlarme(db, { admin: true });

  // ohne Mail-Versand und ohne Ersatz: nichts, Zeiger läuft weiter
  protokolliere(db, 'admin_recht', { userId: annaId, akteurId: chefId, details: { admin: false } });
  await pruefeSicherheit(db, haupt, { jetzt: spaeter });
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: spaeter, senden })).admin, 0);
});

test('Wochenbericht montags ab 7 Uhr, einmal pro Woche', async () => {
  const post: Omit<Nachricht, 'an'>[] = [];
  const senden = async (n: Omit<Nachricht, 'an'>) => void post.push(n);
  setzeAlarme(db, { wochenbericht: true });
  // Montag, 21.12.2026: 05:59 UTC = 06:59 Berlin
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: new Date('2026-12-21T05:59:00Z'), senden })).wochenbericht, false);
  // Dienstag: nicht
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: new Date('2026-12-22T09:00:00Z'), senden })).wochenbericht, false);
  const r = await pruefeSicherheit(db, haupt, { jetzt: new Date('2026-12-21T06:00:00Z'), senden, adresse: 'https://app.example' });
  assert.equal(r.wochenbericht, true);
  assert.equal(post.length, 1);
  assert.match(post[0].betreff, /Wochenbericht/);
  assert.match(post[0].text, /Anmeldungen: \d+/);
  assert.match(post[0].text, /Fehlversuche \(Passwort oder Code\): \d+/);
  assert.match(post[0].text, /https:\/\/app\.example\/#\/verwaltung/);
  assert.ok(post[0].html?.includes('Wochenbericht'));
  assert.ok(!post[0].text.includes(annaTokenKlartext));
  // gleicher Montag später: nicht noch einmal
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: new Date('2026-12-21T15:00:00Z'), senden })).wochenbericht, false);
  // nächster Montag
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: new Date('2026-12-28T07:30:00Z'), senden })).wochenbericht, true);
  assert.equal(post.length, 2);
  // ausgeschaltet
  setzeAlarme(db, { wochenbericht: false });
  assert.equal((await pruefeSicherheit(db, haupt, { jetzt: new Date('2027-01-04T08:00:00Z'), senden })).wochenbericht, false);
});

test('Sperre durch Fehlversuche wird einmal je Sperre protokolliert', async () => {
  const zaehle = () => (db.prepare("SELECT count(*) n FROM sicherheitslog WHERE ereignis = 'gesperrt_fehlversuche' AND user_id = ?").get(bertId) as { n: number }).n;
  const vorher = zaehle();
  const fremd = new Client();
  // Anna hatte oben schon einen Fehlversuch von dieser IP: nach 4 weiteren ist die IP gesperrt, Bert noch nicht
  for (let i = 0; i < 4; i++) assert.equal((await fremd.api('POST', '/api/login', { benutzername: 'bert', passwort: `falsch-${i}` })).status, 401);
  const ip = db.prepare("SELECT details FROM sicherheitslog WHERE ereignis = 'gesperrt_fehlversuche' AND user_id IS NULL ORDER BY id DESC LIMIT 1").get() as
    | { details: string }
    | undefined;
  assert.ok(ip, 'IP-Sperre protokolliert');
  assert.equal(JSON.parse(ip.details).art, 'ip');
  assert.equal(zaehle(), vorher);
  // gesperrt: weitere Versuche werden abgewiesen, ohne neuen Eintrag
  assert.equal((await fremd.api('POST', '/api/login', { benutzername: 'bert', passwort: 'falsch-x' })).status, 429);
  assert.equal(zaehle(), vorher);
});
