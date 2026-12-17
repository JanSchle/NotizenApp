// Entscheidungslog über REST und MCP: Anlegen mit Folgeaufgaben, Verschlüsselung in der Datenbank,
// Trennung je Benutzer, Filter und Suche, Prüfdatum („zu prüfen“), bestätigen, aufheben, ersetzen,
// Gesprächsprotokoll → Entscheidungen, Recht „vertraulich“, Sicherung und Export. Nur erfundene Namen.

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
import { erstelleSicherung, spieleSicherungEin } from '../server/sicherung.ts';
import { heute, plusTage } from '../shared/dates.ts';
import { entscheidungenCsv, entscheidungenMarkdown, plusMonate, type Entscheidung } from '../shared/entscheidungen.ts';
import { protokollText, pruefeProtokoll } from '../shared/nachhaken.ts';

let server: Server;
let db: DB;
let basis = '';
const dir = mkdtempSync(join(tmpdir(), 'aufgaben-entscheidungen-'));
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
const voll = new Client(); // Token mit allen Rechten
const leser = new Client(); // Token nur „lesen“
let janId = 0;

let rpc = 0;
async function werkzeug(c: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await c.api('POST', MCP_PFAD, { jsonrpc: '2.0', id: ++rpc, method: 'tools/call', params: { name, arguments: args } });
  assert.equal(r.status, 200);
  const res = r.daten.result ?? r.daten.error;
  const text: string = res.content?.[0]?.text ?? res.message ?? '';
  let daten: any = text;
  try {
    daten = JSON.parse(text);
  } catch {
    /* Fehlermeldung */
  }
  return { fehler: !!res.isError || !!r.daten.error, text, daten };
}

before(async () => {
  db = oeffneDb(dir);
  janId = legeBenutzerAn(db, haupt, 'jan', pw, true, { anzeigename: 'Jan' }).id;
  legeBenutzerAn(db, haupt, 'anna', pw2, false, { anzeigename: 'Anna' });
  server = createServer(erstelleApp({ db, webDir: join(dir, 'web'), hauptschluessel: haupt }));
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const adr = server.address();
  basis = `http://127.0.0.1:${typeof adr === 'object' && adr ? adr.port : 0}`;
  assert.equal((await jan.api('POST', '/api/login', { benutzername: 'jan', passwort: pw })).status, 200);
  assert.equal((await anna.api('POST', '/api/login', { benutzername: 'anna', passwort: pw2 })).status, 200);
  ohne.token = legeTokenAn(db, janId, { name: 'Ohne', rechte: ['lesen', 'schreiben'] }).token;
  voll.token = legeTokenAn(db, janId, { name: 'Alles', rechte: ['lesen', 'schreiben', 'vertraulich'] }).token;
  leser.token = legeTokenAn(db, janId, { name: 'Leser', rechte: ['lesen'] }).token;
});

after(() => {
  server.close();
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

let chef = 0;
let martina = 0;
let erste = 0;

test('Anlegen mit Folgeaufgabe, verschlüsselt gespeichert, getrennt je Benutzer', async () => {
  chef = (await jan.api('POST', '/api/personen', { name: 'Max Muster', beziehung: 'chef' })).daten.id;
  martina = (await jan.api('POST', '/api/personen', { name: 'Martina Muster', beziehung: 'mitarbeiter' })).daten.id;
  const r = await jan.api('POST', '/api/entscheidungen', {
    text: 'Pentest-Dienstleister wird gewechselt',
    begruendung: 'Preis und Verfügbarkeit',
    entschieden_von: 'Max Muster',
    beteiligte: ['Martina Muster', 'Jan', 'Martina Muster'],
    person_id: chef,
    pruefen_am: plusMonate(heute(), 6),
    folgeaufgaben: ['S >Martina Ausschreibung vorbereiten bis +14'],
  });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  const e = r.daten;
  erste = e.id;
  assert.equal(e.datum, heute());
  assert.equal(e.status, 'gueltig');
  assert.deepEqual(e.beteiligte, ['Martina Muster', 'Jan']);
  assert.equal(e.folgeaufgaben.length, 1);
  assert.equal(e.folgeaufgaben[0].titel, 'Ausschreibung vorbereiten');
  assert.equal(e.folgeaufgaben[0].status, 'wartet');
  // die Folgeaufgabe ist eine normale Aufgabe mit Verweis im Verlauf
  const a = repo.holeAufgabe(kontext(db, haupt, janId), e.aufgaben[0]);
  assert.equal(a.wartet_auf_id, martina);
  const verlauf = (await jan.api('GET', `/api/aufgaben/${a.id}/verlauf`)).daten as { text: string }[];
  assert.ok(verlauf.some((x) => x.text.includes(`Entscheidung vom`) && x.text.includes(`#${erste}`)));

  // verschlüsselt in der Datenbank, an Benutzer gebunden
  const roh = db.prepare('SELECT inhalt, user_id FROM entscheidungen WHERE id = ?').get(erste) as { inhalt: string };
  assert.match(roh.inhalt, /^v1:/);
  for (const w of ['Pentest', 'Preis', 'Martina', 'Max']) assert.ok(!roh.inhalt.includes(w), w);

  // Anna sieht nichts davon und kann nichts ändern
  assert.deepEqual((await anna.api('GET', '/api/entscheidungen')).daten, []);
  assert.equal((await anna.api('GET', `/api/entscheidungen/${erste}`)).status, 404);
  assert.equal((await anna.api('PATCH', `/api/entscheidungen/${erste}`, { status: 'aufgehoben' })).status, 404);
  assert.equal((await anna.api('DELETE', `/api/entscheidungen/${erste}`)).status, 404);
  assert.equal((await anna.api('POST', '/api/entscheidungen', { text: 'x', person_id: chef })).status, 404);
  assert.equal((await anna.api('POST', `/api/entscheidungen/${erste}/aufgaben`, { kurzschrift: 'S Test' })).status, 404);
});

test('Prüfung der Eingaben', async () => {
  const fall = async (body: Record<string, unknown>, muster: RegExp, pfad = '/api/entscheidungen', methode = 'POST') => {
    const r = await jan.api(methode, pfad, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.match(r.daten.fehler, muster);
  };
  await fall({}, /text fehlt/);
  await fall({ text: '  ' }, /text fehlt/);
  await fall({ text: 'x'.repeat(2001) }, /höchstens/);
  await fall({ text: 'x', datum: '17.12.2026' }, /YYYY-MM-DD/);
  await fall({ text: 'x', pruefen_am: 'bald' }, /YYYY-MM-DD/);
  await fall({ text: 'x', beteiligte: 'Max' }, /beteiligte/);
  await fall({ text: 'x', status: 'vielleicht' }, /status/);
  await fall({ text: 'x', status: 'ersetzt' }, /braucht ersetzt_durch/);
  await fall({ ersetzt_durch: erste }, /nicht sich selbst/, `/api/entscheidungen/${erste}`, 'PATCH');
  await fall({ kurzschrift: '' }, /kurzschrift oder task_id/, `/api/entscheidungen/${erste}/aufgaben`);
  await fall({ kurzschrift: 'ohne Rolle' }, /Rolle fehlt/, `/api/entscheidungen/${erste}/aufgaben`);
  assert.equal((await jan.api('POST', '/api/entscheidungen', { text: 'x', aufgabe_id: 99999 })).status, 404);
  // Token nur „lesen“ darf nicht schreiben
  assert.equal((await leser.api('POST', '/api/entscheidungen', { text: 'x' })).status, 403);
  assert.equal((await leser.api('GET', '/api/entscheidungen')).status, 200);
});

test('Filter, Suche und „zu prüfen“; bestätigen, aufheben', async () => {
  const gestern = plusTage(heute(), -1);
  const faellig = (await jan.api('POST', '/api/entscheidungen', { text: 'Rufbereitschaft am Wochenende bleibt', datum: '2026-01-15', pruefen_am: gestern, person_id: martina }))
    .daten;
  await jan.api('POST', '/api/entscheidungen', { text: 'Alte Regel zu USB-Sticks', datum: '2025-06-01', status: 'aufgehoben', pruefen_am: gestern });

  const liste = async (q: string) => ((await jan.api('GET', `/api/entscheidungen${q}`)).daten as Entscheidung[]).map((e) => e.text);
  assert.deepEqual(await liste('?zu_pruefen=1'), ['Rufbereitschaft am Wochenende bleibt']);
  assert.deepEqual(await liste('?status=aufgehoben'), ['Alte Regel zu USB-Sticks']);
  assert.deepEqual(await liste(`?person=${martina}`), ['Rufbereitschaft am Wochenende bleibt']);
  assert.deepEqual(await liste('?von=2026-01-01&bis=2026-01-31'), ['Rufbereitschaft am Wochenende bleibt']);
  assert.deepEqual(await liste('?suche=pentest%20PREIS'), ['Pentest-Dienstleister wird gewechselt']);
  assert.deepEqual(await liste('?suche=Martina%20Muster'), ['Pentest-Dienstleister wird gewechselt', 'Rufbereitschaft am Wochenende bleibt']);
  // neueste zuerst
  assert.deepEqual(await liste(''), ['Pentest-Dienstleister wird gewechselt', 'Rufbereitschaft am Wochenende bleibt', 'Alte Regel zu USB-Sticks']);

  // bestätigen mit neuem Prüfdatum: nicht mehr zu prüfen
  const neu = plusMonate(heute(), 3);
  assert.equal((await jan.api('PATCH', `/api/entscheidungen/${faellig.id}`, { pruefen_am: neu })).daten.pruefen_am, neu);
  assert.deepEqual(await liste('?zu_pruefen=1'), []);
  // bestätigen ohne Prüfdatum
  assert.equal((await jan.api('PATCH', `/api/entscheidungen/${faellig.id}`, { pruefen_am: null })).daten.pruefen_am, null);
  // aufheben
  const auf = (await jan.api('PATCH', `/api/entscheidungen/${faellig.id}`, { status: 'aufgehoben' })).daten;
  assert.equal(auf.status, 'aufgehoben');
  assert.equal(auf.text, 'Rufbereitschaft am Wochenende bleibt');
});

test('Ersetzen: neue Entscheidung, alte „ersetzt“ mit Verweis; Löschen macht sie wieder gültig', async () => {
  const r = await jan.api('POST', `/api/entscheidungen/${erste}/ersetzen`, { text: 'Pentest-Dienstleister bleibt bis Mitte 2027', begruendung: 'Vertrag verlängert' });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  const { alt, neu } = r.daten;
  assert.equal(alt.status, 'ersetzt');
  assert.equal(alt.ersetzt_durch, neu.id);
  assert.equal(alt.pruefen_am, null);
  assert.equal(neu.status, 'gueltig');
  assert.deepEqual(neu.ersetzt, [erste]);
  // Person, Beteiligte und entschieden von kommen von der alten
  assert.equal(neu.person_id, chef);
  assert.equal(neu.entschieden_von, 'Max Muster');
  assert.deepEqual(neu.beteiligte, ['Martina Muster', 'Jan']);
  // zweimal ersetzen geht nicht
  assert.equal((await jan.api('POST', `/api/entscheidungen/${erste}/ersetzen`, { text: 'noch mal' })).status, 400);
  // Kreis verhindern
  assert.equal((await jan.api('PATCH', `/api/entscheidungen/${neu.id}`, { ersetzt_durch: erste })).status, 400);
  // wieder gültig setzen löst den Verweis
  const zurueck = (await jan.api('PATCH', `/api/entscheidungen/${erste}`, { status: 'gueltig' })).daten;
  assert.equal(zurueck.ersetzt_durch, null);
  assert.equal((await jan.api('PATCH', `/api/entscheidungen/${erste}`, { ersetzt_durch: neu.id })).daten.status, 'ersetzt');
  // löschen der neueren: die alte gilt wieder, Folgeaufgaben bleiben
  const folge = alt.aufgaben[0];
  assert.equal((await jan.api('DELETE', `/api/entscheidungen/${neu.id}`)).status, 200);
  const wieder = (await jan.api('GET', `/api/entscheidungen/${erste}`)).daten;
  assert.equal(wieder.status, 'gueltig');
  assert.equal(wieder.ersetzt_durch, null);
  assert.equal((await jan.api('GET', `/api/aufgaben/${folge}`)).status, 200);
  // Folgeaufgabe lösen und vorhandene Aufgabe verknüpfen
  const geloest = (await jan.api('DELETE', `/api/entscheidungen/${erste}/aufgaben/${folge}`)).daten;
  assert.deepEqual(geloest.aufgaben, []);
  const verkn = (await jan.api('POST', `/api/entscheidungen/${erste}/aufgaben`, { task_id: folge })).daten;
  assert.deepEqual(verkn.aufgaben, [folge]);
  assert.deepEqual(((await jan.api('GET', `/api/entscheidungen?aufgabe=${folge}`)).daten as Entscheidung[]).map((e) => e.id), [erste]);
});

test('Gesprächsprotokoll: Entscheidungen werden zu Einträgen mit Person und Gespräch', async () => {
  // ältere Protokolle ohne Feld bleiben gültig und bekommen keins
  const altP = pruefeProtokoll({ titel: 'Alt', teilnehmer: [], besprochen: [], vertagt: [], stand: [], neu: [], notizen: '' });
  assert.equal('entscheidungen' in altP, false);
  assert.equal(pruefeProtokoll({ ...altP, entscheidungen: [] }).entscheidungen, undefined);

  const r = await jan.api('POST', '/api/gespraeche', {
    person_id: chef,
    beginn: '2026-12-10T09:00:00Z',
    ende: '2026-12-10T09:30:00Z',
    protokoll: {
      titel: 'Jour fixe Max Muster',
      teilnehmer: ['Max Muster', 'Jan'],
      neu: [],
      entscheidungen: [{ titel: 'Budget für Schulungen freigegeben', notiz: 'Fachkräftemangel', wer: 'Max Muster' }],
      notizen: '',
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.daten));
  const punkt = r.daten.protokoll.entscheidungen[0];
  assert.equal(typeof punkt.id, 'number');
  const e = (await jan.api('GET', `/api/entscheidungen/${punkt.id}`)).daten;
  assert.equal(e.text, 'Budget für Schulungen freigegeben');
  assert.equal(e.begruendung, 'Fachkräftemangel');
  assert.equal(e.entschieden_von, 'Max Muster');
  assert.deepEqual(e.beteiligte, ['Max Muster', 'Jan']);
  assert.equal(e.person_id, chef);
  assert.equal(e.gespraech_id, r.daten.id);
  assert.equal(e.datum, '2026-12-10');
  // gespeichertes Protokoll trägt die Id
  const g = (await jan.api('GET', `/api/gespraeche/${r.daten.id}`)).daten;
  assert.equal(g.protokoll.entscheidungen[0].id, punkt.id);
  assert.match(protokollText(g.protokoll, g.beginn, g.ende), /Entscheidungen:\n• Budget für Schulungen freigegeben \(Max Muster\), Begründung: Fachkräftemangel/);

  // auch über MCP
  const m = await werkzeug(voll, 'gespraech_protokoll_speichern', { person: 'Martina', entscheidungen: [{ titel: 'Homeoffice dienstags', wer: 'ich' }] });
  assert.equal(m.fehler, false, m.text);
  assert.match(m.daten.text, /Entscheidungen:\n• Homeoffice dienstags \(ich\)/);
  const liste = (await jan.api('GET', `/api/entscheidungen?person=${martina}`)).daten as Entscheidung[];
  assert.ok(liste.some((x) => x.text === 'Homeoffice dienstags' && x.gespraech_id != null));
});

test('MCP: suchen, anlegen, ändern, ersetzen; schreiben nur mit Recht', async () => {
  const a = await werkzeug(voll, 'entscheidung_anlegen', {
    text: 'Neue Passwort-Richtlinie gilt ab Januar',
    person: 'Max',
    entschieden_von: 'Max Muster',
    pruefen_am: 'heute',
    folgeaufgaben: ['>Martina Richtlinie im Intranet veröffentlichen'],
    rolle: 'S',
  });
  assert.equal(a.fehler, false, a.text);
  const id = a.daten.angelegt.id;
  assert.equal(a.daten.angelegt.person, 'Max Muster');
  assert.equal(a.daten.angelegt.zu_pruefen, true);
  assert.equal(a.daten.angelegt.folgeaufgaben[0].titel, 'Richtlinie im Intranet veröffentlichen');

  const s = await werkzeug(voll, 'entscheidungen', { suche: 'passwort', zu_pruefen: true });
  assert.equal(s.fehler, false, s.text);
  assert.deepEqual(
    s.daten.entscheidungen.map((x: { id: number }) => x.id),
    [id],
  );
  assert.equal((await werkzeug(voll, 'entscheidungen', { id })).daten.text, 'Neue Passwort-Richtlinie gilt ab Januar');

  const b = await werkzeug(voll, 'entscheidung_aendern', { id, pruefen_am: null, begruendung: 'Audit-Feststellung' });
  assert.equal(b.fehler, false, b.text);
  assert.equal(b.daten.geaendert.pruefen_am, undefined);
  assert.equal(b.daten.geaendert.begruendung, 'Audit-Feststellung');

  const c = await werkzeug(voll, 'entscheidung_aendern', { id, ersetzen: { text: 'Passwort-Richtlinie gilt ab Februar' } });
  assert.equal(c.fehler, false, c.text);
  assert.equal(c.daten.geaendert.status, 'ersetzt');
  assert.equal(c.daten.geaendert.ersetzt_durch, c.daten.neu.id);
  assert.equal(c.daten.neu.person, 'Max Muster');

  const d = await werkzeug(voll, 'entscheidung_aendern', { id: c.daten.neu.id, status: 'aufgehoben' });
  assert.equal(d.daten.geaendert.status, 'aufgehoben');

  // Leser darf suchen, aber nicht schreiben
  assert.equal((await werkzeug(leser, 'entscheidungen', {})).fehler, false);
  assert.equal((await werkzeug(leser, 'entscheidung_anlegen', { text: 'x' })).fehler, true);
  assert.equal((await werkzeug(leser, 'entscheidung_aendern', { id, status: 'gueltig' })).fehler, true);
});

test('Quelle vertrauliche Aufgabe: Token ohne Recht sieht keinen Inhalt und ändert nichts', async () => {
  const k = kontext(db, haupt, janId);
  const thema = repo.erstelleAufgabe(k, { titel: 'Umbau Team Nord', rolle: 'C', art: 'thema', vertraulich: true, personen: [chef], mappe: 'entscheiden' });
  const e = (await jan.api('POST', '/api/entscheidungen', { text: 'Team Nord wird geteilt', aufgabe_id: thema.id, person_id: chef })).daten;
  const sicht = ((await ohne.api('GET', '/api/entscheidungen')).daten as Entscheidung[]).find((x) => x.id === e.id)!;
  assert.equal(sicht.verdeckt, true);
  assert.equal(sicht.text, 'Vertraulich');
  assert.equal(((await ohne.api('GET', '/api/entscheidungen?suche=Nord')).daten as Entscheidung[]).length, 0);
  assert.equal((await ohne.api('PATCH', `/api/entscheidungen/${e.id}`, { status: 'aufgehoben' })).status, 403);
  assert.equal((await ohne.api('DELETE', `/api/entscheidungen/${e.id}`)).status, 403);
  assert.equal((await ohne.api('POST', '/api/entscheidungen', { text: 'x', aufgabe_id: thema.id })).status, 403);
  // mit Recht bzw. in der Sitzung sichtbar
  assert.equal((await voll.api('GET', `/api/entscheidungen/${e.id}`)).daten.text, 'Team Nord wird geteilt');
  assert.equal((await jan.api('GET', `/api/entscheidungen?aufgabe=${thema.id}`)).daten.length, 1);
});

test('Sicherung: Entscheidungen mit Folgeaufgaben, Gespräch und Ersetzt-Verweis im Rundlauf', async () => {
  const k = kontext(db, haupt, janId);
  const vorher = ((await jan.api('GET', '/api/entscheidungen')).daten as Entscheidung[]).map((e) => ({
    text: e.text,
    status: e.status,
    datum: e.datum,
    pruefen_am: e.pruefen_am,
    beteiligte: e.beteiligte,
    folge: e.aufgaben.length,
    gespraech: e.gespraech_id != null,
    ersetzt: e.ersetzt_durch != null,
  }));
  assert.ok(vorher.some((e) => e.ersetzt) && vorher.some((e) => e.gespraech) && vorher.some((e) => e.folge));
  const datei = erstelleSicherung(k, 'jan');
  // Stand ändern, damit neue Ids entstehen
  await jan.api('POST', '/api/entscheidungen', { text: 'Später' });
  spieleSicherungEin(k, datei);
  const nachher = (await jan.api('GET', '/api/entscheidungen')).daten as Entscheidung[];
  assert.deepEqual(
    nachher.map((e) => ({
      text: e.text,
      status: e.status,
      datum: e.datum,
      pruefen_am: e.pruefen_am,
      beteiligte: e.beteiligte,
      folge: e.aufgaben.length,
      gespraech: e.gespraech_id != null,
      ersetzt: e.ersetzt_durch != null,
    })),
    vorher,
  );
  // Verweise zeigen auf die neuen Ids
  const ids = new Set(nachher.map((e) => e.id));
  for (const e of nachher) if (e.ersetzt_durch) assert.ok(ids.has(e.ersetzt_durch));
  const aufgaben = new Set(repo.listeAufgaben(k, { status: 'alle' }).map((a) => a.id));
  for (const e of nachher) for (const t of e.aufgaben) assert.ok(aufgaben.has(t));
  const gespraeche = new Set((db.prepare('SELECT id FROM gespraeche WHERE user_id = ?').all(janId) as { id: number }[]).map((g) => g.id));
  for (const e of nachher) if (e.gespraech_id) assert.ok(gespraeche.has(e.gespraech_id));
});

test('Export als Markdown und CSV', () => {
  const e: Entscheidung = {
    id: 7,
    datum: '2026-12-17',
    status: 'gueltig',
    ersetzt_durch: null,
    ersetzt: [],
    pruefen_am: '2027-06-17',
    person_id: 1,
    gespraech_id: null,
    aufgabe_id: null,
    text: '=Budget; "frei"',
    begruendung: 'Zeile 1\nZeile 2',
    entschieden_von: 'Max Muster',
    beteiligte: ['Martina Muster'],
    aufgaben: [3],
    created_at: '',
    updated_at: '',
  };
  const kx = { personName: () => 'Max Muster', aufgabeTitel: () => 'Angebot einholen' };
  const md = entscheidungenMarkdown([e], kx, '2026-12-17');
  assert.match(md, /## 17\.12\.2026: =Budget; "frei"/);
  assert.match(md, /- Prüfen am: 17\.06\.2027/);
  assert.match(md, /- Folgeaufgaben: Angebot einholen/);
  const csv = entscheidungenCsv([e], kx);
  assert.ok(csv.startsWith('﻿Nr;Datum;Entscheidung'));
  // Formel entschärft, Semikolon und Anführungszeichen maskiert, Zeilenumbruch in Anführungszeichen
  assert.match(csv, /;"'=Budget; ""frei""";/);
  assert.match(csv, /"Zeile 1\nZeile 2"/);
  assert.equal(plusMonate('2027-01-31', 1), '2027-02-28');
  assert.equal(plusMonate('2026-12-17', 12), '2027-12-17');
});
