// Benutzerverwaltung: Einladung, Admin-Bestätigung, Wiederherstellungscodes, Sperren, Löschen,
// Rollen je Benutzer, Sicherheitsprotokoll.

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import { VORLAGE_ROLLEN } from '../shared/types.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-konten-'));
const haupt = randomBytes(32);
const pwChef = randomBytes(12).toString('base64url');
const pwMia = 'Sonnenblume-' + randomBytes(6).toString('hex');
const pwBen = randomBytes(12).toString('base64url');

class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie, 'User-Agent': 'Mozilla/5.0 (iPhone) Safari/604.1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}

// Zeit nur für Date simulieren: jeder TOTP-Code braucht einen neuen 30-s-Schritt
const naechsterCode = (geheimnis: string) => {
  mock.timers.tick(30_000);
  return code(geheimnis);
};

const chef = new Client();
const mia = new Client();
let chefGeheimnis = '';
let miaGeheimnis = '';
let miaId = 0;
let miaCodes: string[] = [];
let miaAufgabe = 0;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'chef', pwChef, true);
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
});

after(() => {
  mock.timers.reset();
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Zwei-Faktor einrichten liefert 10 Wiederherstellungscodes', async () => {
  assert.equal((await chef.api('POST', '/api/login', { benutzername: 'chef', passwort: pwChef })).status, 200);
  chefGeheimnis = (await chef.api('POST', '/api/totp/vorbereiten')).daten.geheimnis;
  const r = await chef.api('POST', '/api/totp/aktivieren', { code: naechsterCode(chefGeheimnis) });
  assert.equal(r.status, 200);
  assert.equal(r.daten.codes.length, 10);
  assert.match(r.daten.codes[0], /^[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4}$/);
  assert.equal(new Set(r.daten.codes).size, 10);
  const s = (await chef.api('GET', '/api/status')).daten;
  assert.equal(s.benutzer.admin, true);
  assert.equal(s.benutzer.codesUebrig, 10);
});

test('Verwaltung erst nach frischer Bestätigung mit Code', async () => {
  const ohne = await chef.api('GET', '/api/admin/benutzer');
  assert.equal(ohne.status, 403);
  assert.equal(ohne.daten.bestaetigen, true);
  assert.equal((await chef.api('POST', '/api/admin/bestaetigen', { code: '000000' })).status, 400);
  assert.equal((await chef.api('POST', '/api/admin/bestaetigen', { code: naechsterCode(chefGeheimnis) })).status, 200);
  assert.equal((await chef.api('GET', '/api/admin/benutzer')).status, 200);
});

let einladung = '';

test('Einladen: Einmal-Link, Passwort selbst setzen, Link nur einmal gültig', async () => {
  const r = await chef.api('POST', '/api/admin/benutzer', { benutzername: 'mia', anzeigename: 'Mia M.' });
  assert.equal(r.status, 201);
  assert.match(r.daten.link, /#\/einladung\/[A-Za-z0-9_-]{43}$/);
  einladung = r.daten.link.split('/').pop();
  miaId = r.daten.benutzer.id;
  assert.equal(r.daten.benutzer.eingeladen, true);
  // Eingeladene Konten starten mit Erinnerung, Empfang von Kollegen und Mail bei Zuweisung
  {
    const { zusammenarbeit } = await import('../server/zuweisung.ts');
    const { erinnerungAn } = await import('../server/erinnerung.ts');
    const { kontext } = await import('../server/auth.ts');
    assert.deepEqual(zusammenarbeit(db, miaId), { empfangen: true, zuweisungMail: true });
    assert.equal(erinnerungAn(kontext(db, haupt, miaId)), true);
  }

  // vor dem Einlösen keine Anmeldung möglich (gleiche Antwort wie falsches Passwort)
  const vorher = await new Client().api('POST', '/api/login', { benutzername: 'mia', passwort: pwMia });
  assert.equal(vorher.status, 401);
  assert.equal(vorher.daten.fehler, 'Benutzername oder Passwort falsch');

  const p = await new Client().api('POST', '/api/link/pruefen', { token: einladung });
  assert.equal(p.status, 200);
  assert.equal(p.daten.zweck, 'einladung');
  assert.equal(p.daten.anzeigename, 'Mia M.');

  assert.equal((await new Client().api('POST', '/api/link/einloesen', { token: einladung, passwort: 'kurz' })).status, 400);
  assert.equal((await new Client().api('POST', '/api/link/einloesen', { token: einladung, passwort: 'mia-mia-mia-mia' })).status, 400, 'enthält Benutzernamen');
  assert.equal((await new Client().api('POST', '/api/link/einloesen', { token: einladung, passwort: pwMia })).status, 200);
  assert.equal((await new Client().api('POST', '/api/link/einloesen', { token: einladung, passwort: pwMia })).status, 410, 'nur einmal');
});

test('Neues Konto: Zwei-Faktor-Pflicht und Rollen aus der Vorlage', async () => {
  assert.equal((await mia.api('POST', '/api/login', { benutzername: 'mia', passwort: pwMia })).status, 200);
  assert.equal((await mia.api('GET', '/api/daten')).status, 403);
  miaGeheimnis = (await mia.api('POST', '/api/totp/vorbereiten')).daten.geheimnis;
  miaCodes = (await mia.api('POST', '/api/totp/aktivieren', { code: naechsterCode(miaGeheimnis) })).daten.codes;

  const d = (await mia.api('GET', '/api/daten')).daten;
  assert.deepEqual(d.rollen.map((r: { code: string }) => r.code), VORLAGE_ROLLEN.map((r) => r.code));
  assert.equal((await mia.api('POST', '/api/aufgaben', { titel: 'Fremde Rolle', rolle: 'K' })).status, 400);
  const a = await mia.api('POST', '/api/aufgaben', { titel: 'Mias Geheimnis', rolle: 'A' });
  assert.equal(a.status, 201);
  miaAufgabe = a.daten.id;
});

test('Wiederherstellungscode ersetzt den Code genau einmal', async () => {
  const c = miaCodes[0];
  assert.equal((await new Client().api('POST', '/api/login', { benutzername: 'mia', passwort: pwMia, code: c })).status, 200);
  assert.equal((await new Client().api('POST', '/api/login', { benutzername: 'mia', passwort: pwMia, code: c })).status, 401);
  assert.equal((await mia.api('GET', '/api/konto')).daten.codesUebrig, 9);
});

test('Admin sieht Kontodaten, aber keine Inhalte', async () => {
  const r = await chef.api('GET', '/api/admin/benutzer');
  const m = r.daten.find((b: { benutzername: string }) => b.benutzername === 'mia');
  assert.equal(m.totp_aktiv, true);
  assert.equal(m.codesUebrig, 9);
  assert.ok(m.sitzungen >= 2);
  assert.ok(!JSON.stringify(r.daten).includes('Geheimnis'));
  const prot = (await chef.api('GET', `/api/admin/protokoll?benutzer=${miaId}`)).daten;
  const ereignisse = prot.map((e: { ereignis: string }) => e.ereignis);
  for (const e of ['benutzer_eingeladen', 'link_eingeloest', 'totp_eingerichtet', 'wiederherstellungscode_benutzt', 'code_falsch'])
    assert.ok(ereignisse.includes(e), e);
  assert.ok(!JSON.stringify(prot).includes('Geheimnis'));
  assert.equal(prot.find((e: { ereignis: string }) => e.ereignis === 'benutzer_eingeladen').akteur, 'chef');
});

test('Rollen ändern: Aufgaben ziehen mit, ohne Zuordnung wird abgelehnt', async () => {
  const neu = [
    { code: 'B', name: 'Beruf', kurz: 'Beruf', farbe: '#447c92', beziehung: [] },
    { code: 'X', name: 'Privat', kurz: 'Privat', farbe: '#a9a9a9', beziehung: ['privat'] },
  ];
  assert.equal((await mia.api('PUT', '/api/rollen', { rollen: neu })).status, 409);
  assert.equal((await mia.api('PUT', '/api/rollen', { rollen: [...neu, { ...neu[0] }] })).status, 400, 'doppelter Buchstabe');
  const r = await mia.api('PUT', '/api/rollen', { rollen: neu, ersatz: { A: 'B' } });
  assert.equal(r.status, 200);
  assert.equal((await mia.api('GET', `/api/aufgaben/${miaAufgabe}`)).daten.rolle, 'B');
});

test('Geräte: Sitzungen ansehen und andere beenden', async () => {
  const s = (await mia.api('GET', '/api/konto/sitzungen')).daten;
  assert.ok(s.length >= 2);
  assert.equal(s.filter((x: { aktuell: boolean }) => x.aktuell).length, 1);
  assert.equal(s[0].geraet, 'iPhone · Safari');
  const r = await mia.api('POST', '/api/konto/sitzungen/andere-beenden');
  assert.ok(r.daten.beendet >= 1);
  assert.equal((await mia.api('GET', '/api/konto/sitzungen')).daten.length, 1);
});

test('Zwei-Faktor auf neues Gerät umziehen', async () => {
  const start = await mia.api('POST', '/api/konto/totp-wechsel', { code: naechsterCode(miaGeheimnis) });
  assert.equal(start.status, 200);
  const neu = start.daten.geheimnis;
  assert.notEqual(neu, miaGeheimnis);
  assert.equal((await mia.api('POST', '/api/konto/totp-wechsel/bestaetigen', { code: '000000' })).status, 400);
  assert.equal((await mia.api('POST', '/api/konto/totp-wechsel/bestaetigen', { code: naechsterCode(neu) })).status, 200);
  miaGeheimnis = neu;
  const c = naechsterCode(miaGeheimnis);
  assert.equal((await new Client().api('POST', '/api/login', { benutzername: 'mia', passwort: pwMia, code: c })).status, 200);
});

test('Schutzregeln: eigenes Konto und letzter Admin', async () => {
  const ich = (await chef.api('GET', '/api/admin/benutzer')).daten.find((b: { benutzername: string }) => b.benutzername === 'chef');
  assert.equal((await chef.api('POST', `/api/admin/benutzer/${ich.id}/sperren`)).status, 400);
  assert.equal((await chef.api('POST', `/api/admin/benutzer/${ich.id}/admin`, { admin: false })).status, 400);
});

test('Nicht-Admins kommen nicht in die Verwaltung', async () => {
  legeBenutzerAn(db, haupt, 'ben', pwBen);
  const ben = new Client();
  await ben.api('POST', '/api/login', { benutzername: 'ben', passwort: pwBen });
  const g = (await ben.api('POST', '/api/totp/vorbereiten')).daten.geheimnis;
  await ben.api('POST', '/api/totp/aktivieren', { code: naechsterCode(g) });
  assert.equal((await ben.api('GET', '/api/admin/benutzer')).status, 403);
  assert.equal((await ben.api('POST', '/api/admin/bestaetigen', { code: naechsterCode(g) })).status, 403);
});

test('Sperren beendet Sitzungen sofort, Löschen nur gesperrt und mit Bestätigung', async () => {
  assert.equal((await chef.api('DELETE', `/api/admin/benutzer/${miaId}`, { bestaetigung: 'mia' })).status, 409, 'erst sperren');
  assert.equal((await chef.api('POST', `/api/admin/benutzer/${miaId}/sperren`)).status, 200);
  assert.equal((await mia.api('GET', '/api/daten')).status, 401);
  assert.equal((await new Client().api('POST', '/api/login', { benutzername: 'mia', passwort: pwMia })).status, 401);
  assert.equal((await chef.api('POST', `/api/admin/benutzer/${miaId}/link`)).status, 409, 'kein Link für gesperrte Konten');

  assert.equal((await chef.api('DELETE', `/api/admin/benutzer/${miaId}`, { bestaetigung: 'falsch' })).status, 400);
  assert.equal((await chef.api('DELETE', `/api/admin/benutzer/${miaId}`, { bestaetigung: 'mia' })).status, 200);
  assert.equal((db.prepare('SELECT count(*) n FROM tasks WHERE user_id = ?').get(miaId) as { n: number }).n, 0);
  assert.equal((db.prepare('SELECT count(*) n FROM users WHERE id = ?').get(miaId) as { n: number }).n, 0);
  const prot = (await chef.api('GET', '/api/admin/protokoll')).daten;
  assert.ok(prot.some((e: { ereignis: string; details: { benutzername?: string } }) => e.ereignis === 'benutzer_geloescht' && e.details.benutzername === 'mia'));
});

test('Globale Einstellungen mit Grenzen', async () => {
  assert.equal((await chef.api('PUT', '/api/admin/einstellungen', { sitzung_tage: 0 })).status, 400);
  assert.equal((await chef.api('PUT', '/api/admin/einstellungen', { unbekannt: 1 })).status, 400);
  const r = await chef.api('PUT', '/api/admin/einstellungen', { sitzung_tage: 14, passwort_min: 14 });
  assert.equal(r.status, 200);
  assert.equal(r.daten.sitzung_tage, 14);
  assert.equal((await chef.api('GET', '/api/admin/einstellungen')).daten.passwort_min, 14);
});

test('Admin-Bestätigung läuft nach 15 Minuten ab', async () => {
  mock.timers.tick(16 * 60_000);
  assert.equal((await chef.api('GET', '/api/admin/benutzer')).status, 403);
});

test('Ungültige Links werden gebremst', async () => {
  const c = new Client();
  const status: number[] = [];
  for (let i = 0; i < 6; i++) status.push((await c.api('POST', '/api/link/pruefen', { token: 'x'.repeat(43) })).status);
  assert.equal(status[0], 410);
  assert.ok(status.includes(429), `nach höchstens 5 Fehlversuchen gebremst: ${status}`);
});

test('Konten mit Standards: Erinnerung, Empfang von Kollegen und Mail bei Zuweisung an; ohne Standards aus', async () => {
  const { kontext } = await import('../server/auth.ts');
  const { erinnerungAn } = await import('../server/erinnerung.ts');
  const { zusammenarbeit } = await import('../server/zuweisung.ts');
  const mit = legeBenutzerAn(db, haupt, 'mit-standard', null, false, { standards: true });
  assert.deepEqual(zusammenarbeit(db, mit.id), { empfangen: true, zuweisungMail: true });
  assert.equal(erinnerungAn(kontext(db, haupt, mit.id)), true);
  const ohne = legeBenutzerAn(db, haupt, 'ohne-standard', null);
  assert.deepEqual(zusammenarbeit(db, ohne.id), { empfangen: false, zuweisungMail: false });
  assert.equal(erinnerungAn(kontext(db, haupt, ohne.id)), false);
});
