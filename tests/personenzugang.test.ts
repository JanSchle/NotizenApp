// Zugänge für Personen: Schlüssel je Person, Sicht der Person über alle Rollen, Zurückschreiben,
// strikte Trennung von Sitzung und API-Tokens, Funktionsschalter, Widerruf, Grenzen, Doku und MCP.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { oeffneDb, type DB } from '../server/db.ts';
import { kontext, legeBenutzerAn, setzePasswort } from '../server/auth.ts';
import { code } from '../server/totp.ts';
import { erstelleApp } from '../server/app.ts';
import * as repo from '../server/repo.ts';
import type { Kontext } from '../server/repo.ts';
import { MCP_PFAD } from '../server/mcp.ts';
import { EXTERN_MCP_PFAD, EXTERN_WERKZEUGE, personStatus } from '../server/extern.ts';
import { erstelleTermin } from '../server/alltag/termine.ts';
import { auskunft } from '../server/alltag/datenschutz.ts';
import { leseProtokoll } from '../server/konten.ts';
import { undokumentierteRouten, type RoutenInfo } from '../server/openapi.ts';
import { PERSON_PRAEFIX } from '../shared/personenzugang.ts';
import { heute, plusTage } from '../shared/dates.ts';

let server: Server;
let db: DB;
let basis = '';
let routenInfo: () => RoutenInfo[];
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-personenzugang-'));
const haupt = randomBytes(32);
const pw = randomBytes(12).toString('base64url');
const pw2 = randomBytes(12).toString('base64url');

let ipZaehler = 0;
const neueIp = () => ({ 'X-Real-IP': `203.0.113.${++ipZaehler % 250}` });

class Client {
  cookie = '';
  async api(methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
    const res = await fetch(basis + pfad, {
      method: methode,
      headers: { 'Content-Type': 'application/json', 'X-Aufgaben': '1', Cookie: this.cookie, ...neueIp(), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const typ = res.headers.get('content-type') ?? '';
    return { status: res.status, headers: res.headers, daten: typ.includes('json') ? await res.json() : await res.text() };
  }
  async anmeldenMitTotp(name: string, passwort: string) {
    await this.api('POST', '/api/login', { benutzername: name, passwort });
    const v = await this.api('POST', '/api/totp/vorbereiten');
    assert.equal((await this.api('POST', '/api/totp/aktivieren', { code: code(v.daten.geheimnis) })).status, 200);
  }
}

/** Anfrage nur mit Bearer (Personen-Schlüssel oder API-Token), ohne Cookie und CSRF-Header */
async function bearer(token: string | null, methode: string, pfad: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(basis + pfad, {
    method: methode,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...neueIp(),
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const typ = res.headers.get('content-type') ?? '';
  return { status: res.status, headers: res.headers, typ, daten: typ.includes('json') ? await res.json() : await res.text() };
}

let rpcId = 0;
const rpc = (token: string, method: string, params?: unknown, pfad = EXTERN_MCP_PFAD, extra: Record<string, string> = {}) =>
  bearer(token, 'POST', pfad, { jsonrpc: '2.0', id: ++rpcId, method, ...(params !== undefined ? { params } : {}) }, extra);
async function werkzeug(token: string, name: string, args: Record<string, unknown> = {}) {
  const r = await rpc(token, 'tools/call', { name, arguments: args });
  assert.equal(r.status, 200);
  const text: string = r.daten.result.content[0].text;
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Markdown oder Fehlermeldung */
  }
  return { fehler: !!r.daten.result.isError, text, daten };
}

const jan = new Client();
const anna = new Client();
let janId = 0;
let annaId = 0;
let k: Kontext;
let martina = 0;
let tom = 0;
const t: Record<string, number> = {};
const s: Record<string, string> = {}; // Schlüssel
const sIds: Record<string, number> = {};
let userToken = '';
const tag = heute();

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pw, true).id;
  annaId = legeBenutzerAn(db, haupt, 'anna', pw2).id;
  const app = erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt, totpPflicht: true, hinterProxy: true });
  routenInfo = app.routenInfo;
  server = createServer(app);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;

  k = kontext(db, haupt, janId);
  martina = repo.erstellePerson(k, { name: 'Martina Beispiel', beziehung: 'mitarbeiter' }).id;
  tom = repo.erstellePerson(k, { name: 'Tom Muster', beziehung: 'mitarbeiter' }).id;
  const rolle = repo.rollen(k)[0].code;
  const neu = (e: Record<string, unknown>) => repo.erstelleAufgabe(k, { rolle, ...e } as never).id;
  t.delegiert = neu({ titel: 'Bericht schreiben', wartet_auf_id: martina, nachhaken: plusTage(tag, 5), faellig: plusTage(tag, 7), notiz: 'Notiz des Besitzers' });
  t.teil = neu({ titel: 'Teil A', parent_id: t.delegiert });
  t.teilGeheim = neu({ titel: 'Geheimer Teil', parent_id: t.delegiert, vertraulich: true });
  t.betrifft = neu({ titel: 'Budget klären', personen: [martina] });
  t.thema = neu({ titel: 'Urlaubsplanung', art: 'thema', personen: [martina] });
  t.geheim = neu({ titel: 'Gehaltsrunde', wartet_auf_id: martina, vertraulich: true });
  t.tom = neu({ titel: 'Nur für Tom', wartet_auf_id: tom });
  t.wartetTom = neu({ titel: 'Server umziehen', wartet_auf_id: tom, personen: [martina] });
  t.serie = neu({ titel: 'Wochenbericht', wartet_auf_id: martina, faellig: tag, wiederholung: { einheit: 'woche', alle: 1 } });
  t.danach = neu({ titel: 'Nach dem Bericht', haengt_von: [t.delegiert] });
  t.fremd = neu({ titel: 'Ohne Martina' });
  erstelleTermin(k, { person_id: martina, regel: { wochentag: 3, uhrzeit: '13:00' } } as never);
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const anlegen = (c: Client, person: number, e: Record<string, unknown>) => c.api('POST', `/api/personen/${person}/zugaenge`, e);

test('Schlüssel nur mit eingeschalteter Funktion und nur aus der Sitzung anlegen', async () => {
  await jan.anmeldenMitTotp('jan', pw);
  await anna.anmeldenMitTotp('anna', pw2);
  assert.equal((await anlegen(jan, martina, { name: 'x' })).status, 403, 'Funktion standardmäßig aus');
  assert.equal((await jan.api('PUT', '/api/einstellungen/funktionen_an', { value: JSON.stringify(['personenzugang']) })).status, 200);

  const lesen = await anlegen(jan, martina, { name: 'Lese-Skript', ablaufTage: 30 });
  assert.equal(lesen.status, 201);
  assert.ok(lesen.daten.schluessel.startsWith(PERSON_PRAEFIX));
  assert.equal(lesen.daten.schluessel.length, PERSON_PRAEFIX.length + 43, '256 Bit base64url');
  assert.equal(lesen.daten.eintrag.schreiben, false);
  assert.ok(lesen.daten.eintrag.expires_at);
  s.lesen = lesen.daten.schluessel;
  sIds.lesen = lesen.daten.eintrag.id;
  const schreiben = await anlegen(jan, martina, { name: 'Claude von Martina', schreiben: true, notizen: true });
  s.schreiben = schreiben.daten.schluessel;
  sIds.schreiben = schreiben.daten.eintrag.id;
  assert.equal(schreiben.daten.eintrag.notizen, true);
  s.tom = (await anlegen(jan, tom, { name: 'Toms Skript', schreiben: true })).daten.schluessel;

  // nur der Hash steht in der Datenbank
  const zeile = db.prepare('SELECT token_hash, kennung FROM person_zugaenge WHERE id = ?').get(sIds.lesen) as { token_hash: string; kennung: string };
  assert.notEqual(zeile.token_hash, s.lesen);
  assert.equal(zeile.token_hash.length, 64);
  assert.ok(s.lesen.startsWith(zeile.kennung));

  assert.equal((await anlegen(jan, tom, { name: 'Lese-Skript' })).status, 409, 'Name gehört schon zu einer anderen Person');
  assert.equal((await anlegen(jan, martina, { name: '' })).status, 400);
  assert.equal((await anlegen(jan, martina, { name: 'x', schreiben: 'ja' })).status, 400);
  assert.equal((await anlegen(anna, martina, { name: 'fremd' })).status, 404, 'fremde Person');

  // nie per API-Token
  const tok = await jan.api('POST', '/api/tokens', { name: 'Werkzeug', rechte: ['lesen', 'schreiben', 'vertraulich'] });
  userToken = tok.daten.token;
  assert.equal((await bearer(userToken, 'POST', `/api/personen/${martina}/zugaenge`, { name: 'per Token' })).status, 403);
  assert.equal((await bearer(userToken, 'GET', `/api/personen/${martina}/zugaenge`)).status, 403);

  const liste = await jan.api('GET', `/api/personen/${martina}/zugaenge`);
  assert.deepEqual(liste.daten.map((z: { name: string }) => z.name).sort(), ['Claude von Martina', 'Lese-Skript']);
  assert.ok(!JSON.stringify(liste.daten).includes('token_hash'));

  const ereignisse = leseProtokoll(db, { userId: janId, limit: 50 }).map((e) => e.ereignis);
  assert.ok(ereignisse.includes('personenzugang_angelegt'));

  // anna: eigene Person, eigener Schlüssel
  const ka = kontext(db, haupt, annaId);
  const p = repo.erstellePerson(ka, { name: 'Martina Beispiel', beziehung: 'mitarbeiter' });
  repo.erstelleAufgabe(ka, { titel: 'Annas Aufgabe', rolle: repo.rollen(ka)[0].code, wartet_auf_id: p.id });
  repo.setzeEinstellung(ka, 'funktionen_an', JSON.stringify(['personenzugang']));
  s.anna = (await anlegen(anna, p.id, { name: 'Annas Martina' })).daten.schluessel;
  assert.ok(s.anna);
});

test('Sicht der Person: alle Rollen, delegiert, betrifft, Themen; nie Vertrauliches oder Fremdes', async () => {
  const r = await bearer(s.lesen, 'GET', '/api/extern/aufgaben');
  assert.equal(r.status, 200);
  const ids = r.daten.map((a: { id: number }) => a.id).sort((a: number, b: number) => a - b);
  assert.deepEqual(ids, [t.delegiert, t.betrifft, t.thema, t.wartetTom, t.serie].sort((a, b) => a - b));
  const roh = JSON.stringify(r.daten);
  for (const verboten of ['Gehaltsrunde', 'Geheimer Teil', 'Tom', 'Nur für Tom', 'Ohne Martina', 'Notiz des Besitzers', 'nachhaken', 'rolle'])
    assert.ok(!roh.includes(verboten), `nicht sichtbar: ${verboten}`);

  const d = r.daten.find((a: { id: number }) => a.id === t.delegiert);
  assert.equal(d.bezug, 'delegiert');
  assert.equal(d.status, 'offen', 'beim Besitzer „wartet“, für die Person offen');
  assert.equal(d.erwartet_bis, plusTage(tag, 5));
  assert.equal(d.faellig, plusTage(tag, 7));
  assert.deepEqual(d.unteraufgaben, [{ id: t.teil, titel: 'Teil A', status: 'offen' }]);
  assert.equal(d.notiz, undefined, 'Notizen nur mit Freigabe');
  const w = r.daten.find((a: { id: number }) => a.id === t.wartetTom);
  assert.equal(w.status, 'wartet');
  assert.equal(w.bezug, 'beteiligt');
  assert.equal(w.erwartet_bis, undefined);
  assert.equal(r.daten.find((a: { id: number }) => a.id === t.thema).bezug, 'thema');

  // Notizen teilen
  const mitNotiz = await bearer(s.schreiben, 'GET', `/api/extern/aufgaben/${t.delegiert}`);
  assert.equal(mitNotiz.daten.notiz, 'Notiz des Besitzers');

  for (const id of [t.geheim, t.tom, t.fremd, t.teilGeheim, 999999]) assert.equal((await bearer(s.lesen, 'GET', `/api/extern/aufgaben/${id}`)).status, 404);
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/aufgaben/abc')).status, 400);

  // Toms Schlüssel sieht nur Toms Aufgaben, Annas Schlüssel nur Annas
  const tr = await bearer(s.tom, 'GET', '/api/extern/aufgaben');
  assert.deepEqual(tr.daten.map((a: { id: number }) => a.id).sort(), [t.tom, t.wartetTom].sort());
  const ar = await bearer(s.anna, 'GET', '/api/extern/aufgaben');
  assert.deepEqual(ar.daten.map((a: { titel: string }) => a.titel), ['Annas Aufgabe']);
  assert.equal((await bearer(s.anna, 'GET', `/api/extern/aufgaben/${t.delegiert}`)).status, 404);

  const ich = await bearer(s.lesen, 'GET', '/api/extern/ich');
  assert.equal(ich.daten.person, 'Martina Beispiel');
  assert.equal(ich.daten.besitzer, 'jan');
  assert.deepEqual(ich.daten.zugang.rechte, ['lesen']);
  assert.equal(ich.daten.naechster_termin.uhrzeit, '13:00');
  assert.deepEqual(Object.keys(ich.daten.naechster_termin).sort(), ['datum', 'uhrzeit']);
  assert.ok(!JSON.stringify(ich.daten).includes('Gehaltsrunde'));
  assert.equal(ich.daten.anzahl.offen, 4, 'Vertrauliches zählt nicht mit');

  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/aufgaben?status=quatsch')).status, 400);
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/aufgaben?seit=gestern')).status, 400);
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/aufgaben?status=erledigt')).daten.length, 0);
  assert.equal((await bearer(s.lesen, 'GET', `/api/extern/aufgaben?status=alle&seit=${plusTage(tag, 2)}`)).daten.length, 0);

  // letzte Nutzung wird festgehalten
  assert.ok((db.prepare('SELECT last_used_at FROM person_zugaenge WHERE id = ?').get(sIds.lesen) as { last_used_at: string | null }).last_used_at);
});

test('Status aus Sicht der Person', () => {
  assert.equal(personStatus({ status: 'wartet', wartet_auf_id: 1 }, 1), 'offen');
  assert.equal(personStatus({ status: 'wartet', wartet_auf_id: 2 }, 1), 'wartet');
  assert.equal(personStatus({ status: 'offen', wartet_auf_id: null }, 1), 'offen');
  assert.equal(personStatus({ status: 'erledigt', wartet_auf_id: 1 }, 1), 'erledigt');
  assert.equal(personStatus({ status: 'verworfen', wartet_auf_id: null }, 1), 'verworfen');
});

test('Strikte Trennung: Schlüssel nur unter /api/extern, Tokens und Sitzungen dort nie', async () => {
  // Personen-Schlüssel auf normalen Routen und am Haupt-MCP
  for (const pfad of ['/api/aufgaben', '/api/personen', '/api/zugang', '/api/openapi.json'])
    assert.equal((await bearer(s.schreiben, 'GET', pfad)).status, 401, pfad);
  assert.equal((await rpc(s.schreiben, 'tools/list', undefined, MCP_PFAD)).status, 401);
  // API-Token des Benutzers und Sitzung unter /api/extern
  assert.equal((await bearer(userToken, 'GET', '/api/extern/aufgaben')).status, 401);
  assert.equal((await rpc(userToken, 'tools/list')).status, 401);
  assert.equal((await jan.api('GET', '/api/extern/ich')).status, 401);
  assert.equal((await bearer(null, 'GET', '/api/extern/ich')).status, 401);
  assert.equal((await bearer('pers_falsch', 'GET', '/api/extern/ich')).status, 401);
  // unbekannte Pfade erst nach der Anmeldung
  assert.equal((await bearer(null, 'GET', '/api/extern/gibtsnicht')).status, 401);
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/gibtsnicht')).status, 404);
  assert.equal((await bearer(s.lesen, 'DELETE', '/api/extern/ich')).status, 405);
});

test('Nur-Lesen-Schlüssel schreibt nicht', async () => {
  assert.equal((await bearer(s.lesen, 'POST', `/api/extern/aufgaben/${t.delegiert}/erledigt`)).status, 403);
  assert.equal((await bearer(s.lesen, 'POST', `/api/extern/aufgaben/${t.betrifft}/kommentar`, { text: 'x' })).status, 403);
  assert.equal((await bearer(s.lesen, 'POST', '/api/extern/themen', { titel: 'x' })).status, 403);
  const liste = await rpc(s.lesen, 'tools/list');
  assert.deepEqual(liste.daten.result.tools.map((w: { name: string }) => w.name).sort(), ['aufgabe_details', 'anleitung', 'meine_aufgaben', 'meine_vorhaben'].sort());
  const r = await werkzeug(s.lesen, 'erledigt_melden', { id: t.delegiert });
  assert.ok(r.fehler);
  assert.equal(repo.holeAufgabe(k, t.delegiert).status, 'wartet');
});

const verlauf = (id: number) => repo.listeEintraege(k, id);

test('Kommentar und Rückfrage: im Verlauf mit Namen, Rückfrage holt auf „Heute“', async () => {
  const r = await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.betrifft}/kommentar`, { text: 'Zahlen kommen Freitag' });
  assert.equal(r.status, 200);
  const e = verlauf(t.betrifft)[0];
  assert.equal(e.text, 'Martina Beispiel: Zahlen kommen Freitag');
  assert.equal(e.quelle, 'extern:Claude von Martina');
  assert.deepEqual(r.daten.kommentare.map((x: { text: string }) => x.text), ['Martina Beispiel: Zahlen kommen Freitag']);
  assert.equal(repo.holeAufgabe(k, t.betrifft).fokus, null, 'einfacher Kommentar ändert nichts');

  // Rückfrage bei offener Aufgabe: Top 3 für heute, Fälligkeit bleibt
  await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.betrifft}/kommentar`, { text: 'Welches Budget?', rueckfrage: true });
  assert.equal(repo.holeAufgabe(k, t.betrifft).fokus, tag);
  assert.equal(repo.holeAufgabe(k, t.betrifft).faellig, null);
  assert.match(verlauf(t.betrifft)[0].text, /^Martina Beispiel: Rückfrage – Welches Budget\?$/);
  // Rückfrage bei delegierter (wartet): Nachhaken rückt auf heute
  await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.delegiert}/kommentar`, { text: 'Format?', rueckfrage: true });
  assert.equal(repo.holeAufgabe(k, t.delegiert).nachhaken, tag);
  assert.equal(repo.holeAufgabe(k, t.delegiert).faellig, plusTage(tag, 7));
  // volle Top 3: eine Rückfrage von außen verdrängt nie die eigene Auswahl, sie steht dann nur im Verlauf
  repo.aendereAufgabe(k, t.betrifft, { fokus: null });
  const eigene = [1, 2, 3].map((n) => repo.erstelleAufgabe(k, { titel: `Eigene Top ${n}`, rolle: repo.rollen(k)[0].code, fokus: tag } as never).id);
  await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.betrifft}/kommentar`, { text: 'Noch offen?', rueckfrage: true });
  assert.equal(repo.holeAufgabe(k, t.betrifft).fokus, null, 'Top 3 voll: kein vierter Platz');
  assert.match(verlauf(t.betrifft)[0].text, /Rückfrage – Noch offen\?$/);
  for (const id of eigene) repo.aendereAufgabe(k, id, { status: 'verworfen', fokus: null });

  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.betrifft}/kommentar`, { text: 'x'.repeat(2001) })).status, 400);
  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.betrifft}/kommentar`, { text: '  ' })).status, 400);
  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.geheim}/kommentar`, { text: 'x' })).status, 404);
  // die Person sieht nur eigene Einträge, nicht den Verlauf des Besitzers
  repo.erstelleEintrag(k, t.betrifft, 'Interne Notiz des Besitzers');
  const d = await bearer(s.lesen, 'GET', `/api/extern/aufgaben/${t.betrifft}`);
  assert.ok(!JSON.stringify(d.daten).includes('Interne Notiz'));
  assert.equal(d.daten.kommentare.length, 3, 'auch Kommentare über einen anderen Schlüssel derselben Person');
  assert.equal((await bearer(s.tom, 'GET', `/api/extern/aufgaben/${t.wartetTom}`)).daten.kommentare.length, 0);
});

test('Neues Datum vorschlagen ändert die Fälligkeit nicht', async () => {
  const r = await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.wartetTom}/datum`, { datum: plusTage(tag, 14), kommentar: 'Urlaub' });
  assert.equal(r.status, 200);
  const a = repo.holeAufgabe(k, t.wartetTom);
  assert.equal(a.faellig, null);
  assert.equal(a.nachhaken, tag, 'wartet: Nachhaken heute');
  assert.equal(verlauf(t.wartetTom)[0].text, `Martina Beispiel: schlägt neues Datum vor: ${plusTage(tag, 14).split('-').reverse().join('.')} – Urlaub`);
  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.wartetTom}/datum`, { datum: '2027-02-30' })).status, 400);
});

test('Erledigt melden ohne Abnahme wirkt wie Abhaken: Abhängigkeiten, Wiederholung', async () => {
  repo.setzeEinstellung(k, 'funktionen_aus', JSON.stringify(['abnahme']));
  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.betrifft}/erledigt`)).status, 403, 'nur Delegiertes und Themen');
  const r = await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.delegiert}/erledigt`, { kommentar: 'liegt im Teams-Ordner' });
  assert.equal(r.status, 200);
  assert.equal(r.daten.status, 'erledigt');
  assert.equal(repo.holeAufgabe(k, t.delegiert).status, 'erledigt');
  assert.ok(verlauf(t.delegiert).some((e) => e.text === 'Martina Beispiel: erledigt gemeldet – liegt im Teams-Ordner'));
  assert.ok(verlauf(t.danach).some((e) => e.text.includes('Voraussetzung erledigt')), 'Nachfolger frei');
  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.delegiert}/erledigt`)).status, 409);

  // ohne Inhalt (kein JSON) per curl
  const s2 = await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${t.serie}/erledigt`);
  assert.equal(s2.status, 200);
  const naechste = repo.listeAufgaben(k, { status: 'aktiv' }).find((a) => a.serie_id === t.serie);
  assert.ok(naechste, 'nächste der Serie angelegt');
  assert.equal(naechste!.wartet_auf_id, martina);

  // Thema als erledigt (besprochen)
  assert.equal((await werkzeug(s.schreiben, 'erledigt_melden', { id: t.thema })).fehler, false);
  assert.equal(repo.holeAufgabe(k, t.thema).status, 'erledigt');
  const erledigt = await bearer(s.lesen, 'GET', '/api/extern/aufgaben?status=erledigt');
  assert.equal(erledigt.daten.length, 3);
  repo.setzeEinstellung(k, 'funktionen_aus', null);
});

test('Abnahme: Erledigt melden markiert nur, Abnehmen hakt ab, Zurückgeben öffnet wieder', async () => {
  const neu = (titel: string) => repo.erstelleAufgabe(k, { titel, rolle: repo.rollen(k)[0].code, wartet_auf_id: martina } as never).id;
  const a = neu('Lagebild liefern');
  const b = neu('Playbook prüfen');
  const r = await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${a}/erledigt`, { kommentar: 'liegt bereit' });
  assert.equal(r.status, 200);
  assert.equal(r.daten.wartet_auf_abnahme, true, 'die Person sieht, dass die Abnahme aussteht');
  const x = repo.holeAufgabe(k, a);
  assert.equal(x.status, 'wartet', 'bleibt in der Liste');
  assert.ok(x.gemeldet_at);
  assert.equal(x.gemeldet_person, martina);
  assert.match(verlauf(a)[0].text, /erledigt gemeldet – liegt bereit – wartet auf Abnahme$/);
  assert.equal((await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${a}/erledigt`)).status, 409, 'doppelt melden');
  // Abnehmen über die API des Besitzers
  const ab = await jan.api('POST', `/api/aufgaben/${a}/abnehmen`);
  assert.equal(ab.status, 200);
  assert.equal(ab.daten.status, 'erledigt');
  assert.equal(ab.daten.gemeldet_at, null);
  assert.equal((await jan.api('POST', `/api/aufgaben/${a}/abnehmen`)).status, 409, 'nur gemeldete');
  // Zurückgeben: Markierung weg, wartet weiter, Grund im Verlauf
  await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${b}/erledigt`);
  assert.equal((await jan.api('GET', '/api/abnahme')).daten.map((y: { id: number }) => y.id).includes(b), true);
  const zu = await jan.api('POST', `/api/aufgaben/${b}/zurueckgeben`, { grund: 'Abschnitt 3 fehlt' });
  assert.equal(zu.status, 200);
  assert.equal(zu.daten.status, 'wartet');
  assert.equal(zu.daten.gemeldet_at, null);
  assert.ok(zu.daten.nachhaken);
  assert.match(verlauf(b)[0].text, /^Zurückgegeben, noch nicht abgenommen – Abschnitt 3 fehlt$/);
  const sicht = await bearer(s.lesen, 'GET', `/api/extern/aufgaben/${b}`);
  assert.equal(sicht.daten.wartet_auf_abnahme, undefined);
  // erneut melden geht nach dem Zurückgeben wieder; normales Abhaken beendet die Meldung ebenfalls
  await bearer(s.schreiben, 'POST', `/api/extern/aufgaben/${b}/erledigt`);
  repo.aendereAufgabe(k, b, { status: 'erledigt' });
  assert.equal(repo.holeAufgabe(k, b).gemeldet_at, null);
});

test('Thema für die nächste Agenda anlegen', async () => {
  const r = await bearer(s.schreiben, 'POST', '/api/extern/themen', { titel: 'Weiterbildung 2027', beschreibung: 'Zertifizierung' });
  assert.equal(r.status, 201);
  const a = repo.holeAufgabe(k, r.daten.id);
  assert.equal(a.art, 'thema');
  assert.deepEqual(a.personen, [martina]);
  assert.equal(a.quelle, 'extern:Claude von Martina');
  const erwartet = repo.rollen(k).find((x) => x.beziehung.includes('mitarbeiter'))?.code ?? repo.rollen(k)[0].code;
  assert.equal(a.rolle, erwartet);
  assert.equal(verlauf(a.id)[0].text, 'Martina Beispiel: Thema für die nächste Agenda angelegt – Zertifizierung');
  assert.equal((await bearer(s.schreiben, 'POST', '/api/extern/themen', {})).status, 400);
  assert.equal((await bearer(s.schreiben, 'POST', '/api/extern/themen', 'kein Objekt')).status, 400);
});

test('MCP-Endpunkt für Personen', async () => {
  const init = await rpc(s.schreiben, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.status, 200);
  assert.equal(init.daten.result.serverInfo.name, 'aufgaben-extern');
  assert.match(init.daten.result.instructions, /Martina Beispiel/);
  const liste = await rpc(s.schreiben, 'tools/list');
  assert.deepEqual(liste.daten.result.tools.map((w: { name: string }) => w.name).sort(), [...EXTERN_WERKZEUGE].sort());
  const m = await werkzeug(s.schreiben, 'meine_aufgaben');
  assert.equal(m.daten.ich.person, 'Martina Beispiel');
  assert.ok(m.daten.aufgaben.length >= 2);
  assert.ok(!m.text.includes('Gehaltsrunde'));
  assert.equal((await werkzeug(s.schreiben, 'aufgabe_details', { id: t.geheim })).fehler, true);
  const k1 = await werkzeug(s.schreiben, 'kommentieren', { id: t.wartetTom, text: 'per MCP' });
  assert.equal(k1.fehler, false);
  assert.equal(verlauf(t.wartetTom)[0].quelle, 'extern:Claude von Martina');
  const anl = await werkzeug(s.schreiben, 'anleitung', { sprache: 'en' });
  assert.match(anl.text, /^# /m);
  assert.equal((await rpc(s.schreiben, 'tools/call', { name: 'aufgabe_anlegen', arguments: {} })).daten.error.code, -32602, 'Haupt-Werkzeuge gibt es hier nicht');
  assert.equal((await rpc(s.schreiben, 'tools/list', undefined, EXTERN_MCP_PFAD, { Origin: 'https://boese.example' })).status, 403);
  assert.equal((await bearer(s.schreiben, 'GET', EXTERN_MCP_PFAD)).status, 405);
});

test('Doku und OpenAPI nur mit Personen-Schlüssel', async () => {
  for (const pfad of ['/api/extern/doku', '/api/extern/openapi.json', '/api/extern/doku?sprache=en']) {
    assert.equal((await bearer(null, 'GET', pfad)).status, 401, `${pfad} ohne Schlüssel`);
    assert.equal((await bearer(userToken, 'GET', pfad)).status, 401, `${pfad} mit API-Token`);
    assert.equal((await jan.api('GET', pfad)).status, 401, `${pfad} mit Sitzung`);
  }
  const de = await bearer(s.lesen, 'GET', '/api/extern/doku');
  assert.equal(de.status, 200);
  assert.match(de.typ, /text\/markdown/);
  assert.match(de.daten, /Zugang für deine Tools|Aufgaben/);
  const en = await bearer(s.lesen, 'GET', '/api/extern/doku?sprache=en');
  assert.notEqual(en.daten, de.daten);
  const o = await bearer(s.lesen, 'GET', '/api/extern/openapi.json');
  assert.equal(o.daten.openapi, '3.1.0');
  assert.ok(Object.keys(o.daten.paths).every((p) => p.startsWith('/api/extern')));
  // Haupt-OpenAPI: alle Routen beschrieben, die Routen für Personen stehen dort nicht
  assert.deepEqual(undokumentierteRouten(routenInfo()), []);
  const haupt = await jan.api('GET', '/api/openapi.json');
  assert.ok(haupt.daten.paths['/api/personen/{id}/zugaenge']);
  assert.ok(!Object.keys(haupt.daten.paths).some((p) => p.startsWith('/api/extern')));
  assert.ok(!JSON.stringify(haupt.daten).includes(MCP_PFAD), 'MCP-Pfad wird nicht verraten');
});

test('Höchstens 100 Schreibvorgänge pro Stunde je Schlüssel', async () => {
  const neu = await anlegen(jan, martina, { name: 'Grenztest', schreiben: true });
  const sch = neu.daten.schluessel;
  for (let i = 0; i < 100; i++) assert.equal((await bearer(sch, 'POST', `/api/extern/aufgaben/${t.wartetTom}/kommentar`, { text: `Nr. ${i}` })).status, 200);
  const zuviel = await bearer(sch, 'POST', `/api/extern/aufgaben/${t.wartetTom}/kommentar`, { text: 'eins zu viel' });
  assert.equal(zuviel.status, 429);
  assert.match(zuviel.daten.fehler, /Schreibvorgänge/);
  assert.equal((await bearer(sch, 'GET', '/api/extern/ich')).status, 200, 'Lesen geht weiter');
  await jan.api('DELETE', `/api/personen/${martina}/zugaenge/${neu.daten.eintrag.id}`);
});

test('Funktion aus sperrt alle Schlüssel', async () => {
  await jan.api('PUT', '/api/einstellungen/funktionen_an', { value: '[]' });
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/aufgaben')).status, 403);
  assert.equal((await rpc(s.schreiben, 'tools/list')).status, 403);
  assert.equal((await bearer(s.anna, 'GET', '/api/extern/aufgaben')).status, 200, 'andere Benutzer unberührt');
  await jan.api('PUT', '/api/einstellungen/funktionen_an', { value: JSON.stringify(['personenzugang']) });
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/aufgaben')).status, 200);
});

test('Datenauskunft enthält die Schlüssel ohne Hash', () => {
  const a = auskunft(k, haupt);
  assert.ok(a.personen_zugaenge.length >= 3);
  assert.ok(!JSON.stringify(a.personen_zugaenge).includes('token_hash'));
  assert.ok(!JSON.stringify(a).includes(s.lesen));
});

test('Widerruf, Ablauf, inaktive Person und Passwortwechsel', async () => {
  assert.equal((await anna.api('DELETE', `/api/personen/${martina}/zugaenge/${sIds.lesen}`)).status, 404, 'nur eigene');
  const w = await jan.api('DELETE', `/api/personen/${martina}/zugaenge/${sIds.lesen}`);
  assert.equal(w.status, 200);
  assert.ok(w.daten.revoked_at);
  assert.equal((await bearer(s.lesen, 'GET', '/api/extern/ich')).status, 401);
  assert.ok(leseProtokoll(db, { userId: janId, limit: 50 }).some((e) => e.ereignis === 'personenzugang_widerrufen'));

  db.prepare('UPDATE person_zugaenge SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), sIds.schreiben);
  assert.equal((await bearer(s.schreiben, 'GET', '/api/extern/ich')).status, 401, 'abgelaufen');

  repo.aenderePerson(k, tom, { aktiv: false });
  assert.equal((await bearer(s.tom, 'GET', '/api/extern/ich')).status, 403, 'inaktive Person');
  repo.aenderePerson(k, tom, { aktiv: true });
  assert.equal((await bearer(s.tom, 'GET', '/api/extern/ich')).status, 200);

  setzePasswort(db, janId, randomBytes(12).toString('base64url'));
  assert.equal((await bearer(s.tom, 'GET', '/api/extern/ich')).status, 401, 'Passwortwechsel widerruft');
  assert.equal((await bearer(s.anna, 'GET', '/api/extern/ich')).status, 200, 'andere Benutzer unberührt');
});
