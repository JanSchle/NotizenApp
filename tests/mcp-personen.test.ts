// MCP-Werkzeuge für Personen: auflisten, anlegen, ändern; Rechte und Rolle aus der Beziehung.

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
import { MCP_PFAD } from '../server/mcp.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-mcp-personen-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
let cookie = '';
let schreiben = '';
let lesen = '';

async function api(methode: string, pfad: string, body?: unknown) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return { status: res.status, daten: await res.json() };
}

let rpc = 0;
async function mcp(token: string, method: string, params?: unknown) {
  const res = await fetch(basis + MCP_PFAD, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method, ...(params ? { params } : {}) }),
  });
  return (await res.json()).result;
}
async function werkzeug(token: string, name: string, args: Record<string, unknown> = {}) {
  const r = await mcp(token, 'tools/call', { name, arguments: args });
  let daten: any = r.content[0].text;
  try {
    daten = JSON.parse(daten);
  } catch {
    /* Text */
  }
  return { fehler: r.isError === true, daten };
}

before(async () => {
  db = oeffneDb(dir);
  legeBenutzerAn(db, haupt, 'jan', pw, true);
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  await api('POST', '/api/login', { benutzername: 'jan', passwort: pw });
  const v = await api('POST', '/api/totp/vorbereiten');
  await api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) });
  schreiben = (await api('POST', '/api/tokens', { name: 'Claude', rechte: ['schreiben'] })).daten.token;
  lesen = (await api('POST', '/api/tokens', { name: 'Nur lesen', rechte: ['lesen'] })).daten.token;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Werkzeugliste: Personen lesen mit lesen, anlegen und ändern nur mit schreiben', async () => {
  const nurLesen = (await mcp(lesen, 'tools/list')).tools.map((t: { name: string }) => t.name);
  assert.ok(nurLesen.includes('personen'));
  assert.ok(!nurLesen.includes('person_anlegen'));
  const alle = (await mcp(schreiben, 'tools/list')).tools.map((t: { name: string }) => t.name);
  for (const w of ['personen', 'person_anlegen', 'person_aendern']) assert.ok(alle.includes(w), w);
  assert.equal((await werkzeug(lesen, 'person_anlegen', { name: 'Eva' })).fehler, true);
});

test('Person anlegen mit Beziehung, Doppel abgelehnt, Rolle aus der Beziehung', async () => {
  const r = await werkzeug(schreiben, 'person_anlegen', { name: 'Martina', beziehung: 'mitarbeiter', kuerzel: 'Mar', bereich: 'SOC' });
  assert.equal(r.fehler, false);
  assert.equal(r.daten.angelegt.beziehung, 'mitarbeiter');
  const doppelt = await werkzeug(schreiben, 'person_anlegen', { name: 'martina' });
  assert.equal(doppelt.fehler, true);
  assert.match(doppelt.daten, /gibt es schon/);
  assert.equal((await werkzeug(schreiben, 'person_anlegen', { name: 'X', beziehung: 'feind' })).fehler, true);

  const liste = (await werkzeug(lesen, 'personen')).daten;
  const m = liste.find((p: { name: string }) => p.name === 'Martina');
  assert.equal(m.rolle, 'P', 'Mitarbeiter bringen die Personal-Rolle mit');
  assert.equal(m.kuerzel, 'Mar');
});

test('Person ändern per Name oder Kürzel, deaktivieren', async () => {
  const r = await werkzeug(schreiben, 'person_aendern', { person: 'Mar', beziehung: 'kollege', bereich: 'IR' });
  assert.equal(r.fehler, false);
  assert.equal(r.daten.geaendert.beziehung, 'kollege');
  assert.equal(r.daten.geaendert.bereich, 'IR');
  assert.equal((await werkzeug(schreiben, 'person_aendern', { person: 'Martina' })).fehler, true, 'nichts zu ändern');
  await werkzeug(schreiben, 'person_aendern', { person: 'Martina', aktiv: false });
  assert.equal((await werkzeug(lesen, 'personen')).daten.length, 0);
  assert.equal((await werkzeug(lesen, 'personen', { inaktive: true })).daten.length, 1);
  // Änderung ist in der App sichtbar
  const app = (await api('GET', '/api/personen')).daten.find((p: { name: string }) => p.name === 'Martina');
  assert.equal(app.aktiv, false);
});
