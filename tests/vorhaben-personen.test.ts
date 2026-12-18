// Vorhaben mit Personen ohne Konto: einbinden über den Personen-Schlüssel, Kurzschrift für Vorhaben-Aufgaben,
// Abruf und Rückmeldung der Person über /api/extern und MCP, Abnahme durch die Mitglieder.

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
import { legePersonZugangAn } from '../server/alltag/personenzugang.ts';
import { ausstehendeVorhabenMails, setzeVorhabenVersand } from '../server/alltag/vorhaben.ts';
import { EXTERN_MCP_PFAD } from '../server/extern.ts';
import { heute, plusTage } from '../shared/dates.ts';

let db: DB;
let server: Server;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-vorhaben-personen-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');

class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
}
const max = new Client();
const martina = new Client();
const ids: Record<string, number> = {};
let schluessel = '';
let fremd = '';

async function person(methode: string, pfad: string, body?: unknown, key = schluessel) {
  const res = await fetch(basis + '/api/extern' + pfad, {
    method: methode,
    headers: { Authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, daten: await res.json() };
}

let rpc = 0;
async function personMcp(name: string, args: Record<string, unknown> = {}) {
  const res = await fetch(basis + EXTERN_MCP_PFAD, {
    method: 'POST',
    headers: { Authorization: `Bearer ${schluessel}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method: name === 'tools/list' ? 'tools/list' : 'tools/call', params: name === 'tools/list' ? {} : { name, arguments: args } }),
  });
  return (await res.json()).result;
}

before(async () => {
  db = oeffneDb(dir);
  ids.max = legeBenutzerAn(db, haupt, 'max', pw, false, { anzeigename: 'Max Muster' }).id;
  ids.martina = legeBenutzerAn(db, haupt, 'martina', pw, false, { anzeigename: 'Martina Muster' }).id;
  setzeVorhabenVersand({ senden: async () => {}, adresse: 'https://app.example' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: false }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  for (const [c, n] of [
    [max, 'max'],
    [martina, 'martina'],
  ] as const)
    assert.equal((await c.api('POST', '/api/login', { benutzername: n, passwort: pw })).status, 200);
  assert.equal((await max.api('PUT', '/api/einstellungen/funktionen_an', { value: JSON.stringify(['personenzugang']) })).status, 200);
  ids.paula = (await max.api('POST', '/api/personen', { name: 'Paula Extern', beziehung: 'mitarbeiter' })).daten.id;
  ids.ohne = (await max.api('POST', '/api/personen', { name: 'Otto Ohneschluessel', beziehung: 'mitarbeiter' })).daten.id;
  ids.fremde = (await max.api('POST', '/api/personen', { name: 'Fritz Fremd', beziehung: 'mitarbeiter' })).daten.id;
  schluessel = legePersonZugangAn(db, ids.max, ids.paula, { name: 'Claude von Paula', schreiben: true }).schluessel;
  fremd = legePersonZugangAn(db, ids.max, ids.fremde, { name: 'Fritz', schreiben: true }).schluessel;
  assert.equal((await martina.api('PATCH', '/api/konto', { empfangen: true })).status, 200);
});

after(async () => {
  await ausstehendeVorhabenMails();
  setzeVorhabenVersand({ senden: null, adresse: undefined });
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

let vid = 0;
const aufg: Record<string, number> = {};

test('Einbinden: nur eigene Personen mit gültigem Schlüssel, Name für alle Mitglieder lesbar', async () => {
  const auswahl = (await max.api('GET', '/api/vorhaben/personen-auswahl')).daten.map((p: { name: string }) => p.name);
  assert.deepEqual(auswahl, ['Fritz Fremd', 'Paula Extern'], 'ohne Schlüssel nicht wählbar');
  assert.deepEqual((await martina.api('GET', '/api/vorhaben/personen-auswahl')).daten, [], 'Martina hat keine Personen-Zugänge');

  vid = (await max.api('POST', '/api/vorhaben', { name: 'SOC-Ausschreibung', ziel: 'Vergabe bis Q2', von: heute(), bis: plusTage(heute(), 120) })).daten.id;
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/mitglieder`, { user_id: ids.martina })).status, 201);
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/personen`, { person_id: ids.ohne })).status, 404);
  assert.equal((await martina.api('POST', `/api/vorhaben/${vid}/personen`, { person_id: ids.paula })).status, 404, 'nicht Martinas Person');
  const r = await max.api('POST', `/api/vorhaben/${vid}/personen`, { person_id: ids.paula });
  assert.equal(r.status, 201);
  assert.deepEqual(
    r.daten.personen_liste.map((p: any) => [p.name, p.eingebunden_von_name]),
    [['Paula Extern', 'Max Muster']],
  );
  const beiMartina = (await martina.api('GET', `/api/vorhaben/${vid}`)).daten;
  assert.equal(beiMartina.personen_liste[0].name, 'Paula Extern', 'mit dem Schlüssel des Vorhabens lesbar');
  const roh = db.prepare('SELECT inhalt FROM vorhaben_personen WHERE vorhaben_id = ?').get(vid) as { inhalt: string };
  assert.doesNotMatch(roh.inhalt, /Paula/);
});

test('Kurzschrift wie bei allen Aufgaben: >Name zuständig (Mitglied, Person, frei), Datum, Priorität', async () => {
  const a = await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { kurzschrift: '>Paula Leistungsbeschreibung entwerfen bis fr !' });
  assert.equal(a.status, 201);
  assert.equal(a.daten.titel, 'Leistungsbeschreibung entwerfen');
  assert.equal(a.daten.zustaendig_person_id, ids.paula);
  assert.equal(a.daten.zustaendig_name, 'Paula Extern');
  assert.equal(a.daten.prio, 1);
  assert.ok(a.daten.faellig);
  aufg.paula = a.daten.id;
  const b = (await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { kurzschrift: 'S >Martina Budget anmelden kw3 !!' })).daten;
  assert.equal(b.titel, 'Budget anmelden', 'Rollenbuchstabe vorn wird ignoriert');
  assert.equal(b.zustaendig_id, ids.martina);
  assert.equal(b.prio, 2);
  aufg.martina = b.id;
  const c = (await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { kurzschrift: '@Einkauf Rahmenvertrag prüfen' })).daten;
  assert.equal(c.zustaendig_name, 'Einkauf');
  assert.equal(c.zustaendig_id, null);
  assert.equal(c.zustaendig_person_id, null);
  // ausdrückliche Felder gehen vor
  const d = (await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { kurzschrift: '>Paula Abstimmung', zustaendig_id: ids.max, prio: 0 })).daten;
  assert.equal(d.zustaendig_id, ids.max);
});

test('Person ruft per Schlüssel ab: nur eingebundene Vorhaben, eigene Aufgaben gekennzeichnet; MCP', async () => {
  const l = await person('GET', '/vorhaben');
  assert.equal(l.status, 200);
  assert.equal(l.daten.length, 1);
  assert.equal(l.daten[0].name, 'SOC-Ausschreibung');
  assert.equal(l.daten[0].meine_offen, 1);
  const d = (await person('GET', `/vorhaben/${vid}`)).daten;
  assert.deepEqual(d.beteiligte, ['Max Muster', 'Martina Muster', 'Paula Extern']);
  assert.equal(d.aufgaben.find((a: any) => a.id === aufg.paula).ich_zustaendig, true);
  assert.equal(d.aufgaben.find((a: any) => a.id === aufg.martina).ich_zustaendig, false);
  assert.equal((await person('GET', `/vorhaben/${vid}`, undefined, fremd)).status, 404, 'nicht eingebundene Person');
  assert.equal((await person('GET', '/vorhaben', undefined, fremd)).daten.length, 0);
  const tools = (await personMcp('tools/list')).tools.map((t: any) => t.name);
  for (const n of ['meine_vorhaben', 'vorhaben_aufgabe_erledigt', 'vorhaben_kommentieren', 'vorhaben_aufgabe_anlegen']) assert.ok(tools.includes(n), n);
  const m = await personMcp('meine_vorhaben', { id: vid });
  assert.notEqual(m.isError, true);
  assert.equal(JSON.parse(m.content[0].text).name, 'SOC-Ausschreibung');
});

test('Erledigt melden nur eigene, Abnahme: zurückgeben und abnehmen durch ein Mitglied', async () => {
  assert.equal((await person('POST', `/vorhaben/${vid}/aufgaben/${aufg.martina}/erledigt`)).status, 403);
  const r = await person('POST', `/vorhaben/${vid}/aufgaben/${aufg.paula}/erledigt`, { kommentar: 'Entwurf im Teams-Ordner' });
  assert.equal(r.status, 200);
  assert.equal(r.daten.aufgaben.find((a: any) => a.id === aufg.paula).wartet_auf_abnahme, true);
  assert.equal((await person('POST', `/vorhaben/${vid}/aufgaben/${aufg.paula}/erledigt`)).status, 409);
  let a = (await martina.api('GET', `/api/vorhaben/${vid}`)).daten.aufgaben.find((x: any) => x.id === aufg.paula);
  assert.equal(a.status, 'offen');
  assert.ok(a.gemeldet_at);
  assert.equal(a.gemeldet_von, 'Paula Extern');
  // zurückgeben (Martina, jedes Mitglied darf)
  const z = await martina.api('POST', `/api/vorhaben/${vid}/aufgaben/${aufg.paula}/zurueckgeben`, { grund: 'Abschnitt Haftung fehlt' });
  assert.equal(z.status, 200);
  assert.equal(z.daten.gemeldet_at, null);
  const sicht = (await person('GET', `/vorhaben/${vid}`)).daten;
  assert.equal(sicht.aufgaben.find((x: any) => x.id === aufg.paula).wartet_auf_abnahme, undefined);
  assert.ok(sicht.verlauf.some((v: any) => /zurückgegeben.*Abschnitt Haftung fehlt/.test(v.text)));
  assert.ok(sicht.verlauf.some((v: any) => v.von === 'Paula Extern' && /erledigt gemeldet – Entwurf im Teams-Ordner/.test(v.text)));
  // erneut melden, Max nimmt ab
  await person('POST', `/vorhaben/${vid}/aufgaben/${aufg.paula}/erledigt`);
  const ab = await max.api('POST', `/api/vorhaben/${vid}/aufgaben/${aufg.paula}/abnehmen`);
  assert.equal(ab.status, 200);
  assert.equal(ab.daten.status, 'erledigt');
  assert.equal((await max.api('POST', `/api/vorhaben/${vid}/aufgaben/${aufg.paula}/abnehmen`)).status, 409);
});

test('Person kommentiert und legt per Kurzschrift an (ohne >Name selbst zuständig)', async () => {
  const k = await person('POST', `/vorhaben/${vid}/kommentar`, { text: 'Bieterliste steht', aufgabe: aufg.martina });
  assert.equal(k.status, 200);
  assert.ok(k.daten.verlauf.some((v: any) => v.von === 'Paula Extern' && v.text === 'Zu „Budget anmelden“: Bieterliste steht'));
  const n = await person('POST', `/vorhaben/${vid}/aufgaben`, { kurzschrift: 'Bieterfragen sammeln bis fr !' });
  assert.equal(n.status, 201);
  assert.equal(n.daten.titel, 'Bieterfragen sammeln');
  assert.equal(n.daten.ich_zustaendig, true);
  assert.equal(n.daten.prio, 1);
  const m = await person('POST', `/vorhaben/${vid}/aufgaben`, { kurzschrift: '>Max Freigabe einholen' });
  assert.equal(m.daten.zustaendig, 'Max Muster');
  assert.equal(m.daten.ich_zustaendig, false);
  // nur lesen: kein Schreiben
  const lesen = legePersonZugangAn(db, ids.max, ids.paula, { name: 'Nur lesen' }).schluessel;
  assert.equal((await person('POST', `/vorhaben/${vid}/kommentar`, { text: 'x' }, lesen)).status, 403);
});

test('Entfernen: Aufgaben behalten den Namen, die Person sieht das Vorhaben nicht mehr', async () => {
  const offen = (await max.api('POST', `/api/vorhaben/${vid}/aufgaben`, { kurzschrift: '>Paula Nachbereitung' })).daten.id;
  assert.equal((await martina.api('DELETE', `/api/vorhaben/${vid}/personen/${ids.paula}`)).status, 403, 'weder eingebunden noch verantwortlich');
  assert.equal((await max.api('DELETE', `/api/vorhaben/${vid}/personen/${ids.paula}`)).status, 200);
  const a = (await max.api('GET', `/api/vorhaben/${vid}`)).daten.aufgaben.find((x: any) => x.id === offen);
  assert.equal(a.zustaendig_person_id, null);
  assert.equal(a.zustaendig_name, 'Paula Extern');
  assert.equal((await person('GET', '/vorhaben')).daten.length, 0);
  assert.equal((await person('GET', `/vorhaben/${vid}`)).status, 404);
});
