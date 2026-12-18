// POST /api/aufgaben/zeilen: mehrere Aufgaben auf einmal aus der Schnellerfassung. Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { legeBenutzerAn } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { MAX_ZEILEN } from '../shared/mehrzeilig.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-zeilen-'));
const haupt = randomBytes(32);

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

const jan = new Client();
const eva = new Client();
const nurLesen = new Client();

before(async () => {
  db = oeffneDb(dir);
  const pwJan = randomBytes(12).toString('base64url');
  const pwEva = randomBytes(12).toString('base64url');
  const janId = legeBenutzerAn(db, haupt, 'jan', pwJan, false, { anzeigename: 'Jan' }).id;
  legeBenutzerAn(db, haupt, 'eva', pwEva, false, { anzeigename: 'Eva' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pwJan })).status, 200);
  assert.equal((await eva.api('POST', '/api/login', { benutzername: 'eva', passwort: pwEva })).status, 200);
  nurLesen.token = legeTokenAn(db, janId, { name: 'Nur lesen', rechte: ['lesen'] }).token;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const anzahl = async (c: Client) => ((await c.api('GET', '/api/aufgaben?status=alle')).daten as unknown[]).length;

test('mehrere Zeilen: je Zeile eine Aufgabe, Kurzschrift, Unteraufgaben, Rollen', async () => {
  const martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', kuerzel: 'MM', beziehung: 'mitarbeiter' })).daten;
  const r = await jan.api('POST', '/api/aufgaben/zeilen', {
    rolle: 'K',
    basis: '2026-12-18',
    zeilen: [
      { text: 'S Workshop vorbereiten !' },
      { text: 'Raum buchen bis 21.12.', ebene: 1 },
      { text: '>MM Agenda abstimmen', ebene: 2 },
      { text: 'Budget klären #finanzen', rolle: 'X' },
      'Kurz notiert',
      { text: '+Nora Weiterbildung besprechen' },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  const [ws, raum, agenda, budget, kurz, thema] = r.daten.aufgaben;
  assert.equal(r.daten.anzahl, 6);
  assert.equal(ws.titel, 'Workshop vorbereiten');
  assert.equal(ws.rolle, 'S');
  assert.equal(ws.prio, 1);
  assert.equal(raum.parent_id, ws.id);
  assert.equal(raum.rolle, 'S', 'Unteraufgabe übernimmt die Rolle der Eltern-Zeile');
  assert.equal(raum.faellig, '2026-12-21');
  assert.equal(agenda.parent_id, raum.id);
  assert.equal(agenda.wartet_auf_id, martina.id);
  assert.equal(agenda.status, 'wartet');
  assert.equal(budget.rolle, 'X', 'Rolle der Zeile');
  assert.deepEqual(budget.tags, ['finanzen']);
  assert.equal(budget.parent_id, null);
  assert.equal(kurz.rolle, 'K', 'Standardrolle');
  assert.equal(thema.art, 'thema');
  assert.deepEqual(r.daten.neue_personen, ['Nora'], 'unbekannte Namen werden angelegt');
});

test('Text statt Zeilen: wird wie in der App zerlegt', async () => {
  const r = await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', text: '- Umzug planen\n  - Kisten bestellen\n\n1. Helfer fragen' });
  assert.equal(r.status, 201);
  const [umzug, kisten, helfer] = r.daten.aufgaben;
  assert.deepEqual([umzug.titel, kisten.titel, helfer.titel], ['Umzug planen', 'Kisten bestellen', 'Helfer fragen']);
  assert.equal(kisten.parent_id, umzug.id);
  assert.equal(helfer.parent_id, null);
});

test('alles oder nichts: ein Fehler in einer Zeile legt keine an', async () => {
  const vorher = await anzahl(jan);
  const ohneRolle = await jan.api('POST', '/api/aufgaben/zeilen', { zeilen: ['Erste Zeile', 'Zweite Zeile'] });
  assert.equal(ohneRolle.status, 400);
  assert.match(ohneRolle.daten.fehler, /Rolle/);
  const falscheRolle = await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: ['Gut', { text: 'Schlecht', rolle: 'Q' }] });
  assert.equal(falscheRolle.status, 400);
  assert.match(falscheRolle.daten.fehler, /Zeile 2/);
  const nurKurzschrift = await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: ['Neue Person anlegen @Quentin', '!! #nurtags'] });
  assert.equal(nurKurzschrift.status, 400, 'Zeile ohne Titel');
  assert.equal(await anzahl(jan), vorher);
  const personen = (await jan.api('GET', '/api/personen')).daten as { name: string }[];
  assert.ok(!personen.some((p) => p.name === 'Quentin'), 'auch keine Person angelegt');
  assert.equal((await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: [] })).status, 400);
  assert.equal((await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: 'kein Array' })).status, 400);
});

test(`höchstens ${MAX_ZEILEN} Zeilen`, async () => {
  const vorher = await anzahl(jan);
  const zuViele = await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: Array.from({ length: MAX_ZEILEN + 1 }, (_, i) => `Aufgabe ${i + 1}`) });
  assert.equal(zuViele.status, 400);
  assert.match(zuViele.daten.fehler, new RegExp(`Höchstens ${MAX_ZEILEN} Zeilen`));
  assert.equal(await anzahl(jan), vorher);
  const genau = await jan.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: Array.from({ length: MAX_ZEILEN }, (_, i) => `Aufgabe ${i + 1}`) });
  assert.equal(genau.status, 201);
  assert.equal(await anzahl(jan), vorher + MAX_ZEILEN);
});

test('client_id: Wiederholung legt nichts doppelt an', async () => {
  const body = { rolle: 'S', client_id: 'abcdef12-3456-7890-abcd-ef1234567890', zeilen: ['Einmal', 'Zweimal'] };
  const a = await jan.api('POST', '/api/aufgaben/zeilen', body);
  const vorher = await anzahl(jan);
  const b = await jan.api('POST', '/api/aufgaben/zeilen', body);
  assert.equal(b.status, 201);
  assert.deepEqual(b.daten.aufgaben.map((x: { id: number }) => x.id), a.daten.aufgaben.map((x: { id: number }) => x.id));
  assert.equal(await anzahl(jan), vorher);
});

test('Benutzer getrennt: eigene Personen, fremde Aufgaben unsichtbar; Recht schreiben nötig', async () => {
  const janVorher = await anzahl(jan);
  const r = await eva.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: ['>MM Bericht schicken', '@Martina Feedback geben'] });
  assert.equal(r.status, 201);
  const [bericht, feedback] = r.daten.aufgaben;
  const evasPersonen = (await eva.api('GET', '/api/personen')).daten as { id: number; name: string }[];
  const janPersonen = (await jan.api('GET', '/api/personen')).daten as { id: number }[];
  assert.ok(evasPersonen.some((p) => p.id === bericht.wartet_auf_id), 'Person bei Eva angelegt');
  assert.ok(!janPersonen.some((p) => p.id === bericht.wartet_auf_id), 'nicht Jans Martina');
  assert.ok(!janPersonen.some((p) => p.id === feedback.personen[0]));
  assert.deepEqual(r.daten.neue_personen, ['MM', 'Martina']);
  assert.equal(await anzahl(jan), janVorher, 'Jan sieht Evas Aufgaben nicht');
  assert.equal((await jan.api('GET', `/api/aufgaben/${bericht.id}`)).status, 404);

  const lesen = await nurLesen.api('POST', '/api/aufgaben/zeilen', { rolle: 'S', zeilen: ['Darf nicht'] });
  assert.equal(lesen.status, 403);
});
