import { test, before, after } from 'node:test';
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

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-test-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');

// einfacher Cookie-Speicher je Benutzer
class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}
const jan = new Client();
const anna = new Client();

before(async () => {
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'jan', pw, true);
  legeBenutzerAn(db, haupt, 'anna', pw2);
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

let totpGeheimnis = '';

test('ohne Anmeldung gesperrt', async () => {
  assert.equal((await jan.api('GET', '/api/daten')).status, 401);
  const s = (await jan.api('GET', '/api/status')).daten;
  assert.equal(s.angemeldet, false);
  assert.equal(s.eingerichtet, true);
});

test('falsches Passwort und unbekannter Benutzer werden gleich beantwortet', async () => {
  const a = await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: 'falsch-falsch' });
  const b = await jan.api('POST', '/api/login', { benutzername: 'niemand', passwort: 'falsch-falsch' });
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.equal(a.daten.fehler, b.daten.fehler);
});

test('TOTP-Pflicht: nach dem Passwort nur Einrichtung erlaubt', async () => {
  const r = await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie') ?? '', /HttpOnly/);
  const s = (await jan.api('GET', '/api/status')).daten;
  assert.equal(s.angemeldet, false);
  assert.equal(s.totpEinrichten, true);
  assert.equal((await jan.api('GET', '/api/daten')).status, 403);

  const v = await jan.api('POST', '/api/totp/vorbereiten');
  assert.equal(v.status, 200);
  assert.match(v.daten.uri, /^otpauth:\/\/totp\//);
  totpGeheimnis = v.daten.geheimnis;
  assert.equal((await jan.api('POST', '/api/totp/aktivieren', { code: '000000' })).status, 400);
  assert.equal((await jan.api('POST', '/api/totp/aktivieren', { code: code(totpGeheimnis) })).status, 200);
  assert.equal((await jan.api('GET', '/api/status')).daten.angemeldet, true);
  assert.equal((await jan.api('GET', '/api/daten')).status, 200);
});

test('Anmeldung mit TOTP: ohne Code Rückfrage, Code nicht wiederverwendbar', async () => {
  const neu = new Client();
  const ohne = await neu.api('POST', '/api/login', { benutzername: 'jan', passwort: pw });
  assert.equal(ohne.status, 401);
  assert.equal(ohne.daten.totp, true);
  // der Code aus der Aktivierung ist verbraucht; nächsten Zeitschritt verwenden
  const c = code(totpGeheimnis, Date.now() + 30000);
  assert.equal((await neu.api('POST', '/api/login', { benutzername: 'jan', passwort: pw, code: c })).status, 200);
  assert.equal((await new Client().api('POST', '/api/login', { benutzername: 'jan', passwort: pw, code: c })).status, 401, 'Wiederverwendung');
});

test('CSRF: ändernde Anfrage ohne eigenen Header oder mit fremdem Origin wird abgelehnt', async () => {
  const ohne = await fetch(basis + '/api/aufgaben', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: jan.cookie },
    body: JSON.stringify({ titel: 'x', rolle: 'S' }),
  });
  assert.equal(ohne.status, 403);
  assert.equal((await jan.api('POST', '/api/aufgaben', { titel: 'x', rolle: 'S' }, { Origin: 'https://boese.example' })).status, 403);
});

let janPerson = 0;
let janAufgabe = 0;

test('Aufgabe anlegen, delegieren, erledigen, wieder öffnen', async () => {
  const p = await jan.api('POST', '/api/personen', { name: 'Testperson', beziehung: 'mitarbeiter' });
  assert.equal(p.status, 201);
  janPerson = p.daten.id;
  const a = await jan.api('POST', '/api/aufgaben', { titel: 'Geheimer Bericht prüfen', rolle: 'S', prio: 1, tags: ['Audit', 'audit'], notiz: 'Notiztext' });
  assert.equal(a.status, 201);
  janAufgabe = a.daten.id;
  assert.equal(a.daten.status, 'offen');
  assert.deepEqual(a.daten.tags, ['audit']);

  const d = await jan.api('PATCH', `/api/aufgaben/${janAufgabe}`, { wartet_auf_id: janPerson, nachhaken: '2026-12-16' });
  assert.equal(d.daten.status, 'wartet');
  assert.ok(d.daten.delegiert_at);
  await jan.api('PATCH', `/api/aufgaben/${janAufgabe}`, { status: 'erledigt' });
  const w = await jan.api('PATCH', `/api/aufgaben/${janAufgabe}`, { status: 'offen' });
  assert.equal(w.daten.status, 'wartet', 'delegierte Aufgabe öffnet als wartet');
  const z = await jan.api('PATCH', `/api/aufgaben/${janAufgabe}`, { wartet_auf_id: null });
  assert.equal(z.daten.status, 'offen');
});

test('Inhalte liegen verschlüsselt in der Datenbank', () => {
  const roh = db.prepare('SELECT titel, notiz, tags FROM tasks WHERE id = ?').get(janAufgabe) as Record<string, string>;
  for (const v of Object.values(roh)) assert.match(v, /^v1:/);
  const p = db.prepare('SELECT name FROM persons WHERE id = ?').get(janPerson) as { name: string };
  assert.match(p.name, /^v1:/);
  const alles = JSON.stringify(db.prepare('SELECT * FROM tasks').all()) + JSON.stringify(db.prepare('SELECT * FROM persons').all());
  assert.ok(!alles.includes('Geheimer Bericht'));
  assert.ok(!alles.includes('Testperson'));
});

test('Benutzer sind strikt getrennt', async () => {
  await anna.api('POST', '/api/login', { benutzername: 'anna', passwort: pw2 });
  const v = await anna.api('POST', '/api/totp/vorbereiten');
  await anna.api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
  const d = await anna.api('GET', '/api/daten');
  assert.equal(d.status, 200);
  assert.equal(d.daten.aufgaben.length, 0);
  assert.equal(d.daten.personen.length, 0);
  assert.equal((await anna.api('GET', `/api/aufgaben/${janAufgabe}`)).status, 404);
  assert.equal((await anna.api('PATCH', `/api/aufgaben/${janAufgabe}`, { titel: 'übernommen' })).status, 404);
  assert.equal((await anna.api('POST', '/api/aufgaben', { titel: 'x', rolle: 'S', wartet_auf_id: janPerson })).status, 404, 'fremde Person');
  assert.equal((await anna.api('GET', `/api/aufgaben/${janAufgabe}/verlauf`)).status, 404);
  assert.equal((await anna.api('GET', `/api/agenda/${janPerson}`)).daten.includes('Testperson'), false);
});

test('Validierung', async () => {
  assert.equal((await jan.api('POST', '/api/aufgaben', { titel: '', rolle: 'S' })).status, 400);
  assert.equal((await jan.api('POST', '/api/aufgaben', { titel: 'x', rolle: 'Q' })).status, 400);
  assert.equal((await jan.api('POST', '/api/aufgaben', { titel: 'x', rolle: 'S', faellig: '15.1.' })).status, 400);
  assert.equal((await jan.api('POST', '/api/aufgaben', { titel: 'x', rolle: 'S', wartet_auf_id: 9999 })).status, 404);
  assert.equal((await jan.api('PATCH', '/api/aufgaben/abc', {})).status, 400);
});

test('Offline-Warteschlange: gleiche client_id legt nur einmal an', async () => {
  const body = { titel: 'Offline erfasst', rolle: 'X', client_id: 'abcdef12-3456', quelle: 'offline' };
  const a = await jan.api('POST', '/api/aufgaben', body);
  const b = await jan.api('POST', '/api/aufgaben', body);
  assert.equal(a.daten.id, b.daten.id);
  const c = await anna.api('POST', '/api/aufgaben', body);
  assert.notEqual(c.daten.id, a.daten.id, 'anderer Benutzer, gleiche client_id: eigene Aufgabe');
});

test('Verlauf verschlüsselt und lesbar', async () => {
  await jan.api('POST', `/api/aufgaben/${janAufgabe}/verlauf`, { text: 'Erster Stand' });
  const v = await jan.api('GET', `/api/aufgaben/${janAufgabe}/verlauf`);
  assert.equal(v.daten[0].text, 'Erster Stand');
  const roh = db.prepare('SELECT text FROM entries WHERE task_id = ?').get(janAufgabe) as { text: string };
  assert.match(roh.text, /^v1:/);
});

test('Export CSV schützt vor Formel-Injection', async () => {
  await jan.api('POST', '/api/aufgaben', { titel: '=HYPERLINK("x")', rolle: 'S' });
  const r = await jan.api('GET', '/api/export/csv');
  assert.equal(r.status, 200);
  assert.match(r.daten, /'=HYPERLINK/);
});

test('Einstellungen je Benutzer und nur mit erlaubten Schlüsseln', async () => {
  const key = '/api/einstellungen/wochenziel%3A2026-W50%3AS';
  assert.equal((await jan.api('PUT', key, { value: 'Audit fertig' })).status, 200);
  assert.equal((await jan.api('GET', key)).daten.value, 'Audit fertig');
  assert.equal((await anna.api('GET', key)).daten.value, null);
  assert.equal((await jan.api('PUT', '/api/einstellungen/beliebig', { value: 'x' })).status, 400);
});

test('Sicherheits-Header und Pfad-Traversal', async () => {
  const r = await fetch(basis + '/api/status');
  assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  const t = await fetch(basis + '/..%2f..%2fetc%2fpasswd');
  assert.notEqual(t.status, 200);
  assert.equal((await fetch(basis + '/%E0%A4%A')).status, 400);
});

test('Passwort ändern beendet die Sitzungen', async () => {
  const neu = randomBytes(12).toString('base64url');
  assert.equal((await anna.api('POST', '/api/passwort', { alt: 'falsch', neu })).status, 400);
  assert.equal((await anna.api('POST', '/api/passwort', { alt: pw2, neu })).status, 200);
  assert.equal((await anna.api('GET', '/api/daten')).status, 401);
});

test('Abmelden beendet die Sitzung', async () => {
  await jan.api('POST', '/api/logout');
  assert.equal((await jan.api('GET', '/api/daten')).status, 401);
});
