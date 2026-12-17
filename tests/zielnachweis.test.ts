// Nachweis beim Abhaken (KONZEPT.md 21.3): Vorschläge nur für vereinbarte Zielkarten im laufenden Zeitraum,
// Anlegen mit Verweis auf die Aufgabe und Herkunft „System“, „nein“, Schalter, Recht „vertraulich“,
// Trennung je Benutzer und der Hinweis in der MCP-Antwort von aufgabe_erledigen. Nur erfundene Namen.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn } from '../server/auth.ts';
import { erstelleApp } from '../server/app.ts';
import { legeTokenAn } from '../server/tokens.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import * as repo from '../server/repo.ts';
import { heute } from '../shared/dates.ts';
import type { ZielkarteDetail } from '../shared/zielkarten.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-zielnachweis-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');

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
const anna = new Client();
const ohne = new Client(); // Token ohne „vertraulich“
const voll = new Client(); // Token mit „vertraulich“
let janId = 0;
let annaId = 0;

let rpc = 0;
async function werkzeug(c: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await c.api('POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } });
  assert.equal(r.status, 200);
  const res = r.daten.result;
  const text: string = res.content[0].text;
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Fehlermeldung */
  }
  return { fehler: !!res.isError, text, daten };
}

const setze = (userId: number, key: string, wert: string[] | null) =>
  repo.setzeEinstellung(kontext(db, haupt, userId), key, wert === null ? null : JSON.stringify(wert));

const jahr = Number(heute().slice(0, 4));
let martina = 0;
let lena = 0;
let karte = 0;
let ziel1 = 0;
let ziel2 = 0;

/** Aufgabe mit Personen anlegen und optional erledigen. */
async function aufgabe(c: Client, titel: string, personen: number[], erledigt = true): Promise<number> {
  const r = await c.api('POST', '/api/aufgaben', { titel, rolle: 'S', personen });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  if (erledigt) assert.equal((await c.api('PATCH', `/api/aufgaben/${r.daten.id}`, { status: 'erledigt' })).status, 200);
  return r.daten.id;
}

const vorschlag = (c: Client, id: number) => c.api('GET', `/api/zielnachweis/vorschlag?aufgabe=${id}`);

/** Zielkarte mit zwei Zielen (je 50 %) anlegen und optional vereinbaren. */
async function legeKarte(c: Client, person: number, j: number, vereinbart: boolean): Promise<ZielkarteDetail> {
  const r = await c.api('POST', '/api/zielkarten', { person_id: person, jahr: j, bibliothek: [0, 1] });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  const d: ZielkarteDetail = r.daten;
  for (const z of d.ziele) assert.equal((await c.api('PATCH', `/api/ziele/${z.id}`, { gewicht: 0.5 })).status, 200);
  if (vereinbart) assert.equal((await c.api('POST', `/api/zielkarten/${d.karte.id}/vereinbaren`)).status, 200);
  return d;
}

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pw, true, { anzeigename: 'Jan' }).id;
  annaId = legeBenutzerAn(db, haupt, 'anna', pw2, false, { anzeigename: 'Anna' }).id;
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw })).status, 200);
  assert.equal((await anna.api('POST', '/api/login', { benutzername: 'anna', passwort: pw2 })).status, 200);
  ohne.token = legeTokenAn(db, janId, { name: 'Ohne', rechte: ['lesen', 'schreiben'] }).token;
  voll.token = legeTokenAn(db, janId, { name: 'Alles', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

test('Zielkarten aus: 403, auch wenn der Nachweis-Vorschlag an ist', async () => {
  martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  const id = await aufgabe(jan, 'Vortrag beim Partner-Meetup', [martina]);
  const r = await vorschlag(jan, id);
  assert.equal(r.status, 403);
  assert.match(r.daten.fehler, /Zielkarten sind ausgeschaltet/);
  assert.equal((await jan.api('POST', '/api/zielnachweis/nein', { aufgabe_id: id })).status, 403);
  setze(janId, 'funktionen_an', ['zielkarten']);
});

test('Vorschläge nur für vereinbarte Karten, deren Zeitraum heute einschließt', async () => {
  const d = await legeKarte(jan, martina, jahr, false);
  karte = d.karte.id;
  [ziel1, ziel2] = d.ziele.map((z) => z.id);
  const id = await aufgabe(jan, 'Blogbeitrag zur Netzsegmentierung', [martina]);
  // Entwurf: keine Vorschläge
  assert.deepEqual((await vorschlag(jan, id)).daten, { aufgabe_id: id, karten: [] });

  assert.equal((await jan.api('POST', `/api/zielkarten/${karte}/vereinbaren`)).status, 200);
  const r = await vorschlag(jan, id);
  assert.equal(r.status, 200);
  assert.equal(r.daten.karten.length, 1);
  const k = r.daten.karten[0];
  assert.equal(k.zielkarte_id, karte);
  assert.equal(k.person, 'Martina Muster');
  assert.deepEqual(
    k.ziele.map((z: any) => [z.ziel_id, z.nr]),
    [
      [ziel1, 1],
      [ziel2, 2],
    ],
  );
  assert.ok(k.ziele[0].titel.length > 0);

  // offene Aufgabe: nichts
  const offen = await aufgabe(jan, 'Noch offen', [martina], false);
  assert.deepEqual((await vorschlag(jan, offen)).daten.karten, []);
  // ohne Person: nichts
  const ohnePerson = await aufgabe(jan, 'Ohne Person', []);
  assert.deepEqual((await vorschlag(jan, ohnePerson)).daten.karten, []);
  // Karte im nächsten Jahr (Zeitraum schließt heute nicht ein): nichts
  lena = (await jan.api('POST', '/api/personen', { name: 'Lena Beispiel', beziehung: 'mitarbeiter' })).daten.id;
  await legeKarte(jan, lena, jahr + 1, true);
  const naechstes = await aufgabe(jan, 'Schulung für Lena', [lena]);
  assert.deepEqual((await vorschlag(jan, naechstes)).daten.karten, []);
  // weitere Person an der Aufgabe zählt mit
  const beide = await aufgabe(jan, 'Workshop mit Lena und Martina', [lena, martina]);
  assert.equal((await vorschlag(jan, beide)).daten.karten.length, 1);

  // ungültige Angaben
  assert.equal((await jan.api('GET', '/api/zielnachweis/vorschlag')).status, 400);
  assert.equal((await vorschlag(jan, 999999)).status, 404);
});

test('Anlegen: unbestätigter Nachweis mit Herkunft „System“ und Verweis auf die Aufgabe', async () => {
  const id = await aufgabe(jan, 'Vortrag Kundenevent Herbst', [martina]);
  const r = await jan.api('POST', '/api/zielnachweis', { aufgabe_id: id, ziel_id: ziel1 });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  assert.equal(r.daten.herkunft, 'fakt_system');
  assert.equal(r.daten.bestaetigt, null);
  assert.equal(r.daten.titel, 'Vortrag Kundenevent Herbst');
  assert.equal(r.daten.fundstelle, `Aufgabe #${id}`);
  assert.equal(r.daten.aufgabe_id, id);
  assert.equal(r.daten.wert, 1, 'Mengenziel: 1 als Vorschlag');
  assert.equal(r.daten.datum, heute());

  const zeile = db.prepare('SELECT aufgabe_id, herkunft, bestaetigt, inhalt FROM ziel_nachweise WHERE id = ?').get(r.daten.id) as any;
  assert.equal(zeile.aufgabe_id, id);
  assert.equal(zeile.herkunft, 'fakt_system');
  assert.equal(zeile.bestaetigt, null);
  assert.ok(!zeile.inhalt.includes('Kundenevent'), 'Inhalt verschlüsselt');

  // in der Zielkarte: unbestätigt, zählt noch nicht
  const d: ZielkarteDetail = (await jan.api('GET', `/api/zielkarten/${karte}`)).daten;
  const n = d.nachweise.find((x) => x.id === r.daten.id)!;
  assert.equal(n.bestaetigt, null);
  assert.equal(n.ziel_id, ziel1);

  // danach nicht mehr fragen, ein zweites Mal geht nicht
  assert.deepEqual((await vorschlag(jan, id)).daten.karten, []);
  assert.equal((await jan.api('POST', '/api/zielnachweis', { aufgabe_id: id, ziel_id: ziel2 })).status, 409);

  // Stufenziel: Wert 0
  const id2 = await aufgabe(jan, 'Playbook v2 abgenommen', [martina]);
  const s = await jan.api('POST', '/api/zielnachweis', { aufgabe_id: id2, ziel_id: ziel2 });
  assert.equal(s.status, 201);
  assert.equal(s.daten.wert, 0);

  // offene Aufgabe: 409
  const offen = await aufgabe(jan, 'Noch nicht fertig', [martina], false);
  assert.equal((await jan.api('POST', '/api/zielnachweis', { aufgabe_id: offen, ziel_id: ziel1 })).status, 409);
  // Ziel einer Karte, die nicht zur Aufgabe passt: 409
  const lenaAufgabe = await aufgabe(jan, 'Mentoring Lena', [lena]);
  assert.equal((await jan.api('POST', '/api/zielnachweis', { aufgabe_id: lenaAufgabe, ziel_id: ziel1 })).status, 409);
  // ungültig
  assert.equal((await jan.api('POST', '/api/zielnachweis', { aufgabe_id: 'x', ziel_id: ziel1 })).status, 400);
});

test('„nein“ merkt sich die Aufgabe', async () => {
  const id = await aufgabe(jan, 'Urlaubsantrag von Martina freigeben', [martina]);
  assert.equal((await vorschlag(jan, id)).daten.karten.length, 1);
  const r = await jan.api('POST', '/api/zielnachweis/nein', { aufgabe_id: id });
  assert.equal(r.status, 200);
  assert.deepEqual(r.daten, { ok: true });
  assert.equal((db.prepare('SELECT nachweis_gefragt FROM tasks WHERE id = ?').get(id) as any).nachweis_gefragt, 1);
  assert.deepEqual((await vorschlag(jan, id)).daten.karten, []);
  assert.equal((await jan.api('POST', '/api/zielnachweis', { aufgabe_id: id, ziel_id: ziel1 })).status, 409);
});

test('Nachweis-Vorschlag ausgeschaltet: 403', async () => {
  const id = await aufgabe(jan, 'Fachartikel Martina', [martina]);
  setze(janId, 'funktionen_aus', ['zielnachweis']);
  const r = await vorschlag(jan, id);
  assert.equal(r.status, 403);
  assert.match(r.daten.fehler, /Nachweis beim Abhaken/);
  assert.equal((await jan.api('POST', '/api/zielnachweis', { aufgabe_id: id, ziel_id: ziel1 })).status, 403);
  assert.equal((await jan.api('POST', '/api/zielnachweis/nein', { aufgabe_id: id })).status, 403);
  setze(janId, 'funktionen_aus', null);
  assert.equal((await vorschlag(jan, id)).daten.karten.length, 1);
});

test('API-Token: nur mit Recht „vertraulich“', async () => {
  const id = await aufgabe(jan, 'Webinar mit Martina', [martina]);
  const r = await vorschlag(ohne, id);
  assert.equal(r.status, 403);
  assert.match(r.daten.fehler, /vertraulich/);
  assert.equal((await ohne.api('POST', '/api/zielnachweis', { aufgabe_id: id, ziel_id: ziel1 })).status, 403);
  assert.equal((await vorschlag(voll, id)).daten.karten.length, 1);
  const n = await voll.api('POST', '/api/zielnachweis', { aufgabe_id: id, ziel_id: ziel1 });
  assert.equal(n.status, 201);
  assert.equal(n.daten.herkunft, 'fakt_system');
  assert.match(n.daten.erfasst_von, /KI-Assistent/);
});

test('Trennung je Benutzer', async () => {
  const id = await aufgabe(jan, 'Interner Vortrag Martina', [martina]);
  // Anna ohne Zielkarten: 403; mit Zielkarten: Jans Aufgabe gibt es für sie nicht
  assert.equal((await vorschlag(anna, id)).status, 403);
  setze(annaId, 'funktionen_an', ['zielkarten']);
  assert.equal((await vorschlag(anna, id)).status, 404);
  assert.equal((await anna.api('POST', '/api/zielnachweis/nein', { aufgabe_id: id })).status, 404);
  // Jans Ziel an Annas eigener Aufgabe: passt nicht
  const max = (await anna.api('POST', '/api/personen', { name: 'Max Team', beziehung: 'mitarbeiter' })).daten.id;
  const eigene = await aufgabe(anna, 'Teamtag', [max]);
  assert.deepEqual((await vorschlag(anna, eigene)).daten.karten, []);
  assert.equal((await anna.api('POST', '/api/zielnachweis', { aufgabe_id: eigene, ziel_id: ziel1 })).status, 409);
  // Jans Aufgabe wurde nicht verändert
  assert.equal((await vorschlag(jan, id)).daten.karten.length, 1);
});

test('MCP: aufgabe_erledigen legt nichts an, nennt aber die möglichen Ziele', async () => {
  const id = await aufgabe(jan, 'Konferenzvortrag Martina', [martina], false);
  const vorher = (db.prepare('SELECT count(*) n FROM ziel_nachweise').get() as { n: number }).n;
  const m = await werkzeug(voll, 'aufgabe_erledigen', { id });
  assert.equal(m.fehler, false, m.text);
  assert.ok(m.daten.moegliche_nachweise, m.text);
  assert.equal(m.daten.moegliche_nachweise.karten[0].person, 'Martina Muster');
  assert.deepEqual(
    m.daten.moegliche_nachweise.karten[0].ziele.map((z: any) => z.nr),
    [1, 2],
  );
  assert.equal((db.prepare('SELECT count(*) n FROM ziel_nachweise').get() as { n: number }).n, vorher, 'nichts angelegt');

  // ohne Recht „vertraulich“ kein Hinweis
  const id2 = await aufgabe(jan, 'Zweiter Konferenzvortrag Martina', [martina], false);
  const o = await werkzeug(ohne, 'aufgabe_erledigen', { id: id2 });
  assert.equal(o.fehler, false, o.text);
  assert.equal(o.daten.moegliche_nachweise, undefined);
});
